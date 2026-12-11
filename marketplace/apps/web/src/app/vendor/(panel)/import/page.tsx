'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { PageHead } from '@/components/admin/kit';

export default function VendorImport() {
  const [job, setJob] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!job || ['completed', 'failed'].includes(job.status)) return;
    const t = setInterval(() => call(`vendor/products/import/${job.id}`).then(setJob).catch(() => {}), 2500);
    return () => clearInterval(t);
  }, [job]);
  const upload = async (f: File | undefined) => {
    if (!f) return; const fd = new FormData(); fd.append('file', f); setBusy(true); setErr(null);
    try { setJob(await call('vendor/products/import', { form: fd })); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title="Bulk upload" />
      <div className="card stack" style={{ padding: 16, maxWidth: 720 }}>
        <p className="small">Upload a CSV or XLSX file with one row per size/colour. Existing SKUs are updated; new SKUs create products, which are reviewed before going live.</p>
        <p className="small muted">Columns: handle, name, category, description, sku, size, color, mrp, price, stock, image. Ask support for a template if needed.</p>
        <input type="file" accept=".csv,.xlsx" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} />
        {err && <div className="alert error">{err}</div>}
        {job && (
          <div className="card" style={{ padding: 12 }}>
            <div>Upload #{job.id} · <strong>{job.status}</strong></div>
            <div className="small">Rows {job.processed ?? 0}/{job.totalRows ?? '?'} · Created {job.created ?? 0} · Updated {job.updated ?? 0} · Failed {job.failed ?? 0}</div>
            {Array.isArray(job.errors) && job.errors.length > 0 && <details className="small"><summary>Show errors</summary><pre style={{ whiteSpace: 'pre-wrap' }}>{job.errors.slice(0, 100).map((e: any) => `Row ${e.row}: ${e.error ?? e.message}`).join('\n')}</pre></details>}
          </div>
        )}
      </div>
    </>
  );
}
