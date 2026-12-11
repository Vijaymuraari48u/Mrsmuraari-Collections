import { JwtService } from '@nestjs/jwt';
import { assertProductionConfig, assertSafeConfig, env, PROVIDER_BASES } from '../src/config/env';
import { throttleKey } from '../src/common/auth/throttler.guard';

describe('rate-limit key (per account, not per network)', () => {
  const jwt = new JwtService({ secret: env.jwtSecret });
  const req = (token?: string, ip = '203.0.113.7') => ({ headers: token ? { authorization: `Bearer ${token}` } : {}, ip, ips: [] as string[] });

  it('counts signed-in affiliates separately even on the same network', () => {
    const a = jwt.sign({ typ: 'affiliate', sub: 11, email: 'a@x.test' });
    const b = jwt.sign({ typ: 'affiliate', sub: 12, email: 'b@x.test' });
    expect(throttleKey(req(a))).toBe('affiliate:11');
    expect(throttleKey(req(b))).toBe('affiliate:12');
  });
  it('separates account types with the same id', () => {
    expect(throttleKey(req(jwt.sign({ typ: 'vendor', sub: 11, email: 'v@x.test', vendorId: 3, role: 'owner' })))).toBe('vendor:11');
  });
  it('falls back to the client address for anonymous, forged or expired tokens', () => {
    expect(throttleKey(req())).toBe('ip:203.0.113.7');
    expect(throttleKey(req('not-a-token'))).toBe('ip:203.0.113.7');
    const forged = new JwtService({ secret: 'someone-elses-secret' }).sign({ typ: 'affiliate', sub: 99, email: 'x@x.test' });
    expect(throttleKey(req(forged))).toBe('ip:203.0.113.7');
    const expired = jwt.sign({ typ: 'affiliate', sub: 5, email: 'e@x.test' }, { expiresIn: -10 });
    expect(throttleKey(req(expired))).toBe('ip:203.0.113.7');
  });
  it('uses the first forwarded address when behind the proxy', () => {
    expect(throttleKey({ headers: {}, ip: '127.0.0.1', ips: ['198.51.100.4'] })).toBe('ip:198.51.100.4');
  });
});

describe('production refuses development sandbox settings', () => {
  const saved = { ...process.env };
  const prod = {
    NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), APP_ENCRYPTION_KEY: 'a'.repeat(64), DATABASE_URL: 'mysql://u:p@db.internal:3306/shop',
    WEB_URL: 'https://shop.example.com', STORAGE_PUBLIC_URL: 'https://shop.example.com/media',
  };
  beforeEach(() => { for (const [k] of PROVIDER_BASES) delete process.env[k]; Object.assign(process.env, prod); jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
  afterEach(() => { process.env = { ...saved }; jest.restoreAllMocks(); });

  it('starts with official provider hosts', () => {
    expect(() => assertProductionConfig()).not.toThrow();
    process.env.RAZORPAY_API_BASE = 'https://api.razorpay.com/v1/';
    expect(() => assertProductionConfig()).not.toThrow();
  });
  it.each(PROVIDER_BASES.map(([k]) => k))('blocks %s pointing at the local sandbox', (name) => {
    process.env[name] = 'http://127.0.0.1:4010/anything';
    expect(() => assertProductionConfig()).toThrow(new RegExp(name));
  });
  it('still blocks localhost site addresses', () => {
    process.env.WEB_URL = 'http://localhost:3000';
    expect(() => assertProductionConfig()).toThrow(/WEB_URL/);
  });
});

describe('staging and development stay apart from live services', () => {
  const saved = { ...process.env };
  const live = 'rzp_live_' + 'A1b2C3d4E5f6G7';
  beforeEach(() => { for (const [k] of PROVIDER_BASES) delete process.env[k]; delete process.env.SHIPPING_LIVE_BOOKINGS; jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
  afterEach(() => { process.env = { ...saved }; jest.restoreAllMocks(); });

  it.each([['development', 'development'], ['production', 'staging']])('refuses a LIVE Razorpay key with NODE_ENV=%s APP_ENV=%s', (node, app) => {
    Object.assign(process.env, { NODE_ENV: node, APP_ENV: app, RAZORPAY_KEY_ID: live });
    expect(() => assertSafeConfig()).toThrow(/LIVE key/);
  });
  it('the error never contains the key itself', () => {
    Object.assign(process.env, { NODE_ENV: 'development', APP_ENV: 'staging', RAZORPAY_KEY_ID: live });
    expect(() => assertSafeConfig()).toThrow(expect.objectContaining({ message: expect.not.stringContaining(live) }));
  });
  it('accepts test keys on staging and live keys on the live site', () => {
    Object.assign(process.env, { NODE_ENV: 'production', APP_ENV: 'staging', RAZORPAY_KEY_ID: 'rzp_test_abc' });
    expect(() => assertSafeConfig()).not.toThrow();
    Object.assign(process.env, { APP_ENV: 'production', RAZORPAY_KEY_ID: live });
    expect(() => assertSafeConfig()).not.toThrow();
  });
  it('defaults APP_ENV from NODE_ENV and ignores unknown values', () => {
    Object.assign(process.env, { NODE_ENV: 'production' }); delete process.env.APP_ENV;
    expect(env.appEnv).toBe('production');
    Object.assign(process.env, { NODE_ENV: 'development', APP_ENV: 'live' });
    expect(env.appEnv).toBe('development');
  });
  it('blocks real courier bookings outside the live site, unless the sandbox or the explicit switch is used', () => {
    Object.assign(process.env, { NODE_ENV: 'production', APP_ENV: 'staging' });
    expect(env.shippingBookingAllowed('shiprocket')).toBe(false);
    expect(env.shippingBookingAllowed('ithink')).toBe(false);
    process.env.SHIPROCKET_API_BASE = 'http://127.0.0.1:4010/shiprocket/v1/external';
    expect(env.shippingBookingAllowed('shiprocket')).toBe(true);
    delete process.env.SHIPROCKET_API_BASE; process.env.SHIPPING_LIVE_BOOKINGS = 'true';
    expect(env.shippingBookingAllowed('shiprocket')).toBe(true);
    delete process.env.SHIPPING_LIVE_BOOKINGS; process.env.APP_ENV = 'production';
    expect(env.shippingBookingAllowed('shiprocket')).toBe(true);
  });
  it('requires STARTTLS on port 587 for a real mail server (Gmail) but not for a local catcher', () => {
    Object.assign(process.env, { SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: '587' });
    expect(env.smtp.requireTls).toBe(true);
    process.env.SMTP_PORT = '465';
    expect(env.smtp.requireTls).toBe(false); // 465 is TLS from the first byte (secure: true)
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '2525' });
    expect(env.smtp.requireTls).toBe(false);
  });
});

describe('rate-limit message', () => {
  it('shows customers a plain message instead of the throttler text', () => {
    const { AllExceptionsFilter } = require('../src/common/http-exception.filter');
    const { ThrottlerException } = require('@nestjs/throttler');
    let sent: any; let code = 0;
    const res = { headersSent: false, status(c: number) { code = c; return this; }, json(b: unknown) { sent = b; } };
    const host = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'POST', url: '/api/vendor/register' }) }) };
    new AllExceptionsFilter().catch(new ThrottlerException(), host as any);
    expect(code).toBe(429);
    expect(sent.message).toBe('Too many attempts. Please wait a few minutes and try again.');
    expect(JSON.stringify(sent)).not.toContain('ThrottlerException');
  });
});
