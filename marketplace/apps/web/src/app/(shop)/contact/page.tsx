import Link from 'next/link';
import { publicSettings } from '@/lib/content';
import { ContactForm } from './ContactForm';

export const revalidate = 300;
export const metadata = { title: 'Contact Us', alternates: { canonical: '/contact' } };

export default async function Contact() {
  const s = await publicSettings();
  const phone = s.support_phone || s.contact_phone || '+91 9182118419';
  const email = s.support_email || s.contact_email || 'support@mrsmuraari.com';
  const address = s.contact_address || 'MRS MURAARI\nKukatpally, Hyderabad,\nTelangana - 500072';
  const wa = (s.whatsapp_number || '').replace(/\D/g, '');
  return (
    <div className="section">
      <div className="crumbs"><span><Link href="/">Home</Link></span><span>Contact</span></div>
      <h1>Need help? We&apos;re here for you</h1>
      <p className="muted">Questions about products, your order, shipping, returns or bulk purchases — our support team is happy to help.</p>
      <div className="two-col">
        <ContactForm />
        <div className="stack">
          <div className="card" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Studio</h3><p style={{ whiteSpace: 'pre-line', margin: 0 }}>{address}</p></div>
          <div className="card" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Customer care</h3>
            <p style={{ margin: '4px 0' }}><a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a></p>
            <p style={{ margin: '4px 0' }}><a href={`mailto:${email}`}>{email}</a></p>
            {wa && <p style={{ margin: '4px 0' }}><a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a></p>}
            <p className="small muted">Monday – Sunday, 10:00 AM – 8:00 PM IST</p>
          </div>
        </div>
      </div>
    </div>
  );
}
