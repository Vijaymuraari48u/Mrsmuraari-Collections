import './_xff.mjs';
// Shared settings for the test scripts. They run against the LOCAL dev servers and the private test
// database only (API :4000, web :3000, MySQL 127.0.0.1:3307). Never point them at production.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').replace(/\\/g, '/');
export const DEVDB = (process.env.MM_DEVDB ?? `${ROOT}/.devdb`).replace(/\\/g, '/') + '/';
export const API = process.env.MM_API ?? 'http://localhost:4000/api/';
export const WEB = process.env.MM_WEB ?? 'http://localhost:3000';
for (const u of [API, WEB]) {
  if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) throw new Error(`Refusing to run tests against non-local URL ${u}`);
}
/** Test admin password: TEST_ADMIN_PASSWORD, or the line written to .devdb/README.txt when the dev DB was seeded. */
export function adminPassword() {
  if (process.env.TEST_ADMIN_PASSWORD) return process.env.TEST_ADMIN_PASSWORD;
  return fs.readFileSync(DEVDB + 'README.txt', 'utf8').match(/admin@mrsmuraari\.local \/ (\S+)/)[1];
}
export const ADMIN_EMAIL = 'admin@mrsmuraari.local';
