import { BadRequestException, Global, Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { env } from '../../config/env';

const ALLOWED: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'application/pdf': '.pdf', 'text/csv': '.csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

/** Upload kinds: pass one to save() so each upload only takes the types it is meant for. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

/** First bytes of each binary type. The browser-declared type is easy to fake; the file's own signature is not. CSV is text and is checked by the importer. */
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/gif': (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
};
const KIND: Record<string, string> = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/gif': 'GIF', 'image/webp': 'WEBP', 'application/pdf': 'PDF', 'text/csv': 'CSV',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel' };

/**
 * Folders whose files must never be public. They are written under the private root (STORAGE_PRIVATE_DIR), which is not
 * served at /media at all; admins open them only through audited endpoints. Keys keep the same form (e.g. "vendor-kyc/7/x.pdf").
 */
export const PRIVATE_FOLDERS = ['vendor-kyc', 'package-proofs', 'imports'];
const isPrivateKey = (key: string) => PRIVATE_FOLDERS.includes(key.replace(/\\/g, '/').split('/').filter(Boolean)[0]?.toLowerCase() ?? '');

/**
 * Second safety layer for /media requests: decodes and normalises the path the way the file server does (percent-encoding, repeated
 * slashes, "..", Windows trailing dots/spaces and 8.3 short names) and reports whether it points into a private folder.
 */
export function isPrivateMediaPath(urlPath: string): boolean {
  let p = urlPath;
  try { for (let i = 0; i < 3 && p.includes('%'); i++) p = decodeURIComponent(p); } catch { return true; }
  const first = path.posix.normalize('/' + p.replace(/\\/g, '/')).split('/').filter(Boolean)[0] ?? '';
  const name = first.replace(/[. ]+$/, '').split(':')[0].toLowerCase();
  return name.includes('~') || PRIVATE_FOLDERS.includes(name);
}

/**
 * File storage behind a small interface. Uses local disk today; an S3-compatible
 * driver can be dropped in later without touching callers (deployment phase).
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly root = path.resolve(env.storageDir);
  private readonly privateRoot = path.resolve(env.storagePrivateDir);
  private readonly log = new Logger('Storage');

  /** One-time move of private folders left in the public storage folder by earlier versions. Idempotent. */
  async onModuleInit(): Promise<void> {
    const inside = path.relative(this.root, this.privateRoot);
    if (!inside || (!inside.startsWith('..') && !path.isAbsolute(inside))) {
      throw new Error('STORAGE_PRIVATE_DIR must be outside STORAGE_DIR: files inside STORAGE_DIR are served publicly at /media.');
    }
    for (const dir of PRIVATE_FOLDERS) {
      const from = path.join(this.root, dir);
      const exists = await fs.stat(from).then((s) => s.isDirectory()).catch(() => false);
      if (!exists) continue;
      const moved = await this.moveTree(from, path.join(this.privateRoot, dir));
      this.log.log(`Moved ${moved} private file(s) from public storage "${dir}" to private storage.`);
    }
  }
  private async moveTree(from: string, to: string): Promise<number> {
    await fs.mkdir(to, { recursive: true });
    let n = 0;
    for (const e of await fs.readdir(from, { withFileTypes: true })) {
      const a = path.join(from, e.name), b = path.join(to, e.name);
      if (e.isDirectory()) n += await this.moveTree(a, b);
      else { await fs.rename(a, b).catch(async () => { await fs.copyFile(a, b); await fs.unlink(a); }); n++; }
    }
    await fs.rmdir(from).catch(() => undefined);
    return n;
  }

  /** Absolute path for a stored key, in the private or the public root; null if the key would escape its root. */
  pathFor(key: string): string | null {
    const base = isPrivateKey(key) ? this.privateRoot : this.root;
    const full = path.resolve(base, key);
    return full.startsWith(base + path.sep) ? full : null;
  }

  /**
   * Saves an upload. `types` limits which types this upload accepts (e.g. IMAGE_TYPES); the file's first bytes must match its declared type,
   * so an HTML or script file renamed to .jpg or .pdf is refused.
   */
  async save(folder: string, file: { buffer: Buffer; mimetype: string; size: number }, maxBytes = 8 * 1024 * 1024, types?: string[]): Promise<string> {
    const ext = ALLOWED[file.mimetype];
    const accepted = (types ?? Object.keys(ALLOWED)).filter((t) => ALLOWED[t]);
    if (!ext || !accepted.includes(file.mimetype)) throw new BadRequestException(`This file type is not allowed here. Use ${[...new Set(accepted.map((t) => KIND[t] ?? t))].join(', ')}.`);
    if (file.size > maxBytes) throw new BadRequestException(`File is too large (maximum ${Math.round(maxBytes / 1024 / 1024)} MB).`);
    const sig = SIGNATURES[file.mimetype];
    if (sig && !sig(file.buffer)) throw new BadRequestException(`The file is not a real ${KIND[file.mimetype]} file. Please upload the original document or picture.`);
    const safeFolder = folder.replace(/[^a-z0-9/_-]/gi, '').split('/').filter(Boolean).join('/') || 'misc';
    const name = `${Date.now()}_${randomBytes(8).toString('hex')}${ext}`;
    const key = `${safeFolder}/${name}`;
    const full = this.pathFor(key)!;
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, file.buffer);
    return key;
  }

  /**
   * Public URL for a stored key. Legacy PHP images are bare filenames (or
   * "uploads/<file>") that lived in public/uploads; they resolve to
   * LEGACY_UPLOADS_URL when set (e.g. the live site during migration),
   * otherwise to a copied storage/uploads folder.
   */
  url(key: string | null | undefined): string | null {
    if (!key) return null;
    if (/^https?:\/\//.test(key)) return key;
    const clean = key.replace(/^\/+/, '').replace(/^public\//, '');
    if (!clean.includes('/') || clean.startsWith('uploads/')) {
      const file = clean.split('/').pop()!;
      return env.legacyUploadsUrl ? `${env.legacyUploadsUrl}/${file}` : `${env.storagePublicUrl}/uploads/${file}`;
    }
    return `${env.storagePublicUrl}/${clean}`;
  }

  /** Public storage root (served at /media). Use pathFor(key) to read a stored file. */
  get rootDir(): string { return this.root; }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
