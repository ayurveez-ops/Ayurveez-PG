import nodemailer from 'nodemailer';

export interface StatusEmailPayload {
  to: string;
  customerName: string;
  businessName: string;
  orderNumber: string;
  payableAmountRupees: string;
  outcome: 'VERIFIED' | 'REJECTED' | 'FAILED';
  verificationDate: string;
  reason?: string;
  supportWhatsappNumber?: string;
}

export interface MailSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
  code?: 'SMTP_NOT_CONFIGURED' | 'SEND_FAILED' | 'INVALID_INPUT';
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    (process.env.GMAIL_USER || '').trim() && (process.env.GMAIL_APP_PASSWORD || '').trim()
  );
}

/**
 * Sends a single transactional payment status email via Gmail SMTP (Nodemailer).
 * Returns `{ ok: true, messageId }` when Gmail SMTP accepts the message (never claims "Delivered").
 */
export async function sendPaymentStatusEmail(payload: StatusEmailPayload): Promise<MailSendResult> {
  const to = String(payload.to || '').trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { ok: false, code: 'INVALID_INPUT', error: 'Invalid recipient email address.' };
  }

  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();

  if (!gmailUser || !gmailPass) {
    return {
      ok: false,
      code: 'SMTP_NOT_CONFIGURED',
      error:
        'Gmail SMTP is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD in server environment variables.'
    };
  }

  const waDigits = (payload.supportWhatsappNumber || process.env.SUPPORT_WHATSAPP_NUMBER || '918271890090')
    .replace(/\D/g, '') || '918271890090';
  const supportWaUrl = `https://wa.me/${waDigits}`;

  const isVerified = payload.outcome === 'VERIFIED';
  const safeName = escapeHtml(payload.customerName || 'Customer');
  const safeBusiness = escapeHtml(payload.businessName || 'Ayurveez');
  const safeOrder = escapeHtml(payload.orderNumber);
  const safeAmount = escapeHtml(payload.payableAmountRupees);
  const safeDate = escapeHtml(payload.verificationDate);
  const safeReason = escapeHtml(payload.reason || 'Bank credit not found in central bank records.');

  const subject = isVerified
    ? `Payment Verified — Order ${payload.orderNumber} (${payload.businessName})`
    : `Payment ${payload.outcome === 'FAILED' ? 'Failed' : 'Rejected'} — Order ${payload.orderNumber}`;

  const textBody = isVerified
    ? [
        `Hello ${payload.customerName},`,
        '',
        `Your payment of ₹${payload.payableAmountRupees} for Order ${payload.orderNumber} to ${payload.businessName} has been verified against our central bank records.`,
        '',
        `Verification Date: ${payload.verificationDate}`,
        `Business Division: ${payload.businessName}`,
        `Order ID: ${payload.orderNumber}`,
        `Amount: ₹${payload.payableAmountRupees}`,
        '',
        'Thank you for choosing Ayurveez Pay.',
        `Support WhatsApp: ${supportWaUrl}`
      ].join('\n')
    : [
        `Hello ${payload.customerName},`,
        '',
        `We could not verify your payment of ₹${payload.payableAmountRupees} for Order ${payload.orderNumber} (${payload.businessName}).`,
        '',
        `Order ID: ${payload.orderNumber}`,
        `Amount: ₹${payload.payableAmountRupees}`,
        `Status: ${payload.outcome}`,
        `Reason: ${payload.reason || 'Bank credit not found in central bank records.'}`,
        '',
        `If money was debited from your bank account, please contact Ayurveez Pay Support on WhatsApp: ${supportWaUrl}`,
        '',
        'Ayurveez Pay'
      ].join('\n');

  const accent = isVerified ? '#059669' : '#E11D48';
  const badgeLabel = isVerified ? 'Payment Verified' : payload.outcome === 'FAILED' ? 'Payment Failed' : 'Payment Rejected';

  const htmlBody = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;border-bottom:1px solid #E2E8F0;">
          <div style="font-size:13px;font-weight:700;letter-spacing:0.08em;color:#1E3A8A;text-transform:uppercase;">AYURVEEZ PAY</div>
          <div style="margin-top:6px;font-size:22px;font-weight:700;color:#0F172A;">${badgeLabel}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;font-size:15px;line-height:1.6;color:#334155;">
          <p style="margin:0 0 14px;">Hello <strong>${safeName}</strong>,</p>
          ${
            isVerified
              ? `<p style="margin:0 0 18px;">Your payment to <strong>${safeBusiness}</strong> has been confirmed against our central bank account records.</p>`
              : `<p style="margin:0 0 18px;">We could not verify your payment to <strong>${safeBusiness}</strong>. If money was debited from your bank account, please reach out on WhatsApp support with your Order ID.</p>`
          }
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:16px;margin-bottom:20px;">
            <tr>
              <td style="padding:4px 0;font-size:13px;color:#64748B;">Order ID</td>
              <td style="padding:4px 0;font-size:13px;font-weight:600;color:#0F172A;text-align:right;font-family:monospace;">${safeOrder}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:#64748B;">Business</td>
              <td style="padding:4px 0;font-size:13px;font-weight:600;color:#0F172A;text-align:right;">${safeBusiness}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:#64748B;">Amount</td>
              <td style="padding:4px 0;font-size:15px;font-weight:700;color:${accent};text-align:right;">&#8377;${safeAmount}</td>
            </tr>
            ${
              isVerified
                ? `<tr>
              <td style="padding:4px 0;font-size:13px;color:#64748B;">Verified Date</td>
              <td style="padding:4px 0;font-size:13px;font-weight:600;color:#0F172A;text-align:right;">${safeDate}</td>
            </tr>`
                : `<tr>
              <td style="padding:4px 0;font-size:13px;color:#64748B;vertical-align:top;">Reason</td>
              <td style="padding:4px 0;font-size:13px;font-weight:600;color:#BE123C;text-align:right;">${safeReason}</td>
            </tr>`
            }
          </table>
          ${
            !isVerified
              ? `<p style="margin:0 0 18px;"><a href="${escapeHtml(supportWaUrl)}" style="display:inline-block;background:#1E3A8A;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px;">Contact WhatsApp Support</a></p>`
              : ''
          }
          <p style="margin:0;font-size:13px;color:#64748B;">One Platform. Every Ayurveez Payment.<br/>Support: <a href="${escapeHtml(supportWaUrl)}" style="color:#1E3A8A;">+91 ${escapeHtml(waDigits.slice(-10))}</a></p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: gmailUser,
        pass: gmailPass
      }
    });

    const info = await transporter.sendMail({
      from: `"Ayurveez Pay" <${gmailUser}>`,
      to,
      subject,
      text: textBody,
      html: htmlBody
    });

    return { ok: true, messageId: info.messageId };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'SMTP send failed.';
    // Never include credentials in returned error strings
    const sanitized = rawMsg.replace(gmailPass, '[REDACTED]').slice(0, 300);
    return { ok: false, code: 'SEND_FAILED', error: sanitized };
  }
}
