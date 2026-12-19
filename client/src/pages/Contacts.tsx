import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, Edit3, Loader2, Plus, RefreshCw, Trash2, Upload, Users } from 'lucide-react';
import { api } from '../lib/api';
import { Avatar, EmptyState, Modal, PxxlPageHeader, Spinner, TableFrame } from '../components/ui';
import { BulkContacts } from '../components/BulkIcons';

export default function Contacts() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState({ name: '', email: '', company: '', phone: '' });
  const [syncingXero, setSyncingXero] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await api(`/contacts${q ? `?q=${encodeURIComponent(q)}` : ''}`)); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, [q]);

  useEffect(() => { const t = setTimeout(load, 150); return () => clearTimeout(t); }, [load]);

  const openNew = () => { setEditing('new'); setForm({ name: '', email: '', company: '', phone: '' }); };
  const openEdit = (c: any) => { setEditing(c); setForm({ name: c.name, email: c.email, company: c.company || '', phone: c.phone || '' }); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing === 'new') await api('/contacts', { method: 'POST', body: form });
      else await api(`/contacts/${editing.id}`, { method: 'PUT', body: form });
      toast.success(editing === 'new' ? 'Contact added' : 'Contact updated');
      setEditing(null);
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  const del = async (c: any) => {
    if (!confirm(`Remove ${c.name} from contacts?`)) return;
    await api(`/contacts/${c.id}`, { method: 'DELETE' });
    toast.success('Contact removed');
    load();
  };

  const importCsv = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const lines = String(reader.result || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) { toast.error('CSV needs a header row and at least one contact'); return; }
      const contacts = lines.slice(1).map((line) => {
        const c = line.split(',').map((s) => s.replace(/^"|"$/g, '').trim());
        return { name: c[0] || '', email: c[1] || '', company: c[2] || '', phone: c[3] || '' };
      });
      try {
        const r = await api<{ added: number; skipped: number }>('/contacts/import', { method: 'POST', body: { contacts } });
        toast.success(`Imported ${r.added} contact${r.added === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} skipped)` : ''}`);
        load();
      } catch (e: any) { toast.error(e.message); }
    };
    reader.readAsText(file);
  };

  const syncXero = async () => {
    setSyncingXero(true);
    try {
      const r = await api<{ added: number; updated: number; total: number }>('/contacts/sync-xero', { method: 'POST' });
      toast.success(`Xero sync complete: ${r.added} added, ${r.updated} updated`);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSyncingXero(false);
    }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader
        icon={BulkContacts}
        title="Contacts"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-secondary btn-sm" onClick={syncXero} disabled={syncingXero}>
              {syncingXero ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Sync Xero / XPM
            </button>
            <label className="btn-secondary btn-sm cursor-pointer">
              <Upload size={13} /> Import CSV
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => importCsv(e.target.files?.[0])} />
            </label>
            <a href="/api/contacts/export.csv" className="btn-secondary btn-sm">
              <Download size={13} /> Export
            </a>
            <button className="btn-primary btn-sm" onClick={openNew}><Plus size={14} /> Add Contact</button>
          </div>
        }
      />

      <TableFrame
        search={q}
        onSearch={setQ}
        searchPlaceholder="Search name, email, or company..."
        toolbar={<span className="text-xs text-soft">{rows.length} contact{rows.length === 1 ? '' : 's'}</span>}
      >
        {loading ? (
          <div className="grid place-items-center py-20"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BulkContacts}
            title="No contacts"
            action={<button className="btn-primary btn-sm" onClick={syncXero}><RefreshCw size={14} /> Sync from Xero</button>}
          />
        ) : (
          <div className="divide-y divide-line">
            {rows.map((c) => (
              <div key={c.id} className="px-5 py-3 flex items-center gap-3 hover:bg-white/[0.025] transition">
                <Avatar name={c.name} size={32} />
                <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span className="text-[13.5px] font-medium text-fg truncate">{c.name}</span>
                  <span className="text-[12px] text-soft truncate">{c.email}</span>
                </div>
                <button className="btn-icon" onClick={() => openEdit(c)} title="Edit"><Edit3 size={14} /></button>
                <button className="btn-icon hover:!text-danger" onClick={() => del(c)} title="Delete"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </TableFrame>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add contact' : 'Edit contact'}
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setEditing(null)}>Cancel</button>
            <button form="contact-form" type="submit" className="btn-primary btn-sm">Save</button>
          </>
        }
      >
        <form id="contact-form" onSubmit={save} className="space-y-3">
          <div><label className="label">Full name</label><input className="input" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></div>
          <div><label className="label">Email</label><input type="email" className="input" required value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></div>
          <div><label className="label">Company</label><input className="input" value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))} /></div>
          <div><label className="label">Phone</label><input className="input" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></div>
        </form>
      </Modal>
    </div>
  );
}
