// Runs the end-to-end API/import test scripts one after another against the LOCAL dev servers.
// Usage: node tests/run.mjs [api|import|bulk|all]   (bulk = 1,000-product import, ~2 minutes; not part of "all")   (each script exits non-zero when a check fails)
import { spawn, spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { API } from './_env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const suites = {
  api: ['admin-endpoints', 'vendor-flow', 'vendor-portal', 'sell-existing', 'affiliate-flow', 'affiliate-portal', 'password-reset', 'withdraw-limit', 'order-payments', 'shipping', 'ithink', 'search', 'google-login'].map((s) => `api/${s}.mjs`),
  bulk: ['import/imp-test-bulk.mjs'],
  import: ['imp-setup-cats', 'imp-test10', 'imp-test-reimport', 'imp-test-misc', 'imp-test-legacy', 'page-sweep'].map((s) => `import/${s}.mjs`),
};
const which = process.argv[2] ?? 'all';
const list = which === 'all' ? [...suites.api, ...suites.import] : suites[which];
if (!list) { console.error(`Unknown suite ${which}`); process.exit(2); }

const health = await fetch(API.replace(/api\/$/, 'health')).catch(() => null);
if (!health?.ok) { console.error('API is not running on', API); process.exit(2); }

// The import tests download pictures from a tiny local image server (127.0.0.1:4599).
let imgsrv = null;
if (list.some((f) => f.startsWith('import/')) && !(await fetch('http://127.0.0.1:4599/hits').then(() => true).catch(() => false))) {
  imgsrv = spawn(process.execPath, [path.join(here, 'import/imgsrv/server.mjs')], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
}
const sandboxUp = await fetch('http://127.0.0.1:4010/health').then((r) => r.ok).catch(() => false);
if (!sandboxUp && list.some((f) => /order-payments|shipping|search|google-login/.test(f))) console.warn('NOTE: sandbox emulator is not running (node tests/mocks/sandbox-server.mjs); payment/courier/Google/search-index tests will fail.');

const results = [];
for (const f of list) {
  const t = Date.now();
  console.log(`\n===== ${f}`);
  const r = spawnSync(process.execPath, [path.join(here, f)], { stdio: 'inherit', cwd: path.join(here, path.dirname(f)) });
  results.push({ f, ok: r.status === 0, s: ((Date.now() - t) / 1000).toFixed(1) });
}
imgsrv?.kill();
console.log('\n===== Summary');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.f}  (${r.s}s)`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
