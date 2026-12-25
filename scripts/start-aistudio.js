import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Load .env if present (never overrides already-set env vars)
try {
  const rootEnv = path.resolve(rootDir, '.env');
  if (fs.existsSync(rootEnv) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnv);
  }
} catch {}

// Configure single-origin AI Studio preview defaults (without overriding explicit env vars)
const PUBLIC_PORT = Number(process.env.PORT || 3000);
const safeInternalPort = (raw, fallback) => {
  const n = Number(raw);
  return (!Number.isFinite(n) || n <= 0 || n === PUBLIC_PORT) ? fallback : n;
};
const API_PORT = safeInternalPort(process.env.PAYMENT_API_PORT, 6100);
const CHECKOUT_PORT = safeInternalPort(process.env.CHECKOUT_PORTAL_PORT, 7000);
const ADMIN_PORT = safeInternalPort(process.env.MERCHANT_ADMIN_PORT, 6001);
const STORE_PORT = safeInternalPort(process.env.COIN_STORE_PORT, 5000);
const HELP_PORT = safeInternalPort(process.env.HELP_PORTAL_PORT, 6004);

const originAllowlist = [
  `http://localhost:${PUBLIC_PORT}`,
  `http://127.0.0.1:${PUBLIC_PORT}`,
  `http://localhost:${STORE_PORT}`,
  `http://127.0.0.1:${STORE_PORT}`
];
if (process.env.APP_URL) {
  try {
    originAllowlist.push(new URL(process.env.APP_URL).origin);
  } catch {}
}

// Merge preview origins into any existing allowlist (e.g. host placeholder https://shop.example.com)
const mergeOrigins = (existing) => {
  const set = new Set(
    String(existing || '')
      .split(/[\s,]+/)
      .map(s => s.trim())
      .filter(Boolean)
  );
  for (const origin of originAllowlist) set.add(origin);
  return Array.from(set).join(',');
};
process.env.YOUPI_ALLOWED_RETURN_ORIGINS = mergeOrigins(process.env.YOUPI_ALLOWED_RETURN_ORIGINS);
process.env.YOUPI_ALLOWED_ORIGINS = mergeOrigins(process.env.YOUPI_ALLOWED_ORIGINS);

// Always force internal service ports so none can collide with the public gateway port
process.env.PAYMENT_API_PORT = String(API_PORT);
process.env.CHECKOUT_PORTAL_PORT = String(CHECKOUT_PORT);
process.env.CHECKOUT_PORT = String(CHECKOUT_PORT);
process.env.MERCHANT_ADMIN_PORT = String(ADMIN_PORT);
process.env.COIN_STORE_PORT = String(STORE_PORT);
process.env.STORE_PORT = String(STORE_PORT);
process.env.HELP_PORTAL_PORT = String(HELP_PORT);

const defaults = {
  YOUPI_MODE: 'localhost',
  NODE_ENV: 'development',
  YOUPI_BIND_HOST: '127.0.0.1',
  YOUPI_ALLOW_PRIVATE_WEBHOOKS: 'true',
  YOUPI_ALLOW_DEV_TOOLS: 'true',
  YOUPI_ENFORCE_OBSERVER_HEALTH: 'false',
  AISTUDIO_SINGLE_ORIGIN: 'true',
  BASE_PAYMENT_API_URL: `http://127.0.0.1:${API_PORT}`,
  PAYMENT_API_URL: `http://127.0.0.1:${API_PORT}`,
  PAYMENT_API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`,
  CHECKOUT_PORTAL_URL: `http://127.0.0.1:${CHECKOUT_PORT}`,
  COIN_STORE_WEBHOOK_URL: `http://127.0.0.1:${STORE_PORT}/api/webhook`,
  COIN_STORE_PUBLIC_URL: process.env.APP_URL || `http://localhost:${PUBLIC_PORT}`,
  BASE_CHECKOUT_URL: process.env.APP_URL || `http://localhost:${PUBLIC_PORT}`,
  DEFAULT_APP_NAME: 'Ayurveez Pay',
  DEFAULT_MERCHANT_NAME: 'Ayurveez',
  DEFAULT_MERCHANT_SLUG: 'ayurveez',
  DEFAULT_SUPPORT_EMAIL: 'ayurveez@gmail.com',
  DEFAULT_PRIMARY_COLOR: '#1b5e3a',
  DEFAULT_PAYEE_VPA: 'ayurveez@upi'
};

