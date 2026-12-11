'use client';
import { useState } from 'react';
import Link from 'next/link';
import { call, errMsg } from '@/lib/client';
import { PageHead } from '@/components/admin/kit';
import { inr } from '@/lib/format';

type Any = Record<string, any>;
interface Row { mrp: string; price: string; stock: string; sellerSku: string; handlingDays: string }
const blank = (): Row => ({ mrp: '', price: '', stock: '0', sellerSku: '', handlingDays: '2' });

/** List your own price and stock on a product that already exists in the MrsMuraari catalogue. */
export default function SellExisting() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Any[] | null>(null);
  const [product, setProduct] = useState<Any | null>(null);
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null); setProduct(null);
    try { const r = await call<Any>('catalog/products', { query: { q, pageSize: 24 }, portal: 'customer' }); setResults(r.items ?? []); } catch (x) { setMsg({ ok: false, text: errMsg(x) }); }
  };
  const pick = async (slug: string) => {
    setMsg(null);
    try { const p = await call<Any>(`catalog/products/${slug}`, { portal: 'customer' }); setProduct(p); setRows(Object.fromEntries((p.variants ?? []).map((v: Any) => [v.id, blank()]))); }
    catch (x) { setMsg({ ok: false, text: errMsg(x) }); }
  };
  const set = (id: number, k: keyof Row, v: string) => setRows((r) => ({ ...r, [id]: { ...r[id], [k]: v } }));

  const submit = async () => {
    const chosen = Object.entries(rows).filter(([, r]) => r.price && r.mrp);
    if (!chosen.length) return setMsg({ ok: false, text: 'Enter MRP and price for at least one size/colour.' });
    for (const [, r] of chosen) if (Number(r.price) > Number(r.mrp)) return setMsg({ ok: false, text: 'Selling price cannot be more than MRP.' });
    setBusy(true); setMsg(null);
    const done: string[] = []; const failed: string[] = []; const doneIds: string[] = [];
    for (const [id, r] of chosen) {
      const v = product!.variants.find((x: Any) => x.id === Number(id));
      const name = [v.size, v.color].filter(Boolean).join(' / ') || v.sku;
      try {
        await call('vendor/offers', { body: { variantId: Number(id), mrp: Number(r.mrp), price: Number(r.price), stock: Math.max(0, Math.floor(Number(r.stock) || 0)), sellerSku: r.sellerSku || undefined, handlingDays: Number(r.handlingDays) || 2 } });
        done.push(name); doneIds.push(id);
      } catch (x) { failed.push(`${name}: ${errMsg(x)}`); }
    }
    setBusy(false);
    setMsg(failed.length ? { ok: false, text: `${done.length ? `Listed: ${done.join(', ')}. ` : ''}Not listed — ${failed.join('; ')}` }
      : { ok: true, text: `Listed ${done.join(', ')}. MrsMuraari will review your listing before it goes live.` });
    // Clear only the rows that were listed; keep the rest so the seller can fix them.
    if (doneIds.length) setRows((rs) => ({ ...rs, ...Object.fromEntries(doneIds.map((k) => [k, blank()])) }));
  };

  return (
    <>
      <PageHead title="Sell an existing product"><Link href="/vendor/products" className="btn small ghost">Back to products</Link></PageHead>
      <p className="small muted">If the item you stock is already on MrsMuraari, add your price and stock to it instead of creating a duplicate. Customers see the best offer; listings are reviewed before going live.</p>
      <form onSubmit={search} className="row" style={{ marginBottom: 12 }}>
        <input type="search" required placeholder="Search by product name, e.g. silk saree" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 420 }} />
        <button className="btn">Search</button>
      </form>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}

      {results && !product && (
        results.length ? (
          <div className="grid grid-products">{results.map((p) => (
            <button type="button" key={p.id} className="pcard" style={{ textAlign: 'left', cursor: 'pointer', border: 0, padding: 0, background: 'none' }} onClick={() => pick(p.slug)}>
              <div className="img">{p.image && <img src={p.image} alt="" loading="lazy" />}</div>
              <div className="body"><div className="name">{p.name}</div><div className="small">From {inr(p.priceFrom)}</div><div className="small muted">{p.category?.name}</div><span className="btn small outline">Sell this</span></div>
            </button>
          ))}</div>
        ) : <p className="muted">No matching products. You can <Link href="/vendor/products/new"><u>create a new product</u></Link> instead.</p>
      )}

      {product && (
        <div className="card stack" style={{ padding: 16 }}>
          <div className="row between">
            <div className="row">{product.image && <img src={product.image} alt="" width={60} height={76} style={{ objectFit: 'cover', borderRadius: 6 }} />}<div><strong>{product.name}</strong><div className="small muted">{product.category?.name}</div></div></div>
            <button type="button" className="btn small ghost" onClick={() => setProduct(null)}>Choose another</button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="t">
              <thead><tr><th>Size / colour</th><th>Current best price</th><th>Your MRP ₹</th><th>Your price ₹</th><th>Stock</th><th>Your SKU</th><th>Ships in (days)</th></tr></thead>
              <tbody>{(product.variants ?? []).map((v: Any) => {
                const r = rows[v.id] ?? blank();
                return (
                  <tr key={v.id}>
                    <td>{[v.size, v.color].filter(Boolean).join(' / ') || 'Standard'}<div className="small muted">{v.sku}</div></td>
                    <td className="small">{v.buyBox ? <>{inr(v.buyBox.price)}<div className="muted">MRP {inr(v.buyBox.mrp)} · {v.buyBox.seller?.name}</div></> : '—'}</td>
                    <td><input type="number" step="0.01" min={0} value={r.mrp} onChange={(e) => set(v.id, 'mrp', e.target.value)} style={{ width: 90 }} /></td>
                    <td><input type="number" step="0.01" min={0} value={r.price} onChange={(e) => set(v.id, 'price', e.target.value)} style={{ width: 90 }} /></td>
                    <td><input type="number" min={0} value={r.stock} onChange={(e) => set(v.id, 'stock', e.target.value)} style={{ width: 70 }} /></td>
                    <td><input value={r.sellerSku} onChange={(e) => set(v.id, 'sellerSku', e.target.value)} style={{ width: 110 }} /></td>
                    <td><input type="number" min={1} max={15} value={r.handlingDays} onChange={(e) => set(v.id, 'handlingDays', e.target.value)} style={{ width: 60 }} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <div className="row"><button type="button" className="btn" disabled={busy} onClick={submit}>{busy ? 'Listing…' : 'List my offer'}</button><span className="small muted">Fill only the sizes/colours you stock.</span></div>
        </div>
      )}
    </>
  );
}
