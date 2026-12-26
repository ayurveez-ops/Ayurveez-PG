import type { IncomingMessage, ServerResponse } from 'node:http';
import { generateUpiQrSvg } from '../ayurveez/upi.js';

type NodeReq = IncomingMessage & {
  url?: string;
  method?: string;
};
type NodeRes = ServerResponse;

export default async function handler(req: NodeReq, res: NodeRes) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end('Method not allowed');
    return;
  }

  const parsedUrl = new URL(req.url || '/api/qr', 'http://localhost');
  const uri = String(parsedUrl.searchParams.get('uri') || '').trim();
  const sizeParam = Number(parsedUrl.searchParams.get('size') || 260);
  const size = Number.isFinite(sizeParam) ? Math.min(Math.max(Math.round(sizeParam), 160), 480) : 260;

  if (!uri.startsWith('upi://pay?') || uri.length > 600) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Provide a valid upi://pay URI.' }));
    return;
  }

  try {
    const svg = await generateUpiQrSvg(uri, size);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(svg);
  } catch {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Failed to generate QR image.' }));
  }
}
