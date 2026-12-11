import Link from 'next/link';
import { publicSettings, bundled } from '@/lib/content';

/** Legacy policy pages render admin-managed HTML from settings (same keys as the PHP site). */
export async function PolicyPage({ title, settingKey, fallbackFile, subtitle }: { title: string; settingKey: string; fallbackFile?: string; subtitle?: string }) {
  const s = await publicSettings();
  let html = (s[settingKey] ?? '').trim();
  // Same guard as the PHP refund page: ignore stale editorial notes stored in the setting.
  if (/wp-block-heading|Make the return window very clear|Fix this sentence immediately|Your current wording says/.test(html)) html = '';
  if (!html && fallbackFile) html = await bundled(fallbackFile);
  return (
    <div className="section page-narrow">
      <div className="crumbs"><span><Link href="/">Home</Link></span><span>{title}</span></div>
      <h1 style={{ textAlign: 'center' }}>{title}</h1>
      {subtitle && <p className="muted" style={{ textAlign: 'center' }}>{subtitle}</p>}
      {html ? <div className="prose" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="muted">This policy will be published soon. For questions, please <Link href="/contact"><u>contact us</u></Link>.</p>}
    </div>
  );
}
