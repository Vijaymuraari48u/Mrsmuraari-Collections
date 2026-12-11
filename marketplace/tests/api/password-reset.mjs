import { adminPassword, WEB } from '../_env.mjs';
const adminPw = adminPassword();
let pass = 0, fail = 0;
const check = (ok, label, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', label, extra); };
const post = async (path, body) => { const r = await fetch(WEB + '/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => null) }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Emails are delivered over SMTP to the local sandbox catcher (127.0.0.1:2525) and read back through its control API.
const linkFor = async (pathPart, since) => { for (let i = 0; i < 30; i++) { const mails = await (await fetch('http://127.0.0.1:4010/_control/mail', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json(); for (const m of mails.filter((x) => x.at >= since).reverse()) { const hit = m.body.match(new RegExp(`(http[^"'\\s<>]*${pathPart}/[^"'\\s<>]+)`)); if (hit) { lastMail = m; return hit[1]; } } await new Promise((r) => setTimeout(r, 500)); } return null; };
let lastMail = null;
await wait(4000); // let the API dev server finish reloading

// seller: use the most recent portal test seller
const stamp = Date.now().toString(36);
const email = `reset.${stamp}@seller.test`;
let r = await post('vendor/register', { displayName: `Reset Store ${stamp}`, name: 'Reset', email, phone: '9000000111', password: 'OldPass12345' });
check(r.status === 201, 'test seller registered', r.status);
let len = new Date().toISOString();
r = await post('vendor/auth/forgot-password', { email });
check(r.status === 201 && r.j.ok, 'forgot-password accepted');
r = await post('vendor/auth/forgot-password', { email: `nobody.${stamp}@seller.test` });
check(r.status === 201 && r.j.ok, 'unknown email gets the same answer (no account discovery)');
const link = await linkFor('/vendor/reset-password', len);
check(!!link, 'reset link emailed (via SMTP)', link ? link.slice(0, 70) + '…' : '');
const token = decodeURIComponent(link.split('/vendor/reset-password/')[1]);
const pg = await fetch(link.replace(/^https?:\/\/[^/]+/, WEB)); check(pg.status === 200, 'reset page opens', pg.status);
r = await post('vendor/auth/reset-password', { token: token.slice(0, -2) + 'xx', password: 'NewPass12345' });
check(r.status === 400, 'tampered link refused', r.j?.message);
r = await post('vendor/auth/reset-password', { token: 'garbage', password: 'NewPass12345' });
check(r.status === 400, 'garbage link refused', r.j?.message);
r = await post('vendor/auth/reset-password', { token, password: 'short' });
check(r.status === 400, 'weak new password refused', r.j?.message);
r = await post('vendor/auth/reset-password', { token, password: 'NewPass12345' });
check(r.status === 201 && r.j.ok, 'password reset with valid link');
r = await post('vendor/auth/reset-password', { token, password: 'Another12345' });
check(r.status === 400, 'same link refused the second time (single use)', r.j?.message);
r = await post('vendor/auth/login', { email, password: 'OldPass12345' });
check(r.status === 401, 'old password no longer works', r.status);
r = await post('vendor/auth/login', { email, password: 'NewPass12345' });
check(r.status === 201, 'new password works', r.status);

// admin: reset to the same password so saved login stays valid
len = new Date().toISOString();
await post('admin/auth/forgot-password', { email: 'admin@mrsmuraari.local' });
const alink = await linkFor('/admin/reset-password', len);
check(!!alink, 'admin reset link emailed (via SMTP)');
const ap = await fetch(alink.replace(/^https?:\/\/[^/]+/, WEB)); check(ap.status === 200, 'admin reset page now exists (was 404)', ap.status);
const atoken = alink.split('/admin/reset-password/')[1];
r = await post(`admin/auth/reset-password/${atoken}`, { password: adminPw });
check(r.status === 201, 'admin password reset via link', r.status + ' ' + (r.j?.message ?? ''));
r = await post('admin/auth/login', { email: 'admin@mrsmuraari.local', password: adminPw });
check(r.status === 201, 'admin can still sign in', r.status);
check(!!lastMail && /MrsMuraari/.test(lastMail.body) && lastMail.user === 'sandbox', 'reset emails went out over SMTP (authenticated) with the branded layout', lastMail?.subject ?? '');
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
