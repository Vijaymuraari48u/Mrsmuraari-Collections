import { CourierHttpError, ShiprocketAdapter } from '../src/modules/shipping/providers';

/**
 * Shiprocket login handling, with fetch and the API-log table replaced by fakes (no network, no database).
 * Covers: the token never reaches the log, concurrent calls share one login, a 401 triggers one re-login,
 * and the token is renewed before Shiprocket's 10-day expiry.
 */
const BASE = 'https://shiprocket.test/v1/external';
const SECRET_TOKEN = 'eyJhbGciOi.FAKE-TOKEN.value';

type Reply = { status: number; body: unknown };
function setup(script: (url: string, init: RequestInit) => Reply) {
  const calls: string[] = [];
  const logs: Array<{ operation: string; requestBody: string | null; responseBody: string }> = [];
  const prisma = { shippingApiLog: { create: async ({ data }: any) => { logs.push(data); return data; } } } as any;
  global.fetch = jest.fn(async (url: any, init: any) => {
    calls.push(`${init.method} ${String(url).replace(BASE, '')}`);
    const r = script(String(url), init);
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as any;
  return { adapter: new ShiprocketAdapter(prisma), calls, logs };
}
const loginOk = (n = 1): Reply => ({ status: 200, body: { token: `${SECRET_TOKEN}-${n}` } });
const tracking: Reply = { status: 200, body: { tracking_data: { shipment_track_activities: [{ activity: 'Delivered', location: 'Chennai', date: '2026-12-11 10:00' }] } } };

describe('Shiprocket login and token renewal', () => {
  const saved = { ...process.env };
  const realFetch = global.fetch;
  beforeEach(() => {
    process.env.SHIPROCKET_API_BASE = BASE;
    process.env.SHIPROCKET_EMAIL = 'api-user@example.test';
    process.env.SHIPROCKET_PASSWORD = 'not-a-real-password';
  });
  afterEach(() => { process.env = { ...saved }; global.fetch = realFetch; jest.useRealTimers(); });

  it('never writes the password or the token into the API log', async () => {
    const { adapter, logs } = setup((url) => (url.endsWith('/auth/login') ? loginOk() : tracking));
    await adapter.track('AWB1');
    const auth = logs.find((l) => l.operation === 'auth')!;
    expect(auth.requestBody).toContain('"password":"***"');
    expect(auth.responseBody).toContain('"token":"***"');
    expect(JSON.stringify(logs)).not.toContain('not-a-real-password');
    expect(JSON.stringify(logs)).not.toContain(SECRET_TOKEN);
  });

  it('logs in once when several calls start at the same moment, then reuses the token', async () => {
    const { adapter, calls } = setup((url) => (url.endsWith('/auth/login') ? loginOk() : tracking));
    await Promise.all([adapter.track('A'), adapter.track('B'), adapter.track('C')]);
    await adapter.track('D');
    expect(calls.filter((c) => c.includes('/auth/login'))).toHaveLength(1);
    expect(calls.filter((c) => c.includes('/courier/track/'))).toHaveLength(4);
  });

  it('logs in again and retries once when Shiprocket rejects the token with 401', async () => {
    let logins = 0; let tracks = 0;
    const { adapter, calls } = setup((url, init) => {
      if (url.endsWith('/auth/login')) return loginOk(++logins);
      tracks++;
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth.endsWith('-1') ? { status: 401, body: { message: 'Token has expired' } } : tracking;
    });
    const events = await adapter.track('AWB1');
    expect(events[0].status).toBe('DELIVERED');
    expect(logins).toBe(2);
    expect(tracks).toBe(2);
    expect(calls).toEqual(['POST /auth/login', 'GET /courier/track/awb/AWB1', 'POST /auth/login', 'GET /courier/track/awb/AWB1']);
  });

  it('does not loop when the new login is also rejected', async () => {
    const { adapter, calls } = setup((url) => (url.endsWith('/auth/login') ? loginOk() : { status: 401, body: { message: 'Unauthorized' } }));
    await expect(adapter.track('AWB1')).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(4);
  });

  it('does not retry other errors (a 422 could mean the request was acted on)', async () => {
    const { adapter, calls } = setup((url) => (url.endsWith('/auth/login') ? loginOk() : { status: 422, body: { message: 'Invalid pincode' } }));
    await expect(adapter.track('AWB1')).rejects.toBeInstanceOf(CourierHttpError);
    expect(calls).toHaveLength(2);
  });

  it('renews the token after 8 days, before the 10-day expiry', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-01T00:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const { adapter, calls } = setup((url) => (url.endsWith('/auth/login') ? loginOk() : tracking));
    await adapter.track('A');
    jest.setSystemTime(new Date('2026-12-08T23:00:00Z'));
    await adapter.track('B');
    expect(calls.filter((c) => c.includes('/auth/login'))).toHaveLength(1);
    jest.setSystemTime(new Date('2026-12-09T00:00:01Z'));
    await adapter.track('C');
    expect(calls.filter((c) => c.includes('/auth/login'))).toHaveLength(2);
  });

  it('reports a clear error, without the password, when the login is refused', async () => {
    const { adapter } = setup((url) => (url.endsWith('/auth/login') ? { status: 403, body: { message: 'Invalid email and password combination' } } : tracking));
    const err = await adapter.track('A').catch((e) => e);
    expect(err).toBeInstanceOf(CourierHttpError);
    expect(err.status).toBe(403);
    expect(String(err.message)).not.toContain('not-a-real-password');
  });
});
