'use client';
/**
 * Small toolkit shared by the admin, vendor and affiliate portals:
 * a paginated data table driven by an API endpoint, filter bar, generic
 * form modal and confirm helper. Pages describe columns/fields; the kit
 * does fetching, paging, errors and busy states.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import type { Portal } from '@/lib/config';
import { dateTime, inr, label, statusTone } from '@/lib/format';

export type Row = Record<string, any>;
export interface Column { key: string; label: string; render?: (r: Row) => React.ReactNode; width?: number | string; align?: 'right' | 'left' | 'center' }
export interface Filter { key: string; label: string; type?: 'text' | 'select' | 'date'; options?: Array<string | [string, string]> }
export interface Action { label: string; onClick: (r: Row, reload: () => void) => void | Promise<void>; show?: (r: Row) => boolean; tone?: 'danger' | 'primary' }

/** Cell helpers */
export const cell = {
  money: (k: string) => (r: Row) => inr(get(r, k)),
  date: (k: string) => (r: Row) => dateTime(get(r, k)),
  badge: (k: string) => (r: Row) => { const v = String(get(r, k) ?? ''); return v ? <span className={`badge ${statusTone(v)}`}>{label(v)}</span> : '—'; },
  bool: (k: string) => (r: Row) => (get(r, k) ? <span className="badge ok">Yes</span> : <span className="badge">No</span>),
  img: (k: string) => (r: Row) => (get(r, k) ? <img src={get(r, k)} alt="" width={40} height={50} style={{ objectFit: 'cover', borderRadius: 4 }} /> : null),
};
export function get(r: Row, path: string): any { return path.split('.').reduce<any>((o, k) => (o == null ? o : o[k]), r); }

