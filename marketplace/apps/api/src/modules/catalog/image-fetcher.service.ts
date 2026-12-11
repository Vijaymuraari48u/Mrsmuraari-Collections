import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { promises as dns } from 'dns';
import { isIP } from 'net';
import { PrismaService } from '../../common/prisma.service';
import { StorageService } from '../../common/infra/storage.service';
import { env } from '../../config/env';

const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** True for loopback, private, link-local and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')) return true;
    const m = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m ? isPrivateAddress(m[1]) : false;
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/**
 * Copies product images from supplier/spreadsheet URLs into our storage, so the shop
 * never depends on a supplier's server. Each URL is downloaded once (cached by hash).
 * In production, URLs pointing at private/internal addresses are refused.
 */
@Injectable()
export class ImageFetcherService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  /** Returns a storage key, or throws with a reason suitable for an import warning. */
  async fetch(url: string): Promise<string> {
    const hash = createHash('sha256').update(url).digest('hex');
    const cached = await this.prisma.importedImage.findUnique({ where: { urlHash: hash } });
    if (cached) return cached.storageKey;


    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 20_000);
    try {
      // Redirects are followed by hand so every hop is checked against internal addresses.
      let u = await this.checkUrl(url); let res: Response;
      for (let hop = 0; ; hop++) {
        res = await fetch(u, { signal: ctl.signal, redirect: 'manual', headers: { 'user-agent': 'MrsMuraari-Importer/1.0', accept: 'image/*' } });
        const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
        if (!loc) break;
        if (hop >= 3) throw new Error('too many redirects');
        u = await this.checkUrl(new URL(loc, u).toString());
      }
      if (!res.ok) throw new Error(`server answered ${res.status}`);
      const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!TYPES.has(type)) throw new Error(`not a JPG/PNG/WEBP/GIF image (${type || 'unknown type'})`);
      const len = Number(res.headers.get('content-length') || 0);
      if (len > MAX_BYTES) throw new Error('image is larger than 8 MB');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new Error('image is larger than 8 MB');
      if (buf.length < 100) throw new Error('image file is empty');
      const key = await this.storage.save('products', { buffer: buf, mimetype: type, size: buf.length }, MAX_BYTES);
      await this.prisma.importedImage.upsert({ where: { urlHash: hash }, create: { urlHash: hash, url, storageKey: key }, update: { storageKey: key } });
      return key;
    } catch (e) {
      const msg = (e as Error).name === 'AbortError' ? 'download timed out' : (e as Error).message;
      throw new Error(msg);
    } finally { clearTimeout(timer); }
  }

  private async checkUrl(raw: string): Promise<URL> {
    let u: URL;
    try { u = new URL(raw); } catch { throw new Error('not a valid link'); }
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('only http(s) links can be downloaded');
    if (env.isProd) {
      const host = u.hostname.replace(/^\[|\]$/g, '');
      const addrs = isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
      if (!addrs.length) throw new Error('website not found');
      if (addrs.some(isPrivateAddress)) throw new Error('internal addresses are not allowed');
    }
    return u;
  }
}