for (const [key, value] of Object.entries(defaults)) {
  if (!process.env[key]) {
    process.env[key] = value;
  }
}

// Import services AFTER defaults are configured so constructors pick them up
const { runMigrations } = await import('../packages/db/src/migrate.js');
const { MerchantRepository, ReceivingAccountRepository } = await import('../packages/db/src/index.js');
const { getAdminToken } = await import('../packages/common/src/secrets.js');
const { startServer: startPaymentApi } = await import('../apps/payment-api/src/index.js');
const { startCheckoutServer } = await import('../apps/checkout-portal/src/index.js');
const { startAdminServer } = await import('../apps/merchant-admin/src/index.js');
const { startCoinWalletStore } = await import('../apps/coin-wallet-store/src/index.js');
const { startHelpServer } = await import('../apps/payment-help/src/index.js');

console.log('====================================================');
console.log('🌿 Starting Ayurveez Pay (Powered by YOUPI PG)');
console.log('====================================================');

const migrationResult = runMigrations();
// Ensure generated secrets exist (never log or expose token values)
getAdminToken();

// Apply Ayurveez defaults only when the database still holds the unmodified stock seed
let defaultMerchant = migrationResult.defaultMerchant;
if (defaultMerchant && defaultMerchant.businessName === 'YOUPI Demo Store') {
  const merchantRepo = new MerchantRepository(migrationResult.db);
  const existingBranding = defaultMerchant.branding || {};
  defaultMerchant = merchantRepo.update(defaultMerchant.id, {
    businessName: 'Ayurveez',
    slug: 'ayurveez',
    contactEmail: 'ayurveez@gmail.com',
    webhookUrl: `http://127.0.0.1:${STORE_PORT}/api/webhook`,
    branding: {
      ...existingBranding,
      appName: 'Ayurveez Pay',
      primaryColor: '#1b5e3a',
      trustBadgeText: 'Ayurveez Verified Business',
      footerGuarantee: '100% Payment Protection by Ayurveez Pay'
    }
  }) || defaultMerchant;

  const accountRepo = new ReceivingAccountRepository(migrationResult.db);
  const accounts = accountRepo.findByMerchantId(defaultMerchant.id);
  const stockAccount = accounts.find(a => a.id === '00000000-0000-0000-0000-000000000002' && a.upiId === 'merchant@upi');
  if (stockAccount) {
    accountRepo.updateAccount(stockAccount.id, {
      upiId: 'ayurveez@upi',
      payeeName: 'Ayurveez'
    });
  }
}

console.log(`[✓] Database ready. Default merchant: ${defaultMerchant.businessName}`);

const services = [];

async function bootServices() {
  const api = await startPaymentApi(API_PORT);
  services.push({ name: 'payment-api', port: API_PORT, instance: api });

  const checkout = await startCheckoutServer(CHECKOUT_PORT, {
    apiBaseUrl: `http://127.0.0.1:${API_PORT}`
  });
  services.push({ name: 'checkout-portal', port: CHECKOUT_PORT, instance: checkout });

  const admin = await startAdminServer(ADMIN_PORT, {
    apiBaseUrl: `http://127.0.0.1:${API_PORT}`
  });
  services.push({ name: 'merchant-admin', port: ADMIN_PORT, instance: admin });

  const store = await startCoinWalletStore(STORE_PORT, {
    gatewayApiUrl: `http://127.0.0.1:${API_PORT}`,
    publicBaseUrl: process.env.COIN_STORE_PUBLIC_URL
  });
  services.push({ name: 'coin-wallet-store', port: STORE_PORT, instance: store });

  const help = await startHelpServer(HELP_PORT, {
    apiBaseUrl: `http://127.0.0.1:${API_PORT}`
  });
  services.push({ name: 'payment-help', port: HELP_PORT, instance: help });
}

