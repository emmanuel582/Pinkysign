import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Building2, Edit3, FileText, Loader2, Plus, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { api, ENTITY_TYPES, type ClientEntity } from '../lib/api';
import { EmptyState, Modal, PxxlPageHeader, Select, Spinner, TableFrame } from '../components/ui';
import { BulkEntities } from '../components/BulkIcons';

export default function Entities() {
  const [rows, setRows] = useState<ClientEntity[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<ClientEntity | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', entity_type: 'Company', abn_acn: '', tax_ref: '', notes: '' });
  const [addContactFor, setAddContactFor] = useState<ClientEntity | null>(null);
  const [cForm, setCForm] = useState({ name: '', email: '', role_title: 'Director', phone: '' });
  const [syncing, setSyncing] = useState(false);

  const syncXero = async () => {
    setSyncing(true);
    try {
      const r = await api<{ source: string; entitiesAdded: number; entitiesUpdated: number; contactsAdded: number }>('/integrations/xero/sync', { method: 'POST' });
      toast.success(`Synced ${r.entitiesAdded + r.entitiesUpdated} clients from ${r.source}`);
      load();
    } catch (e: any) { toast.error(e.message); }
    finally { setSyncing(false); }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await api<ClientEntity[]>(`/entities${q ? `?q=${encodeURIComponent(q)}` : ''}`)); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, [q]);

  useEffect(() => { const t = setTimeout(load, 150); return () => clearTimeout(t); }, [load]);

  const openNew = () => { setEditing('new'); setForm({ name: '', entity_type: 'Company', abn_acn: '', tax_ref: '', notes: '' }); };
  const openEdit = (ce: ClientEntity) => { setEditing(ce); setForm({ name: ce.name, entity_type: ce.entity_type, abn_acn: ce.abn_acn || '', tax_ref: ce.tax_ref || '', notes: ce.notes || '' }); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing === 'new') await api('/entities', { method: 'POST', body: form });
      else if (editing) await api(`/entities/${editing.id}`, { method: 'PUT', body: form });
      toast.success(editing === 'new' ? 'Client entity added' : 'Entity updated');
      setEditing(null);
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  const addContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addContactFor) return;
    try {
      await api('/contacts', { method: 'POST', body: { ...cForm, company: addContactFor.name, entity_id: addContactFor.id } });
      toast.success(`Added ${cForm.name} to ${addContactFor.name}`);
      setAddContactFor(null);
      setCForm({ name: '', email: '', role_title: 'Director', phone: '' });
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  const del = async (ce: ClientEntity) => {
    if (!confirm(`Delete client entity "${ce.name}"? Linked envelopes will remain intact.`)) return;
    await api(`/entities/${ce.id}`, { method: 'DELETE' });
    toast.success('Entity removed');
    load();
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader
        icon={BulkEntities}
        title="Clients"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/contacts" className="btn-secondary btn-sm">Contacts</Link>
            <button className="btn-secondary btn-sm" onClick={syncXero} disabled={syncing}>
              {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Sync Xero / XPM
            </button>
            <button className="btn-primary btn-sm" onClick={openNew}>
              <Plus size={14} /> Add Client
            </button>
          </div>
        }
      />

      <TableFrame
        search={q}
        onSearch={setQ}
        searchPlaceholder="Search clients..."
        toolbar={<span className="text-xs text-soft shrink-0">{rows.length}</span>}
      >
        {loading ? (
          <div className="grid place-items-center py-20"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BulkEntities}
            title="No clients"
            action={<button className="btn-primary btn-sm" onClick={syncXero}><RefreshCw size={14} /> Sync from Xero</button>}
          />
        ) : (
          <div className="divide-y divide-line">
            {rows.map((ce) => {
              const primaryEmail = ce.contacts?.[0]?.email || '';
              return (
                <div key={ce.id} className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-white/[0.02] transition">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-soft">
                      <Building2 size={15} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-medium text-fg truncate">{ce.name}</span>
                        <span className="chip shrink-0">{ce.entity_type}</span>
                      </div>
                      {primaryEmail && (
                        <div className="text-[12px] text-soft truncate mt-0.5">{primaryEmail}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Link to={`/documents?entity_id=${ce.id}`} className="btn-secondary btn-sm">
                      <FileText size={13} /> {ce.envelopes_count || 0}
                    </Link>
                    <button className="btn-secondary btn-sm" onClick={() => setAddContactFor(ce)}>
                      <UserPlus size={13} /> Signer
                    </button>
                    <button className="btn-icon" onClick={() => openEdit(ce)} title="Edit"><Edit3 size={14} /></button>
                    <button className="btn-icon hover:!text-danger" onClick={() => del(ce)} title="Delete"><Trash2 size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </TableFrame>

      {/* Add/Edit Client Modal */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add Client' : 'Edit Client'}
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setEditing(null)}>Cancel</button>
            <button form="entity-form" type="submit" className="btn-primary btn-sm">Save</button>
          </>
        }
      >
        <form id="entity-form" onSubmit={save} className="space-y-4">
          <div>
            <label className="label">Client legal name</label>
            <input className="input-line" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Entity type</label>
              <Select
                value={form.entity_type}
                onChange={(v) => setForm((f) => ({ ...f, entity_type: v }))}
                options={ENTITY_TYPES.map((t) => ({ value: t, label: t }))}
                className="w-full"
              />
            </div>
            <div>
              <label className="label">ABN / ACN</label>
              <input className="input-line" value={form.abn_acn} onChange={(e) => setForm((f) => ({ ...f, abn_acn: e.target.value }))} />
            </div>
          </div>
          <div>
            <label className="label">Client code</label>
            <input className="input-line" value={form.tax_ref} onChange={(e) => setForm((f) => ({ ...f, tax_ref: e.target.value }))} />
          </div>
          <div>
            <label className="label">Notes</label>
            <input className="input-line" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
        </form>
      </Modal>

      {/* Add Director/Trustee Contact Modal */}
      <Modal
        open={!!addContactFor}
        onClose={() => setAddContactFor(null)}
        title={`Add signer to ${addContactFor?.name}`}
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setAddContactFor(null)}>Cancel</button>
            <button form="ent-contact-form" type="submit" className="btn-primary btn-sm">Add Signer</button>
          </>
        }
      >
        <form id="ent-contact-form" onSubmit={addContact} className="space-y-4">
          <div><label className="label">Full name</label><input className="input-line" required value={cForm.name} onChange={(e) => setCForm((f) => ({ ...f, name: e.target.value }))} /></div>
          <div><label className="label">Email</label><input type="email" className="input-line" required value={cForm.email} onChange={(e) => setCForm((f) => ({ ...f, email: e.target.value }))} /></div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label className="label">Role</label><input className="input-line" value={cForm.role_title} onChange={(e) => setCForm((f) => ({ ...f, role_title: e.target.value }))} /></div>
            <div><label className="label">Mobile</label><input className="input-line" value={cForm.phone} onChange={(e) => setCForm((f) => ({ ...f, phone: e.target.value }))} /></div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
