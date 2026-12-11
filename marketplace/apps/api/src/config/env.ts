/**
 * Central, typed access to environment configuration.
 * Fails fast at boot when a required production secret is missing.
 */
function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

/**
 * Provider API base URL. Development and tests may point it at the local sandbox emulator
 * (tests/mocks/sandbox-server.mjs); production always uses the official host (see assertProductionConfig).
 */
function base(name: string, official: string): string {
  return str(name, official).replace(/\/$/, '');
}

/** Overrides that must never be active in production. */
export const PROVIDER_BASES: Array<[string, string]> = [
  ['RAZORPAY_API_BASE', 'https://api.razorpay.com/v1'],
  ['SHIPROCKET_API_BASE', 'https://apiv2.shiprocket.in/v1/external'],
  ['ITHINK_API_BASE', 'https://my.ithinklogistics.com/api_v3'],
  ['GOOGLE_TOKENINFO_URL', 'https://oauth2.googleapis.com/tokeninfo'],
];

function int(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

export const env = {
  get nodeEnv() { return str('NODE_ENV', 'development'); },
  get isProd() { return str('NODE_ENV') === 'production'; },
  /** Which site this is: 'production' (the live shop), 'staging' or 'development'. Staging runs with NODE_ENV=production
   *  (same security checks as live) but APP_ENV=staging, which forbids live payment keys and real courier bookings. */
  get appEnv(): 'production' | 'staging' | 'development' {
    const v = str('APP_ENV', this.isProd ? 'production' : 'development');
    return v === 'production' || v === 'staging' ? v : 'development';
  },
  get isLiveSite() { return this.appEnv === 'production'; },
  get port() { return int('PORT', 4000); },
  /** Network interface the API listens on. Default 127.0.0.1: only the web proxy on the same machine can reach it,
   *  so visitors cannot bypass the proxy (and its client-address forwarding). Set HOST=0.0.0.0 only behind a firewall. */
  get host() { return str('HOST', '127.0.0.1'); },
  get webUrl() { return str('WEB_URL', 'http://localhost:3000').replace(/\/$/, ''); },
  get apiUrl() { return str('API_URL', 'http://localhost:4000').replace(/\/$/, ''); },
  get corsOrigins() { return [this.webUrl, ...str('CORS_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean)]; },
  get jwtSecret() { return str('JWT_SECRET', this.isProd ? '' : 'dev-only-insecure-secret-change-me'); },
  get encryptionKey() { return str('APP_ENCRYPTION_KEY', this.isProd ? '' : '0'.repeat(64)); },
  get redisUrl() { return str('REDIS_URL'); },
  get opensearchUrl() { return str('OPENSEARCH_URL'); },
  get opensearchPrefix() { return str('OPENSEARCH_INDEX_PREFIX', 'mm'); },
  get storageDir() { return str('STORAGE_DIR', './storage'); },
  /** Private uploads (KYC documents, payment screenshots, import files and database backups). Kept OUTSIDE storageDir so no /media URL can reach them. */
  get storagePrivateDir() { return str('STORAGE_PRIVATE_DIR', `${this.storageDir.replace(/[\\/]+$/, '')}-private`); },
  /** e.g. https://mrsmuraari.com/uploads while legacy images are still served by the PHP site. */
  get legacyUploadsUrl() { return (str('LEGACY_UPLOADS_URL') || str('LEGACY_UPLOADS_BASE_URL')).replace(/\/$/, ''); },
  get storagePublicUrl() { return str('STORAGE_PUBLIC_URL', 'http://localhost:4000/media').replace(/\/$/, ''); },
  razorpay: {
    get keyId() { return str('RAZORPAY_KEY_ID'); },
    get keySecret() { return str('RAZORPAY_KEY_SECRET'); },
    get webhookSecret() { return str('RAZORPAY_WEBHOOK_SECRET'); },
    get apiBase() { return base('RAZORPAY_API_BASE', PROVIDER_BASES[0][1]); },
  },
  smtp: {
    get host() { return str('SMTP_HOST'); },
    get port() { return int('SMTP_PORT', 587); },
    get user() { return str('SMTP_USER'); },
    get pass() { return str('SMTP_PASS'); },
    get from() { return str('MAIL_FROM', 'MrsMuraari <no-reply@localhost>'); },
    get adminNotify() { return str('ADMIN_NOTIFY_EMAIL'); },
    /** Port 587 (e.g. Gmail) must upgrade to TLS with STARTTLS before the password is sent; 465 uses TLS from the start.
     *  Only a local mail catcher (127.0.0.1/localhost) may skip it. */
    get requireTls() { return this.port !== 465 && !/^(127\.0\.0\.1|localhost)$/i.test(this.host); },
  },
  get googleClientId() { return str('GOOGLE_CLIENT_ID'); },
  get googleTokenInfoUrl() { return base('GOOGLE_TOKENINFO_URL', PROVIDER_BASES[3][1]); },
  shiprocket: {
    get email() { return str('SHIPROCKET_EMAIL'); },
    get password() { return str('SHIPROCKET_PASSWORD'); },
    get pickupLocation() { return str('SHIPROCKET_PICKUP_LOCATION', 'Primary'); },
    get pickupPincode() { return str('SHIPROCKET_PICKUP_PINCODE'); },
    get apiBase() { return base('SHIPROCKET_API_BASE', PROVIDER_BASES[1][1]); },
  },
  ithink: {
    get accessToken() { return str('ITHINK_ACCESS_TOKEN'); },
    get secretKey() { return str('ITHINK_SECRET_KEY'); },
    get pickupAddressId() { return str('ITHINK_PICKUP_ADDRESS_ID'); },
    /** Warehouse returns go back to; defaults to the pickup warehouse (as on the old site). */
    get returnAddressId() { return str('ITHINK_RETURN_ADDRESS_ID', str('ITHINK_PICKUP_ADDRESS_ID')); },
    get apiBase() { return base('ITHINK_API_BASE', PROVIDER_BASES[2][1]); },
  },
  get shippingWebhookToken() { return str('SHIPPING_WEBHOOK_TOKEN'); },
  /** Creating a shipment with a real courier account books (and may bill) a real pickup. Allowed on the live site,
   *  against the local sandbox emulator, or where SHIPPING_LIVE_BOOKINGS=true is set deliberately. */
  shippingBookingAllowed(provider: 'shiprocket' | 'ithink'): boolean {
    if (this.isLiveSite || str('SHIPPING_LIVE_BOOKINGS') === 'true') return true;
    const official = provider === 'shiprocket' ? PROVIDER_BASES[1][1] : PROVIDER_BASES[2][1];
    return (provider === 'shiprocket' ? this.shiprocket.apiBase : this.ithink.apiBase) !== official;
  },
  shescale: {
    get baseUrl() { return str('SHESCALE_API_BASE_URL').replace(/\/$/, ''); },
    get apiKey() { return str('SHESCALE_API_KEY'); },
    get webhookSecret() { return str('SHESCALE_WEBHOOK_SECRET'); },
  },
  openai: {
    get apiKey() { return str('OPENAI_API_KEY'); },
    get baseUrl() { return str('OPENAI_BASE_URL', 'https://api.openai.com/v1').replace(/\/$/, ''); },
    get chatModel() { return str('OPENAI_CHAT_MODEL', 'gpt-4o-mini'); },
    get visionModel() { return str('OPENAI_VISION_MODEL', 'gpt-4o-mini'); },
    get transcribeModel() { return str('OPENAI_TRANSCRIBE_MODEL', 'gpt-4o-mini-transcribe'); },
    get ttsModel() { return str('OPENAI_TTS_MODEL', 'gpt-4o-mini-tts'); },
    get monthlyBudgetInr() { return int('AI_MONTHLY_BUDGET_INR', 5000); },
  },
  get biApiToken() { return str('BI_API_TOKEN'); },
};

/** Checks that apply on every server, including development and staging. */
export function assertSafeConfig(): void {
  const keyId = env.razorpay.keyId;
  if (!env.isLiveSite && /^rzp_live_/i.test(keyId)) {
    throw new Error(`Refusing to start: RAZORPAY_KEY_ID is a LIVE key but APP_ENV is '${env.appEnv}'. Use Razorpay TEST keys (rzp_test_...) outside the live site.`);
  }
  if (env.isLiveSite && /^rzp_test_/i.test(keyId)) console.warn('[config] The live site is using Razorpay TEST keys: customers cannot really pay.');
}

export function assertProductionConfig(): void {
  assertSafeConfig();
  if (!env.isProd) return;
  const missing: string[] = [];
  if (env.jwtSecret.length < 32) missing.push('JWT_SECRET (min 32 chars)');
  if (!/^[0-9a-f]{64}$/i.test(env.encryptionKey)) missing.push('APP_ENCRYPTION_KEY (64 hex chars)');
  if (!process.env.DATABASE_URL) missing.push('DATABASE_URL');
  // Links in emails, sitemaps and image URLs are built from these; a localhost value breaks them silently.
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i;
  if (!process.env.WEB_URL || local.test(env.webUrl)) missing.push('WEB_URL (public site address)');
  if (!process.env.STORAGE_PUBLIC_URL || local.test(env.storagePublicUrl)) missing.push('STORAGE_PUBLIC_URL (public media address)');
  // Sandbox/emulator overrides are for development only: production must talk to the real providers.
  for (const [name, official] of PROVIDER_BASES) {
    if (process.env[name] && process.env[name]!.replace(/\/$/, '') !== official) missing.push(`${name} (remove the development override)`);
  }
  if (missing.length) {
    throw new Error(`Refusing to start in production. Missing/invalid: ${missing.join(', ')}`);
  }
  // Optional integrations: the app runs without them, but say so loudly instead of failing quietly later.
  const off = [
    !env.smtp.host && 'SMTP (emails are only logged, never sent)',
    !(env.razorpay.keyId && env.razorpay.keySecret) && 'Razorpay (online payments disabled)',
    !env.razorpay.webhookSecret && 'RAZORPAY_WEBHOOK_SECRET (payment webhooks rejected)',
  ].filter(Boolean);
  if (off.length) console.warn(`[config] Production is running without: ${off.join('; ')}`);
}
