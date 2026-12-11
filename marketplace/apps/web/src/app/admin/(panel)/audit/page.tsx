'use client';
import { DataTable, PageHead, cell } from '@/components/admin/kit';

export default function Audit() {
  return (
    <>
      <PageHead title="Audit log" />
      <DataTable endpoint="admin/audit" filters={[{ key: 'action', label: 'Action contains' }, { key: 'entity', label: 'Entity' }, { key: 'actorType', label: 'Actor type', type: 'select', options: ['admin', 'vendor', 'affiliate', 'customer', 'system'] }, { key: 'actorId', label: 'Actor ID' }]}
        columns={[
          { key: 'createdAt', label: 'Time', render: cell.date('createdAt') }, { key: 'actor', label: 'Actor', render: (r) => `${r.actorType}${r.actorId ? ` #${r.actorId}` : ''}` },
          { key: 'action', label: 'Action' }, { key: 'entity', label: 'Entity', render: (r) => `${r.entity ?? ''}${r.entityId ? ` #${r.entityId}` : ''}` }, { key: 'ip', label: 'IP' },
          { key: 'after', label: 'Details', render: (r) => (r.after || r.before ? <details className="small"><summary>View</summary><pre style={{ whiteSpace: 'pre-wrap', maxWidth: 480 }}>{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre></details> : '') },
        ]} />
    </>
  );
}
