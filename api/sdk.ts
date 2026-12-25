import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildEmbedSdkScript } from '../ayurveez/embed-sdk.js';

/** Standalone Vercel endpoint for /ayurveez-pay.js embed SDK. */
export default function handler(_req: IncomingMessage, res: ServerResponse) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.end(buildEmbedSdkScript());
}
