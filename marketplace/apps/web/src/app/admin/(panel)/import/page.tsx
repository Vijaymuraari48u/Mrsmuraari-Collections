'use client';
import { useCallback, useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { DownloadButton, Kpi, PageHead } from '@/components/admin/kit';
import { inr, dateTime, statusTone } from '@/lib/format';

type Tab = 'file' | 'supplier' | 'legacy' | 'history';

export default function ProductImportPage() {
  const [tab, setTab] = useState<Tab>('file');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Categories for mapping
  const [categories, setCategories] = useState<Array<{ id: number; name: string; parentId: number | null }>>([]);
  const [mappings, setMappings] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);

  // File import state
  const [source, setSource] = useState('file');
  const [duplicateAction, setDuplicateAction] = useState<'update' | 'skip'>('update');
  const [defaultStatus, setDefaultStatus] = useState('ACTIVE');
  const [downloadImages, setDownloadImages] = useState(true);
  const [stockOwner, setStockOwner] = useState('manual');
  const [job, setJob] = useState<any>(null);
  const [catMapDraft, setCatMapDraft] = useState<Record<string, number>>({});
  const [failedEditRows, setFailedEditRows] = useState<Array<{ row: number; error: string; data: Record<string, string> }>>([]);

  // Supplier API state
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [selectedSupplier, setSelectedSupplier] = useState<number | null>(null);
  const [supCatalog, setSupCatalog] = useState<any>(null);
  const [supSearch, setSupSearch] = useState('');
  const [supSelectedIds, setSupSelectedIds] = useState<string[]>([]);

  // Legacy DB backup state
  const [legacyJob, setLegacyJob] = useState<any>(null);
  const [overwriteExisting, setOverwriteExisting] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const [cats, maps, jbs, sups] = await Promise.all([
        call<any[]>('admin/catalog/categories'),
        call<any[]>('admin/catalog/import/category-mappings'),
        call<any[]>('admin/catalog/import/jobs'),
        call<any[]>('admin/suppliers').catch(() => []),
      ]);
      setCategories(cats);
      setMappings(maps);
      setJobs(jbs);
      setSuppliers(sups);
      if (sups.length && !selectedSupplier) setSelectedSupplier(sups[0].id);
    } catch {
      // ignore initial load errors
    }
  }, [selectedSupplier]);

  useEffect(() => { loadMeta(); }, [loadMeta]);

  // Poll active file import job
  useEffect(() => {
    if (!job || !['queued', 'running'].includes(job.status)) return;
    const t = setInterval(async () => {
      try {
        const updated = await call<any>(`admin/catalog/import/${job.id}`);
        setJob(updated);
        if (Array.isArray(updated.failedRows)) setFailedEditRows(updated.failedRows);
        if (['completed', 'failed', 'rolled_back'].includes(updated.status)) loadMeta();
      } catch {
        // ignore poll error
      }
    }, 1500);
    return () => clearInterval(t);
  }, [job, loadMeta]);

  const catLabel = (c: { id: number; name: string; parentId: number | null }) => {
    if (!c.parentId) return c.name;
    const p = categories.find((x) => x.id === c.parentId);
    return p ? `${p.name} > ${c.name}` : c.name;
  };

  // ── File Preview & Commit ──
  const uploadPreview = async (f: File | undefined) => {
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    fd.append('source', source);
    fd.append('duplicateAction', duplicateAction);
    fd.append('defaultStatus', defaultStatus);
    fd.append('downloadImages', String(downloadImages));
    fd.append('stockOwner', stockOwner);
    setBusy(true); setErr(null); setMsg(null);
    try {
      const res = await call<any>('admin/catalog/import/preview', { form: fd });
      setJob(res);
      setCatMapDraft({});
      setFailedEditRows([]);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const commitImport = async () => {
    if (!job) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      const categoryMappings = Object.entries(catMapDraft)
        .filter(([, cid]) => cid > 0)
        .map(([externalName, categoryId]) => ({ externalName, categoryId }));
      const res = await call<any>(`admin/catalog/import/${job.id}/commit`, {
        method: 'POST',
        body: {
          options: { source, duplicateAction, defaultStatus, downloadImages },
          categoryMappings,
        },
      });
      setJob(res);
      setMsg('Import started! Progress is updating below.');
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const retryFailed = async () => {
    if (!job || !failedEditRows.length) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      const child = await call<any>(`admin/catalog/import/${job.id}/retry-failed`, {
        method: 'POST',
        body: { rows: failedEditRows.map((r) => r.data) },
      });
      setJob(child);
      setFailedEditRows([]);
      setMsg(`Retry job #${child.id} started for ${failedEditRows.length} corrected row(s).`);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const rollbackJob = async (id: number) => {
    if (!confirm(`Rollback import job #${id}? Newly created products without orders will be deleted, and products with orders will be archived.`)) return;
    setBusy(true); setErr(null);
    try {
      const r = await call<any>(`admin/catalog/import/${id}/rollback`, { method: 'POST' });
      setMsg(`Rolled back job #${id}: ${r.deleted} deleted, ${r.archived} archived.`);
      if (job?.id === id) setJob({ ...job, status: 'rolled_back' });
      loadMeta();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  // ── Supplier API ──
  const browseSupplier = async (page = 1) => {
    if (!selectedSupplier) return;
    setBusy(true); setErr(null);
    try {
      const res = await call<any>(`admin/suppliers/${selectedSupplier}/catalog`, {
        query: { page, limit: 20, search: supSearch },
      });
      setSupCatalog(res);
      setSupSelectedIds([]);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const importFromSupplier = async () => {
    if (!selectedSupplier || !supSelectedIds.length) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      const r = await call<any>(`admin/suppliers/${selectedSupplier}/import`, {
        method: 'POST',
        body: { externalIds: supSelectedIds, autoApprove: true },
      });
      setMsg(`Imported ${r.imported} supplier product(s) (${r.failed?.length ?? 0} failed). Supplier stock stays separate from manual 1P inventory.`);
      setSupSelectedIds([]);
      browseSupplier(1);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const syncSupplier = async () => {
    if (!selectedSupplier) return;
    setBusy(true); setErr(null);
    try {
      const r = await call<any>(`admin/suppliers/${selectedSupplier}/sync`, { method: 'POST' });
      setMsg(`Supplier sync complete: ${r.stockChanges ?? 0} stock changes, ${r.priceChanges ?? 0} price changes.`);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  // ── Legacy DB Backup ──
  const uploadLegacySql = async (f: File | undefined) => {
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    setBusy(true); setErr(null); setMsg(null);
    try {
      setLegacyJob(await call<any>('admin/catalog/import/legacy-backup/preview', { form: fd }));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const commitLegacySql = async () => {
    if (!legacyJob) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      const r = await call<any>(`admin/catalog/import/legacy-backup/${legacyJob.id}/commit`, {
        method: 'POST',
        body: { overwriteExisting },
      });
      setLegacyJob(r);
      setMsg(`Legacy backup migration complete: ${r.created} created, ${r.updated} updated, ${r.warnings ?? 0} skipped.`);
      loadMeta();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const reindex = async () => {
    try {
      const r = await call<any>('admin/catalog/reindex', { method: 'POST' });
      setMsg(`Search index rebuilt (${r.engine}).`);
    } catch (e) {
      setErr(errMsg(e));
    }
  };

  const pct = job?.totalRows ? Math.min(100, Math.round(((job.processed ?? 0) / job.totalRows) * 100)) : 0;

  return (
    <div className="stack">
      <PageHead title="Product Import">
        <DownloadButton path="admin/catalog/import/template" label="CSV Template" />
        <DownloadButton path="admin/catalog/import/template?format=xlsx" label="Excel (.xlsx) Template" />
        <DownloadButton path="admin/catalog/export" label="Export Products (CSV)" />
        <button className="btn outline" onClick={reindex}>Rebuild Search Index</button>
      </PageHead>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className={`btn ${tab === 'file' ? '' : 'outline'}`} onClick={() => setTab('file')}>Excel / CSV Import</button>
        <button className={`btn ${tab === 'supplier' ? '' : 'outline'}`} onClick={() => setTab('supplier')}>Supplier API Import</button>
        <button className={`btn ${tab === 'legacy' ? '' : 'outline'}`} onClick={() => setTab('legacy')}>Legacy DB Backup (.sql)</button>
        <button className={`btn ${tab === 'history' ? '' : 'outline'}`} onClick={() => setTab('history')}>History & Category Mappings</button>
      </div>

      {err && <div className="alert error">{err}</div>}
      {msg && <div className="alert ok">{msg}</div>}

      {/* ─────────── TAB 1: EXCEL / CSV IMPORT ─────────── */}
      {tab === 'file' && (
        <div className="stack">
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Upload Excel (.xlsx) or CSV</h3>
            <p className="small muted" style={{ margin: 0 }}>
              Supports multi-variant rows (grouped by <code>supplier_product_id</code> or <code>handle</code>), pipe-separated image URLs (<code>url1|url2|url3</code>), GST, HSN, SEO title/description, focus keywords, colours, sizes, purchase price, weight, and automatic category mapping.
            </p>
            <div className="grid grid-4" style={{ gap: 12 }}>
              <div>
                <label className="small">Source / Supplier tag</label>
                <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="file or supplier code" />
              </div>
              <div>
                <label className="small">Duplicate SKU / ID handling</label>
                <select value={duplicateAction} onChange={(e) => setDuplicateAction(e.target.value as 'update' | 'skip')}>
                  <option value="update">Update existing products</option>
                  <option value="skip">Skip duplicates</option>
                </select>
              </div>
              <div>
                <label className="small">Default Product Status</label>
                <select value={defaultStatus} onChange={(e) => setDefaultStatus(e.target.value)}>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 6 }}>
                <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={downloadImages} onChange={(e) => setDownloadImages(e.target.checked)} />
                  Copy images into our storage (recommended)
                </label>
              </div>
              <div>
                <label className="small">Stock belongs to</label>
                <select value={stockOwner} onChange={(e) => setStockOwner(e.target.value)}>
                  <option value="manual">MrsMuraari stock (edited by staff)</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} (supplier stock, kept by supplier sync)</option>)}
                </select>
              </div>
            </div>
            <div>
              <input type="file" accept=".csv,.xlsx" disabled={busy} onChange={(e) => uploadPreview(e.target.files?.[0])} />
            </div>
          </div>

          {/* PREVIEW BEFORE SAVING */}
          {job?.status === 'preview' && job.preview && (
            <div className="card stack" style={{ padding: 16 }}>
              <div className="row between" style={{ flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0 }}>Import Preview — {job.originalName} (Not saved yet)</h3>
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn outline" disabled={busy} onClick={() => setJob(null)}>Cancel</button>
                  <button className="btn" disabled={busy} onClick={commitImport}>
                    {busy ? 'Starting...' : `Confirm & Import ${(job.preview.summary?.create ?? 0) + (job.preview.summary?.update ?? 0)} Products`}
                  </button>
                </div>
              </div>

              <div className="grid grid-4" style={{ gap: 10 }}>
                <Kpi label="Total Rows" value={job.preview.summary?.rows ?? 0} />
                <Kpi label="New Products" value={job.preview.summary?.create ?? 0} />
                <Kpi label="Updates (Deduped)" value={job.preview.summary?.update ?? 0} />
                <Kpi label="Validation Errors" value={job.preview.summary?.invalid ?? 0} />
              </div>

              {(job.preview.categories ?? []).filter((c: any) => !c.categoryId && c.key).length > 0 && (
                <div className="card stack" style={{ padding: 12, background: '#FFF8C7' }}>
                  <strong>Map Supplier Categories to MrsMuraari Categories</strong>
                  <p className="small muted" style={{ margin: 0 }}>
                    MrsMuraari&apos;s main category structure is never replaced. Map unmapped supplier categories below (saved for future imports):
                  </p>
                  <table className="table">
                    <thead><tr><th>Supplier Category</th><th>Products</th><th>Map to MrsMuraari Category</th></tr></thead>
                    <tbody>
                      {(job.preview.categories ?? []).filter((c: any) => !c.categoryId && c.key).map((uc: any) => (
                        <tr key={`${uc.source}|${uc.key}`}>
                          <td>{uc.label}</td>
                          <td>{uc.products}</td>
                          <td>
                            <select
                              value={catMapDraft[uc.label] ?? ''}
                              onChange={(e) => setCatMapDraft({ ...catMapDraft, [uc.label]: Number(e.target.value) })}
                            >
                              <option value="">-- Leave uncategorised --</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>{catLabel(c)}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Action</th>
                      <th>Category</th>
                      <th>Variants / SKUs</th>
                      <th>Images</th>
                      <th>Price</th>
                      <th>Status / Issues</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(job.preview.sample ?? []).slice(0, 50).map((p: any, idx: number) => {
                      const prices = (p.variants ?? []).map((v: any) => Number(v.price ?? 0)).filter((n: number) => n > 0);
                      const minP = prices.length ? Math.min(...prices) : 0;
                      const maxP = prices.length ? Math.max(...prices) : 0;
                      const skus = (p.variants ?? []).map((v: any) => v.sku).filter(Boolean);
                      const catMatch = (job.preview.categories ?? []).find((c: any) => `${c.source}|${c.key}` === p.categoryKey);
                      return (
                        <tr key={`${p.name}-${idx}`}>
                          <td>
                            <strong>{p.name || '(Unnamed)'}</strong>
                            <div className="small muted">{p.existingId ? `Existing #${p.existingId}` : 'New'}</div>
                          </td>
                          <td>
                            <span className={`badge ${p.action === 'create' ? 'ok' : p.action === 'update' ? 'warn' : p.action === 'error' ? 'err' : ''}`}>
                              {String(p.action ?? '').toUpperCase()}
                            </span>
                          </td>
                          <td>
                            {catMatch?.categoryId
                              ? <span className="badge ok">{catMatch.categoryPath || catMatch.label}</span>
                              : p.category
                                ? <span className="badge warn">Unmapped: {p.category}</span>
                                : <span className="small muted">None</span>}
                          </td>
                          <td className="small">{skus.length} ({skus.slice(0, 3).join(', ')}{skus.length > 3 ? '...' : ''})</td>
                          <td>{p.imageCount ?? 0}</td>
                          <td>{inr(minP)}{maxP > minP ? ` - ${inr(maxP)}` : ''}</td>
                          <td className="small">
                            {p.errors?.length > 0 && <span className="badge err">{p.errors[0]}</span>}
                            {(!p.errors || p.errors.length === 0) && p.warnings?.length > 0 && <span className="badge warn">{p.warnings[0]}</span>}
                            {(!p.errors || p.errors.length === 0) && (!p.warnings || p.warnings.length === 0) && <span className="badge ok">Ready</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PROGRESS & RESULTS */}
          {job && job.status !== 'preview' && (
            <div className="card stack" style={{ padding: 16 }}>
              <div className="row between">
                <div>
                  <strong>Job #{job.id}</strong> · <span className={`badge ${statusTone(job.status)}`}>{job.status}</span>
                  {job.originalName && <span className="small muted"> · {job.originalName}</span>}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  {job.failed > 0 && (
                    <DownloadButton path={`admin/catalog/import/${job.id}/failed`} label="Download Failed CSV" />
                  )}
                  {job.status === 'completed' && Array.isArray(job.createdIds) && job.createdIds.length > 0 && (
                    <button className="btn outline" disabled={busy} onClick={() => rollbackJob(job.id)}>Undo / Rollback</button>
                  )}
                </div>
              </div>

              <div style={{ background: '#eee', borderRadius: 6, height: 10, overflow: 'hidden' }}>
                <div style={{ width: `${pct}%`, background: 'var(--brand, #240E4E)', height: '100%', transition: 'width 0.3s' }} />
              </div>

              <div className="grid grid-4" style={{ gap: 10 }}>
                <Kpi label="Processed" value={`${job.processed ?? 0} / ${job.totalRows ?? 0}`} />
                <Kpi label="Created" value={job.created ?? 0} />
                <Kpi label="Updated" value={job.updated ?? 0} />
                <Kpi label="Failed" value={job.failed ?? 0} />
              </div>

              {Array.isArray(job.errors) && job.errors.length > 0 && (
                <details className="small">
                  <summary>Show {job.errors.length} error(s)</summary>
                  <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>
                    {job.errors.slice(0, 100).map((e: any) => `Row ${e.row}: ${e.error}`).join('\n')}
                  </pre>
                </details>
              )}

              {failedEditRows.length > 0 && (
                <div className="stack" style={{ marginTop: 8 }}>
                  <div className="row between">
                    <strong>Correct & Re-import Failed Products ({failedEditRows.length})</strong>
                    <button className="btn" disabled={busy} onClick={retryFailed}>Retry Corrected Rows</button>
                  </div>
                  <p className="small muted" style={{ margin: 0 }}>
                    Successful products are already saved and will not be duplicated. Edit the failed rows below and click Retry.
                  </p>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="table">
                      <thead><tr><th>Row</th><th>Error</th><th>Name</th><th>SKU</th><th>Price</th><th>MRP</th><th>Stock</th></tr></thead>
                      <tbody>
                        {failedEditRows.slice(0, 50).map((fr, idx) => (
                          <tr key={`${fr.row}-${idx}`}>
                            <td>{fr.row}</td>
                            <td className="small" style={{ color: '#b91c1c' }}>{fr.error}</td>
                            {(['name', 'sku', 'price', 'mrp', 'stock'] as const).map((field) => (
                              <td key={field}>
                                <input
                                  value={fr.data[field] ?? fr.data[field.toUpperCase()] ?? ''}
                                  onChange={(e) => {
                                    const next = [...failedEditRows];
                                    next[idx] = { ...fr, data: { ...fr.data, [field]: e.target.value } };
                                    setFailedEditRows(next);
                                  }}
                                  style={{ minWidth: 90 }}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ─────────── TAB 2: SUPPLIER API IMPORT ─────────── */}
      {tab === 'supplier' && (
        <div className="card stack" style={{ padding: 16 }}>
          <div className="row between" style={{ flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0 }}>Supplier API Import & Stock Sync</h3>
              <p className="small muted" style={{ margin: 0 }}>
                Supplier categories auto-map to MrsMuraari categories. Supplier stock (<code>SUPPLIER</code> offers) is kept strictly separate from manual <code>FIRST_PARTY</code> inventory.
              </p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <select value={selectedSupplier ?? ''} onChange={(e) => setSelectedSupplier(Number(e.target.value))}>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.adapter})</option>
                ))}
              </select>
              <button className="btn outline" disabled={busy || !selectedSupplier} onClick={syncSupplier}>Sync Stock & Prices</button>
            </div>
          </div>

          <div className="row" style={{ gap: 8 }}>
            <input value={supSearch} onChange={(e) => setSupSearch(e.target.value)} placeholder="Search supplier catalogue..." style={{ maxWidth: 320 }} />
            <button className="btn" disabled={busy || !selectedSupplier} onClick={() => browseSupplier(1)}>Browse Supplier Catalogue</button>
            {supSelectedIds.length > 0 && (
              <button className="btn" disabled={busy} onClick={importFromSupplier}>Import {supSelectedIds.length} Selected</button>
            )}
          </div>

          {supCatalog?.items && (
            <table className="table">
              <thead><tr><th></th><th>Product</th><th>Supplier Category</th><th>Cost / MRP</th><th>Stock</th><th>Status</th></tr></thead>
              <tbody>
                {supCatalog.items.map((it: any) => (
                  <tr key={it.externalId}>
                    <td>
                      <input
                        type="checkbox"
                        checked={supSelectedIds.includes(it.externalId)}
                        onChange={(e) =>
                          setSupSelectedIds(e.target.checked ? [...supSelectedIds, it.externalId] : supSelectedIds.filter((x) => x !== it.externalId))
                        }
                      />
                    </td>
                    <td><strong>{it.name}</strong><div className="small muted">ID: {it.externalId}</div></td>
                    <td>{it.categoryName || '—'}</td>
                    <td>{inr(it.cost)} / {it.mrp ? inr(it.mrp) : '—'}</td>
                    <td>{it.stock}</td>
                    <td>{it.imported ? <span className="badge ok">Imported ({it.imported.approvalStatus})</span> : <span className="badge">New</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ─────────── TAB 3: LEGACY DB BACKUP (.sql) ─────────── */}
      {tab === 'legacy' && (
        <div className="card stack" style={{ padding: 16 }}>
          <h3 style={{ margin: 0 }}>Existing Website Database Backup Import (.sql)</h3>
          <p className="small muted" style={{ margin: 0 }}>
            Safely parses your CodeIgniter/PHP MySQL <code>.sql</code> backup file without modifying the original backup or live database. Preserves existing product IDs, variant IDs, and order relationships.
          </p>
          <div>
            <input type="file" accept=".sql" disabled={busy} onChange={(e) => uploadLegacySql(e.target.files?.[0])} />
          </div>

          {legacyJob?.preview && (
            <div className="stack">
              <div className="grid grid-4" style={{ gap: 10 }}>
                <Kpi label="Products in Backup" value={legacyJob.preview.totalProducts} />
                <Kpi label="Variants in Backup" value={legacyJob.preview.totalVariants} />
                <Kpi label="New (Preserving IDs)" value={legacyJob.preview.newProducts} />
                <Kpi label="Existing ID Conflicts" value={legacyJob.preview.existingConflicts} />
              </div>
              {legacyJob.status === 'preview' && (
                <div className="row between">
                  <label className="row small" style={{ gap: 6 }}>
                    <input type="checkbox" checked={overwriteExisting} onChange={(e) => setOverwriteExisting(e.target.checked)} />
                    Overwrite existing products with matching IDs (off by default for safety)
                  </label>
                  <button className="btn" disabled={busy} onClick={commitLegacySql}>Confirm & Import Backup</button>
                </div>
              )}
              {legacyJob.status === 'completed' && (
                <div className="alert ok">
                  Backup import completed: {legacyJob.created} created, {legacyJob.updated} updated, {legacyJob.warnings} skipped, {legacyJob.failed} errors.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ─────────── TAB 4: HISTORY & CATEGORY MAPPINGS ─────────── */}
      {tab === 'history' && (
        <div className="grid grid-2" style={{ gap: 16 }}>
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Recent Import Jobs</h3>
            <table className="table">
              <thead><tr><th>ID</th><th>Source</th><th>Status</th><th>Results</th><th>Actions</th></tr></thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td>#{j.id}<div className="small muted">{dateTime(j.createdAt)}</div></td>
                    <td>{j.source}<div className="small muted">{j.originalName || j.filename}</div></td>
                    <td><span className={`badge ${statusTone(j.status)}`}>{j.status}</span></td>
                    <td className="small">+{j.created} / ~{j.updated} / !{j.failed}</td>
                    <td className="row" style={{ gap: 6 }}>
                      <button className="btn outline small" onClick={() => { setJob(j); setTab('file'); }}>Open</button>
                      {j.status === 'completed' && Array.isArray(j.createdIds) && j.createdIds.length > 0 && (
                        <button className="btn outline small" onClick={() => rollbackJob(j.id)}>Rollback</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Saved Category Mappings</h3>
            <table className="table">
              <thead><tr><th>Source</th><th>Supplier Category</th><th>MrsMuraari Category</th><th></th></tr></thead>
              <tbody>
                {mappings.map((m) => (
                  <tr key={m.id}>
                    <td>{m.source}</td>
                    <td>{m.externalName}</td>
                    <td>{m.category?.name}</td>
                    <td>
                      <button
                        className="btn outline small"
                        onClick={async () => {
                          await call(`admin/catalog/import/category-mappings/${m.id}`, { method: 'DELETE' });
                          loadMeta();
                        }}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
                {!mappings.length && <tr><td colSpan={4} className="small muted">No custom category mappings saved yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
