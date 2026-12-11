// The withdrawal limit (5 requests / 10 minutes) must apply to each affiliate separately,
// even when several affiliates share one network address (office Wi-Fi, mobile carrier NAT).
import { bearer, call, check, done, stamp, testIp } from './_lib.mjs';

const mk = async (tag) => {
  const email = `wl.${tag}.${stamp}@aff.test`.toLowerCase();
  const a = await call('affiliate/apply', { method: 'POST', body: { name: `Limit ${tag}`, email, password: 'AffTest12345' } });
  check(a.ok, `affiliate ${tag} created`, a.ok ? '' : a.j);
  const l = await call('affiliate/auth/login', { method: 'POST', body: { email, password: 'AffTest12345' } });
  return bearer(l.j.token);
};
const A = await mk('a'), B = await mk('b');
console.log('     both affiliates use the same network address', testIp);

const codes = [];
for (let i = 0; i < 6; i++) codes.push((await call('affiliate/wallet/withdraw', { method: 'POST', body: { amount: 1 }, headers: A })).status);
check(codes.slice(0, 5).every((c) => c !== 429), 'affiliate A: first 5 requests are processed (rejected for amount, not rate-limited)', codes.join(','));
check(codes[5] === 429, 'affiliate A: 6th request within 10 minutes is rate-limited', codes[5]);
const b = await call('affiliate/wallet/withdraw', { method: 'POST', body: { amount: 1 }, headers: B });
check(b.status !== 429, 'affiliate B on the same network is NOT blocked by A\'s requests', b.status);
const a2 = await call('affiliate/wallet/withdraw', { method: 'POST', body: { amount: 1 }, headers: A });
check(a2.status === 429, 'affiliate A stays limited', a2.status);
done();
