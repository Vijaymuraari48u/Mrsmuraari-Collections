// Builds the staging upload package: exactly the "Category 1: Required for deployment" files from
// docs/DEPLOYMENT-STAGING.md (plus docs/), as release/mm-staging-<date>.tar.gz. Run from the marketplace folder:
//   node infra/release/pack-staging.mjs          (runs lint and both type-checks first)
// It never includes .env files, node_modules, build output, test data or the local database, and stops with an
// error if anything like that slips into the list. The package is source only: the server installs and builds it.
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);

const INCLUDE = [
  'package.json', 'package-lock.json',
  'apps/api/package.json', 'apps/api/nest-cli.json', 'apps/api/tsconfig.json', 'apps/api/src', 'apps/api/prisma',
  'apps/api/.env.staging.example', 'apps/api/.env.example',
  'apps/web/package.json', 'apps/web/next.config.mjs', 'apps/web/tsconfig.json', 'apps/web/next-env.d.ts', 'apps/web/src', 'apps/web/public',
  'apps/web/.env.staging.example', 'apps/web/.env.example',
  'infra/pm2', 'infra/nginx', 'infra/deploy',
  'docs',
];
// Anything matching these must never be in the package.
const FORBIDDEN = [/(^|\/)\.env$/, /(^|\/)\.env\.(local|production|development|test)(\.local)?$/, /(^|\/)node_modules\//, /(^|\/)\.next/, /(^|\/)dist\//,
  /(^|\/)\.devdb\//, /(^|\/)storage\//, /(^|\/)storage-private\//, /(^|\/)\.git\//, /\.(sql\.gz|dump|zip|tar|tgz|pem|key|p12|log)$/i, /tsbuildinfo$/, /(^|\/)tests?\//, /public_html/];

function walk(p) {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return [p];
  return fs.readdirSync(p).flatMap((n) => walk(path.posix.join(p, n)));
}

// Quality gate: the server build skips lint and type-checks (memory), so they must pass here first.
if (!process.argv.includes('--skip-checks')) {
  const run = (label, cmd, args, cwd = ROOT) => {
    process.stdout.write(`Checking: ${label} … `);
    try { execSync([cmd, ...args].join(' '), { cwd, stdio: 'pipe' }); console.log('ok'); }
    catch (e) { console.log('FAILED'); console.error(String(e.stdout || '') + String(e.stderr || '')); console.error('Not packing: fix the problem above first.'); process.exit(1); }
  };
  run('lint', 'npm', ['run', 'lint']);
  run('API type-check', 'npx', ['tsc', '--noEmit', '-p', 'tsconfig.json'], path.join(ROOT, 'apps/api'));
  run('web type-check', 'npx', ['tsc', '--noEmit'], path.join(ROOT, 'apps/web'));
}

const missing = INCLUDE.filter((p) => !fs.existsSync(p));
if (missing.length) { console.error(`Missing required paths: ${missing.join(', ')}`); process.exit(1); }
const files = INCLUDE.flatMap(walk).sort();
const bad = files.filter((f) => FORBIDDEN.some((re) => re.test(f)));
if (bad.length) { console.error(`Refusing to pack: these must never be uploaded:\n  ${bad.join('\n  ')}`); process.exit(1); }
// Belt and braces: no file may contain a live Razorpay key or a private key block.
const leaks = files.filter((f) => /\.(ts|tsx|js|mjs|cjs|json|md|prisma|sql|conf|example|css|html|svg|toml)$/.test(f))
  .filter((f) => /rzp_live_[A-Za-z0-9]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(fs.readFileSync(f, 'utf8')));
if (leaks.length) { console.error(`Refusing to pack: possible secrets in:\n  ${leaks.join('\n  ')}`); process.exit(1); }

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2');
fs.mkdirSync('release', { recursive: true });
const out = `release/mm-staging-${stamp}.tar.gz`;
const listFile = `release/.filelist-${stamp}.txt`;
fs.writeFileSync(listFile, files.join('\n') + '\n');
execFileSync('tar', ['-czf', out, '--transform', 's,^,marketplace/,', '-T', listFile], { stdio: 'inherit' });
fs.writeFileSync(`release/mm-staging-${stamp}.files.txt`, files.join('\n') + '\n');
fs.rmSync(listFile);
const size = (fs.statSync(out).size / 1024).toFixed(0);
console.log(`Packed ${files.length} files into ${out} (${size} KB). File list: release/mm-staging-${stamp}.files.txt`);
