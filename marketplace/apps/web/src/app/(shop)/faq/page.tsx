import Link from 'next/link';
import { publicSettings, json } from '@/lib/content';

export const revalidate = 300;
export const metadata = { title: 'Frequently Asked Questions', alternates: { canonical: '/faq' } };

export default async function Faq() {
  const faqs = json<Array<{ question: string; answer: string }>>((await publicSettings()).faq_list, []).filter((f) => f?.question);
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) };
  return (
    <div className="section page-narrow">
      {faqs.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
      <div className="crumbs"><span><Link href="/">Home</Link></span><span>FAQ</span></div>
      <h1 style={{ textAlign: 'center' }}>Frequently Asked Questions</h1>
      <p className="muted" style={{ textAlign: 'center' }}>Quick answers about orders, payment, shipping and product support.</p>
      <div className="stack">
        {faqs.map((f, i) => <details key={i} className="faq" open={i === 0}><summary>{f.question}</summary><p style={{ whiteSpace: 'pre-line' }}>{f.answer}</p></details>)}
        {!faqs.length && <p className="muted" style={{ textAlign: 'center' }}>Have a question? <Link href="/contact"><u>Contact us</u></Link> and we&apos;ll be happy to help.</p>}
      </div>
    </div>
  );
}
