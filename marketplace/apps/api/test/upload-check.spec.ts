import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { DOCUMENT_TYPES, IMAGE_TYPES, isPrivateMediaPath, StorageService } from '../src/common/infra/storage.service';

/**
 * Upload checks: each upload only takes its own types, the file's first bytes must match the type the browser claimed,
 * and private files (KYC, payment proofs, import files) are stored outside the public /media folder.
 */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n');
const HTML = Buffer.from('<html><script>alert(document.cookie)</script></html>');
const file = (buffer: Buffer, mimetype: string) => ({ buffer, mimetype, size: buffer.length });

describe('upload type and content checks', () => {
  let dir: string; let priv: string; let storage: StorageService; const saved = { ...process.env };
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mm-upload-')); priv = `${dir}-private`;
    process.env.STORAGE_DIR = dir; delete process.env.STORAGE_PRIVATE_DIR; storage = new StorageService();
  });
  afterAll(async () => { process.env = { ...saved }; await fs.rm(dir, { recursive: true, force: true }); await fs.rm(priv, { recursive: true, force: true }); });

  it('saves real PNG, JPG and PDF files', async () => {
    for (const [buf, type, ext] of [[PNG, 'image/png', 'png'], [JPG, 'image/jpeg', 'jpg'], [PDF, 'application/pdf', 'pdf']] as const) {
      const key = await storage.save('products', file(buf, type), 5 * 1024 * 1024, DOCUMENT_TYPES);
      expect(key).toMatch(new RegExp(`^products/\\d+_[0-9a-f]{16}\\.${ext}$`));
      expect(await fs.readFile(path.join(dir, key))).toEqual(buf);
    }
  });
  it('refuses an HTML page that claims to be a PDF or a picture', async () => {
    await expect(storage.save('vendor-kyc/1', file(HTML, 'application/pdf'), undefined, DOCUMENT_TYPES)).rejects.toThrow('not a real PDF');
    await expect(storage.save('reviews', file(HTML, 'image/jpeg'), undefined, IMAGE_TYPES)).rejects.toThrow('not a real JPG');
    await expect(storage.save('reviews', file(PDF, 'image/png'), undefined, IMAGE_TYPES)).rejects.toThrow('not a real PNG');
  });
  it('picture-only uploads refuse PDFs and spreadsheets, and say what is allowed', async () => {
    await expect(storage.save('reviews', file(PDF, 'application/pdf'), undefined, IMAGE_TYPES)).rejects.toThrow('Use JPG, PNG, WEBP, GIF.');
    await expect(storage.save('reviews', file(Buffer.from('a,b\n1,2\n'), 'text/csv'), undefined, IMAGE_TYPES)).rejects.toThrow('not allowed here');
  });
  it('KYC documents take only PDF, JPG or PNG', async () => {
    await expect(storage.save('vendor-kyc/1', file(Buffer.from('GIF89a......'), 'image/gif'), undefined, DOCUMENT_TYPES)).rejects.toThrow('Use PDF, JPG, PNG.');
    await expect(storage.save('vendor-kyc/1', file(HTML, 'text/html'), undefined, DOCUMENT_TYPES)).rejects.toThrow('not allowed here');
  });
  it('refuses files over the size limit with the limit in the message', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);
    await expect(storage.save('vendor-kyc/1', file(big, 'application/pdf'), 5 * 1024 * 1024, DOCUMENT_TYPES)).rejects.toThrow('maximum 5 MB');
  });
  it('keeps the folder name safe', async () => {
    const key = await storage.save('../../etc', file(PNG, 'image/png'), undefined, IMAGE_TYPES);
    expect(key.startsWith('etc/')).toBe(true);
    expect(path.resolve(dir, key).startsWith(dir + path.sep)).toBe(true);
  });

  it('writes KYC documents, payment proofs and import files outside the public folder', async () => {
    for (const folder of ['vendor-kyc/7', 'package-proofs', 'imports']) {
      const key = await storage.save(folder, file(PDF, 'application/pdf'), undefined, DOCUMENT_TYPES);
      expect(key.startsWith(`${folder}/`)).toBe(true);
      expect(storage.pathFor(key)).toBe(path.join(priv, key));
      expect(await fs.readFile(path.join(priv, key))).toEqual(PDF);
      await expect(fs.stat(path.join(dir, key))).rejects.toThrow();
    }
    const img = await storage.save('products', file(PNG, 'image/png'), undefined, IMAGE_TYPES);
    expect(storage.pathFor(img)).toBe(path.join(dir, img));
  });

  it('moves private files left in the public folder by earlier versions', async () => {
    await fs.mkdir(path.join(dir, 'vendor-kyc', '9'), { recursive: true });
    await fs.writeFile(path.join(dir, 'vendor-kyc', '9', 'old.pdf'), PDF);
    await storage.onModuleInit();
    expect(await fs.readFile(path.join(priv, 'vendor-kyc', '9', 'old.pdf'))).toEqual(PDF);
    await expect(fs.stat(path.join(dir, 'vendor-kyc'))).rejects.toThrow();
    await storage.onModuleInit(); // a second run changes nothing
    expect(await fs.readFile(path.join(priv, 'vendor-kyc', '9', 'old.pdf'))).toEqual(PDF);
  });

  it('refuses keys that would escape their folder', () => {
    expect(storage.pathFor('vendor-kyc/../../secret.txt')).toBeNull();
    expect(storage.pathFor('../outside.png')).toBeNull();
  });

  it('blocks every way of writing a private folder in a /media address', () => {
    const blocked = ['/vendor-kyc/1/a.pdf', '/VENDOR-KYC/1/a.pdf', '/vendor%2Dkyc/1/a.pdf', '/vendor%252Dkyc/1/a.pdf', '/vendor-kyc%2F1%2Fa.pdf', '//vendor-kyc/1/a.pdf',
      '/x/../vendor-kyc/1/a.pdf', '/vendor-kyc./1/a.pdf', '/vendor-kyc%20/1/a.pdf', '/VENDOR~1/1/a.pdf', '/vendor-kyc::$DATA/a.pdf', '/package-proofs/a.png',
      '/imports/legacy_1.sql', '/imports%2Flegacy_1.sql', '/%E0%A4%A/broken'];
    for (const p of blocked) expect([p, isPrivateMediaPath(p)]).toEqual([p, true]);
    for (const p of ['/products/1_ab.png', '/uploads/old.jpg', '/vendor-products/3/x.png', '/reviews/a.jpg', '/affiliates/p.png']) expect([p, isPrivateMediaPath(p)]).toEqual([p, false]);
  });
});

describe('private storage location', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });
  it('refuses to start when the private folder is inside the public one', async () => {
    const dir = path.join(os.tmpdir(), 'mm-pub-check');
    process.env.STORAGE_DIR = dir; process.env.STORAGE_PRIVATE_DIR = path.join(dir, 'private');
    await expect(new StorageService().onModuleInit()).rejects.toThrow('must be outside STORAGE_DIR');
    process.env.STORAGE_PRIVATE_DIR = dir;
    await expect(new StorageService().onModuleInit()).rejects.toThrow('must be outside STORAGE_DIR');
  });
});
