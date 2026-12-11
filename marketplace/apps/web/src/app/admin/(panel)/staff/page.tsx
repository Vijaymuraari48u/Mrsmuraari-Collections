'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { DataTable, PageHead, FormModal, cell, useLoad } from '@/components/admin/kit';
import { dateTime, label } from '@/lib/format';

export default function Staff() {
  const { data: roles, reload: reloadRoles } = useLoad<any[]>('admin/roles');
  const { data: perms } = useLoad<string[]>('admin/permissions');
  const [k, setK] = useState(0);
  const [staff, setStaff] = useState<any>(undefined);
  const [role, setRole] = useState<any>(undefined);
  const roleOpts = (roles ?? []).map((r) => [String(r.id), r.name] as [string, string]);
  return (
    <div className="stack" style={{ gap: 32 }}>
      <div>
        <PageHead title="Staff"><button className="btn" onClick={() => setStaff(null)}>+ Add staff</button></PageHead>
        <DataTable endpoint="admin/staff" reloadKey={k}
          actions={[
            { label: 'Edit', onClick: (r) => setStaff({ ...r, roleId: r.role?.id }) },
            { label: 'Unlock', show: (r) => r.lockedUntil && new Date(r.lockedUntil) > new Date(), onClick: async (r, reload) => { await call(`admin/staff/${r.id}`, { method: 'PUT', body: { unlock: true } }); reload(); } },
          ]}
          columns={[{ key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'role.name', label: 'Role' }, { key: 'status', label: 'Status', render: cell.badge('status') },
            { key: 'lastLoginAt', label: 'Last login', render: (r) => (r.lastLoginAt ? dateTime(r.lastLoginAt) : 'Never') },
            { key: 'lockedUntil', label: 'Locked', render: (r) => (r.lockedUntil && new Date(r.lockedUntil) > new Date() ? <span className="badge bad">Until {dateTime(r.lockedUntil)}</span> : '') }]} />
      </div>
      <div>
        <PageHead title="Roles & permissions"><button className="btn outline" onClick={() => setRole(null)}>+ Add role</button></PageHead>
        <table className="t card"><thead><tr><th>Role</th><th>Code</th><th>Staff</th><th>Permissions</th><th /></tr></thead>
          <tbody>{(roles ?? []).map((r) => (
            <tr key={r.id}><td>{r.name}</td><td><code>{r.code}</code></td><td>{r._count?.admins ?? 0}</td>
              <td className="small">{(r.permissions ?? []).includes('*') ? 'Everything' : `${(r.permissions ?? []).length} permissions`}</td>
              <td style={{ whiteSpace: 'nowrap' }}><button className="btn small ghost" onClick={() => setRole(r)}>Edit</button>
                {!r._count?.admins && <button className="btn small ghost" style={{ color: 'var(--bad)' }} onClick={async () => { if (confirm(`Delete role ${r.name}?`)) { await call(`admin/roles/${r.id}`, { method: 'DELETE' }); reloadRoles(); } }}>Delete</button>}</td></tr>
          ))}</tbody></table>
      </div>

      {staff !== undefined && (
        <FormModal title={staff ? 'Edit staff' : 'Add staff'} initial={staff ?? { status: 'active' }} onClose={() => setStaff(undefined)}
          fields={[{ key: 'name', label: 'Name', required: true }, ...(staff ? [] : [{ key: 'email', label: 'Email', required: true }]),
            { key: 'roleId', label: 'Role', type: 'select' as const, options: roleOpts, required: true, numeric: true },
            ...(staff ? [{ key: 'status', label: 'Status', type: 'select' as const, options: ['active', 'inactive'] }] : []),
            { key: 'password', label: staff ? 'New password (leave blank to keep)' : 'Password', type: 'password' as const, required: !staff, help: 'At least 8 characters.' }]}
          onSubmit={async (v) => {
            const body = { ...v }; if (!body.password) delete body.password;
            await call(staff ? `admin/staff/${staff.id}` : 'admin/staff', { method: staff ? 'PUT' : 'POST', body }); setK(k + 1);
          }} />
      )}
      {role !== undefined && <RoleModal role={role} perms={perms ?? []} onClose={() => setRole(undefined)} onSaved={reloadRoles} />}
    </div>
  );
}

function RoleModal({ role, perms, onClose, onSaved }: { role: any; perms: string[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(role?.name ?? ''); const [code, setCode] = useState(role?.code ?? '');
  const [sel, setSel] = useState<string[]>(role?.permissions ?? []);
  const [err, setErr] = useState<string | null>(null);
  const groups = perms.reduce<Record<string, string[]>>((g, p) => { const [a] = p.split('.'); (g[a] ??= []).push(p); return g; }, {});
  const save = async () => {
    try { await call(role ? `admin/roles/${role.id}` : 'admin/roles', { method: role ? 'PUT' : 'POST', body: role ? { name, permissions: sel } : { name, code, permissions: sel } }); onSaved(); onClose(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const all = sel.includes('*');
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal stack">
        <div className="row between"><h2 style={{ margin: 0 }}>{role ? `Role: ${role.name}` : 'New role'}</h2><button className="btn small ghost" onClick={onClose}>✕</button></div>
        {err && <div className="alert error">{err}</div>}
        <div className="grid grid-2"><label className="fld"><span className="lbl">Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
          {!role && <label className="fld"><span className="lbl">Code</span><input value={code} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} /></label>}</div>
        {all ? <div className="alert info">This role has full access (<code>*</code>).</div> : (
          <div className="grid grid-2">{Object.entries(groups).map(([g, ps]) => (
            <div key={g}><strong>{label(g)}</strong>{ps.map((p) => <label key={p} className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={sel.includes(p)} onChange={(e) => setSel(e.target.checked ? [...sel, p] : sel.filter((x) => x !== p))} />{label(p.split('.')[1])}</label>)}</div>
          ))}</div>
        )}
        <div className="row"><button className="btn" onClick={save}>Save role</button><button className="btn ghost" onClick={onClose}>Cancel</button></div>
      </div>
    </div>
  );
}
