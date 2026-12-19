import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import {
  Archive, ArchiveRestore, Bell, Copy, Download, FilePlus2, FileText, LayoutGrid, LayoutTemplate, List, MoreHorizontal, PenLine, Trash2, XCircle,
} from 'lucide-react';
import { ACCOUNTING_CATEGORIES, api, timeAgo, type BundleTag, type Envelope } from '../lib/api';
import { Avatar, EmptyState, Modal, PxxlFolderCard, PxxlPageHeader, Select, Spinner, StatusBadge, TableFrame } from '../components/ui';
import { BulkDocuments } from '../components/BulkIcons';
import { UploadModal } from '../components/Layout';

const TABS = [
  { id: 'all', label: 'Active & All' },
  { id: 'waiting', label: 'Awaiting Signature' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'draft', label: 'Drafts' },
  { id: 'completed', label: 'Completed' },
  { id: 'archived', label: 'Archived' },
];

export default function Documents() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const status = sp.get('status') || 'all';
  const entityId = sp.get('entity_id') || '';
  const [category, setCategory] = useState('all');
  const [tagFilter, setTagFilter] = useState('');
  const [allTags, setAllTags] = useState<BundleTag[]>([]);
  const [q, setQ] = useState(sp.get('q') || '');
  const [sort, setSort] = useState('updated');
  const [rows, setRows] = useState<Envelope[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<Envelope | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    api<BundleTag[]>('/tags').then(setAllTags).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        status,
        sort,
        ...(category !== 'all' ? { category } : {}),
        ...(tagFilter ? { tag: tagFilter } : {}),
        ...(entityId ? { entity_id: entityId } : {}),
        ...(q ? { q } : {}),
      });
      setRows(await api<Envelope[]>(`/envelopes?${params}`));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [status, q, sort, category, tagFilter, entityId]);

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [load]);

  const setTab = (id: string) => {
    const next = new URLSearchParams(sp);
    if (id === 'all') next.delete('status'); else next.set('status', id);
    setSp(next);
  };

  const remind = async (env: Envelope) => {
    setMenuId(null);
    try {
      const r = await api<{ count: number }>(`/envelopes/${env.id}/remind`, { method: 'POST', body: {} });
      toast.success(`Reminder sent to ${r.count} recipient${r.count === 1 ? '' : 's'}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const duplicate = async (env: Envelope) => {
    setMenuId(null);
    try {
      const c = await api<Envelope>(`/envelopes/${env.id}/duplicate`, { method: 'POST' });
      toast.success('Draft copy created');
      nav(`/prepare/${c.id}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const saveAsTemplate = async (env: Envelope) => {
    setMenuId(null);
    try {
      const t = await api<Envelope>(`/envelopes/${env.id}/save-as-template`, { method: 'POST', body: { title: `${env.title} (Template)` } });
      toast.success('Saved as template');
      nav(`/prepare/${t.id}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const archive = async (env: Envelope, doArchive: boolean) => {
    setMenuId(null);
    try {
      await api(`/envelopes/${env.id}/archive`, { method: 'POST', body: { archive: doArchive } });
      toast.success(doArchive ? 'Bundle archived' : 'Bundle restored');
      load();
    } catch (e: any) { toast.error(e.message); }
  };

  const del = async (env: Envelope) => {
    setMenuId(null);
    if (!confirm(`Delete "${env.title}" permanently?`)) return;
    try {
      await api(`/envelopes/${env.id}`, { method: 'DELETE' });
      toast.success('Document deleted');
      load();
    } catch (e: any) { toast.error(e.message); }
  };

  const confirmVoid = async () => {
    if (!voidTarget) return;
    try {
      await api(`/envelopes/${voidTarget.id}/void`, { method: 'POST', body: { reason: voidReason } });
      toast.success('Document voided');
      setVoidTarget(null); setVoidReason('');
      load();
    } catch (e: any) { toast.error(e.message); }
  };

  const handleUpload = async (payload: { files: File[]; title: string; category: string; entity_id: string }) => {
    setUploading(true);
    try {
      const fd = new FormData();
      payload.files.forEach((f) => fd.append('files', f));
      if (payload.title.trim()) fd.append('title', payload.title.trim());
      if (payload.category) fd.append('category', payload.category);
      if (payload.entity_id) fd.append('entity_id', payload.entity_id);
      const env = await api<Envelope>('/envelopes', { body: fd });
      setUploadOpen(false);
      nav(`/prepare/${env.id}`);
    } catch (e: any) { toast.error(e.message); }
    finally { setUploading(false); }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader
        icon={BulkDocuments}
        title="Documents"
        action={
          <button className="btn-primary btn-sm" onClick={() => setUploadOpen(true)}>
            <FilePlus2 size={14} /> New Request
          </button>
        }
      />

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={clsx(
              'px-3 py-1.5 rounded-lg text-[12px] font-medium whitespace-nowrap transition',
              status === t.id ? 'bg-card-inner text-fg' : 'text-soft hover:text-fg hover:bg-white/[0.04]'
            )}
          >
            {t.label}
          </button>
        ))}
        <Link to="/inbox" className="px-3 py-1.5 rounded-lg text-[12px] font-medium whitespace-nowrap text-soft hover:text-fg hover:bg-white/[0.04] transition">
          For My Signature
        </Link>
      </div>

      <TableFrame
        search={q}
        onSearch={setQ}
        searchPlaceholder="Search documents, clients, or signers..."
        toolbar={
          <div className="flex flex-wrap items-center gap-1">
            {allTags.length > 0 && (
              <Select
                value={tagFilter}
                onChange={setTagFilter}
                variant="ghost"
                size="sm"
                options={[{ value: '', label: 'All tags' }, ...allTags.map((t) => ({ value: t.name, label: t.name }))]}
              />
            )}
            <Select
              value={category}
              onChange={setCategory}
              variant="ghost"
              size="sm"
              options={[{ value: 'all', label: 'All categories' }, ...ACCOUNTING_CATEGORIES.map((c) => ({ value: c, label: c }))]}
            />
            <Select
              value={sort}
              onChange={setSort}
              variant="ghost"
              size="sm"
              options={[
                { value: 'updated', label: 'Last updated' },
                { value: 'created', label: 'Newest' },
                { value: 'title', label: 'Title A–Z' },
              ]}
            />
            <div className="ml-1 inline-flex items-center rounded-lg border border-line bg-[var(--frame-inner)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={clsx('grid h-6 w-6 place-items-center rounded-md transition', viewMode === 'grid' ? 'bg-white/10 light:bg-black/10 text-fg' : 'text-soft hover:text-fg')}
                title="Folder grid"
              >
                <LayoutGrid size={12} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={clsx('grid h-6 w-6 place-items-center rounded-md transition', viewMode === 'list' ? 'bg-white/10 light:bg-black/10 text-fg' : 'text-soft hover:text-fg')}
                title="Table view"
              >
                <List size={12} />
              </button>
            </div>
          </div>
        }
      >
        {loading ? (
          <div className="grid place-items-center py-20"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BulkDocuments}
            title="No documents"
            action={<button className="btn-primary btn-sm" onClick={() => setUploadOpen(true)}><FilePlus2 size={14} /> New Request</button>}
          />
        ) : viewMode === 'grid' ? (
          <div className="p-2">
            <div className="rounded-[1rem] bg-[var(--frame-outer)] p-1.5">
              <div className="overflow-hidden rounded-[0.75rem] bg-[var(--frame-inner)] p-1.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {rows.map((env) => {
                  const actionable = env.recipients.filter((r) => r.role !== 'cc');
                  const signedCount = actionable.filter((r) => r.status === 'signed').length;
                  const dotColor =
                    env.status === 'completed' ? 'bg-emerald-500/75'
                    : env.status === 'declined' || env.status === 'expired' ? 'bg-red-500/60'
                    : env.status === 'in_progress' ? 'bg-amber-400/75'
                    : 'bg-zinc-400/60';
                  return (
                    <PxxlFolderCard
                      key={env.id}
                      title={env.title}
                      previewLabel={env.category || 'Document'}
                      previewMeta={env.status === 'draft' ? `${env.recipients.length} recipients` : `${signedCount}/${actionable.length} signed`}
                      footerIcon={<BulkDocuments size={13} className="shrink-0 text-soft" />}
                      footerText={env.recipients[0]?.name || env.category || 'Document bundle'}
                      statusDot={dotColor}
                      statusTime={timeAgo(env.updated_at)}
                      onClick={() => nav(env.status === 'draft' ? `/prepare/${env.id}` : `/documents/${env.id}`)}
                      actions={
                        <>
                          {['sent', 'in_progress'].includes(env.status) && (
                            <button
                              type="button"
                              onClick={() => remind(env)}
                              className="grid h-7 w-7 place-items-center rounded-md bg-black/55 light:bg-white/90 text-white/80 light:text-zinc-700 hover:text-white light:hover:text-black transition"
                              title="Send reminder"
                            >
                              <Bell size={12} />
                            </button>
                          )}
                          {env.status === 'completed' && (
                            <a
                              href={`/api/envelopes/${env.id}/download`}
                              className="grid h-7 w-7 place-items-center rounded-md bg-black/55 light:bg-white/90 text-white/80 light:text-zinc-700 hover:text-white light:hover:text-black transition"
                              title="Download signed PDF"
                            >
                              <Download size={12} />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => del(env)}
                            className="grid h-7 w-7 place-items-center rounded-md bg-black/55 light:bg-white/90 text-white/80 light:text-zinc-700 hover:text-red-400 transition"
                            title="Delete"
                          >
                            <Trash2 size={12} />
                          </button>
                        </>
                      }
                    />
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-line">
            <div className="hidden lg:grid grid-cols-[minmax(0,1fr)_165px_115px_100px_40px] gap-3 px-5 py-2.5 text-[11px] font-medium uppercase tracking-wider text-soft">
              <span>Document</span>
              <span>Recipients</span>
              <span>Status</span>
              <span>Updated</span>
              <span />
            </div>
            {rows.map((env) => {
              const actionable = env.recipients.filter((r) => r.role !== 'cc');
              const signedCount = actionable.filter((r) => r.status === 'signed').length;
              return (
                <div
                  key={env.id}
                  className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_165px_115px_100px_40px] items-center gap-3 px-5 py-3.5 hover:bg-white/[0.025] transition"
                >
                  <Link
                    to={env.status === 'draft' ? `/prepare/${env.id}` : `/documents/${env.id}`}
                    className="flex items-center gap-3 min-w-0"
                  >
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-card-inner text-soft">
                      <BulkDocuments size={17} />
                    </div>
                    <div className="min-w-0 flex items-center gap-2 flex-wrap">
                      <span className="text-[13.5px] font-medium text-fg truncate">{env.title}</span>
                      {(env.doc_count || 1) > 1 && <span className="chip shrink-0">{env.doc_count} files</span>}
                      {env.due_at && ['sent', 'in_progress'].includes(env.status) && new Date(env.due_at) < new Date() && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-red-500" /> Overdue
                        </span>
                      )}
                    </div>
                  </Link>

                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex -space-x-1.5">
                      {env.recipients.slice(0, 4).map((r) => (
                        <Avatar key={r.id} name={r.name || r.email || '?'} color={r.color} size={24} className="ring-2 ring-[var(--stat-card-container-bg)]" />
                      ))}
                    </div>
                    <span className="text-[12px] text-soft truncate">
                      {env.status === 'draft'
                        ? `${env.recipients.length} recipient${env.recipients.length === 1 ? '' : 's'}`
                        : `${signedCount}/${actionable.length} signed`}
                    </span>
                  </div>

                  <div><StatusBadge status={env.status} /></div>

                  <div className="text-[12px] text-soft">{timeAgo(env.updated_at)}</div>

                  <div className="relative justify-self-end">
                    <button
                      className="btn-icon"
                      onClick={() => setMenuId(menuId === env.id ? null : env.id)}
                    >
                      <MoreHorizontal size={16} />
                    </button>

                    {menuId === env.id && (
                      <div className="menu absolute right-0 top-full mt-1 w-48 z-40 animate-fade-in">
                        {env.status === 'draft' && (
                          <button className="menu-item" onClick={() => nav(`/prepare/${env.id}`)}>
                            <PenLine size={14} /> Continue editing
                          </button>
                        )}
                        {['sent', 'in_progress'].includes(env.status) && (
                          <button className="menu-item" onClick={() => remind(env)}>
                            <Bell size={14} /> Send reminder
                          </button>
                        )}
                        <a href={`/api/envelopes/${env.id}/download`} className="menu-item" onClick={() => setMenuId(null)}>
                          <Download size={14} /> Download PDF
                        </a>
                        <button className="menu-item" onClick={() => duplicate(env)}>
                          <Copy size={14} /> Duplicate
                        </button>
                        <button className="menu-item" onClick={() => saveAsTemplate(env)}>
                          <LayoutTemplate size={14} /> Save as template
                        </button>
                        <button className="menu-item" onClick={() => archive(env, !env.archived_at)}>
                          {env.archived_at ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                          {env.archived_at ? 'Restore' : 'Archive'}
                        </button>
                        {['sent', 'in_progress'].includes(env.status) && (
                          <button className="menu-item text-warning hover:!text-warning" onClick={() => { setMenuId(null); setVoidTarget(env); }}>
                            <XCircle size={14} /> Void
                          </button>
                        )}
                        {!['sent', 'in_progress'].includes(env.status) && (
                          <button className="menu-item text-danger hover:!text-danger" onClick={() => del(env)}>
                            <Trash2 size={14} /> Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </TableFrame>

      {/* Void Modal */}
      <Modal
        open={!!voidTarget}
        onClose={() => setVoidTarget(null)}
        title="Void Document"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setVoidTarget(null)}>Cancel</button>
            <button className="btn-danger btn-sm" onClick={confirmVoid}>Void</button>
          </>
        }
      >
        <label className="label">Reason</label>
        <textarea className="textarea" rows={3} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
      </Modal>

      <UploadModal open={uploadOpen} mode="send" uploading={uploading} onClose={() => !uploading && setUploadOpen(false)} onUpload={handleUpload} />
    </div>
  );
}
