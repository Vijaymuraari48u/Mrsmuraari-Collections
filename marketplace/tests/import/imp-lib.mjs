import fs from 'fs'; import { createRequire } from 'module'; import { execFileSync } from 'child_process';
import { ROOT as _ROOT, WEB as _WEB, adminPassword } from '../_env.mjs';
export const ROOT = _ROOT;
export const require2 = createRequire(ROOT + '/apps/api/package.json');
export const WEB = _WEB;
const adminPw = adminPassword();
let pass = 0, fail = 0;
export const check = (ok, label, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', label, extra === '' ? '' : typeof extra === 'string' ? extra : JSON.stringify(extra)); };
export const done = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0; };
export const browser = () => { const jar = {}; const f = async (path, { method = 'GET', body, form } = {}) => {
  const headers = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }; if (body) headers['content-type'] = 'application/json';
  const r = await fetch(WEB + path, { method: form ? 'POST' : method, redirect: 'manual', headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
  for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); jar[k] = v.join('='); }
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, j, t, headers: r.headers }; }; return f; };
export async function adminLogin() { const a = browser(); const r = await a('/api/admin/auth/login', { method: 'POST', body: { email: 'admin@mrsmuraari.local', password: adminPw } }); if (r.status >= 300) throw new Error('login ' + r.status); return a; }
const env = fs.readFileSync(ROOT + '/apps/api/.env', 'utf8'); const db = new URL(env.match(/^DATABASE_URL=(.*)$/m)[1]);
if (!['127.0.0.1', 'localhost'].includes(db.hostname) || db.port !== '3307') throw new Error('Test scripts only run against the private test MySQL on 127.0.0.1:3307');
export function sql(q) { return execFileSync(process.env.MYSQL_BIN ?? 'C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe', ['--protocol=TCP', '-h', db.hostname, '-P', db.port, '-u', db.username, `--password=${decodeURIComponent(db.password)}`, '-N', '-B', db.pathname.slice(1), '-e', q], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\r/g, '').trim(); }
export async function upload(a, path, filename, buf, fields = {}) { const fd = new FormData(); fd.append('file', new Blob([buf]), filename); for (const [k, v] of Object.entries(fields)) fd.append(k, String(v)); return a(path, { form: fd }); }
export async function waitJob(a, id, ms = 600000) { const t0 = Date.now(); let j; do { await new Promise((r) => setTimeout(r, 700)); j = (await a(`/api/admin/catalog/import/${id}`)).j; } while (['queued', 'running', 'validating'].includes(j.status) && Date.now() - t0 < ms); return { job: j, secs: ((Date.now() - t0) / 1000).toFixed(1) }; }
export async function xlsx(headers, rows) { const ExcelJS = require2('exceljs'); const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Products'); ws.addRow(headers); rows.forEach((r) => ws.addRow(headers.map((h) => r[h] ?? null))); return Buffer.from(await wb.xlsx.writeBuffer()); }
