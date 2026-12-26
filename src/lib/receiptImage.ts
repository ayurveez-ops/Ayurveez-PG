import { formatPaise, formatTimestamp, methodLabel } from '../domain/money';
import type { PayMethod } from '../domain/types';

export interface ReceiptImageData {
  orderNumber: string;
  businessName: string;
  productName: string;
  customerName: string;
  paymentMethod: PayMethod;
  originalAmountPaise: number;
  discountPaise: number;
  payableAmountPaise: number;
  verifiedAt?: string;
  bankUtr?: string;
  verifiedByEmail?: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['—'];
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/**
 * Generates and downloads a crisp high-DPI PNG payment receipt
 * with no external libraries required.
 */
export function downloadReceiptPng(data: ReceiptImageData): void {
  const width = 820;
  const dpr = 2;
  const padX = 56;
  const contentW = width - padX * 2;

  // Measure wrapped product title height first
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return;
  mctx.font = '600 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const productLines = wrapText(mctx, data.productName || 'Ayurveez Payment', contentW - 44);

  const rows: Array<{ label: string; value: string; mono?: boolean; highlight?: 'green' | 'bold' }> = [
    { label: 'Order ID', value: data.orderNumber, mono: true, highlight: 'bold' },
    { label: 'Business Division', value: data.businessName || 'Ayurveez Pay' },
    { label: 'Customer Name', value: data.customerName || '—' },
    { label: 'Payment Method', value: methodLabel(data.paymentMethod) },
    { label: 'Original Price', value: formatPaise(data.originalAmountPaise), mono: true },
    {
      label: 'Smart Matching Discount',
      value: data.discountPaise > 0 ? `−${formatPaise(data.discountPaise)}` : formatPaise(0),
      mono: true,
      highlight: data.discountPaise > 0 ? 'green' : undefined
    }
  ];
  if (data.bankUtr) {
    rows.push({ label: 'Bank UTR / Reference', value: data.bankUtr, mono: true });
  }
  rows.push({ label: 'Verified On', value: formatTimestamp(data.verifiedAt || new Date().toISOString()) });
  if (data.verifiedByEmail) {
    rows.push({ label: 'Verified By', value: data.verifiedByEmail });
  }

  const headerH = 168;
  const amountCardH = 128;
  const productCardH = 56 + productLines.length * 30;
  const rowsBlockH = rows.length * 48 + 20;
  const footerH = 112;
  const height = headerH + 34 + amountCardH + 20 + productCardH + 24 + rowsBlockH + 28 + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(dpr, dpr);

  // Outer clean background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // White receipt card container
  drawRoundedRect(ctx, 20, 20, width - 40, height - 40, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Deep emerald header band (matches Ayurveez Checkout aesthetic)
  ctx.save();
  drawRoundedRect(ctx, 20, 20, width - 40, headerH - 20, 24);
  ctx.clip();
  ctx.fillStyle = '#0B291E';
  ctx.fillRect(20, 20, width - 40, headerH);
  // Subtle bottom accent line
  ctx.fillStyle = '#10B981';
  ctx.fillRect(20, headerH - 4, width - 40, 4);
  ctx.restore();

  // Header brand text
  ctx.fillStyle = '#6EE7B7';
  ctx.font = '700 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('AYURVEEZ PAY  •  OFFICIAL PAYMENT RECEIPT', padX, 68);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 30px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(data.businessName || 'Ayurveez Pay', padX, 110);

  ctx.fillStyle = '#A7F3D0';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('One Platform. Every Ayurveez Payment.', padX, 136);

  // Verified badge on header right
  const badgeW = 166;
  const badgeH = 38;
  const badgeX = width - padX - badgeW;
  const badgeY = 76;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 19);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
  ctx.fill();
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#ECFDF5';
  ctx.font = '700 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('✓  PAYMENT VERIFIED', badgeX + badgeW / 2, badgeY + 24);

  // Total Paid highlight card
  let y = headerH + 34;
  drawRoundedRect(ctx, padX, y, contentW, amountCardH, 16);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#A7F3D0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#065F46';
  ctx.font = '600 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('TOTAL AMOUNT PAID & VERIFIED', width / 2, y + 36);

  ctx.fillStyle = '#047857';
  ctx.font = '700 46px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(formatPaise(data.payableAmountPaise), width / 2, y + 88);

  ctx.fillStyle = '#065F46';
  ctx.font = '400 12px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Confirmed against Ayurveez central bank records', width / 2, y + 112);

  // Product / Service Title Card
  y += amountCardH + 20;
  drawRoundedRect(ctx, padX, y, contentW, productCardH, 14);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('PAID FOR PRODUCT / SERVICE', padX + 22, y + 26);

  ctx.fillStyle = '#0F172A';
  ctx.font = '600 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  productLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 22, y + 56 + idx * 30);
  });

  // Details table
  y += productCardH + 34;
  rows.forEach((row, idx) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '500 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(row.label, padX + 6, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = row.highlight === 'green' ? '#047857' : '#0F172A';
    ctx.font = row.mono
      ? `${row.highlight ? '700' : '600'} 15px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
      : `${row.highlight ? '700' : '500'} 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(row.value, width - padX - 6, y);

    if (idx < rows.length - 1) {
      ctx.beginPath();
      ctx.moveTo(padX, y + 18);
      ctx.lineTo(width - padX, y + 18);
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    y += 48;
  });

  // Footer divider + trust message
  const footerTop = height - footerH - 8;
  ctx.beginPath();
  ctx.moveTo(padX, footerTop);
  ctx.lineTo(width - padX, footerTop);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F5132';
  ctx.font = '700 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Your payment is 100% safe & protected by Ayurveez Payment', width / 2, footerTop + 34);

  ctx.fillStyle = '#64748B';
  ctx.font = '400 12px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    'This is an official digital payment receipt generated by AYURVEEZ PAY. Support: ayurveez@gmail.com  •  +91 8271890090',
    width / 2,
    footerTop + 60
  );

  // Trigger download as PNG image
  const safeOrder = data.orderNumber.replace(/[^a-zA-Z0-9_-]/g, '');
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `Ayurveez-Receipt-${safeOrder || 'PAYMENT'}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
