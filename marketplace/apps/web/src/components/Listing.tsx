import Link from 'next/link';
import { api } from '@/lib/server-api';
import { ProductGrid, CardProduct } from './ProductCard';

type Facet = Array<{ value: string; count: number }>;
interface Result { items: CardProduct[]; total: number; page: number; pageSize: number; facets: Record<string, Facet> }
export type ListingParams = Record<string, string | string[] | undefined>;

const SORTS: Array<[string, string]> = [['relevance', 'Relevance'], ['newest', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['popular', 'Popular'], ['rating', 'Top rated']];
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Server-rendered listing with filters encoded in the URL (shareable, crawlable). */
export async function Listing({ basePath, params, category }: { basePath: string; params: ListingParams; category?: string }) {
  const q = { q: one(params.q), category, sizes: one(params.sizes), colors: one(params.colors), minPrice: one(params.minPrice), maxPrice: one(params.maxPrice),
    inStock: one(params.inStock), sort: one(params.sort) || (one(params.q) ? 'relevance' : 'newest'), page: one(params.page) || '1', pageSize: '24' };
  const r = await api<Result>('catalog/products', { query: q }).catch(() => ({ items: [], total: 0, page: 1, pageSize: 24, facets: {} } as Result));
  const href = (patch: Record<string, string | null>) => {
    const u = new URLSearchParams(Object.entries({ ...q, category: undefined, pageSize: undefined, page: undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `${basePath}${u.toString() ? `?${u}` : ''}`;
  };
  const toggle = (key: 'sizes' | 'colors', value: string) => {
    const cur = (q[key] || '').split(',').filter(Boolean);
    return href({ [key]: (cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value]).join(',') || null });
  };
  const pages = Math.ceil(r.total / r.pageSize);
  const activeFilters = [q.inStock === '1', ...q.sizes.split(',').filter(Boolean), ...q.colors.split(',').filter(Boolean), q.minPrice || q.maxPrice].filter(Boolean).length;
  return (
    <div className="shop">
      {/* Phones/tablets: filters fold away behind a button (pure CSS, works without JavaScript). */}
      <input type="checkbox" id="filters-toggle" className="filters-toggle" aria-hidden="true" tabIndex={-1} />
      <label htmlFor="filters-toggle" className="btn ghost small filters-button">
        Filters{activeFilters ? ` (${activeFilters})` : ''}
      </label>
      <aside className="filters" aria-label="Filters">
        <h4>Availability</h4>
        <Link className="opt" href={href({ inStock: q.inStock === '1' ? null : '1' })}><input type="checkbox" readOnly checked={q.inStock === '1'} /> In stock only</Link>
        {(r.facets.sizes?.length ?? 0) > 0 && <><h4>Size</h4><div className="chips">{r.facets.sizes.map((f) => (
          <Link key={f.value} className={`chip ${q.sizes.split(',').includes(f.value) ? 'active' : ''}`} href={toggle('sizes', f.value)}>{f.value}</Link>))}</div></>}
        {(r.facets.colors?.length ?? 0) > 0 && <><h4>Colour</h4>{r.facets.colors.slice(0, 20).map((f) => (
          <Link key={f.value} className="opt" href={toggle('colors', f.value)}><input type="checkbox" readOnly checked={q.colors.split(',').includes(f.value)} /> {f.value} <span className="muted">({f.count})</span></Link>))}</>}
        <h4>Price</h4>
        <form action={basePath} className="row" style={{ gap: 6 }}>
          {Object.entries(q).filter(([k, v]) => v && !['minPrice', 'maxPrice', 'page', 'pageSize', 'category'].includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input name="minPrice" placeholder="Min" defaultValue={q.minPrice} style={{ width: 80 }} inputMode="numeric" />
          <input name="maxPrice" placeholder="Max" defaultValue={q.maxPrice} style={{ width: 80 }} inputMode="numeric" />
          <button className="btn small">Go</button>
        </form>
      </aside>
      <div>
        <div className="row between" style={{ marginBottom: 12 }}>
          <span className="muted small">{r.total.toLocaleString('en-IN')} products{q.q ? ` for “${q.q}”` : ''}</span>
          <div className="chips">{SORTS.map(([k, l]) => <Link key={k} className={`chip ${q.sort === k ? 'active' : ''}`} href={href({ sort: k })}>{l}</Link>)}</div>
        </div>
        <ProductGrid items={r.items} />
        {pages > 1 && (
          <nav className="pager" aria-label="Pages">
            {Array.from({ length: Math.min(pages, 10) }, (_, i) => {
              const start = Math.max(1, Math.min(r.page - 4, pages - 9));
              const n = start + i;
              return n === r.page ? <span key={n} className="cur">{n}</span> : <Link key={n} href={`${href({})}${href({}).includes('?') ? '&' : '?'}page=${n}`}>{n}</Link>;
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