export function useLoad<T>(path: string | null, opts: { portal?: Portal; query?: Record<string, unknown> } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify(opts.query ?? {});
  const reload = useCallback(() => {
    if (!path) return;
    setLoading(true);
    call<T>(path, { portal: opts.portal, query: opts.query }).then((d) => { setData(d); setError(null); }).catch((e) => setError(errMsg(e))).finally(() => setLoading(false));
  }, [path, key, opts.portal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function PageHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="row between" style={{ marginBottom: 14, flexWrap: 'wrap' }}><h1 style={{ margin: 0 }}>{title}</h1><div className="row">{children}</div></div>;
}

export function Kpi({ label: l, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return <div className="kpi"><div className="l">{l}</div><div className="v">{value}</div>{hint && <div className="small muted">{hint}</div>}</div>;
}

/** Paginated table bound to an endpoint returning either an array or { items, total, page, pageSize }. */
export function DataTable({ endpoint, columns, filters = [], actions = [], rowHref, portal, pageSize = 25, toolbar, reloadKey, select, extraQuery }: {
  endpoint: string; columns: Column[]; filters?: Filter[]; actions?: Action[]; rowHref?: (r: Row) => string; portal?: Portal; pageSize?: number;
  toolbar?: React.ReactNode; reloadKey?: unknown; select?: { actions: Array<{ label: string; run: (ids: number[]) => Promise<unknown> }> }; extraQuery?: Record<string, unknown>;
}) {
  const [page, setPage] = useState(1);
  const [f, setF] = useState<Record<string, string>>({});
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<number[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const query = useMemo(() => ({ ...applied, ...extraQuery, page, pageSize }), [applied, page, pageSize, extraQuery]);
  const { data, error, loading, reload } = useLoad<Row[] | { items: Row[]; total: number; pageSize: number }>(endpoint, { portal, query });
  useEffect(() => { if (reloadKey !== undefined) reload(); }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = Array.isArray(data) ? data : data?.items ?? [];
  const total = Array.isArray(data) ? rows.length : data?.total ?? 0;
  const pages = Array.isArray(data) ? 1 : Math.max(1, Math.ceil(total / (data?.pageSize || pageSize)));
  const run = async (fn: () => unknown) => { setMsg(null); try { await fn(); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };

  return (
    <div className="stack">
      {(filters.length > 0 || toolbar) && (
        <form className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(Object.fromEntries(Object.entries(f).filter(([, v]) => v))); }}>
          {filters.map((fl) => (
            <div key={fl.key} style={{ minWidth: 150 }}>
              <label className="small">{fl.label}</label>
              {fl.type === 'select' ? (
                <select value={f[fl.key] ?? ''} onChange={(e) => setF({ ...f, [fl.key]: e.target.value })}>
                  <option value="">All</option>
                  {fl.options?.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, label(o)]; return <option key={v} value={v}>{l}</option>; })}
                </select>
              ) : <input type={fl.type === 'date' ? 'date' : 'search'} value={f[fl.key] ?? ''} onChange={(e) => setF({ ...f, [fl.key]: e.target.value })} />}
            </div>
          ))}
          {filters.length > 0 && <button className="btn small">Filter</button>}
          {filters.length > 0 && Object.keys(applied).length > 0 && <button type="button" className="btn small ghost" onClick={() => { setF({}); setApplied({}); setPage(1); }}>Clear</button>}
          <div style={{ flex: 1 }} />
          {toolbar}
        </form>
      )}
      {select && sel.length > 0 && (
        <div className="row card" style={{ padding: 8 }}>
          <span className="small">{sel.length} selected</span>
          {select.actions.map((a) => <button key={a.label} className="btn small outline" onClick={() => run(async () => { await a.run(sel); setSel([]); reload(); })}>{a.label}</button>)}
        </div>
      )}
      {(error || msg) && <div className={`alert ${msg?.ok ? 'ok' : 'error'}`}>{msg?.text ?? error}</div>}
      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="t">
          <thead><tr>
            {select && <th style={{ width: 30 }}><input type="checkbox" style={{ width: 'auto' }} checked={rows.length > 0 && sel.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} /></th>}
            {columns.map((c) => <th key={c.key} style={{ width: c.width, textAlign: c.align }}>{c.label}</th>)}
            {actions.length > 0 && <th />}
          </tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id ?? i}>
                {select && <td><input type="checkbox" style={{ width: 'auto' }} checked={sel.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /></td>}
                {columns.map((c, ci) => {
                  const v = c.render ? c.render(r) : fmt(get(r, c.key));
                  return <td key={c.key} style={{ textAlign: c.align }}>{ci === 0 && rowHref ? <Link href={rowHref(r)}><u>{v}</u></Link> : v}</td>;
                })}
                {actions.length > 0 && (
                  <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                    {actions.filter((a) => !a.show || a.show(r)).map((a) => (
                      <button key={a.label} className={`btn small ${a.tone === 'primary' ? '' : 'ghost'}`} style={a.tone === 'danger' ? { color: 'var(--bad)' } : undefined}
                        onClick={() => run(() => a.onClick(r, reload))}>{a.label}</button>
                    ))}
                  </td>
                )}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={columns.length + 2} className="muted" style={{ textAlign: 'center', padding: 24 }}>{loading ? 'Loading…' : 'Nothing to show.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="row">
          <button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="small">Page {page} of {pages} · {total.toLocaleString('en-IN')} total</span>
          <button className="btn small outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}

function fmt(v: unknown): React.ReactNode {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return dateTime(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export interface Field {
  key: string; label: string; type?: 'text' | 'number' | 'email' | 'password' | 'textarea' | 'html' | 'select' | 'checkbox' | 'date' | 'datetime' | 'json' | 'tags';
  options?: Array<string | [string, string]>; required?: boolean; help?: string; full?: boolean; placeholder?: string; numeric?: boolean;
}

function toInput(f: Field, v: unknown): any {
  if (f.numeric && v !== null && v !== undefined) return String(v);
  if (f.type === 'checkbox') return !!v;
  if (f.type === 'json') return v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  if (f.type === 'tags') return Array.isArray(v) ? v.join(', ') : (v ?? '');
  if ((f.type === 'date' || f.type === 'datetime') && v) { const d = new Date(String(v)); return isNaN(+d) ? '' : f.type === 'date' ? d.toISOString().slice(0, 10) : new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
  return v ?? '';
}
function fromInput(f: Field, v: any): unknown {
  if (f.numeric) return v === '' || v === null || v === undefined ? null : Number(v);
  if (f.type === 'number') return v === '' || v === null ? null : Number(v);
  if (f.type === 'json') { if (!String(v).trim()) return null; try { return JSON.parse(v); } catch { throw new Error(`${f.label}: invalid JSON`); } }
  if (f.type === 'tags') return String(v).split(',').map((s) => s.trim()).filter(Boolean);
  if ((f.type === 'date' || f.type === 'datetime')) return v ? new Date(v).toISOString() : null;
  return v;
}

/** Generic create/edit form. `onSubmit` receives typed values. */
export function FormFields({ fields, values, onChange }: { fields: Field[]; values: Row; onChange: (v: Row) => void }) {
  return (
    <div className="grid grid-2">
      {fields.map((f) => {
        const v = values[f.key];
        const set = (x: unknown) => onChange({ ...values, [f.key]: x });
        const full = f.full || f.type === 'textarea' || f.type === 'html' || f.type === 'json';
        if (f.type === 'checkbox') return <label key={f.key} className="row" style={{ fontWeight: 400, gridColumn: full ? '1 / -1' : undefined }}><input type="checkbox" style={{ width: 'auto' }} checked={!!v} onChange={(e) => set(e.target.checked)} /> {f.label}</label>;
        return (
          <div key={f.key} style={{ gridColumn: full ? '1 / -1' : undefined }}>
            <label>{f.label}{f.required && ' *'}</label>
            {f.type === 'select' ? (
              <select value={v ?? ''} required={f.required} onChange={(e) => set(e.target.value)}>
                <option value="">—</option>
                {f.options?.map((o) => { const [ov, ol] = Array.isArray(o) ? o : [o, label(o)]; return <option key={ov} value={ov}>{ol}</option>; })}
              </select>
            ) : f.type === 'textarea' || f.type === 'html' || f.type === 'json' ? (
              <textarea rows={f.type === 'html' ? 10 : f.type === 'json' ? 6 : 4} value={v ?? ''} required={f.required} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} style={f.type !== 'textarea' ? { fontFamily: 'monospace', fontSize: '.85rem' } : undefined} />
            ) : (
              <input type={f.type === 'datetime' ? 'datetime-local' : f.type === 'tags' ? 'text' : f.type ?? 'text'} value={v ?? ''} required={f.required} placeholder={f.placeholder} step={f.type === 'number' ? 'any' : undefined} onChange={(e) => set(e.target.value)} />
            )}
            {f.help && <div className="small muted">{f.help}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function FormModal({ title, fields, initial, onSubmit, onClose, submitLabel = 'Save' }: {
  title: string; fields: Field[]; initial?: Row | null; onSubmit: (v: Row) => Promise<unknown>; onClose: () => void; submitLabel?: string;
}) {
  const [values, setValues] = useState<Row>(() => Object.fromEntries(fields.map((f) => [f.key, toInput(f, initial?.[f.key])])));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { await onSubmit(Object.fromEntries(fields.map((f) => [f.key, fromInput(f, values[f.key])]))); onClose(); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal stack" onSubmit={submit} style={{ maxWidth: 760 }}>
        <div className="row between"><h2 style={{ margin: 0 }}>{title}</h2><button type="button" className="btn small ghost" onClick={onClose} aria-label="Close">✕</button></div>
        <FormFields fields={fields} values={values} onChange={setValues} />
        {err && <div className="alert error">{err}</div>}
        <div className="row"><button className="btn" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button><button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
      </form>
    </div>
  );
}

/** Generic CRUD page: table + create/edit modal + delete. */
export function Crud({ title, endpoint, itemPath, columns, fields, filters, extraActions, canCreate = true, canDelete = true, portal, deleteLabel = 'Delete', toolbar, editMethod = 'PUT', mapInitial, fetchOnEdit }: {
  title: string; endpoint: string; itemPath?: (r: Row) => string; columns: Column[]; fields?: Field[]; filters?: Filter[]; extraActions?: Action[]; canCreate?: boolean; canDelete?: boolean | ((r: Row) => boolean);
  portal?: Portal; deleteLabel?: string; toolbar?: React.ReactNode; editMethod?: 'PUT' | 'PATCH'; mapInitial?: (r: Row) => Row;
  /** Load the full record before editing (when the list omits fields such as long text). */ fetchOnEdit?: boolean;
}) {
  const [edit, setEdit] = useState<Row | null | undefined>(undefined);
  const [key, setKey] = useState(0);
  const path = (r: Row) => (itemPath ? itemPath(r) : `${endpoint}/${r.id}`);
  const actions: Action[] = [
    ...(fields ? [{ label: 'Edit', onClick: async (r: Row) => { const full = fetchOnEdit ? await call<Row>(path(r), { portal }) : r; setEdit(mapInitial ? mapInitial(full) : full); } }] : []),
    ...(extraActions ?? []),
    ...(canDelete ? [{ label: deleteLabel, tone: 'danger' as const, show: typeof canDelete === 'function' ? canDelete : undefined,
      onClick: async (r: Row, reload: () => void) => { if (confirm(`${deleteLabel} this item?`)) { await call(path(r), { method: 'DELETE', portal }); reload(); } } }] : []),
  ];
  return (
    <>
      <PageHead title={title}>{fields && canCreate && <button className="btn" onClick={() => setEdit(null)}>+ New</button>}</PageHead>
      <DataTable endpoint={endpoint} columns={columns} filters={filters} actions={actions} portal={portal} reloadKey={key} toolbar={toolbar} />
      {edit !== undefined && fields && (
        <FormModal title={edit ? `Edit ${title.replace(/s$/, '').toLowerCase()}` : `New ${title.replace(/s$/, '').toLowerCase()}`} fields={fields} initial={edit}
          onClose={() => setEdit(undefined)}
          onSubmit={async (v) => { await call(edit ? path(edit) : endpoint, { method: edit ? editMethod : 'POST', body: v, portal }); setKey((k) => k + 1); }} />
      )}
    </>
  );
}

/** Download a CSV/file through the proxy (keeps the session cookie). */
export function DownloadButton({ path, label: l = 'Export CSV', query }: { path: string; label?: string; query?: Record<string, string> }) {
  const qs = query ? `?${new URLSearchParams(query)}` : '';
  return <a className="btn small outline" href={`/api/${path}${qs}`}>{l}</a>;
}

export async function ask(message: string, def = ''): Promise<string | null> { return window.prompt(message, def); }
