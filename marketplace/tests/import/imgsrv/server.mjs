// Tiny local image server for import tests: /<name>.png returns a valid coloured PNG; /missing.png returns 404; /notimage.png returns HTML.
import http from 'http'; import zlib from 'zlib';
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(seed) { const w = 64, h = 64; const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const r = (seed * 53) % 256, g = (seed * 97) % 256, b = (seed * 151) % 256; const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = (r + x) % 256; raw[o + 1] = (g + y) % 256; raw[o + 2] = b; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); }
let hits = 0;
http.createServer((req, res) => { hits++;
  if (req.url === '/hits') { res.end(String(hits)); return; }
  if (req.url.includes('missing')) { res.writeHead(404); res.end('no'); return; }
  if (req.url.includes('notimage')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>hi</html>'); return; }
  const seed = [...req.url].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  res.writeHead(200, { 'content-type': 'image/png' }); res.end(png(seed)); }).listen(4599, '127.0.0.1', () => console.log('image server on 4599'));
