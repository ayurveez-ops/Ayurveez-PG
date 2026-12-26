import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { generateToken, hashPasscode } from './security.js';

export type OrderStatus = 'pending' | 'reviewing' | 'paid' | 'cod' | 'rejected' | 'expired';
export type PaymentMethod = 'UPI' | 'COD';

export interface MerchantSettings {
  businessName: string;
  payeeName: string;
  upiId: string;
  supportEmail: string;
  supportPhone: string;
  expiryMinutes: number;
  allowUpi: boolean;
  allowCod: boolean;
  webhookUrl: string;
  webhookSecret: string;
  apiKey: string;
  observerToken: string;
  adminPasscodeHash: string | null;
  updatedAt: string;
}

export interface MerchantProfileRecord {
  id: string;
  slug: string;
  businessName: string;
  payeeName: string;
  upiId: string;
  supportEmail: string;
  supportPhone: string;
  isDefault: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantSnapshot {
  id: string;
  businessName: string;
  payeeName: string;
  upiId: string;
  supportEmail: string;
  supportPhone: string;
}

export interface PaymentLinkRecord {
  id: string;
  slug: string;
  merchantId: string | null;
  title: string;
  description: string;
  amountPaise: number;
  allowCod: boolean;
  active: boolean;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  orderRef: string;
  linkId: string | null;
  merchantId: string | null;
  merchantSnapshot: MerchantSnapshot | null;
  title: string;
  amountPaise: number;
  currency: string;
  status: OrderStatus;
  method: PaymentMethod;
  allowCod: boolean;
  utr: string | null;
  verificationSource: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl: string | null;
  notes: string;
  metadata: Record<string, unknown>;
  expiresAt: string;
  utrSubmittedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BankObservationRecord {
  id: string;
  source: 'sms' | 'email' | 'csv' | 'sandbox';
  amountPaise: number;
  utr: string | null;
  bankHint: string | null;
  senderHint: string | null;
  rawText: string;
  matchedOrderId: string | null;
  createdAt: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  orderId: string | null;
  eventType: string;
  targetUrl: string;
  payloadJson: string;
  signature: string;
  status: 'delivered' | 'failed';
  httpStatus: number | null;
  responseSnippet: string;
  createdAt: string;
}

export interface AuditEventRecord {
  id: string;
  orderId: string | null;
  actor: string;
  action: string;
  detail: string;
  createdAt: string;
}

export class AyurveezDb {
  private readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const defaultPath = isServerless
      ? path.join(os.tmpdir(), 'ayurveez-pay.sqlite')
      : path.resolve(process.cwd(), 'data', 'ayurveez-pay.sqlite');
    const resolved = dbPath || process.env.SQLITE_DB_PATH || defaultPath;
    if (resolved !== ':memory:') {
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
    }
    this.db = new DatabaseSync(resolved);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    try {
      this.db.exec('PRAGMA journal_mode = WAL;');
    } catch {}
    this.migrate();
    this.seedDefaults();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS merchant_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        business_name TEXT NOT NULL,
        payee_name TEXT NOT NULL,
        upi_id TEXT NOT NULL,
        support_email TEXT NOT NULL,
        support_phone TEXT NOT NULL DEFAULT '',
        expiry_minutes INTEGER NOT NULL DEFAULT 15,
        allow_upi INTEGER NOT NULL DEFAULT 1,
        allow_cod INTEGER NOT NULL DEFAULT 1,
        webhook_url TEXT NOT NULL DEFAULT '',
        webhook_secret TEXT NOT NULL,
        api_key TEXT NOT NULL,
        observer_token TEXT NOT NULL,
        admin_passcode_hash TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_links (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        amount_paise INTEGER NOT NULL CHECK (amount_paise >= 100),
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_orders (
        id TEXT PRIMARY KEY,
        order_ref TEXT UNIQUE NOT NULL,
        link_id TEXT REFERENCES payment_links(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        amount_paise INTEGER NOT NULL CHECK (amount_paise >= 100),
        currency TEXT NOT NULL DEFAULT 'INR',
        status TEXT NOT NULL CHECK (status IN ('pending','reviewing','paid','cod','rejected','expired')),
        method TEXT NOT NULL DEFAULT 'UPI' CHECK (method IN ('UPI','COD')),
        utr TEXT,
        verification_source TEXT,
        customer_name TEXT NOT NULL DEFAULT '',
        customer_email TEXT NOT NULL DEFAULT '',
        customer_phone TEXT NOT NULL DEFAULT '',
        return_url TEXT,
        notes TEXT NOT NULL DEFAULT '',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        expires_at TEXT NOT NULL,
        utr_submitted_at TEXT,
        verified_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_unique_utr
        ON payment_orders(upper(utr))
        WHERE utr IS NOT NULL AND status IN ('reviewing', 'paid');

      CREATE INDEX IF NOT EXISTS idx_orders_status ON payment_orders(status, created_at DESC);

      CREATE TABLE IF NOT EXISTS bank_observations (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL CHECK (source IN ('sms','email','csv','sandbox')),
        amount_paise INTEGER NOT NULL,
        utr TEXT,
        bank_hint TEXT,
        sender_hint TEXT,
        raw_text TEXT NOT NULL,
        matched_order_id TEXT REFERENCES payment_orders(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_observations_utr ON bank_observations(upper(utr));

      CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id TEXT PRIMARY KEY,
        order_id TEXT REFERENCES payment_orders(id) ON DELETE SET NULL,
        event_type TEXT NOT NULL,
        target_url TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        signature TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('delivered','failed')),
        http_status INTEGER,
        response_snippet TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS merchants (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        business_name TEXT NOT NULL,
        payee_name TEXT NOT NULL,
        upi_id TEXT NOT NULL,
        support_email TEXT NOT NULL DEFAULT 'ayurveez@gmail.com',
        support_phone TEXT NOT NULL DEFAULT '8271890090',
        is_default INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        order_id TEXT REFERENCES payment_orders(id) ON DELETE SET NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
    `);

    // Safe additive column migrations for existing databases
    const safeAlters = [
      'ALTER TABLE payment_links ADD COLUMN merchant_id TEXT',
      'ALTER TABLE payment_links ADD COLUMN allow_cod INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE payment_orders ADD COLUMN merchant_id TEXT',
      'ALTER TABLE payment_orders ADD COLUMN allow_cod INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE payment_orders ADD COLUMN merchant_snapshot_json TEXT'
    ];
    for (const sql of safeAlters) {
      try { this.db.exec(sql); } catch {}
    }
  }

  private seedDefaults(): void {
    const existing = this.db.prepare('SELECT id FROM merchant_settings WHERE id = 1').get();
    if (!existing) {
      const now = new Date().toISOString();
      this.db.prepare(`
        INSERT INTO merchant_settings (
          id, business_name, payee_name, upi_id, support_email, support_phone,
          expiry_minutes, allow_upi, allow_cod, webhook_url,
          webhook_secret, api_key, observer_token, admin_passcode_hash, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, 1, 1, '', ?, ?, ?, NULL, ?)
      `).run(
        process.env.AYURVEEZ_BUSINESS_NAME || 'Ayurveez-Connect',
        process.env.AYURVEEZ_PAYEE_NAME || 'Ayurveez-Connect',
        process.env.AYURVEEZ_UPI_ID || 'thersk@axl',
        process.env.AYURVEEZ_SUPPORT_EMAIL || 'ayurveez@gmail.com',
        process.env.AYURVEEZ_SUPPORT_PHONE || '',
        15,
        process.env.WEBHOOK_SECRET || generateToken('whsec_', 24),
        process.env.MERCHANT_API_KEY || generateToken('ayz_live_', 20),
        process.env.OBSERVER_SECRET || generateToken('obs_', 20),
        now
      );
    }

    const linkCountRow = this.db.prepare('SELECT COUNT(*) AS count FROM payment_links').get() as { count: number };
    if (Number(linkCountRow.count) === 0) {
      const now = new Date().toISOString();
      const starters = [
        {
          id: crypto.randomUUID(),
          slug: 'sample-1-rupee-test',
          title: 'Live Test Payment',
          description: 'Quick ₹1 checkout link to test QR scan, UPI app intent, and UTR submission.',
          amountPaise: 100
        },
        {
          id: crypto.randomUUID(),
          slug: 'ashwagandha-vitality-pack',
          title: 'Ashwagandha Vitality Pack',
          description: '60-day herbal wellness formulation shipped directly from Ayurveez.',
          amountPaise: 79900
        },
        {
          id: crypto.randomUUID(),
          slug: 'ayurveez-consultation',
          title: 'Ayurvedic Wellness Consultation',
          description: '1-on-1 online practitioner session with personalized herbal regimen.',
          amountPaise: 49900
        }
      ];
      const stmt = this.db.prepare(`
        INSERT INTO payment_links (id, slug, title, description, amount_paise, allow_cod, active, created_at)
        VALUES (?, ?, ?, ?, ?, 0, 1, ?)
      `);
      for (const item of starters) {
        stmt.run(item.id, item.slug, item.title, item.description, item.amountPaise, now);
      }
    }

    const merchantCountRow = this.db.prepare('SELECT COUNT(*) AS count FROM merchants WHERE active = 1').get() as { count: number };
    if (Number(merchantCountRow.count) === 0) {
      const now = new Date().toISOString();
      const defaultUpi = process.env.AYURVEEZ_UPI_ID || 'thersk@axl';
      const defaultEmail = process.env.AYURVEEZ_SUPPORT_EMAIL || 'ayurveez@gmail.com';
      const defaultPhone = process.env.AYURVEEZ_SUPPORT_PHONE || '8271890090';
      const starterMerchants = [
        { slug: 'ayurveez-bams', name: 'Ayurveez BAMS', isDefault: 1 },
        { slug: 'ayurveez-healthcare', name: 'Ayurveez Healthcare', isDefault: 0 },
        { slug: 'ayurveez-connect', name: 'Ayurveez Connect', isDefault: 0 }
      ];
      const stmt = this.db.prepare(`
        INSERT OR IGNORE INTO merchants (
          id, slug, business_name, payee_name, upi_id, support_email, support_phone,
          is_default, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `);
      for (const m of starterMerchants) {
        stmt.run(
          crypto.randomUUID(),
          m.slug,
          m.name,
          m.name,
          defaultUpi,
          defaultEmail,
          defaultPhone,
          m.isDefault,
          now,
          now
        );
      }
    }
  }

  getSettings(): MerchantSettings {
    const row = this.db.prepare('SELECT * FROM merchant_settings WHERE id = 1').get() as Record<string, unknown>;
    return {
      businessName: String(row.business_name),
      payeeName: String(row.payee_name),
      upiId: String(row.upi_id),
      supportEmail: String(row.support_email),
      supportPhone: String(row.support_phone || ''),
      expiryMinutes: Number(row.expiry_minutes || 15),
      allowUpi: Boolean(row.allow_upi),
      allowCod: Boolean(row.allow_cod),
      webhookUrl: String(row.webhook_url || ''),
      webhookSecret: process.env.WEBHOOK_SECRET || String(row.webhook_secret),
      apiKey: process.env.MERCHANT_API_KEY || String(row.api_key),
      observerToken: process.env.OBSERVER_SECRET || String(row.observer_token),
      adminPasscodeHash: row.admin_passcode_hash ? String(row.admin_passcode_hash) : null,
      updatedAt: String(row.updated_at)
    };
  }

  updateSettings(patch: Partial<Pick<MerchantSettings, 'businessName' | 'payeeName' | 'upiId' | 'supportEmail' | 'supportPhone' | 'expiryMinutes' | 'allowUpi' | 'allowCod' | 'webhookUrl'>>): MerchantSettings {
    const current = this.getSettings();
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE merchant_settings SET
        business_name = ?,
        payee_name = ?,
        upi_id = ?,
        support_email = ?,
        support_phone = ?,
        expiry_minutes = ?,
        allow_upi = ?,
        allow_cod = ?,
        webhook_url = ?,
        updated_at = ?
      WHERE id = 1
    `).run(
      patch.businessName ?? current.businessName,
      patch.payeeName ?? current.payeeName,
      patch.upiId ?? current.upiId,
      patch.supportEmail ?? current.supportEmail,
      patch.supportPhone ?? current.supportPhone,
      patch.expiryMinutes ?? current.expiryMinutes,
      (patch.allowUpi ?? current.allowUpi) ? 1 : 0,
      (patch.allowCod ?? current.allowCod) ? 1 : 0,
      patch.webhookUrl ?? current.webhookUrl,
      now
    );
    return this.getSettings();
  }

  claimAdminPasscode(passcode: string): boolean {
    const now = new Date().toISOString();
    const hash = hashPasscode(passcode);
    const result = this.db.prepare(`
      UPDATE merchant_settings
      SET admin_passcode_hash = ?, updated_at = ?
      WHERE id = 1 AND admin_passcode_hash IS NULL
    `).run(hash, now);
    return Number(result.changes) > 0;
  }

  rotateSecret(field: 'webhook_secret' | 'api_key' | 'observer_token', newValue: string): MerchantSettings {
    const now = new Date().toISOString();
    if (field === 'webhook_secret') {
      this.db.prepare('UPDATE merchant_settings SET webhook_secret = ?, updated_at = ? WHERE id = 1').run(newValue, now);
    } else if (field === 'api_key') {
      this.db.prepare('UPDATE merchant_settings SET api_key = ?, updated_at = ? WHERE id = 1').run(newValue, now);
    } else {
      this.db.prepare('UPDATE merchant_settings SET observer_token = ?, updated_at = ? WHERE id = 1').run(newValue, now);
    }
    return this.getSettings();
  }

  createAdminSession(ttlMs = 8 * 60 * 60 * 1000): string {
    const rawToken = generateToken('ayzsess_', 24);
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = Date.now();
    this.db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(now);
    this.db.prepare('INSERT INTO admin_sessions (token_hash, expires_at, created_at) VALUES (?, ?, ?)')
      .run(tokenHash, now + ttlMs, new Date(now).toISOString());
    return rawToken;
  }

  verifyAdminSession(rawToken: string): boolean {
    if (!rawToken) return false;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const row = this.db.prepare('SELECT expires_at FROM admin_sessions WHERE token_hash = ?').get(tokenHash) as { expires_at: number } | undefined;
    if (!row) return false;
    if (Number(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
      return false;
    }
    return true;
  }

  revokeAdminSession(rawToken: string): void {
    if (!rawToken) return;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
  }

  private mapMerchant(row: Record<string, unknown>): MerchantProfileRecord {
    return {
      id: String(row.id),
      slug: String(row.slug),
      businessName: String(row.business_name),
      payeeName: String(row.payee_name),
      upiId: String(row.upi_id),
      supportEmail: String(row.support_email || 'ayurveez@gmail.com'),
      supportPhone: String(row.support_phone || '8271890090'),
      isDefault: Boolean(row.is_default),
      active: Boolean(row.active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  listMerchants(): MerchantProfileRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM merchants WHERE active = 1 ORDER BY is_default DESC, created_at ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(r => this.mapMerchant(r));
  }

  getMerchantByIdOrSlug(idOrSlug: string): MerchantProfileRecord | null {
    const row = this.db
      .prepare('SELECT * FROM merchants WHERE (id = ? OR slug = ?) AND active = 1')
      .get(idOrSlug, idOrSlug) as Record<string, unknown> | undefined;
    return row ? this.mapMerchant(row) : null;
  }

  getDefaultMerchant(): MerchantProfileRecord {
    const row = this.db
      .prepare('SELECT * FROM merchants WHERE active = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    if (row) return this.mapMerchant(row);
    const s = this.getSettings();
    return {
      id: 'default',
      slug: 'default',
      businessName: s.businessName,
      payeeName: s.payeeName,
      upiId: s.upiId,
      supportEmail: s.supportEmail,
      supportPhone: s.supportPhone || '8271890090',
      isDefault: true,
      active: true,
      createdAt: s.updatedAt,
      updatedAt: s.updatedAt
    };
  }

  createMerchant(input: {
    businessName: string;
    payeeName?: string;
    upiId?: string;
    supportEmail?: string;
    supportPhone?: string;
    isDefault?: boolean;
  }): MerchantProfileRecord {
    const id = crypto.randomUUID();
    const baseSlug =
      input.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'merchant';
    const slug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
    const now = new Date().toISOString();
    if (input.isDefault) {
      this.db.prepare('UPDATE merchants SET is_default = 0').run();
    }
    this.db.prepare(`
      INSERT INTO merchants (
        id, slug, business_name, payee_name, upi_id, support_email, support_phone,
        is_default, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      slug,
      input.businessName,
      input.payeeName || input.businessName,
      input.upiId || 'thersk@axl',
      input.supportEmail || 'ayurveez@gmail.com',
      input.supportPhone || '8271890090',
      input.isDefault ? 1 : 0,
      now,
      now
    );
    return this.getMerchantByIdOrSlug(id)!;
  }

  updateMerchant(
    id: string,
    patch: Partial<Pick<MerchantProfileRecord, 'businessName' | 'payeeName' | 'upiId' | 'supportEmail' | 'supportPhone' | 'isDefault'>>
  ): MerchantProfileRecord | null {
    const current = this.getMerchantByIdOrSlug(id);
    if (!current) return null;
    const now = new Date().toISOString();
    if (patch.isDefault) {
      this.db.prepare('UPDATE merchants SET is_default = 0').run();
    }
    this.db.prepare(`
      UPDATE merchants SET
        business_name = ?,
        payee_name = ?,
        upi_id = ?,
        support_email = ?,
        support_phone = ?,
        is_default = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      patch.businessName ?? current.businessName,
      patch.payeeName ?? current.payeeName,
      patch.upiId ?? current.upiId,
      patch.supportEmail ?? current.supportEmail,
      patch.supportPhone ?? current.supportPhone,
      patch.isDefault !== undefined ? (patch.isDefault ? 1 : 0) : (current.isDefault ? 1 : 0),
      now,
      current.id
    );
    return this.getMerchantByIdOrSlug(current.id);
  }

  deleteMerchant(id: string): boolean {
    const list = this.listMerchants();
    if (list.length <= 1) return false;
    const target = this.getMerchantByIdOrSlug(id);
    if (!target) return false;
    const res = this.db.prepare('UPDATE merchants SET active = 0, is_default = 0 WHERE id = ?').run(target.id);
    if (target.isDefault) {
      const next = this.listMerchants()[0];
      if (next) {
        this.db.prepare('UPDATE merchants SET is_default = 1 WHERE id = ?').run(next.id);
      }
    }
    return Number(res.changes) > 0;
  }

  private mapLink(row: Record<string, unknown>): PaymentLinkRecord {
    return {
      id: String(row.id),
      slug: String(row.slug),
      merchantId: row.merchant_id ? String(row.merchant_id) : null,
      title: String(row.title),
      description: String(row.description || ''),
      amountPaise: Number(row.amount_paise),
      allowCod: Boolean(row.allow_cod),
      active: Boolean(row.active),
      createdAt: String(row.created_at)
    };
  }

  listLinks(): PaymentLinkRecord[] {
    const rows = this.db.prepare('SELECT * FROM payment_links WHERE active = 1 ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    return rows.map(r => this.mapLink(r));
  }

  getLinkByIdOrSlug(idOrSlug: string): PaymentLinkRecord | null {
    const row = this.db.prepare('SELECT * FROM payment_links WHERE (id = ? OR slug = ?) AND active = 1').get(idOrSlug, idOrSlug) as Record<string, unknown> | undefined;
    return row ? this.mapLink(row) : null;
  }

  createLink(input: { merchantId?: string | null; title: string; description?: string; amountPaise: number; allowCod?: boolean }): PaymentLinkRecord {
    const id = crypto.randomUUID();
    const baseSlug = input.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'payment';
    const slug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO payment_links (id, slug, merchant_id, title, description, amount_paise, allow_cod, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(id, slug, input.merchantId || null, input.title, input.description || '', input.amountPaise, input.allowCod ? 1 : 0, now);
    return this.getLinkByIdOrSlug(id)!;
  }

  deactivateLink(id: string): boolean {
    const res = this.db.prepare('UPDATE payment_links SET active = 0 WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  private mapOrder(row: Record<string, unknown>): OrderRecord {
    let metadata: Record<string, unknown> = {};
    try {
      metadata = JSON.parse(String(row.metadata_json || '{}'));
    } catch {}
    let merchantSnapshot: MerchantSnapshot | null = null;
    if (row.merchant_snapshot_json) {
      try {
        merchantSnapshot = JSON.parse(String(row.merchant_snapshot_json)) as MerchantSnapshot;
      } catch {}
    }
    return {
      id: String(row.id),
      orderRef: String(row.order_ref),
      linkId: row.link_id ? String(row.link_id) : null,
      merchantId: row.merchant_id ? String(row.merchant_id) : null,
      merchantSnapshot,
      title: String(row.title),
      amountPaise: Number(row.amount_paise),
      currency: String(row.currency),
      status: String(row.status) as OrderStatus,
      method: String(row.method) as PaymentMethod,
      allowCod: Boolean(row.allow_cod),
      utr: row.utr ? String(row.utr) : null,
      verificationSource: row.verification_source ? String(row.verification_source) : null,
      customerName: String(row.customer_name || ''),
      customerEmail: String(row.customer_email || ''),
      customerPhone: String(row.customer_phone || ''),
      returnUrl: row.return_url ? String(row.return_url) : null,
      notes: String(row.notes || ''),
      metadata,
      expiresAt: String(row.expires_at),
      utrSubmittedAt: row.utr_submitted_at ? String(row.utr_submitted_at) : null,
      verifiedAt: row.verified_at ? String(row.verified_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  expireStaleOrders(): OrderRecord[] {
    const now = new Date().toISOString();
    const stale = this.db.prepare(`
      SELECT * FROM payment_orders
      WHERE status = 'pending' AND expires_at <= ?
    `).all(now) as Array<Record<string, unknown>>;
    const updated: OrderRecord[] = [];
    for (const row of stale) {
      const res = this.db.prepare(`
        UPDATE payment_orders SET status = 'expired', updated_at = ?
        WHERE id = ? AND status = 'pending'
      `).run(now, String(row.id));
      if (Number(res.changes) > 0) {
        this.addAuditEvent(String(row.id), 'system', 'order.expired', 'Payment window elapsed without UTR submission.');
        const latest = this.getOrderById(String(row.id));
        if (latest) updated.push(latest);
      }
    }
    return updated;
  }

  createOrder(input: {
    orderRef?: string;
    linkId?: string | null;
    merchantId?: string | null;
    title: string;
    amountPaise: number;
    allowCod?: boolean;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    returnUrl?: string | null;
    metadata?: Record<string, unknown>;
    expiryMinutes?: number;
  }): OrderRecord {
    const settings = this.getSettings();
    const merchant =
      (input.merchantId ? this.getMerchantByIdOrSlug(input.merchantId) : null) || this.getDefaultMerchant();
    const snapshot: MerchantSnapshot = {
      id: merchant.id,
      businessName: merchant.businessName,
      payeeName: merchant.payeeName,
      upiId: merchant.upiId,
      supportEmail: merchant.supportEmail,
      supportPhone: merchant.supportPhone
    };
    const id = crypto.randomUUID();
    const orderRef =
      input.orderRef?.trim() ||
      `AYZ-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const now = Date.now();
    const expiryMins = Math.min(Math.max(input.expiryMinutes || settings.expiryMinutes || 15, 5), 1440);
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + expiryMins * 60_000).toISOString();

    this.db.prepare(`
      INSERT INTO payment_orders (
        id, order_ref, link_id, merchant_id, merchant_snapshot_json, title, amount_paise, currency,
        status, method, allow_cod, customer_name, customer_email, customer_phone,
        return_url, metadata_json, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', 'pending', 'UPI', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      orderRef,
      input.linkId || null,
      merchant.id,
      JSON.stringify(snapshot),
      input.title,
      input.amountPaise,
      input.allowCod ? 1 : 0,
      input.customerName || '',
      input.customerEmail || '',
      input.customerPhone || '',
      input.returnUrl || null,
      JSON.stringify(input.metadata || {}),
      expiresAt,
      createdAt,
      createdAt
    );
    this.addAuditEvent(id, 'checkout', 'order.created', `Order ${orderRef} created for ${merchant.businessName} (₹${(input.amountPaise / 100).toFixed(2)}).`);
    return this.getOrderById(id)!;
  }

  rehydrateOrderFromSnapshot(input: {
    id: string;
    orderRef: string;
    title: string;
    amountPaise: number;
    allowCod: boolean;
    expiresAt: string;
    createdAt: string;
    returnUrl: string | null;
    merchant: MerchantSnapshot;
  }): OrderRecord {
    const existing = this.getOrderById(input.id);
    if (existing) return existing;
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT OR IGNORE INTO payment_orders (
        id, order_ref, link_id, merchant_id, merchant_snapshot_json, title, amount_paise, currency,
        status, method, allow_cod, customer_name, customer_email, customer_phone,
        return_url, metadata_json, expires_at, created_at, updated_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'INR', 'pending', 'UPI', ?, '', '', '', ?, '{}', ?, ?, ?)
    `).run(
      input.id,
      input.orderRef,
      input.merchant.id || null,
      JSON.stringify(input.merchant),
      input.title,
      input.amountPaise,
      input.allowCod ? 1 : 0,
      input.returnUrl,
      input.expiresAt,
      input.createdAt || now,
      now
    );
    return this.getOrderById(input.id)!;
  }

  getOrderById(id: string): OrderRecord | null {
    const row = this.db.prepare('SELECT * FROM payment_orders WHERE id = ? OR order_ref = ?').get(id, id) as Record<string, unknown> | undefined;
    return row ? this.mapOrder(row) : null;
  }

  listOrders(filters?: { status?: string; search?: string; limit?: number }): OrderRecord[] {
    this.expireStaleOrders();
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.status && filters.status !== 'all') {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters?.search && filters.search.trim()) {
      const like = `%${filters.search.trim()}%`;
      clauses.push('(order_ref LIKE ? OR title LIKE ? OR COALESCE(utr, \'\') LIKE ? OR customer_name LIKE ? OR customer_email LIKE ?)');
      params.push(like, like, like, like, like);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(Math.max(Number(filters?.limit || 100), 1), 250);
    params.push(limit);

    const rows = this.db.prepare(`
      SELECT * FROM payment_orders ${where}
      ORDER BY created_at DESC
      LIMIT ?
    `).all(...params) as Array<Record<string, unknown>>;
    return rows.map(r => this.mapOrder(r));
  }

  getSummaryStats() {
    this.expireStaleOrders();
    const row = this.db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_paise ELSE 0 END), 0) AS collected_paise,
        SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
        SUM(CASE WHEN status = 'reviewing' THEN 1 ELSE 0 END) AS reviewing_count,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
        SUM(CASE WHEN status = 'cod' THEN 1 ELSE 0 END) AS cod_count,
        COUNT(*) AS total_orders
      FROM payment_orders
    `).get() as Record<string, unknown>;

    return {
      collectedPaise: Number(row.collected_paise || 0),
      paidCount: Number(row.paid_count || 0),
      reviewingCount: Number(row.reviewing_count || 0),
      pendingCount: Number(row.pending_count || 0),
      codCount: Number(row.cod_count || 0),
      totalOrders: Number(row.total_orders || 0)
    };
  }

  submitUtr(orderId: string, utr: string): { order: OrderRecord; autoMatched: boolean; source?: string } {
    this.expireStaleOrders();
    const order = this.getOrderById(orderId);
    if (!order) throw new Error('Order not found.');
    if (order.status === 'paid') throw new Error('This order is already marked paid.');
    if (order.status === 'rejected') throw new Error('This order has been rejected.');

    const now = new Date().toISOString();
    const duplicate = this.db.prepare(`
      SELECT id, order_ref FROM payment_orders
      WHERE upper(utr) = upper(?) AND id != ? AND status IN ('reviewing', 'paid')
    `).get(utr, order.id) as { id: string; order_ref: string } | undefined;
    if (duplicate) {
      throw new Error(`This UTR is already linked to order ${duplicate.order_ref}.`);
    }

    // Check if an unmatched bank observation already exists with the exact same UTR and integer paise amount
    const matchedObs = this.db.prepare(`
      SELECT * FROM bank_observations
      WHERE upper(utr) = upper(?) AND amount_paise = ? AND matched_order_id IS NULL
      ORDER BY created_at DESC LIMIT 1
    `).get(utr, order.amountPaise) as Record<string, unknown> | undefined;

    if (matchedObs) {
      const obsSource = String(matchedObs.source);
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.prepare(`
          UPDATE payment_orders
          SET status = 'paid', method = 'UPI', utr = ?, verification_source = ?,
              utr_submitted_at = ?, verified_at = ?, updated_at = ?
          WHERE id = ?
        `).run(utr, `auto:${obsSource}`, now, now, now, order.id);

        this.db.prepare('UPDATE bank_observations SET matched_order_id = ? WHERE id = ?')
          .run(order.id, String(matchedObs.id));

        this.db.exec('COMMIT');
      } catch (err) {
        try { this.db.exec('ROLLBACK'); } catch {}
        throw err;
      }
      this.addAuditEvent(order.id, `observer:${obsSource}`, 'order.auto_verified', `Matched UTR ${utr} with exact amount ₹${(order.amountPaise / 100).toFixed(2)}.`);
      return { order: this.getOrderById(order.id)!, autoMatched: true, source: obsSource };
    }

    this.db.prepare(`
      UPDATE payment_orders
      SET status = 'reviewing', method = 'UPI', utr = ?, utr_submitted_at = ?, updated_at = ?
      WHERE id = ?
    `).run(utr, now, now, order.id);

    this.addAuditEvent(order.id, 'customer', 'utr.submitted', `Customer submitted UTR ${utr} for verification.`);
    return { order: this.getOrderById(order.id)!, autoMatched: false };
  }

  selectCod(orderId: string): OrderRecord {
    const order = this.getOrderById(orderId);
    if (!order) throw new Error('Order not found.');
    if (order.status === 'paid' || order.status === 'rejected') {
      throw new Error(`Order cannot switch to Cash on Delivery from status ${order.status}.`);
    }
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE payment_orders
      SET status = 'cod', method = 'COD', updated_at = ?
      WHERE id = ?
    `).run(now, order.id);
    this.addAuditEvent(order.id, 'customer', 'order.cod_selected', 'Customer confirmed Cash on Delivery.');
    return this.getOrderById(order.id)!;
  }

  verifyOrder(orderId: string, actor: string, source = 'manual_admin', note = ''): OrderRecord {
    const order = this.getOrderById(orderId);
    if (!order) throw new Error('Order not found.');
    if (order.status === 'paid') return order;
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE payment_orders
      SET status = 'paid', verification_source = ?, verified_at = ?,
          notes = CASE WHEN ? != '' THEN ? ELSE notes END, updated_at = ?
      WHERE id = ?
    `).run(source, now, note, note, now, order.id);
    this.addAuditEvent(order.id, actor, 'order.verified', note || `Payment verified via ${source}.`);
    return this.getOrderById(order.id)!;
  }

  rejectOrder(orderId: string, actor: string, reason = ''): OrderRecord {
    const order = this.getOrderById(orderId);
    if (!order) throw new Error('Order not found.');
    if (order.status === 'paid') throw new Error('Verified paid orders cannot be rejected.');
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE payment_orders
      SET status = 'rejected', notes = ?, updated_at = ?
      WHERE id = ?
    `).run(reason || 'Rejected during verification review.', now, order.id);
    this.addAuditEvent(order.id, actor, 'order.rejected', reason || 'Payment rejected by merchant.');
    return this.getOrderById(order.id)!;
  }

  recordAndMatchObservation(input: {
    source: 'sms' | 'email' | 'csv' | 'sandbox';
    amountPaise: number;
    utr: string | null;
    bankHint?: string | null;
    senderHint?: string | null;
    rawText: string;
  }): { observation: BankObservationRecord; matchedOrder: OrderRecord | null } {
    this.expireStaleOrders();
    const obsId = crypto.randomUUID();
    const now = new Date().toISOString();

    let matchedOrder: OrderRecord | null = null;

    if (input.utr) {
      // Exact UTR + exact paise match across reviewing/pending orders
      const candidate = this.db.prepare(`
        SELECT * FROM payment_orders
        WHERE upper(utr) = upper(?) AND amount_paise = ? AND status IN ('reviewing', 'pending')
        ORDER BY created_at DESC LIMIT 1
      `).get(input.utr, input.amountPaise) as Record<string, unknown> | undefined;

      if (candidate) {
        matchedOrder = this.mapOrder(candidate);
      } else {
        // Fallback: single unambiguous pending order with exact paise amount if no UTR was submitted yet
        const sameAmount = this.db.prepare(`
          SELECT * FROM payment_orders
          WHERE amount_paise = ? AND status = 'pending' AND utr IS NULL
          ORDER BY created_at DESC
        `).all(input.amountPaise) as Array<Record<string, unknown>>;
        if (sameAmount.length === 1) {
          // Ensure this UTR hasn't been used by another order
          const dup = this.db.prepare(`
            SELECT id FROM payment_orders WHERE upper(utr) = upper(?) AND status IN ('reviewing', 'paid')
          `).get(input.utr);
          if (!dup) {
            matchedOrder = this.mapOrder(sameAmount[0]);
          }
        }
      }
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`
        INSERT INTO bank_observations (id, source, amount_paise, utr, bank_hint, sender_hint, raw_text, matched_order_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        obsId,
        input.source,
        input.amountPaise,
        input.utr || null,
        input.bankHint || null,
        input.senderHint || null,
        input.rawText.slice(0, 1200),
        matchedOrder?.id || null,
        now
      );

      if (matchedOrder) {
        this.db.prepare(`
          UPDATE payment_orders
          SET status = 'paid', method = 'UPI', utr = COALESCE(utr, ?),
              verification_source = ?, verified_at = ?, updated_at = ?
          WHERE id = ?
        `).run(input.utr, `observer:${input.source}`, now, now, matchedOrder.id);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }

    if (matchedOrder) {
      this.addAuditEvent(
        matchedOrder.id,
        `observer:${input.source}`,
        'order.auto_verified',
        `Matched bank alert (${input.bankHint || input.source}) for ₹${(input.amountPaise / 100).toFixed(2)} · UTR ${input.utr || 'N/A'}.`
      );
      matchedOrder = this.getOrderById(matchedOrder.id);
    }

    const observation = this.getObservationById(obsId)!;
    return { observation, matchedOrder };
  }

  private mapObservation(row: Record<string, unknown>): BankObservationRecord {
    return {
      id: String(row.id),
      source: String(row.source) as BankObservationRecord['source'],
      amountPaise: Number(row.amount_paise),
      utr: row.utr ? String(row.utr) : null,
      bankHint: row.bank_hint ? String(row.bank_hint) : null,
      senderHint: row.sender_hint ? String(row.sender_hint) : null,
      rawText: String(row.raw_text),
      matchedOrderId: row.matched_order_id ? String(row.matched_order_id) : null,
      createdAt: String(row.created_at)
    };
  }

  getObservationById(id: string): BankObservationRecord | null {
    const row = this.db.prepare('SELECT * FROM bank_observations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapObservation(row) : null;
  }

  listObservations(limit = 50): BankObservationRecord[] {
    const rows = this.db.prepare('SELECT * FROM bank_observations ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
    return rows.map(r => this.mapObservation(r));
  }

  listObservationsForOrder(orderId: string): BankObservationRecord[] {
    const rows = this.db.prepare('SELECT * FROM bank_observations WHERE matched_order_id = ? ORDER BY created_at DESC').all(orderId) as Array<Record<string, unknown>>;
    return rows.map(r => this.mapObservation(r));
  }

  recordWebhookDelivery(input: Omit<WebhookDeliveryRecord, 'createdAt'>): WebhookDeliveryRecord {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT OR REPLACE INTO webhook_deliveries (
        id, order_id, event_type, target_url, payload_json, signature,
        status, http_status, response_snippet, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id,
      input.orderId,
      input.eventType,
      input.targetUrl,
      input.payloadJson,
      input.signature,
      input.status,
      input.httpStatus,
      input.responseSnippet,
      now
    );
    return this.getWebhookById(input.id)!;
  }

  private mapWebhook(row: Record<string, unknown>): WebhookDeliveryRecord {
    return {
      id: String(row.id),
      orderId: row.order_id ? String(row.order_id) : null,
      eventType: String(row.event_type),
      targetUrl: String(row.target_url),
      payloadJson: String(row.payload_json),
      signature: String(row.signature),
      status: String(row.status) as 'delivered' | 'failed',
      httpStatus: row.http_status === null ? null : Number(row.http_status),
      responseSnippet: String(row.response_snippet || ''),
      createdAt: String(row.created_at)
    };
  }

  getWebhookById(id: string): WebhookDeliveryRecord | null {
    const row = this.db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapWebhook(row) : null;
  }

  listWebhooks(limit = 50): WebhookDeliveryRecord[] {
    const rows = this.db.prepare('SELECT * FROM webhook_deliveries ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
    return rows.map(r => this.mapWebhook(r));
  }

  listWebhooksForOrder(orderId: string): WebhookDeliveryRecord[] {
    const rows = this.db.prepare('SELECT * FROM webhook_deliveries WHERE order_id = ? ORDER BY created_at DESC').all(orderId) as Array<Record<string, unknown>>;
    return rows.map(r => this.mapWebhook(r));
  }

  addAuditEvent(orderId: string | null, actor: string, action: string, detail: string): void {
    this.db.prepare(`
      INSERT INTO audit_events (id, order_id, actor, action, detail, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), orderId, actor, action, detail, new Date().toISOString());
  }

  listAuditForOrder(orderId: string): AuditEventRecord[] {
    const rows = this.db.prepare('SELECT * FROM audit_events WHERE order_id = ? ORDER BY created_at DESC').all(orderId) as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: String(r.id),
      orderId: r.order_id ? String(r.order_id) : null,
      actor: String(r.actor),
      action: String(r.action),
      detail: String(r.detail || ''),
      createdAt: String(r.created_at)
    }));
  }
}
