import Link from 'next/link';
import { publicSettings, json } from '@/lib/content';

export const revalidate = 300;
export const metadata = { title: 'About Us', alternates: { canonical: '/about' } };

export default async function About() {
  const s = await publicSettings();
  const about = json<{ description?: string; collage_primary?: string }>(s.about_content, {});
  const desc = (about.description ?? '').trim().replace(/[\r\n]{3,}/g, '\n\n').replace(/^MRSMURAARI COLLECTIONS\n\n\n?/, '');
  const img = about.collage_primary ? (/^https?:\/\//.test(about.collage_primary) ? about.collage_primary : `${(process.env.LEGACY_UPLOADS_URL || process.env.LEGACY_UPLOADS_BASE_URL || '/media/uploads').replace(/\/$/, '')}/${about.collage_primary.split('/').pop()}`) : (s.site_logo || null);
  return (
    <div className="section page-narrow">
      <div className="crumbs"><span><Link href="/">Home</Link></span><span>About Us</span></div>
      {img && <img src={img} alt="MrsMuraari Collections" style={{ width: '100%', maxHeight: 420, objectFit: 'cover', borderRadius: 16, marginBottom: 24 }} />}
      <h1 style={{ textAlign: 'center', letterSpacing: 1 }}>MRSMURAARI COLLECTIONS</h1>
      <div className="prose" style={{ whiteSpace: 'pre-line', fontSize: '1.08rem' }}>{desc || 'Handpicked ethnic wear, sarees, jewellery and lifestyle collections, delivered across India.'}</div>
    </div>
  );
}
