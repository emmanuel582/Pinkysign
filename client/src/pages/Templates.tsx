import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { Check, Copy, ExternalLink, FileSpreadsheet, FileText, Globe2, LayoutTemplate, Loader2, PenLine, Plus, Send, Trash2 } from 'lucide-react';
import { api, type Envelope } from '../lib/api';

type BundleTemplate = {
  id: string;
  name: string;
  subject: string;
  body: string;
  tags: string;
  category: string;
  created_at?: string;
};

const TEMPLATE_CATEGORIES = [
  'Tax Return',
  'BAS / IAS',
  'Engagement Letter',
  'ASIC / Corporate',
  'Financial Statements',
  'ATO Authority',
  'Trust Deed',
  'Payroll / HR',
  'General',
];
import { EmptyState, Modal, PxxlPageHeader, Select, Spinner, TableFrame } from '../components/ui';
import { UploadModal } from '../components/Layout';

export default function Templates() {
  const nav = useNavigate();
  const [tab, setTab] = useState<'bundle' | 'pdf'>('bundle');
  const [rows, setRows] = useState<Envelope[]>([]);
  const [bundleTpls, setBundleTpls] = useState<BundleTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<'template' | 'send'>('template');
  const [activeBundleTpl, setActiveBundleTpl] = useState<BundleTemplate | null>(null);
  const [uploading, setUploading] = useState(false);

  const [useTpl, setUseTpl] = useState<Envelope | null>(null);
  const [useTitle, setUseTitle] = useState('');
  const [useMsg, setUseMsg] = useState('');
  const [usePeople, setUsePeople] = useState<{ id: string; role_name: string; role: string; name: string; email: string }[]>([]);
  const [sending, setSending] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  // Create / Edit FuseSign Bundle Template modal
  const [editBt, setEditBt] = useState<Partial<BundleTemplate> | null>(null);
  const [savingBt, setSavingBt] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pdfs, bts] = await Promise.all([
        api<Envelope[]>(`/envelopes?template=1${q ? `&q=${encodeURIComponent(q)}` : ''}`),
        api<BundleTemplate[]>('/bundle-templates'),
      ]);
      setRows(pdfs);
      setBundleTpls(bts);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => { const t = setTimeout(load, 150); return () => clearTimeout(t); }, [load]);

  const filteredBundleTpls = bundleTpls.filter((t) => {
    if (!q.trim()) return true;
    const s = q.toLowerCase();
    return t.name.toLowerCase().includes(s) || (t.subject || '').toLowerCase().includes(s) || (t.category || '').toLowerCase().includes(s) || (t.tags || '').toLowerCase().includes(s);
  });

  const handleUpload = async (payload: { files: File[]; title: string; category: string; entity_id: string }) => {
    setUploading(true);
    try {
      const fd = new FormData();
      payload.files.forEach((f) => fd.append('files', f));
      if (uploadMode === 'template') fd.append('is_template', '1');
      if (payload.title.trim()) fd.append('title', payload.title.trim());
      else if (activeBundleTpl) fd.append('title', activeBundleTpl.subject || activeBundleTpl.name);
      if (payload.category) fd.append('category', payload.category);
      else if (activeBundleTpl?.category) fd.append('category', activeBundleTpl.category);
      if (payload.entity_id) fd.append('entity_id', payload.entity_id);
      const env = await api<Envelope>('/envelopes', { body: fd });
      if (activeBundleTpl && uploadMode === 'send') {
        await api(`/envelopes/${env.id}`, {
          method: 'PUT',
          body: {
            title: payload.title.trim() || activeBundleTpl.subject || activeBundleTpl.name,
            message: activeBundleTpl.body || '',
            category: payload.category || activeBundleTpl.category || 'General',
            tags: activeBundleTpl.tags || '',
          },
        });
      }
      setUploadOpen(false);
      setActiveBundleTpl(null);
      nav(`/prepare/${env.id}`);
    } catch (e: any) { toast.error(e.message); }
    finally { setUploading(false); }
  };

  const openUse = (t: Envelope) => {
    setUseTpl(t);
    setUseTitle(t.title);
    setUseMsg(t.message || '');
    setUsePeople(t.recipients.map((r) => ({ id: r.id, role_name: r.role_name || `Signer ${r.order_index}`, role: r.role, name: r.name || '', email: r.email || '' })));
  };

  const submitUse = async (sendNow: boolean) => {
    if (!useTpl) return;
    setSending(true);
    try {
      const env = await api<Envelope>(`/templates/${useTpl.id}/use`, {
        method: 'POST',
        body: { title: useTitle, message: useMsg, recipients: usePeople, send: sendNow },
      });
      setUseTpl(null);
      if (sendNow) {
        toast.success('Bundle sent from template');
        nav(`/documents/${env.id}`);
      } else {
        nav(`/prepare/${env.id}`);
      }
    } catch (e: any) { toast.error(e.message); }
    finally { setSending(false); }
  };

  const togglePowerForm = async (t: Envelope) => {
    try {
      const updated = await api<Envelope>(`/templates/${t.id}/powerform`, { method: 'POST', body: { enabled: !t.powerform_slug } });
      setRows((arr) => arr.map((x) => (x.id === t.id ? { ...x, powerform_slug: updated.powerform_slug } : x)));
      toast.success(updated.powerform_slug ? 'Public signing link enabled' : 'Public signing link disabled');
    } catch (e: any) { toast.error(e.message); }
  };

  const duplicate = async (t: Envelope) => {
    try { await api(`/envelopes/${t.id}/duplicate`, { method: 'POST' }); toast.success('Template duplicated'); load(); }
    catch (e: any) { toast.error(e.message); }
  };

  const del = async (t: Envelope) => {
    if (!confirm(`Delete template "${t.title}"?`)) return;
    await api(`/envelopes/${t.id}`, { method: 'DELETE' });
    toast.success('Template deleted');
    load();
  };

  const saveBundleTemplate = async () => {
    if (!editBt?.name?.trim()) return toast.error('Template name is required');
    setSavingBt(true);
    try {
      if (editBt.id) {
        await api(`/bundle-templates/${editBt.id}`, { method: 'PUT', body: editBt });
        toast.success('Bundle template updated');
      } else {
        await api('/bundle-templates', { method: 'POST', body: editBt });
        toast.success('Bundle template created');
      }
      setEditBt(null);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSavingBt(false);
    }
  };

  const delBundleTemplate = async (bt: BundleTemplate) => {
    if (!confirm(`Delete bundle template "${bt.name}"?`)) return;
    try {
      await api(`/bundle-templates/${bt.id}`, { method: 'DELETE' });
      toast.success('Bundle template deleted');
      load();
    } catch (e: any) { toast.error(e.message); }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader
        icon={LayoutTemplate}
        title="Templates"
        action={
          <div className="flex items-center gap-2">
            <Link to="/bulk-send" className="btn-secondary btn-sm"><FileSpreadsheet size={14} /> Bulk Send</Link>
            {tab === 'bundle' ? (
              <button className="btn-primary btn-sm" onClick={() => setEditBt({ name: '', subject: '', body: '', category: 'Tax Return', tags: '' })}>
                <Plus size={14} /> New Bundle Template
              </button>
            ) : (
              <button className="btn-primary btn-sm" onClick={() => { setActiveBundleTpl(null); setUploadMode('template'); setUploadOpen(true); }}>
                <Plus size={14} /> New PDF Template
              </button>
            )}
          </div>
        }
      />

      {/* Segmented Switch: FuseSign Bundle Templates vs PDF Document Templates */}
      <div className="flex items-center gap-1.5 border-b border-line pb-2.5">
        <button
          type="button"
          onClick={() => setTab('bundle')}
          className={clsx(
            'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition',
            tab === 'bundle' ? 'bg-[var(--frame-inner)] text-fg border border-line' : 'text-muted hover:text-fg'
          )}
        >
          <LayoutTemplate size={13} />
          <span>Bundle Templates</span>
          <span className="rounded-md bg-white/[0.06] light:bg-black/[0.06] px-1.5 py-0.5 text-[10.5px] tabular-nums">{bundleTpls.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('pdf')}
          className={clsx(
            'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition',
            tab === 'pdf' ? 'bg-[var(--frame-inner)] text-fg border border-line' : 'text-muted hover:text-fg'
          )}
        >
          <FileText size={13} />
          <span>PDF Templates</span>
          <span className="rounded-md bg-white/[0.06] light:bg-black/[0.06] px-1.5 py-0.5 text-[10.5px] tabular-nums">{rows.length}</span>
        </button>
      </div>

      {tab === 'bundle' ? (
        <TableFrame search={q} onSearch={setQ} searchPlaceholder="Search bundle templates...">
          {loading ? (
            <div className="grid place-items-center py-20"><Spinner /></div>
          ) : filteredBundleTpls.length === 0 ? (
            <EmptyState
              icon={LayoutTemplate}
              title="No bundle templates"
              action={<button className="btn-primary btn-sm" onClick={() => setEditBt({ name: '', subject: '', body: '', category: 'Tax Return', tags: '' })}><Plus size={14} /> New Bundle Template</button>}
            />
          ) : (
            <div className="divide-y divide-line">
              {filteredBundleTpls.map((bt) => (
                <div key={bt.id} className="p-4 sm:px-5 hover:bg-white/[0.02] transition">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.05] light:bg-black/[0.05] text-soft">
                        <LayoutTemplate size={16} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13.5px] font-medium text-fg">{bt.name}</span>
                          {bt.category && <span className="chip">{bt.category}</span>}
                          {bt.tags && bt.tags.split(',').filter(Boolean).map((tg: string) => (
                            <span key={tg} className="rounded-full border border-line px-2 py-0.5 text-[10.5px] text-soft">{tg.trim()}</span>
                          ))}
                        </div>
                        {bt.subject && (
                          <div className="mt-0.5 text-[12px] text-muted truncate">{bt.subject}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        className="btn-primary btn-sm"
                        onClick={() => {
                          setActiveBundleTpl(bt);
                          setUploadMode('send');
                          setUploadOpen(true);
                        }}
                      >
                        <Send size={13} /> Use
                      </button>
                      <button className="btn-icon" title="Edit template" onClick={() => setEditBt(bt)}>
                        <PenLine size={14} />
                      </button>
                      <button className="btn-icon hover:!text-danger" title="Delete" onClick={() => delBundleTemplate(bt)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TableFrame>
      ) : (
        <TableFrame search={q} onSearch={setQ} searchPlaceholder="Search PDF templates...">
          {loading ? (
            <div className="grid place-items-center py-20"><Spinner /></div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No PDF templates"
              action={<button className="btn-primary btn-sm" onClick={() => { setActiveBundleTpl(null); setUploadMode('template'); setUploadOpen(true); }}><Plus size={14} /> New PDF Template</button>}
            />
          ) : (
            <div className="divide-y divide-line">
              {rows.map((t) => (
                <div key={t.id} className="p-4 sm:px-5 space-y-3 hover:bg-white/[0.02] transition">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.05] light:bg-black/[0.05] text-soft">
                        <FileText size={16} />
                      </div>
                      <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-medium text-fg truncate">{t.title}</span>
                        {t.category && <span className="chip">{t.category}</span>}
                        {t.powerform_slug && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 border border-emerald-500/25 px-2 py-0.5 text-[10.5px] font-medium text-emerald-400">
                            <Globe2 size={10} /> Public Link
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button className="btn-primary btn-sm" onClick={() => openUse(t)}><Send size={13} /> Use</button>
                      <button className="btn-secondary btn-sm" onClick={() => nav(`/bulk-send?template=${t.id}`)}><FileSpreadsheet size={13} /> Bulk CSV</button>
                      <button className="btn-secondary btn-sm" onClick={() => togglePowerForm(t)}>
                        <Globe2 size={13} /> {t.powerform_slug ? 'Disable Link' : 'Public Link'}
                      </button>
                      <button className="btn-icon" title="Edit template" onClick={() => nav(`/prepare/${t.id}`)}><PenLine size={14} /></button>
                      <button className="btn-icon" title="Duplicate" onClick={() => duplicate(t)}><Copy size={14} /></button>
                      <button className="btn-icon hover:!text-danger" title="Delete" onClick={() => del(t)}><Trash2 size={14} /></button>
                    </div>
                  </div>

                  {t.powerform_slug && (
                    <div className="ml-12 flex flex-wrap items-center gap-2 rounded-md border border-line bg-black/25 light:bg-black/[0.03] px-3 py-2 text-xs">
                      <span className="text-soft">Public self-serve URL:</span>
                      <code className="font-mono text-fg truncate flex-1">{`${window.location.origin}/form/${t.powerform_slug}`}</code>
                      <button
                        className="btn-secondary btn-sm !h-7"
                        onClick={() => {
                          navigator.clipboard.writeText(`${window.location.origin}/form/${t.powerform_slug}`);
                          setCopiedSlug(t.powerform_slug!);
                          toast.success('PowerForm URL copied');
                          setTimeout(() => setCopiedSlug(null), 1500);
                        }}
                      >
                        {copiedSlug === t.powerform_slug ? <Check size={12} className="text-success" /> : <Copy size={12} />} Copy
                      </button>
                      <Link to={`/form/${t.powerform_slug}`} className="btn-secondary btn-sm !h-7">
                        <ExternalLink size={12} /> Open
                      </Link>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </TableFrame>
      )}

      {/* Edit / New Bundle Template Modal */}
      <Modal
        open={!!editBt}
        onClose={() => !savingBt && setEditBt(null)}
        title={editBt?.id ? 'Edit Bundle Template' : 'New Bundle Template'}
        width={540}
        footer={
          <>
            <button className="btn-secondary btn-sm" disabled={savingBt} onClick={() => setEditBt(null)}>Cancel</button>
            <button className="btn-primary btn-sm" disabled={savingBt} onClick={saveBundleTemplate}>
              {savingBt ? <Loader2 size={14} className="animate-spin" /> : null} Save Template
            </button>
          </>
        }
      >
        {editBt && (
          <div className="space-y-4">
            <div>
              <label className="label">Template Name</label>
              <input className="input-line" value={editBt.name || ''} onChange={(e) => setEditBt({ ...editBt, name: e.target.value })} placeholder="e.g. Quarterly BAS" />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Category</label>
                <Select
                  value={editBt.category || 'General'}
                  onChange={(v) => setEditBt({ ...editBt, category: v })}
                  options={TEMPLATE_CATEGORIES.map((c: string) => ({ value: c, label: c }))}
                />
              </div>
              <div>
                <label className="label">Tags</label>
                <input className="input-line" value={editBt.tags || ''} onChange={(e) => setEditBt({ ...editBt, tags: e.target.value })} placeholder="#BAS, #FY26" />
              </div>
            </div>
            <div>
              <label className="label">Default Bundle Subject</label>
              <input className="input-line" value={editBt.subject || ''} onChange={(e) => setEditBt({ ...editBt, subject: e.target.value })} placeholder="Document subject line" />
            </div>
            <div>
              <label className="label">Default Message</label>
              <textarea className="textarea" rows={4} value={editBt.body || ''} onChange={(e) => setEditBt({ ...editBt, body: e.target.value })} placeholder="Default instructions for the client" />
            </div>
          </div>
        )}
      </Modal>

      {/* Use PDF Template Modal */}
      <Modal
        open={!!useTpl}
        onClose={() => !sending && setUseTpl(null)}
        title={useTpl?.title || 'Use Template'}
        width={540}
        footer={
          <>
            <button className="btn-secondary btn-sm" disabled={sending} onClick={() => submitUse(false)}>Edit Draft</button>
            <button className="btn-primary btn-sm" disabled={sending} onClick={() => submitUse(true)}>
              {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label">Document title</label>
            <input className="input-line" value={useTitle} onChange={(e) => setUseTitle(e.target.value)} />
          </div>
          <div className="space-y-2.5">
            <div className="label">Assign roles</div>
            {usePeople.map((p, idx) => (
              <div key={p.id} className="rounded-lg bg-[var(--frame-inner)] p-3 space-y-2">
                <div className="text-[11.5px] font-medium text-muted flex items-center justify-between">
                  <span>{p.role_name}</span>
                  <span className="chip capitalize">{p.role}</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <input className="input-line !text-[13px]" placeholder="Full name" value={p.name} onChange={(e) => setUsePeople((arr) => arr.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} />
                  <input type="email" className="input-line !text-[13px]" placeholder="Email address" value={p.email} onChange={(e) => setUsePeople((arr) => arr.map((x, i) => (i === idx ? { ...x, email: e.target.value } : x)))} />
                </div>
              </div>
            ))}
          </div>
          <div>
            <label className="label">Message (optional)</label>
            <textarea className="textarea" rows={2} value={useMsg} onChange={(e) => setUseMsg(e.target.value)} />
          </div>
        </div>
      </Modal>

      <UploadModal
        open={uploadOpen}
        mode={uploadMode}
        uploading={uploading}
        defaultTitle={activeBundleTpl ? (activeBundleTpl.subject || activeBundleTpl.name) : ''}
        onClose={() => { if (!uploading) { setUploadOpen(false); setActiveBundleTpl(null); } }}
        onUpload={handleUpload}
      />
    </div>
  );
}
