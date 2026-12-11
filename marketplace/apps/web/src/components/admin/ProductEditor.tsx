'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errMsg } from '@/lib/client';
import type { Portal } from '@/lib/config';
import { PRODUCT_STATUSES } from '@/lib/constants';
import { label } from '@/lib/format';

type Any = Record<string, any>;
interface VariantRow { id?: number; images: string[]; sku: string; size: string; color: string; image: string; mrp: string; price: string; costPrice: string; stock: string; offerActive: boolean; offerId?: number }

export interface EditorConfig {
  portal: Portal;
  load: (id: string) => string;          // GET product
  create: string;                        // POST
  update: (id: string) => string;        // PUT
  upload: string;                        // POST multipart → { key, url }
  categories: string; brands?: string;
  listHref: string; itemHref: (id: number) => string;
  admin?: boolean;                       // status, featured, SEO tools
  sellerType: 'FIRST_PARTY' | 'VENDOR';
}

const blankVariant = (): VariantRow => ({ images: [], sku: '', size: '', color: '', image: '', mrp: '', price: '', costPrice: '', stock: '0', offerActive: true });

export function ProductEditor({ id, cfg }: { id: string; cfg: EditorConfig }) {
  const router = useRouter();
  const isNew = id === 'new';
  const [p, setP] = useState<Any>({ name: '', status: 'ACTIVE', images: [], seo: {}, specifications: {} });
  const [variants, setVariants] = useState<VariantRow[]>([blankVariant()]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [cats, setCats] = useState<Array<{ id: number; name: string; parentId: number | null }>>([]);
  const [brands, setBrands] = useState<Array<{ id: number; name: string }>>([]);
  const [specText, setSpecText] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState<Any | null>(null);
  const [tab, setTab] = useState<'basic' | 'variants' | 'media' | 'shipping' | 'seo'>('basic');

  useEffect(() => {
    // Accepts a flat list (admin) or a tree with `children` (public catalogue endpoint).
    const flatten = (rows: Any[]): Any[] => rows.flatMap((r) => [r, ...flatten(r.children ?? [])]);
    call<Any>(cfg.categories, { portal: cfg.portal }).then((c) => setCats(flatten(Array.isArray(c) ? c : c.items ?? []) as typeof cats)).catch(() => {});
    if (cfg.brands) call<Any>(cfg.brands, { portal: cfg.portal }).then((b) => setBrands(Array.isArray(b) ? b : b.items ?? [])).catch(() => {});
    if (isNew) return;
    call<Any>(cfg.load(id), { portal: cfg.portal }).then((d) => {
      setP({ ...d, images: (d.images as string[]) ?? [], seo: d.seo ?? {} });
      setPreviews(d.previews ?? {});
      setSpecText(d.specifications && typeof d.specifications === 'object' ? Object.entries(d.specifications).map(([k, v]) => `${k}: ${v}`).join('\n') : '');
      setVariants((d.variants ?? []).map((v: Any) => {
        const o = (v.offers ?? []).find((x: Any) => x.sellerType === cfg.sellerType) ?? null;
        const stock = o ? (o.inventory ?? []).reduce((s: number, i: Any) => s + Number(i.quantity), 0) : 0;
        return { id: v.id, images: (v.images as string[]) ?? [], sku: v.sku, size: v.size ?? '', color: v.color ?? '', image: v.image ?? '', mrp: o ? String(o.mrp) : '', price: o ? String(o.price) : '',
          costPrice: o?.costPrice != null ? String(o.costPrice) : '', stock: String(stock), offerActive: o ? !!o.isActive : true, offerId: o?.id };
      }));
    }).catch((e) => setMsg({ ok: false, text: errMsg(e) }));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: string, v: unknown) => setP((x) => ({ ...x, [k]: v }));
  const setSeo = (k: string, v: unknown) => setP((x) => ({ ...x, seo: { ...(x.seo ?? {}), [k]: v } }));
  const setVar = (i: number, k: keyof VariantRow, v: string | boolean | string[]) => setVariants((vs) => vs.map((row, n) => (n === i ? { ...row, [k]: v } : row)));
  const img = (key: string | null | undefined) => (key ? previews[key] ?? (key.startsWith('http') ? key : null) : null);

  const upload = async (files: FileList | null, target: 'main' | 'gallery' | number) => {
    for (const f of Array.from(files ?? [])) {
      const fd = new FormData(); fd.append('file', f);
      try {
        const r = await call<{ key: string; url: string }>(cfg.upload, { form: fd, portal: cfg.portal });
        setPreviews((pv) => ({ ...pv, [r.key]: r.url }));
        if (target === 'main') set('image', r.key);
        else if (target === 'gallery') setP((x) => ({ ...x, images: [...(x.images ?? []), r.key] }));
        else setVar(target, 'image', r.key);
      } catch (e) { setMsg({ ok: false, text: errMsg(e) }); }
    }
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault(); setMsg(null);
    for (const v of variants) {
      if (v.mrp && v.price && Number(v.price) > Number(v.mrp)) return setMsg({ ok: false, text: `Selling price cannot exceed MRP (${v.sku || [v.size, v.color].filter(Boolean).join('/') || 'variant'}).` });
    }
    const specifications = Object.fromEntries(specText.split('\n').map((l) => l.split(':')).filter((x) => x.length >= 2 && x[0].trim()).map(([k, ...rest]) => [k.trim(), rest.join(':').trim()]));
    const num = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v));
    // Variants without a SKU get one generated server-side; to attach an offer we need the SKU, so generate it here the same way.
    const vs = variants.map((v) => ({ ...v, sku: (v.sku || '').trim().toUpperCase() }));
    const body = {
      name: p.name, slug: p.slug || undefined, categoryId: num(p.categoryId), brandId: num(p.brandId), description: p.description ?? null, highlights: p.highlights ?? null,
      specifications, tags: p.tags ?? null, image: p.image ?? null, images: p.images ?? [], status: p.status, isFeatured: !!p.isFeatured, sortOrder: num(p.sortOrder),
      hsnCode: p.hsnCode ?? null, gstRate: num(p.gstRate), weightKg: num(p.weightKg), lengthCm: num(p.lengthCm), widthCm: num(p.widthCm), heightCm: num(p.heightCm),
      isFreeShipping: !!p.isFreeShipping, seo: p.seo,
      variants: vs.map((v) => ({ id: v.id, sku: v.sku || undefined, size: v.size || null, color: v.color || null, image: v.image || null, images: v.images, isActive: v.offerActive })),
      offers: vs.filter((v) => v.sku && v.mrp && v.price).map((v) => ({ variantSku: v.sku, mrp: Number(v.mrp), price: Number(v.price), costPrice: num(v.costPrice), stock: Math.max(0, Math.floor(Number(v.stock) || 0)), isActive: v.offerActive })),
    };
    if (vs.some((v) => !v.sku && (v.mrp || v.price))) return setMsg({ ok: false, text: 'Enter a SKU for every variant that has a price.' });
    setBusy(true);
    try {
      const r = await call<{ id: number }>(isNew ? cfg.create : cfg.update(id), { method: isNew ? 'POST' : 'PUT', body, portal: cfg.portal });
      setMsg({ ok: true, text: 'Saved.' });
      if (isNew) router.replace(cfg.itemHref(r.id));
    } catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(false); }
  };

  const seoTool = async (kind: 'score' | 'autofill') => {
    try {
      const r = await call<Any>(`seo/admin/products/${id}/${kind}`, { method: 'POST', portal: 'admin' });
      if (kind === 'score') setScore(r); else { setP((x) => ({ ...x, seo: { ...(x.seo ?? {}), ...(r.seo ?? r) } })); setMsg({ ok: true, text: 'SEO fields filled — review and save.' }); }
    } catch (e) { setMsg({ ok: false, text: errMsg(e) }); }
  };

  const catOptions = cats.map((c) => ({ id: c.id, name: c.parentId ? `— ${c.name}` : c.name }));
  return (
    <form onSubmit={save} className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>{isNew ? 'New product' : p.name || 'Product'}</h1>
        <div className="row">
          {!isNew && p.slug && <a className="btn small ghost" href={`/product/${p.slug}`} target="_blank" rel="noopener">View on site</a>}
          <a className="btn small ghost" href={cfg.listHref}>Back</a>
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <nav className="tabs">{(['basic', 'variants', 'media', 'shipping', ...(cfg.admin ? ['seo'] : [])] as const).map((t) => <button type="button" key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t as typeof tab)}>{t === 'variants' ? 'Variants, price & stock' : label(t)}</button>)}</nav>

      {tab === 'basic' && (
        <div className="card grid grid-2" style={{ padding: 16 }}>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Name *</span><input required value={p.name ?? ''} onChange={(e) => set('name', e.target.value)} /></label>
          <div><label className="fld"><span className="lbl">URL slug</span><input value={p.slug ?? ''} onChange={(e) => set('slug', e.target.value)} placeholder="auto from name" /></label><div className="small muted">Changing the slug of a live product changes its URL.</div></div>
          <label className="fld"><span className="lbl">Category</span><select value={p.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}><option value="">—</option>{catOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {cfg.brands && <label className="fld"><span className="lbl">Brand</span><select value={p.brandId ?? ''} onChange={(e) => set('brandId', e.target.value)}><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          {cfg.admin && <label className="fld"><span className="lbl">Status</span><select value={p.status} onChange={(e) => set('status', e.target.value)}>{PRODUCT_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></label>}
          {cfg.admin && <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={!!p.isFeatured} onChange={(e) => set('isFeatured', e.target.checked)} /> Featured on home page</label>}
          {cfg.admin && <label className="fld"><span className="lbl">Sort order</span><input type="number" value={p.sortOrder ?? ''} onChange={(e) => set('sortOrder', e.target.value)} /></label>}
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Highlights (HTML allowed)</span><textarea rows={3} value={p.highlights ?? ''} onChange={(e) => set('highlights', e.target.value)} /></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Description (HTML allowed)</span><textarea rows={10} value={p.description ?? ''} onChange={(e) => set('description', e.target.value)} /></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Specifications (one per line, “Fabric: Silk”)</span><textarea rows={5} value={specText} onChange={(e) => setSpecText(e.target.value)} /></label>
          <label className="fld"><span className="lbl">Tags (comma separated)</span><input value={p.tags ?? ''} onChange={(e) => set('tags', e.target.value)} /></label>
          <label className="fld"><span className="lbl">HSN code</span><input value={p.hsnCode ?? ''} onChange={(e) => set('hsnCode', e.target.value)} /></label>
          <label className="fld"><span className="lbl">GST rate (%)</span><input type="number" step="0.01" value={p.gstRate ?? ''} onChange={(e) => set('gstRate', e.target.value)} /></label>
        </div>
      )}

      {tab === 'variants' && (
        <div className="card" style={{ padding: 16, overflowX: 'auto' }}>
          <table className="t">
            <thead><tr><th>SKU *</th><th>Size</th><th>Colour</th><th>MRP ₹</th><th>Price ₹</th><th>Cost ₹</th><th>Stock</th><th>Active</th><th>Image</th><th /></tr></thead>
            <tbody>
              {variants.map((v, i) => (
                <tr key={i}>
                  <td><input aria-label={`SKU, variant ${i + 1}`} value={v.sku} onChange={(e) => setVar(i, 'sku', e.target.value.toUpperCase())} style={{ minWidth: 120 }} /></td>
                  <td><input aria-label={`Size, variant ${i + 1}`} value={v.size} onChange={(e) => setVar(i, 'size', e.target.value)} style={{ width: 80 }} /></td>
                  <td><input aria-label={`Colour, variant ${i + 1}`} value={v.color} onChange={(e) => setVar(i, 'color', e.target.value)} style={{ width: 100 }} /></td>
                  <td><input aria-label={`MRP, variant ${i + 1}`} type="number" step="0.01" value={v.mrp} onChange={(e) => setVar(i, 'mrp', e.target.value)} style={{ width: 90 }} /></td>
                  <td><input aria-label={`Price, variant ${i + 1}`} type="number" step="0.01" value={v.price} onChange={(e) => setVar(i, 'price', e.target.value)} style={{ width: 90 }} /></td>
                  <td><input aria-label={`Cost, variant ${i + 1}`} type="number" step="0.01" value={v.costPrice} onChange={(e) => setVar(i, 'costPrice', e.target.value)} style={{ width: 90 }} /></td>
                  <td><input aria-label={`Stock, variant ${i + 1}`} type="number" min={0} value={v.stock} onChange={(e) => setVar(i, 'stock', e.target.value)} style={{ width: 70 }} /></td>
                  <td><input aria-label={`Active, variant ${i + 1}`} type="checkbox" style={{ width: 'auto' }} checked={v.offerActive} onChange={(e) => setVar(i, 'offerActive', e.target.checked)} /></td>
                  <td>{img(v.image) && <img src={img(v.image)!} alt="" width={32} height={40} style={{ objectFit: 'cover' }} />}<input aria-label={`Image, variant ${i + 1}`} type="file" accept="image/*" onChange={(e) => upload(e.target.files, i)} style={{ width: 160 }} /></td>
                  <td>{!v.id && variants.length > 1 && <button type="button" className="btn small ghost" onClick={() => setVariants(variants.filter((_, n) => n !== i))}>✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn small outline" onClick={() => setVariants([...variants, blankVariant()])}>+ Add variant</button>
            <span className="small muted">Existing variants can be deactivated (untick Active) but not deleted, so past orders stay linked.</span>
          </div>
        </div>
      )}

      {tab === 'media' && (
        <div className="card stack" style={{ padding: 16 }}>
          <div><label>Main image</label>
            <div className="row">{img(p.image) && <img src={img(p.image)!} alt="" width={90} height={115} style={{ objectFit: 'cover', borderRadius: 6 }} />}<input type="file" accept="image/*" onChange={(e) => upload(e.target.files, 'main')} /></div>
          </div>
          <div><label>Gallery</label>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {(p.images ?? []).map((k: string, i: number) => (
                <div key={k + i} style={{ position: 'relative' }}>
                  {img(k) ? <img src={img(k)!} alt="" width={90} height={115} style={{ objectFit: 'cover', borderRadius: 6 }} /> : <div className="small">{k}</div>}
                  <button type="button" className="btn small ghost" style={{ position: 'absolute', top: 0, right: 0, background: '#fff' }} onClick={() => set('images', p.images.filter((_: string, n: number) => n !== i))}>✕</button>
                </div>
              ))}
            </div>
            <input type="file" accept="image/*" multiple onChange={(e) => upload(e.target.files, 'gallery')} />
          </div>
        </div>
      )}

      {tab === 'shipping' && (
        <div className="card grid grid-2" style={{ padding: 16 }}>
          <label className="fld"><span className="lbl">Weight (kg)</span><input type="number" step="0.001" value={p.weightKg ?? ''} onChange={(e) => set('weightKg', e.target.value)} /></label>
          <label className="fld"><span className="lbl">Length (cm)</span><input type="number" step="0.1" value={p.lengthCm ?? ''} onChange={(e) => set('lengthCm', e.target.value)} /></label>
          <label className="fld"><span className="lbl">Width (cm)</span><input type="number" step="0.1" value={p.widthCm ?? ''} onChange={(e) => set('widthCm', e.target.value)} /></label>
          <label className="fld"><span className="lbl">Height (cm)</span><input type="number" step="0.1" value={p.heightCm ?? ''} onChange={(e) => set('heightCm', e.target.value)} /></label>
          <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={!!p.isFreeShipping} onChange={(e) => set('isFreeShipping', e.target.checked)} /> Free shipping</label>
        </div>
      )}

      {tab === 'seo' && cfg.admin && (
        <div className="card grid grid-2" style={{ padding: 16 }}>
          {!isNew && <div className="row" style={{ gridColumn: '1 / -1' }}><button type="button" className="btn small outline" onClick={() => seoTool('score')}>Check SEO score</button><button type="button" className="btn small outline" onClick={() => seoTool('autofill')}>Auto-fill empty fields</button>
            {score && <span className="small">Score: <strong>{score.score}</strong>/100 {Array.isArray(score.checks) && score.checks.filter((x: Any) => !x.ok).length > 0 && `· ${score.checks.filter((x: Any) => !x.ok).map((x: Any) => x.tip).slice(0, 3).join(' · ')}`}</span>}</div>}
          <div style={{ gridColumn: '1 / -1' }}><label className="fld"><span className="lbl">SEO title</span><input value={p.seo?.seoTitle ?? ''} onChange={(e) => setSeo('seoTitle', e.target.value)} maxLength={70} /></label><div className="small muted">{(p.seo?.seoTitle ?? '').length}/60 recommended</div></div>
          <div style={{ gridColumn: '1 / -1' }}><label className="fld"><span className="lbl">Meta description</span><textarea rows={3} value={p.seo?.metaDescription ?? ''} onChange={(e) => setSeo('metaDescription', e.target.value)} maxLength={320} /></label><div className="small muted">{(p.seo?.metaDescription ?? '').length}/160 recommended</div></div>
          <label className="fld"><span className="lbl">Focus keyword</span><input value={p.seo?.focusKeyword ?? ''} onChange={(e) => setSeo('focusKeyword', e.target.value)} /></label>
          <label className="fld"><span className="lbl">Robots</span><select value={p.seo?.robots ?? ''} onChange={(e) => setSeo('robots', e.target.value)}><option value="">index, follow (default)</option><option>noindex, follow</option><option>noindex, nofollow</option></select></label>
          <label className="fld"><span className="lbl">Canonical</span><select value={p.seo?.canonicalUrlMode ?? 'auto'} onChange={(e) => setSeo('canonicalUrlMode', e.target.value)}><option value="auto">Automatic</option><option value="manual">Manual URL</option></select></label>
          {p.seo?.canonicalUrlMode === 'manual' && <label className="fld"><span className="lbl">Canonical URL</span><input value={p.seo?.canonicalUrl ?? ''} onChange={(e) => setSeo('canonicalUrl', e.target.value)} /></label>}
          <label className="fld"><span className="lbl">Social title</span><input value={p.seo?.socialTitle ?? ''} onChange={(e) => setSeo('socialTitle', e.target.value)} /></label>
          <label className="fld"><span className="lbl">Social description</span><input value={p.seo?.socialDescription ?? ''} onChange={(e) => setSeo('socialDescription', e.target.value)} /></label>
          <label className="fld"><span className="lbl">Google product category</span><input value={p.seo?.googleCategory ?? ''} onChange={(e) => setSeo('googleCategory', e.target.value)} placeholder="auto" /></label>
        </div>
      )}
    </form>
  );
}
