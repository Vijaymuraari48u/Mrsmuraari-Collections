import Link from 'next/link';
import { api } from '@/lib/server-api';
import { date, inr, label, statusTone } from '@/lib/format';

interface O { id: number; orderNumber: string; status: string; paymentStatus: string; paymentMethod: string; totalAmount: string; createdAt: string; items: Array<{ productName: string; image: string | null; quantity: number }> }

export default async function Orders({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const r = await api<{ items: O[]; total: number; pageSize: number }>('account/orders', { portal: 'customer', query: { page } });
  if (!r.items.length) return <div className="card" style={{ padding: 24, textAlign: 'center' }}><p>You haven&apos;t placed any orders yet.</p><Link href="/shop" className="btn">Start shopping</Link></div>;
  const pages = Math.ceil(r.total / r.pageSize);
  return (
    <div className="stack">
      {r.items.map((o) => (
        <Link key={o.id} href={`/account/orders/${o.orderNumber}`} className="card row" style={{ padding: 14, color: 'inherit', gap: 14 }}>
          <div className="row" style={{ gap: 4 }}>{o.items.map((i, n) => i.image ? <img key={n} src={i.image} alt="" width={46} height={58} style={{ objectFit: 'cover', borderRadius: 6 }} /> : null)}</div>
          <div style={{ flex: 1 }}>
            <strong>{o.orderNumber}</strong> <span className={`badge ${statusTone(o.status)}`}>{label(o.status)}</span>
            <div className="small muted">{date(o.createdAt)} · {o.items.map((i) => i.productName).join(', ').slice(0, 90)}</div>
          </div>
          <strong>{inr(o.totalAmount)}</strong>
        </Link>
      ))}
      {pages > 1 && <div className="row">{page > 1 && <Link className="btn small outline" href={`/account?page=${page - 1}`}>Previous</Link>}<span className="small">Page {page} of {pages}</span>{page < pages && <Link className="btn small outline" href={`/account?page=${page + 1}`}>Next</Link>}</div>}
    </div>
  );
}
