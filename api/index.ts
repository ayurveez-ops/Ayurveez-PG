import type { Request, Response } from 'express';
import { createAyurveezApp, type AyurveezAppContext } from '../ayurveez/app.js';

let cached: AyurveezAppContext | null = null;

function getContext(): AyurveezAppContext {
  if (!cached) {
    cached = createAyurveezApp();
  }
  return cached;
}

/**
 * Vercel Node.js Serverless Function entry point.
 * Handles all /api/* requests and /ayurveez-pay.js (rewritten to /api/sdk.js).
 */
export default function handler(req: Request, res: Response) {
  const { app } = getContext();
  return app(req, res);
}