function resolveTarget(pathname) {
  // Payment Core REST API & SSE streams
  if (pathname.startsWith('/api/v1/')) {
    return { port: API_PORT, rewritePath: null };
  }

  // Checkout Portal, QR Stands, SDK icons & checkout-specific assets
  if (
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/icons/') ||
    pathname === '/stand' ||
    pathname.startsWith('/stand/') ||
    pathname === '/css/checkout.css' ||
    pathname === '/js/checkout.js'
  ) {
    return { port: CHECKOUT_PORT, rewritePath: null };
  }

  // Merchant Admin Dashboard & Admin API / APK / self-hosted fonts
  if (
    pathname === '/admin' ||
    pathname === '/admin/' ||
    pathname.startsWith('/fonts/') ||
    pathname.startsWith('/api/admin/') ||
    pathname === '/youpi-sms-gateway.apk'
  ) {
    const rewritePath = pathname === '/admin/' ? '/admin' : null;
    return { port: ADMIN_PORT, rewritePath };
  }

  // Customer Payment Help Portal
  if (pathname === '/help' || pathname === '/help/' || pathname === '/support') {
    return { port: HELP_PORT, rewritePath: '/' };
  }
  if (pathname.startsWith('/help/')) {
    return { port: HELP_PORT, rewritePath: pathname.slice('/help'.length) || '/' };
  }

  // Default: Ayurveez Storefront / Demo Showcase, Wallet, Outcome Pages, /youpi.js, /openapi.yaml, /api/*
  return { port: STORE_PORT, rewritePath: null };
}

function proxyRequest(req, res, port, forwardPath) {
  const headers = { ...req.headers };
  // Never allow browser callers to spoof internal-render trust headers
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'x-internal-render' || lower === 'x-internal-token') {
      delete headers[key];
    }
  }
  headers.host = `127.0.0.1:${port}`;
  headers['x-forwarded-host'] = req.headers.host || '';
  headers['x-forwarded-proto'] = req.headers['x-forwarded-proto'] || 'http';

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port,
      path: forwardPath,
      method: req.method,
      headers
    },
    (proxyRes) => {
      // Allow AI Studio preview iframe to render pages without weakening standalone production defaults
      const outHeaders = { ...proxyRes.headers };
      delete outHeaders['x-frame-options'];
      if (typeof outHeaders['content-security-policy'] === 'string') {
        outHeaders['content-security-policy'] = outHeaders['content-security-policy'].replace(
          /frame-ancestors\s+[^;]+/i,
          'frame-ancestors *'
        );
      }
      // Avoid buffering SSE streams or chunked responses
      res.writeHead(proxyRes.statusCode || 502, outHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Upstream gateway service unavailable', details: err.message }));
    } else {
      res.end();
    }
  });

  req.pipe(proxyReq);
}

await bootServices();

const gatewayServer = http.createServer((req, res) => {
  const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = parsed.pathname;

  if (pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'UP',
      service: 'ayurveez-pay-gateway',
      mode: 'single-origin',
      services: services.map(s => ({ name: s.name, port: s.port, status: 'UP' })),
      timestamp: new Date().toISOString()
    }));
    return;
  }

  const target = resolveTarget(pathname);
  const forwardPath = target.rewritePath
    ? `${target.rewritePath}${parsed.search}`
    : `${pathname}${parsed.search}`;

  proxyRequest(req, res, target.port, forwardPath);
});

gatewayServer.listen(PUBLIC_PORT, '0.0.0.0', () => {
  console.log('====================================================');
  console.log(`🟢 Ayurveez Pay Gateway listening on http://0.0.0.0:${PUBLIC_PORT}`);
  console.log('----------------------------------------------------');
  console.log('• Storefront & Live Demo:  /');
  console.log('• Merchant Admin Panel:    /admin');
  console.log('• Counter QR Stand:        /stand');
  console.log('• Coin Wallet:             /wallet');
  console.log('• Payment Help Portal:     /help');
  console.log('• Payment Core REST API:   /api/v1/*');
  console.log('• Universal Checkout SDK:  /youpi.js');
  console.log('• OpenAPI Specification:   /openapi.yaml');
  console.log('====================================================');
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[Ayurveez Pay] Shutting down services...');
  await new Promise(resolve => gatewayServer.close(() => resolve()));
  for (const svc of [...services].reverse()) {
    try {
      await svc.instance.close();
    } catch {}
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
