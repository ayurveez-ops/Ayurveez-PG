import express from 'express';
import { AyurveezDb, type OrderRecord } from './db.js';
import {
  formatPaiseToRupees,
  generateToken,
  isSafeReturnUrl,
  isValidVpa,
  normalizeUtr,
  parseAmountToPaise,
  safeCompare,
  sanitizeText,
  validateWebhookUrl,
  verifyPasscodeHash
} from './security.js';
import { buildAppIntents, buildUpiUri, generateUpiQrSvg, parseBankCreditAlert } from './upi.js';
import { dispatchWebhook } from './webhooks.js';
import { buildEmbedSdkScript } from './embed-sdk.js';

export interface AyurveezAppContext {
  app: express.Express;
  db: AyurveezDb;
  broadcastOrderUpdate: (order: OrderRecord) => void;
}

/**
 * Create the standalone Ayurveez Pay Express app (shared by local/Docker server.ts and Vercel api/index.ts).
 */
export function createAyurveezApp(): AyurveezAppContext {
  const db = new AyurveezDb();
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Security headers friendly to embedded checkout iframes
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Real-time SSE subscriber registry keyed by order id
  const sseClients = new Map<string, Set<express.Response>>();

  function broadcastOrderUpdate(order: OrderRecord) {
    const clients = sseClients.get(order.id);
    if (!clients || clients.size === 0) return;
    const payload = JSON.stringify({
      id: order.id,
      orderRef: order.orderRef,
      status: order.status,
      method: order.method,
      utr: order.utr,
      verificationSource: order.verificationSource,
      verifiedAt: order.verifiedAt,
      utrSubmittedAt: order.utrSubmittedAt
    });
    for (const client of clients) {
      try {
        client.write(`event: status\ndata: ${payload}\n\n`);
      } catch {}
    }
  }

  function toPublicOrder(order: OrderRecord) {
    const settings = db.getSettings();
    const upiUri = buildUpiUri({
      vpa: settings.upiId,
      payeeName: settings.payeeName,
      amountPaise: order.amountPaise,
      orderRef: order.orderRef,
      note: order.title
    });
    return {
      id: order.id,
      orderRef: order.orderRef,
      title: order.title,
      amountPaise: order.amountPaise,
      amountRupees: formatPaiseToRupees(order.amountPaise),
      currency: order.currency,
      status: order.status,
      method: order.method,
      utr: order.utr,
      verificationSource: order.verificationSource,
      returnUrl: order.returnUrl,
      expiresAt: order.expiresAt,
      utrSubmittedAt: order.utrSubmittedAt,
      verifiedAt: order.verifiedAt,
      createdAt: order.createdAt,
      merchant: {
        businessName: settings.businessName,
        payeeName: settings.payeeName,
        upiId: settings.upiId,
        supportEmail: settings.supportEmail,
        allowUpi: settings.allowUpi,
        allowCod: settings.allowCod
      },
      upiUri,
      intents: buildAppIntents(upiUri)
    };
  }

  function extractBearer(req: express.Request): string {
    const header = String(req.headers.authorization || '');
    const match = /^Bearer\s+(.+)$/i.exec(header);
    return match ? match[1].trim() : '';
  }

  function isAdminAuthenticated(req: express.Request): boolean {
    const token = extractBearer(req);
    if (!token) return false;
    return db.verifyAdminSession(token);
  }

  function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
    if (!isAdminAuthenticated(req)) {
      res.status(401).json({ error: 'Unlock Merchant Console with your admin passcode first.', code: 'ADMIN_AUTH_REQUIRED' });
      return;
    }
    next();
  }

  function requireMerchantKey(req: express.Request, res: express.Response, next: express.NextFunction) {
    const key = String(req.headers['x-ayurveez-key'] || '').trim();
    const settings = db.getSettings();
    if (!key || !safeCompare(key, settings.apiKey)) {
      res.status(401).json({ error: 'Invalid or missing X-Ayurveez-Key header.' });
      return;
    }
    next();
  }

  function requireObserverToken(req: express.Request, res: express.Response, next: express.NextFunction) {
    const token = extractBearer(req) || String(req.headers['x-observer-token'] || '').trim();
    const settings = db.getSettings();
    if (!token || !safeCompare(token, settings.observerToken)) {
      res.status(401).json({ error: 'Invalid or missing observer bearer token.' });
      return;
    }
    next();
  }

  // ---------- Health & Embed SDK ----------
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'UP',
      service: 'ayurveez-pay',
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/ayurveez-pay.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(buildEmbedSdkScript());
  });

  app.get('/api/sdk.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(buildEmbedSdkScript());
  });

  // ---------- Admin Auth (first-run passcode setup + env override) ----------
  app.get('/api/auth/status', (req, res) => {
    const settings = db.getSettings();
    const usingEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim());
    const configured = usingEnvPasscode || Boolean(settings.adminPasscodeHash);
    res.json({
      configured,
      usingEnvPasscode,
      authenticated: isAdminAuthenticated(req)
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPass) {
      res.status(403).json({ error: 'ADMIN_PASSCODE is already configured via environment variable.' });
      return;
    }
    const passcode = String(req.body?.passcode || '');
    if (passcode.length < 6 || passcode.length > 128) {
      res.status(400).json({ error: 'Choose an admin passcode between 6 and 128 characters.' });
      return;
    }
    const claimed = db.claimAdminPasscode(passcode);
    if (!claimed) {
      res.status(409).json({ error: 'Admin passcode is already set. Please sign in.', code: 'ALREADY_CONFIGURED' });
      return;
    }
    const token = db.createAdminSession();
    res.status(201).json({ token, configured: true, authenticated: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const passcode = String(req.body?.passcode || '');
    if (!passcode) {
      res.status(400).json({ error: 'Enter your admin passcode.' });
      return;
    }
    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    const settings = db.getSettings();

    let valid = false;
    if (envPass) {
      valid = safeCompare(passcode, envPass);
    } else if (settings.adminPasscodeHash) {
      valid = verifyPasscodeHash(passcode, settings.adminPasscodeHash);
    } else {
      res.status(400).json({ error: 'No admin passcode configured yet. Complete first-run setup first.', code: 'SETUP_REQUIRED' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Incorrect admin passcode.' });
      return;
    }

    const token = db.createAdminSession();
    res.json({ token, configured: true, authenticated: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearer(req);
    if (token) db.revokeAdminSession(token);
    res.json({ ok: true });
  });

  // ---------- Public Storefront & Live Checkout ----------
  app.get('/api/public/summary', (_req, res) => {
    const settings = db.getSettings();
    const stats = db.getSummaryStats();
    const links = db.listLinks();
    const recentOrders = db.listOrders({ limit: 8 }).map(o => ({
      id: o.id,
      orderRef: o.orderRef,
      title: o.title,
      amountPaise: o.amountPaise,
      status: o.status,
      method: o.method,
      utr: o.utr ? `${o.utr.slice(0, 4)}••••${o.utr.slice(-2)}` : null,
      createdAt: o.createdAt
    }));

    res.json({
      merchant: {
        businessName: settings.businessName,
        payeeName: settings.payeeName,
        upiId: settings.upiId,
        supportEmail: settings.supportEmail,
        allowUpi: settings.allowUpi,
        allowCod: settings.allowCod,
        expiryMinutes: settings.expiryMinutes,
        webhookConfigured: Boolean(settings.webhookUrl)
      },
      stats,
      links,
      recentOrders
    });
  });

  app.post('/api/public/orders', (req, res) => {
    const linkId = req.body?.linkId ? String(req.body.linkId) : null;
    let title = sanitizeText(req.body?.title || 'Ayurveez Order', 80);
    let amountPaise: number | null = null;
    let resolvedLinkId: string | null = null;

    if (linkId) {
      const link = db.getLinkByIdOrSlug(linkId);
      if (!link) {
        res.status(404).json({ error: 'Payment link not found or inactive.' });
        return;
      }
      title = link.title;
      amountPaise = link.amountPaise;
      resolvedLinkId = link.id;
    } else {
      amountPaise = parseAmountToPaise(req.body?.amount);
      if (amountPaise === null) {
        res.status(400).json({ error: 'Enter a valid amount between ₹1.00 and ₹5,00,000.00.' });
        return;
      }
    }

    const order = db.createOrder({
      linkId: resolvedLinkId,
      title,
      amountPaise,
      customerName: sanitizeText(req.body?.customerName || '', 80),
      customerEmail: sanitizeText(req.body?.customerEmail || '', 120),
      customerPhone: sanitizeText(req.body?.customerPhone || '', 20),
      returnUrl: isSafeReturnUrl(req.body?.returnUrl)
    });

    res.status(201).json(toPublicOrder(order));
  });

  app.get('/api/public/orders/:id', (req, res) => {
    db.expireStaleOrders();
    const order = db.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Payment order not found.' });
      return;
    }
    res.json(toPublicOrder(order));
  });

  app.get('/api/public/orders/:id/qr.svg', async (req, res) => {
    const order = db.getOrderById(req.params.id);
    if (!order) {
      res.status(404).send('Order not found');
      return;
    }
    const settings = db.getSettings();
    const upiUri = buildUpiUri({
      vpa: settings.upiId,
      payeeName: settings.payeeName,
      amountPaise: order.amountPaise,
      orderRef: order.orderRef,
      note: order.title
    });
    const svg = await generateUpiQrSvg(upiUri, 260);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(svg);
  });

  app.get('/api/public/orders/:id/events', (req, res) => {
    const order = db.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let set = sseClients.get(order.id);
    if (!set) {
      set = new Set();
      sseClients.set(order.id, set);
    }
    set.add(res);

    res.write(`event: status\ndata: ${JSON.stringify({
      id: order.id,
      orderRef: order.orderRef,
      status: order.status,
      method: order.method,
      utr: order.utr,
      verificationSource: order.verificationSource
    })}\n\n`);

    const keepAlive = setInterval(() => {
      try { res.write(': ping\n\n'); } catch {}
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      set?.delete(res);
      if (set && set.size === 0) sseClients.delete(order.id);
    });
  });

  app.post('/api/public/orders/:id/utr', async (req, res) => {
    const utr = normalizeUtr(req.body?.utr);
    if (!utr) {
      res.status(400).json({ error: 'Enter a valid 12-digit UPI UTR / Bank Reference number.' });
      return;
    }
    try {
      const result = db.submitUtr(req.params.id, utr);
      broadcastOrderUpdate(result.order);
      dispatchWebhook(db, result.autoMatched ? 'payment.paid' : 'payment.reviewing', result.order).catch(() => {});
      res.json({
        order: toPublicOrder(result.order),
        autoMatched: result.autoMatched,
        message: result.autoMatched
          ? 'Payment verified against matching bank alert.'
          : 'UTR submitted. Your payment is now awaiting verification.'
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to submit UTR.' });
    }
  });

  app.post('/api/public/orders/:id/cod', (req, res) => {
    const settings = db.getSettings();
    if (!settings.allowCod) {
      res.status(403).json({ error: 'Cash on Delivery is currently disabled.' });
      return;
    }
    try {
      const order = db.selectCod(req.params.id);
      broadcastOrderUpdate(order);
      dispatchWebhook(db, 'payment.cod_placed', order).catch(() => {});
      res.json({ order: toPublicOrder(order) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to select Cash on Delivery.' });
    }
  });

  // ---------- Server-to-Server Merchant Integration API ----------
  app.post('/api/merchant/orders', requireMerchantKey, (req, res) => {
    const amountPaise = parseAmountToPaise(req.body?.amount);
    if (amountPaise === null) {
      res.status(400).json({ error: 'Provide a valid amount in INR (₹1.00 – ₹5,00,000.00).' });
      return;
    }
    const order = db.createOrder({
      orderRef: req.body?.orderId ? sanitizeText(req.body.orderId, 60) : undefined,
      title: sanitizeText(req.body?.title || 'Ayurveez Order', 80),
      amountPaise,
      customerName: sanitizeText(req.body?.customer?.name || '', 80),
      customerEmail: sanitizeText(req.body?.customer?.email || '', 120),
      customerPhone: sanitizeText(req.body?.customer?.phone || '', 20),
      returnUrl: isSafeReturnUrl(req.body?.returnUrl),
      metadata: typeof req.body?.metadata === 'object' && req.body.metadata ? req.body.metadata : {}
    });
    res.status(201).json({
      id: order.id,
      orderRef: order.orderRef,
      amountPaise: order.amountPaise,
      amountRupees: formatPaiseToRupees(order.amountPaise),
      status: order.status,
      checkoutPath: `/pay/${order.id}`,
      expiresAt: order.expiresAt
    });
  });

  app.get('/api/merchant/orders/:id', requireMerchantKey, (req, res) => {
    const order = db.getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json(order);
  });

  // ---------- Real Android SMS / Gmail Observer Ingestion ----------
  app.post('/api/observers/ingest', requireObserverToken, (req, res) => {
    const rawText = sanitizeText(req.body?.message || req.body?.text || '', 1200);
    const sourceRaw = String(req.body?.source || 'sms').toLowerCase();
    const source: 'sms' | 'email' = sourceRaw === 'email' ? 'email' : 'sms';

    if (!rawText) {
      res.status(400).json({ error: 'Provide the bank alert text in `message`.' });
      return;
    }

    const parsed = parseBankCreditAlert(rawText);
    if (!parsed.detected || parsed.amountPaise === null) {
      res.status(422).json({ error: 'No incoming UPI credit alert detected in message.', parsed });
      return;
    }

    const { observation, matchedOrder } = db.recordAndMatchObservation({
      source,
      amountPaise: parsed.amountPaise,
      utr: parsed.utr,
      bankHint: parsed.bankHint,
      senderHint: parsed.senderHint,
      rawText
    });

    if (matchedOrder) {
      broadcastOrderUpdate(matchedOrder);
      dispatchWebhook(db, 'payment.paid', matchedOrder).catch(() => {});
    }

    res.status(201).json({
      recorded: true,
      parsed,
      observation,
      matchedOrderId: matchedOrder?.id || null,
      matchedOrderRef: matchedOrder?.orderRef || null
    });
  });

  // ---------- Protected Merchant Admin Routes ----------
  app.get('/api/admin/orders', requireAdmin, (req, res) => {
    const status = String(req.query.status || 'all');
    const search = String(req.query.search || '');
    res.json({
      orders: db.listOrders({ status, search, limit: 200 }),
      stats: db.getSummaryStats()
    });
  });

  app.get('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const order = db.getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const settings = db.getSettings();
    const upiUri = buildUpiUri({
      vpa: settings.upiId,
      payeeName: settings.payeeName,
      amountPaise: order.amountPaise,
      orderRef: order.orderRef,
      note: order.title
    });
    res.json({
      order,
      upiUri,
      observations: db.listObservationsForOrder(order.id),
      webhooks: db.listWebhooksForOrder(order.id),
      audit: db.listAuditForOrder(order.id)
    });
  });

  app.post('/api/admin/orders/:id/verify', requireAdmin, async (req, res) => {
    try {
      const note = sanitizeText(req.body?.note || '', 240);
      const order = db.verifyOrder(String(req.params.id), 'merchant_admin', 'manual_admin', note);
      broadcastOrderUpdate(order);
      const delivery = await dispatchWebhook(db, 'payment.paid', order);
      res.json({ order, webhookDelivery: delivery });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to verify order.' });
    }
  });

  app.post('/api/admin/orders/:id/reject', requireAdmin, async (req, res) => {
    try {
      const reason = sanitizeText(req.body?.reason || '', 240);
      const order = db.rejectOrder(String(req.params.id), 'merchant_admin', reason);
      broadcastOrderUpdate(order);
      const delivery = await dispatchWebhook(db, 'payment.rejected', order);
      res.json({ order, webhookDelivery: delivery });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to reject order.' });
    }
  });

  app.post('/api/admin/links', requireAdmin, (req, res) => {
    const title = sanitizeText(req.body?.title || '', 80);
    const description = sanitizeText(req.body?.description || '', 240);
    const amountPaise = parseAmountToPaise(req.body?.amount);
    if (!title) {
      res.status(400).json({ error: 'Enter a product or payment title.' });
      return;
    }
    if (amountPaise === null) {
      res.status(400).json({ error: 'Enter a valid amount between ₹1.00 and ₹5,00,000.00.' });
      return;
    }
    const link = db.createLink({ title, description, amountPaise });
    res.status(201).json({ link });
  });

  app.delete('/api/admin/links/:id', requireAdmin, (req, res) => {
    const ok = db.deactivateLink(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Payment link not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.get('/api/admin/settings', requireAdmin, (_req, res) => {
    const settings = db.getSettings();
    res.json({
      businessName: settings.businessName,
      payeeName: settings.payeeName,
      upiId: settings.upiId,
      supportEmail: settings.supportEmail,
      supportPhone: settings.supportPhone,
      expiryMinutes: settings.expiryMinutes,
      allowUpi: settings.allowUpi,
      allowCod: settings.allowCod,
      webhookUrl: settings.webhookUrl,
      webhookSecret: settings.webhookSecret,
      apiKey: settings.apiKey,
      observerToken: settings.observerToken,
      updatedAt: settings.updatedAt
    });
  });

  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const businessName = sanitizeText(req.body?.businessName, 80);
    const payeeName = sanitizeText(req.body?.payeeName, 60);
    const upiId = String(req.body?.upiId || '').trim();
    const supportEmail = sanitizeText(req.body?.supportEmail, 120);
    const supportPhone = sanitizeText(req.body?.supportPhone || '', 20);
    const expiryMinutes = Math.min(Math.max(Number(req.body?.expiryMinutes || 15), 5), 1440);
    const webhookUrl = String(req.body?.webhookUrl || '').trim();

    if (!businessName || !payeeName) {
      res.status(400).json({ error: 'Business name and payee name are required.' });
      return;
    }
    if (!isValidVpa(upiId)) {
      res.status(400).json({ error: 'Enter a valid UPI ID (for example: ayurveez@okicici or ayurveez@ybl).' });
      return;
    }
    if (webhookUrl) {
      const check = validateWebhookUrl(webhookUrl);
      if (!check.valid) {
        res.status(400).json({ error: check.error || 'Invalid webhook URL.' });
        return;
      }
    }

    const updated = db.updateSettings({
      businessName,
      payeeName,
      upiId,
      supportEmail,
      supportPhone,
      expiryMinutes,
      allowUpi: Boolean(req.body?.allowUpi ?? true),
      allowCod: Boolean(req.body?.allowCod ?? true),
      webhookUrl
    });
    res.json({
      businessName: updated.businessName,
      payeeName: updated.payeeName,
      upiId: updated.upiId,
      supportEmail: updated.supportEmail,
      supportPhone: updated.supportPhone,
      expiryMinutes: updated.expiryMinutes,
      allowUpi: updated.allowUpi,
      allowCod: updated.allowCod,
      webhookUrl: updated.webhookUrl,
      webhookSecret: updated.webhookSecret,
      apiKey: updated.apiKey,
      observerToken: updated.observerToken,
      updatedAt: updated.updatedAt
    });
  });

  app.post('/api/admin/keys/rotate', requireAdmin, (req, res) => {
    const kind = String(req.body?.kind || '');
    if (kind === 'webhook') {
      const s = db.rotateSecret('webhook_secret', generateToken('whsec_', 24));
      res.json({ value: s.webhookSecret, kind });
      return;
    }
    if (kind === 'api') {
      const s = db.rotateSecret('api_key', generateToken('ayz_live_', 20));
      res.json({ value: s.apiKey, kind });
      return;
    }
    if (kind === 'observer') {
      const s = db.rotateSecret('observer_token', generateToken('obs_', 20));
      res.json({ value: s.observerToken, kind });
      return;
    }
    res.status(400).json({ error: 'Unknown credential kind.' });
  });

  app.get('/api/admin/webhooks', requireAdmin, (_req, res) => {
    res.json({ deliveries: db.listWebhooks(60) });
  });

  app.post('/api/admin/webhooks/test', requireAdmin, async (_req, res) => {
    const settings = db.getSettings();
    if (!settings.webhookUrl) {
      res.status(400).json({ error: 'Save a webhook URL in Settings before sending a test event.' });
      return;
    }
    const delivery = await dispatchWebhook(db, 'webhook.test', null);
    res.json({ delivery });
  });

  app.post('/api/admin/webhooks/:id/retry', requireAdmin, async (req, res) => {
    const existing = db.getWebhookById(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Delivery record not found.' });
      return;
    }
    const order = existing.orderId ? db.getOrderById(existing.orderId) : null;
    const delivery = await dispatchWebhook(
      db,
      existing.eventType as Parameters<typeof dispatchWebhook>[1],
      order
    );
    res.json({ delivery });
  });

  app.get('/api/admin/observations', requireAdmin, (_req, res) => {
    res.json({ observations: db.listObservations(60) });
  });

  app.post('/api/admin/observations/simulate', requireAdmin, async (req, res) => {
    const rawText = sanitizeText(req.body?.message || '', 1200);
    if (!rawText) {
      res.status(400).json({ error: 'Paste a sample bank credit SMS or alert text.' });
      return;
    }
    const parsed = parseBankCreditAlert(rawText);
    if (!parsed.detected || parsed.amountPaise === null) {
      res.status(422).json({ error: 'Could not detect an incoming credit amount and UTR in that text.', parsed });
      return;
    }
    const { observation, matchedOrder } = db.recordAndMatchObservation({
      source: 'sandbox',
      amountPaise: parsed.amountPaise,
      utr: parsed.utr,
      bankHint: parsed.bankHint,
      senderHint: parsed.senderHint,
      rawText
    });
    if (matchedOrder) {
      broadcastOrderUpdate(matchedOrder);
      dispatchWebhook(db, 'payment.paid', matchedOrder).catch(() => {});
    }
    res.status(201).json({ parsed, observation, matchedOrder });
  });

  app.post('/api/admin/reconcile-csv', requireAdmin, (req, res) => {
    const csvText = String(req.body?.csv || '');
    const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) {
      res.status(400).json({ error: 'Paste or upload at least one bank statement line.' });
      return;
    }
    const matched: Array<{ orderRef: string; utr: string; amountRupees: string }> = [];
    let parsedRows = 0;

    for (const line of lines.slice(0, 500)) {
      const parsed = parseBankCreditAlert(line);
      let amountPaise = parsed.amountPaise;
      let utr = parsed.utr;

      if (!utr || amountPaise === null) {
        const cols = line.split(',').map(c => c.replace(/^"|"$/g, '').trim());
        for (const col of cols) {
          if (!utr && /^[0-9]{12}$/.test(col)) utr = col;
          if (amountPaise === null && /^\d+(\.\d{1,2})?$/.test(col.replace(/,/g, ''))) {
            amountPaise = parseAmountToPaise(col.replace(/,/g, ''));
          }
        }
      }

      if (utr && amountPaise !== null) {
        parsedRows++;
        const { matchedOrder } = db.recordAndMatchObservation({
          source: 'csv',
          amountPaise,
          utr,
          bankHint: parsed.bankHint || 'CSV Statement',
          senderHint: parsed.senderHint,
          rawText: line
        });
        if (matchedOrder) {
          broadcastOrderUpdate(matchedOrder);
          dispatchWebhook(db, 'payment.paid', matchedOrder).catch(() => {});
          matched.push({
            orderRef: matchedOrder.orderRef,
            utr,
            amountRupees: formatPaiseToRupees(matchedOrder.amountPaise)
          });
        }
      }
    }

    res.json({ scannedLines: lines.length, parsedRows, matchedCount: matched.length, matched });
  });

  return { app, db, broadcastOrderUpdate };
}
