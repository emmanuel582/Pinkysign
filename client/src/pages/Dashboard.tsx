import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, CheckCircle2, Clock, FileCheck2, FilePlus2, FileText,
  LayoutTemplate, PenLine, ShieldCheck, Sparkles,
} from 'lucide-react';
import { api, timeAgo, type Envelope } from '../lib/api';
import { playSound } from '../lib/sound';
import { useAuth } from '../lib/auth';
import { Avatar, EmptyState, Spinner, StatusBadge } from '../components/ui';
import { BulkDocuments } from '../components/BulkIcons';
import { UploadModal } from '../components/Layout';

export default function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState<any>(null);
  const [attention, setAttention] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [quickTitle, setQuickTitle] = useState('');
  const [uploadMode, setUploadMode] = useState<'send' | 'self' | 'template' | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, att] = await Promise.all([api('/stats'), api('/attention').catch(() => null)]);
      setData(s);
      setAttention(att);
    }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleUpload = async (payload: { files: File[]; title: string; category: string; entity_id: string }) => {
    setUploading(true);
    try {
      const fd = new FormData();
      payload.files.forEach((f) => fd.append('files', f));
      const t = payload.title.trim() || quickTitle.trim();
      if (t) fd.append('title', t);
      if (payload.category) fd.append('category', payload.category);
      if (payload.entity_id) fd.append('entity_id', payload.entity_id);
      if (uploadMode === 'template') fd.append('is_template', '1');
      if (uploadMode === 'self') fd.append('self', '1');
      const env = await api<Envelope>('/envelopes', { body: fd });
      const m = uploadMode;
      setUploadMode(null);
      setQuickTitle('');
      nav(`/prepare/${env.id}${m === 'self' ? '?self=1' : ''}`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };

  if (loading || !data) {
    return <div className="grid place-items-center py-32"><Spinner size={24} /></div>;
  }

  const { stats, recent, activity } = data;
  const firstName = user?.name?.split(' ')[0] || 'there';

  return (
    <div className="mx-auto space-y-3 animate-fade-in">
      {/* TOP BENTO ROW — EXACT pxxl.app lg:grid-cols-5 (3 + 2 side by side!) */}
      <div className="mt-1 grid min-w-0 items-stretch gap-3 lg:grid-cols-5">
        {/* LEFT 3 COLS: Greeting + 4-up nested stat cards (#242424 -> #2c2c2c) */}
        <div className="min-w-0 lg:col-span-3">
          <div className="card flex h-full min-w-0 flex-col overflow-hidden">
            {/* Greeting header — exact pxxl.app px-6 pb-3 pt-4 */}
            <div className="shrink-0 px-6 pb-3 pt-4">
              <div className="flex min-w-0 items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h1 className="text-lg font-medium leading-tight md:text-xl text-fg">
                    Welcome back, {firstName}!
                  </h1>
                </div>

                {/* Exact pxxl.app subtle muted dark overlapping circular perk/compliance medallions */}
                <Link
                  to="/verify"
                  title="Cryptographic SHA-256 & ESIGN compliance active"
                  className="hidden sm:flex shrink-0 items-center self-end group"
                  style={{ marginTop: -12, marginBottom: -30, marginRight: -8 }}
                >
                  <span className="relative z-0 block opacity-55 transition-[transform,opacity] duration-200 group-hover:-translate-y-0.5 group-hover:opacity-90" style={{ height: 60, width: 132 }}>
                    {[
                      { icon: ShieldCheck, right: 0, z: 3, scale: 1 },
                      { icon: FileCheck2, right: 36, z: 2, scale: 0.92 },
                      { icon: PenLine, right: 72, z: 1, scale: 0.84 },
                    ].map((m, idx) => (
                      <span
                        key={idx}
                        className="absolute top-0 grid place-items-center overflow-hidden rounded-full border border-white/10 bg-[#17131a] light:bg-white shadow-md shadow-black/20 ring-2 ring-[var(--stat-card-container-bg)]"
                        style={{ width: 60, height: 60, right: m.right, zIndex: m.z, transform: `scale(${m.scale})` }}
                      >
                        <m.icon size={20} strokeWidth={1.5} className="text-fg/40" />
                      </span>
                    ))}
                  </span>
                </Link>
              </div>
            </div>

            {/* Exact pxxl.app 4-up nested #2c2c2c stat grid with Overdue tracking + hover sound */}
            <div className="relative z-10 mt-auto grid grid-cols-2 sm:grid-cols-4 divide-x divide-[var(--stat-card-divider)] bg-[var(--stat-card-bg)]">
              {[
                { label: 'Awaiting Signature', value: stats.waiting, to: '/documents?status=waiting', icon: FileText },
                { label: 'Overdue', value: stats.overdue || 0, to: '/documents?status=overdue', icon: Clock },
                { label: 'Completed', value: stats.completed, to: '/documents?status=completed', icon: CheckCircle2 },
                { label: 'Clients', value: stats.entities, to: '/entities', icon: LayoutTemplate },
              ].map((s) => (
                <Link
                  key={s.label}
                  to={s.to}
                  onMouseEnter={() => playSound('hover')}
                  onMouseDown={() => playSound('click')}
                  className="relative overflow-hidden min-h-[7rem] p-5 bg-[var(--stat-card-bg)] hover:bg-[var(--stat-card-bg-hover)] transition-colors flex flex-col justify-center min-w-0 group"
                >
                  <s.icon
                    size={52}
                    strokeWidth={1.25}
                    className="pointer-events-none absolute -bottom-3 -right-2 text-fg opacity-[0.07] group-hover:opacity-[0.11] transition-opacity"
                  />
                  <p className="relative z-10 mb-1.5 truncate text-[11px] text-muted">{s.label}</p>
                  <span className="relative z-10 text-xl font-semibold tabular-nums text-fg">{s.value}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT 2 COLS: Exact pxxl.app Agent/Quick-Start Card */}
        <div className="min-w-0 lg:col-span-2">
          <section className="card relative flex h-full min-w-0 flex-col justify-between gap-3 overflow-hidden p-3 sm:p-4">
            <div className="flex items-start justify-between gap-4">
              <p className="line-clamp-3 text-2xl leading-8 tracking-tight text-fg">
                {stats.total === 0 ? 'No documents yet.' : `${stats.completed} signed.`}
              </p>

              {/* Exact pxxl.app 3 tilted dashed squares */}
              <Link to="/templates" title="Templates & PowerForms" className="relative block shrink-0" style={{ width: 64, height: 40 }}>
                <span aria-hidden="true" className="absolute top-0 block border border-dashed border-line-muted bg-white/[0.04]" style={{ left: 0, width: 40, height: 40, zIndex: 3, borderRadius: 11, transform: 'rotate(0deg) scale(1)', opacity: 0.75 }} />
                <span aria-hidden="true" className="absolute top-0 block border border-dashed border-line-muted bg-white/[0.04]" style={{ left: 12, width: 40, height: 40, zIndex: 2, borderRadius: 11, transform: 'rotate(5deg) scale(0.93)', opacity: 0.55 }} />
                <span aria-hidden="true" className="absolute top-0 block border border-dashed border-line-muted bg-white/[0.04]" style={{ left: 24, width: 40, height: 40, zIndex: 1, borderRadius: 11, transform: 'rotate(10deg) scale(0.86)', opacity: 0.35 }} />
              </Link>
            </div>

            {/* Exact pxxl.app composer bar */}
            <form
              onSubmit={(e) => { e.preventDefault(); setUploadMode('send'); }}
              className="flex h-10 min-w-0 items-center gap-2 rounded-xl bg-[var(--bg-tertiary-nested)] dark:bg-white/[0.06] pl-3.5 pr-1"
            >
              <Sparkles size={14} className="shrink-0 text-soft" />
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Document title (Tax Return, BAS, Engagement Letter)"
                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-soft text-fg"
              />
              <button type="submit" className="btn-primary !h-8 !px-4 !text-[11px]">
                Start
              </button>
            </form>
          </section>
        </div>
      </div>

      <section
        className="relative overflow-hidden rounded-md px-5 py-4 sm:px-6"
        style={{ background: 'var(--promo-fill)' }}
      >
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-[15px] font-semibold text-fg">
            Pink Accounting · Client Signing Portal
          </h2>
          <Link
            to="/send"
            className="btn-primary shrink-0 !h-9 !px-4 !text-xs"
          >
            Send Documents
          </Link>
        </div>
      </section>

      {/* Needs Attention Queue — surfaces bounces, overdue bundles, pending approvals & failed SharePoint filings */}
      {attention && attention.total > 0 && (
        <section className="rounded-[1rem] bg-[var(--frame-outer)] p-1.5">
          <div className="rounded-[0.75rem] bg-[var(--pxxl-project-info-bg)] border border-[var(--color-project-border)] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-line">
              <div className="flex items-center gap-2">
                <AlertTriangle size={14} className="text-amber-400" />
                <h2 className="section-title">Needs Attention</h2>
                <span className="chip">{attention.total}</span>
              </div>
              <Link to="/outbox" className="text-xs text-muted hover:text-fg transition">Sent emails</Link>
            </div>
            <div className="divide-y divide-line">
              {(attention.failedEmails || []).slice(0, 3).map((em: any) => (
                <Link key={`em-${em.id}`} to="/outbox" className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/[0.025] transition text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" />
                    <span className="font-medium text-fg truncate">Email {em.status}: {em.to_email}</span>
                    {em.envelope_title && <span className="text-soft truncate hidden sm:inline">· {em.envelope_title}</span>}
                  </div>
                  <span className="text-soft shrink-0">Fix &amp; resend →</span>
                </Link>
              ))}
              {(attention.failedFilings || []).slice(0, 3).map((f: any) => (
                <Link key={`sp-${f.id}`} to={`/documents/${f.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/[0.025] transition text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" />
                    <span className="font-medium text-fg truncate">SharePoint filing failed: {f.title}</span>
                  </div>
                  <span className="text-soft shrink-0">Retry →</span>
                </Link>
              ))}
              {(attention.overdueBundles || []).slice(0, 3).map((ov: any) => (
                <Link key={`ov-${ov.id}`} to={`/documents/${ov.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/[0.025] transition text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span className="font-medium text-fg truncate">Overdue: {ov.title}</span>
                  </div>
                  <span className="text-soft shrink-0">Remind →</span>
                </Link>
              ))}
              {(attention.pendingApprovals || []).slice(0, 3).map((ap: any) => (
                <Link key={`ap-${ap.id}-${ap.approver_email}`} to={`/documents/${ap.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/[0.025] transition text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                    <span className="font-medium text-fg truncate">Awaiting approval ({ap.approver_name}): {ap.title}</span>
                  </div>
                  <span className="text-soft shrink-0">Open →</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* EXACT pxxl.app NESTED RECENT CONTAINER: bg-[var(--frame-outer)] -> bg-[var(--frame-inner)] */}
      <section className="flex flex-col overflow-hidden rounded-[1rem] bg-[var(--frame-outer)] pt-3.5">
        <div className="flex-1 overflow-hidden rounded-[1rem] bg-[var(--frame-inner)] p-3 space-y-3">
          {/* Recent Documents & Activity */}
          {recent.length === 0 ? (
            <div className="pxxl-strip overflow-hidden">
              <EmptyState
                icon={BulkDocuments}
                title="No documents yet"
                action={
                  <button className="btn-primary" onClick={() => setUploadMode('send')}>
                    <FilePlus2 size={14} /> New Signing Request
                  </button>
                }
              />
            </div>
          ) : (
            <div className="grid gap-3 xl:grid-cols-3">
              <div className="pxxl-strip xl:col-span-2 overflow-hidden flex flex-col">
                <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--pxxl-project-border)]">
                  <div className="flex items-center gap-2">
                    <h2 className="section-title">Recent Documents</h2>
                    <span className="chip">{recent.length}</span>
                  </div>
                  <Link to="/documents" className="text-xs text-muted hover:text-fg flex items-center gap-1 transition">
                    View all <ArrowRight size={13} />
                  </Link>
                </div>
                <div className="divide-y divide-[var(--pxxl-project-border)]">
                  {recent.map((doc: any) => (
                    <Link
                      key={doc.id}
                      to={doc.status === 'draft' ? `/prepare/${doc.id}` : `/documents/${doc.id}`}
                      className="flex items-center gap-3.5 px-4 py-3 hover:bg-white/[0.025] transition"
                    >
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-soft">
                        <FileText size={15} />
                      </div>
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        <span className="text-[13px] font-medium text-fg truncate">{doc.title}</span>
                        {doc.doc_count > 1 && <span className="chip">{doc.doc_count} files</span>}
                      </div>
                      <div className="hidden sm:flex items-center -space-x-1.5 mr-1">
                        {doc.recipients.slice(0, 4).map((r: any, i: number) => (
                          <Avatar key={i} name={r.name || r.email || '?'} color={r.color} size={22} className="ring-2 ring-[var(--stat-card-container-bg)]" />
                        ))}
                      </div>
                      <StatusBadge status={doc.status} />
                      <ArrowUpRight size={14} className="text-soft shrink-0" />
                    </Link>
                  ))}
                </div>
              </div>

              <div className="pxxl-strip overflow-hidden flex flex-col">
                <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--pxxl-project-border)]">
                  <h2 className="section-title">Live audit trail</h2>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-soft">
                    <span className="size-1.5 rounded-full bg-emerald-500" /> Active
                  </span>
                </div>
                <div className="divide-y divide-[var(--pxxl-project-border)] overflow-y-auto max-h-[380px]">
                  {activity.map((ev: any) => (
                    <div key={ev.id} className="px-4 py-3 flex items-start gap-2.5">
                      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/[0.06] text-muted">
                        {ev.type === 'completed' || ev.type === 'signed' ? <CheckCircle2 size={11} className="text-success" /> : <Clock size={11} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] text-fg leading-snug truncate">
                          <span className="font-medium capitalize">{ev.type.replace(/_/g, ' ')}</span>
                          <span className="text-soft"> · </span>
                          <Link to={`/documents/${ev.envelope_id}`} className="text-muted hover:text-fg">{ev.title}</Link>
                        </div>
                        <div className="text-[10.5px] text-soft mt-0.5 font-mono">{timeAgo(ev.created_at)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <UploadModal
        open={!!uploadMode}
        mode={uploadMode || 'send'}
        defaultTitle={quickTitle}
        uploading={uploading}
        onClose={() => !uploading && setUploadMode(null)}
        onUpload={handleUpload}
      />
    </div>
  );
}
