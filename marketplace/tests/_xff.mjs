// Tests create several accounts quickly from one computer. The API limits anonymous sign-ups and logins per
// client address (as it should in production), so each test run presents its own made-up private address.
// Only requests to the local dev servers are tagged.
const ip = `10.${(process.pid >> 8) & 255}.${process.pid & 255}.${Math.floor(Math.random() * 250) + 1}`;
const orig = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (/^http:\/\/(localhost|127\.0\.0\.1):(3000|4000)\//.test(url)) {
    const h = new Headers(init.headers ?? (typeof input === 'object' && 'headers' in input ? input.headers : undefined));
    if (!h.has('x-forwarded-for')) h.set('x-forwarded-for', ip);
    init = { ...init, headers: h };
  }
  return orig(input, init);
};
export const TEST_CLIENT_IP = ip;
