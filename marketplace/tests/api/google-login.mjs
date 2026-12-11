// Google sign-in against the LOCAL sandbox's token-verification stand-in (no Google account needed).
// Checks the API trusts a token only when Google confirms it, it was issued for OUR client ID and the email is verified.
import { call, check, devEnv, done, sandbox, stamp } from './_lib.mjs';

const aud = devEnv('GOOGLE_CLIENT_ID');
if (!/^http:\/\/127\.0\.0\.1/.test(devEnv('GOOGLE_TOKENINFO_URL'))) throw new Error('Refusing: GOOGLE_TOKENINFO_URL must point at the local sandbox');
const token = async (claims) => (await sandbox('/google/token', { iss: 'https://accounts.google.com', aud, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600), ...claims })).id_token;
const g = (credential) => call('auth/google', { method: 'POST', body: { credential } });

const email = `g.${stamp}@gmail.test`.toLowerCase();
const r1 = await g(await token({ sub: `g-${stamp}`, email, name: 'Google Tester' }));
check(r1.ok && r1.j.token && r1.j.user?.email === email, 'first Google sign-in creates the customer account and signs in', r1.ok ? r1.j.user.email : r1.j);
const me = await call('account/me', { headers: { authorization: `Bearer ${r1.j.token}` } });
check(me.ok && (me.j.email ?? me.j.user?.email) === email, 'the session works for the account pages', me.status);
const r2 = await g(await token({ sub: `g-${stamp}`, email, name: 'Google Tester' }));
check(r2.ok && r2.j.user?.id === r1.j.user?.id, 'signing in again reuses the same account (no duplicate)');
check((await g(await token({ sub: `x-${stamp}`, email: `x.${stamp}@gmail.test`, aud: 'someone-elses-app.apps.googleusercontent.com' }))).status === 401, 'token issued for another app is rejected');
check((await g(await token({ sub: `y-${stamp}`, email: `y.${stamp}@gmail.test`, email_verified: 'false' }))).status === 401, 'unverified Google email is rejected');
check((await g('forged-or-expired-token')).status === 401, 'forged or expired token is rejected');
check((await g('')).status === 401, 'empty credential is rejected');

// An existing password account with the same email is linked, not duplicated, and its password keeps working.
const pwEmail = `p.${stamp}@gmail.test`.toLowerCase();
const reg = await call('auth/register', { method: 'POST', body: { name: 'Password User', email: pwEmail, password: 'Shopper12345' } });
const linked = await g(await token({ sub: `p-${stamp}`, email: pwEmail, name: 'Password User' }));
check(reg.ok && linked.ok && linked.j.user?.id === reg.j.user?.id, 'Google sign-in links to the existing account with that email', `${reg.j.user?.id} / ${linked.j.user?.id}`);
const pwLogin = await call('auth/login', { method: 'POST', body: { email: pwEmail, password: 'Shopper12345' } });
check(pwLogin.ok, 'the password still works after linking', pwLogin.status);

const html = await fetch('http://localhost:3000/login').then((x) => x.text());
console.log(`     login page: ${html.includes('accounts.google.com') || html.includes('GoogleButton') ? 'Google button wiring present' : 'Google button needs NEXT_PUBLIC_GOOGLE_CLIENT_ID (see report)'}`);
done();
