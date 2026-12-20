import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  AlertTriangle, Archive, ArchiveRestore, ArrowLeft, Bell, Building2, Check, CheckCircle2, Clock, Copy, Download, Edit3, ExternalLink, FileCheck2, FileText,
  KeyRound, LayoutTemplate, Link2, Loader2, Paperclip, ShieldCheck, Trash2, UploadCloud, UserX, XCircle,
} from 'lucide-react';
import { api, fmtDate, fmtDateTime, type AuthMethod, type Envelope, type Recipient } from '../lib/api';
import { Avatar, Modal, Select, Spinner, StatusBadge } from '../components/ui';
import { PdfPages } from '../components/PdfPages';

export default function DocumentDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [env, setEnv] = useState<Envelope | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'preview' | 'audit'>('overview');
  const [auditFilter, setAuditFilter] = useState<'all' | 'recipients' | 'system'>('all');
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [editRec, setEditRec] = useState<Recipient | null>(null);
  const [recForm, setRecForm] = useState({ name: '', email: '' });
  const [verifyRec, setVerifyRec] = useState<Recipient | null>(null);
  const [verifyForm, setVerifyForm] = useState<{ auth_method: AuthMethod; access_code: string }>({ auth_method: 'none', access_code: '' });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [xeroModal, setXeroModal] = useState(false);
  const [xeroOrgs, setXeroOrgs] = useState<{ tenantId: string; tenantName: string }[]>([]);
  const [xeroTarget, setXeroTarget] = useState('');
  const [pushingXero, setPushingXero] = useState(false);
  const [spModal, setSpModal] = useState(false);
  const [spFolders, setSpFolders] = useState<{ name: string; path: string }[]>([]);
  const [spTarget, setSpTarget] = useState('');
  const [filingSp, setFilingSp] = useState(false);
  const [auditCheck, setAuditCheck] = useState<{ intact: boolean; totalEvents: number; chainedEvents: number } | null>(null);
  const [amendOpen, setAmendOpen] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [amendFile, setAmendFile] = useState<File | null>(null);
  const [amending, setAmending] = useState(false);

  const load = useCallback(async () => {
    try {
      const [e, ac] = await Promise.all([
        api<Envelope>(`/envelopes/${id}`),
        api<{ intact: boolean; totalEvents: number; chainedEvents: number }>(`/envelopes/${id}/audit-verify`).catch(() => null),
      ]);
      setEnv(e);
      setAuditCheck(ac);
      if (e.sharepoint_folder) setSpTarget(e.sharepoint_folder);
    } catch (e: any) {
      toast.error(e.message);
      nav('/documents');
    } finally {
      setLoading(false);
    }
  }, [id, nav]);

  useEffect(() => { load(); }, [load]);

  if (loading || !env) return <div className="grid place-items-center py-28"><Spinner /></div>;

  const inFlight = ['sent', 'in_progress'].includes(env.status);

  const copyLink = (r: Recipient) => {
    if (!r.token) return;
    const url = `${window.location.origin}/sign/${r.token}`;
    navigator.clipboard.writeText(url);
    setCopiedId(r.id);
    toast.success('Signing link copied');
    setTimeout(() => setCopiedId(null), 1800);
  };

  const remind = async (rid?: string) => {
    try {
      const r = await api<{ count: number }>(`/envelopes/${env.id}/remind`, { method: 'POST', body: rid ? { recipient_id: rid } : {} });
      toast.success(`Reminder sent to ${r.count} recipient${r.count === 1 ? '' : 's'}`);
      load();
    } catch (e: any) { toast.error(e.message); }
  };

  const saveCorrection = async () => {
    if (!editRec) return;
    try {
      const updated = await api<Envelope>(`/envelopes/${env.id}/recipients/${editRec.id}`, { method: 'POST', body: recForm });
      setEnv(updated);
      setEditRec(null);
      toast.success('Recipient corrected and notified');
    } catch (e: any) { toast.error(e.message); }
  };

  const saveVerification = async () => {
    if (!verifyRec) return;
    try {
      const updated = await api<Envelope>(`/envelopes/${env.id}/recipients/${verifyRec.id}/verification`, { method: 'POST', body: verifyForm });
      setEnv(updated);
      setVerifyRec(null);
      toast.success(`Verification updated for ${verifyRec.name}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const cancelRecipient = async (r: Recipient) => {
    if (!confirm(`Cancel signing action for ${r.name} (${r.email})? They will be removed from this bundle.`)) return;
    try {
      const updated = await api<Envelope>(`/envelopes/${env.id}/recipients/${r.id}/cancel`, { method: 'POST' });
      setEnv(updated);
      toast.success(`Cancelled action for ${r.name}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const doVoid = async () => {
    try {
      setEnv(await api<Envelope>(`/envelopes/${env.id}/void`, { method: 'POST', body: { reason: voidReason } }));
      setVoidOpen(false);
      toast.success('Envelope voided');
    } catch (e: any) { toast.error(e.message); }
  };

  const saveAsTemplate = async () => {
    try {
      const t = await api<Envelope>(`/envelopes/${env.id}/save-as-template`, { method: 'POST', body: { title: `${env.title} (Template)` } });
      toast.success('Saved as template');
      nav(`/prepare/${t.id}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const duplicate = async () => {
    try {
      const c = await api<Envelope>(`/envelopes/${env.id}/duplicate`, { method: 'POST' });
      toast.success('Draft copy created');
      nav(`/prepare/${c.id}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const toggleArchive = async () => {
    try {
      setEnv(await api<Envelope>(`/envelopes/${env.id}/archive`, { method: 'POST', body: { archive: !env.archived_at } }));
      toast.success(env.archived_at ? 'Bundle restored' : 'Bundle archived');
    } catch (e: any) { toast.error(e.message); }
  };

  const openXeroPush = async () => {
    setXeroModal(true);
    try {
      const st = await api<{ organisations: { tenantId: string; tenantName: string }[]; practiceOrg?: { tenantId: string } }>('/integrations/xero');
      setXeroOrgs(st.organisations || []);
      const match = (st.organisations || []).find((o) => env?.entity?.name && o.tenantName.toLowerCase().includes(env.entity.name.toLowerCase().slice(0, 12)));
      setXeroTarget(match?.tenantId || st.practiceOrg?.tenantId || st.organisations?.[0]?.tenantId || '');
    } catch (e: any) { toast.error(e.message); }
  };

  const pushToXero = async () => {
    if (!xeroTarget) return;
    setPushingXero(true);
    try {
      const r = await api<{ fileName: string }>(`/envelopes/${env.id}/push-xero`, { method: 'POST', body: { tenantId: xeroTarget } });
      toast.success(`Uploaded "${r.fileName}" to Xero Files`);
      setXeroModal(false);
      load();
    } catch (e: any) { toast.error(e.message); }
    finally { setPushingXero(false); }
  };

  const openSharePointModal = async () => {
    setSpModal(true);
    try {
      const list = await api<{ name: string; path: string }[]>('/integrations/sharepoint/folders');
      setSpFolders(list);
      if (!spTarget && env.sharepoint_folder) setSpTarget(env.sharepoint_folder);
    } catch (e: any) { toast.error(e.message); }
  };

  const fileToSharePoint = async () => {
    setFilingSp(true);
    try {
      const r = await api<{ filed: boolean; targetDir?: string; error?: string; reason?: string; envelope?: Envelope }>(`/envelopes/${env.id}/file-sharepoint`, {
        method: 'POST',
        body: spTarget ? { sharepoint_folder: spTarget } : {},
      });
      if (r.envelope) setEnv(r.envelope);
      if (r.filed) {
        toast.success(`Filed to SharePoint: ${r.targetDir}`);
        setSpModal(false);
      } else {
        toast.error(r.error || r.reason || 'Filing failed');
      }
    } catch (e: any) { toast.error(e.message); }
    finally { setFilingSp(false); }
  };

  const submitAmend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendFile || !amendReason.trim()) { toast.error('Select a PDF and provide a reason'); return; }
    setAmending(true);
    try {
      const fd = new FormData();
      fd.append('file', amendFile);
      fd.append('reason', amendReason.trim());
      const updated = await api<Envelope>(`/envelopes/${env.id}/amend-document`, { method: 'POST', body: fd });
      setEnv(updated);
      setAmendOpen(false);
      setAmendFile(null);
      setAmendReason('');
      toast.success('Document amended and pending recipients notified');
    } catch (err: any) { toast.error(err.message); }
    finally { setAmending(false); }
  };

  const remove = async () => {
    if (!confirm('Delete this document permanently?')) return;
    await api(`/envelopes/${env.id}`, { method: 'DELETE' });
    toast.success('Deleted');
    nav('/documents');
  };

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/documents" className="btn-icon"><ArrowLeft size={16} /></Link>
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <h1 className="page-title truncate">{env.title}</h1>
            <StatusBadge status={env.status} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {inFlight && (
            <>
              <button className="btn-secondary btn-sm" onClick={() => remind()}>
                <Bell size={14} /> Remind all
              </button>
              <button className="btn-secondary btn-sm" onClick={() => setAmendOpen(true)}>
                <Edit3 size={14} /> Amend PDF
              </button>
            </>
          )}
          <a href={`/api/envelopes/${env.id}/download`} className="btn-primary btn-sm">
            <Download size={14} /> {env.status === 'completed' ? 'Signed PDF' : 'Download PDF'}
          </a>
          <a href={`/api/envelopes/${env.id}/audit.pdf`} className="btn-secondary btn-sm">
            <FileCheck2 size={14} /> Audit Report
          </a>
          {env.status === 'completed' && (
            <button className="btn-secondary btn-sm" onClick={openSharePointModal}>
              <UploadCloud size={14} /> SharePoint
            </button>
          )}
          <button className="btn-secondary btn-sm" onClick={openXeroPush}>
            <UploadCloud size={14} /> Xero Files
          </button>
          <button className="btn-secondary btn-sm" onClick={saveAsTemplate}><LayoutTemplate size={14} /> Save template</button>
          <button className="btn-secondary btn-sm" onClick={duplicate}><Copy size={14} /> Clone</button>
          <button className="btn-secondary btn-sm" onClick={toggleArchive}>
            {env.archived_at ? <ArchiveRestore size={14} /> : <Archive size={14} />}
            {env.archived_at ? 'Restore' : 'Archive'}
          </button>
          {inFlight ? (
            <button className="btn-danger btn-sm" onClick={() => setVoidOpen(true)}><XCircle size={14} /> Void</button>
          ) : (
            <button className="btn-danger btn-sm" onClick={remove}><Trash2 size={14} /> Delete</button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="seg">
        {(['overview', 'preview', 'audit'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`seg-item capitalize ${tab === t ? 'seg-active' : ''}`}>
            {t === 'audit' ? `Audit Trail (${env.events.length})` : t}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Recipients progress */}
          <section className="card lg:col-span-2 overflow-hidden">
            <div className="px-5 py-4 border-b border-line flex items-center justify-between">
              <h2 className="section-title">Recipients & Signing Links</h2>
              <span className="text-xs text-soft">{env.recipients.length} total</span>
            </div>
            <div className="divide-y divide-line">
              {env.recipients.map((r, i) => (
                <div key={r.id} className="p-4 sm:px-5 flex flex-wrap items-center gap-3">
                  {env.signing_order === 'sequential' && (
                    <span className="grid h-6 w-6 place-items-center rounded-md bg-card-inner font-mono text-[11px] text-soft">{i + 1}</span>
                  )}
                  <Avatar name={r.name || r.email} color={r.color} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13.5px] font-medium text-fg">{r.name}</span>
                      <span className="text-[12px] text-soft truncate">{r.email}</span>
                      <span className="chip capitalize">{r.role}</span>
                      {r.auth_method === 'otp_email' && (
                        <span className="chip text-emerald-400"><ShieldCheck size={11} /> 2FA</span>
                      )}
                      {r.has_access_code && (
                        <span className="chip text-warning"><KeyRound size={11} /> PIN</span>
                      )}
                    </div>
                    {r.declined_reason && <div className="text-[11.5px] text-danger mt-0.5">Declined: “{r.declined_reason}”</div>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={r.status} />
                    {r.token && (
                      <>
                        <button className="btn-icon" title="Copy signing link" onClick={() => copyLink(r)}>
                          {copiedId === r.id ? <Check size={14} className="text-success" /> : <Link2 size={14} />}
                        </button>
                        <Link to={`/sign/${r.token}`} className="btn-icon" title="Open signing link">
                          <ExternalLink size={14} />
                        </Link>
                      </>
                    )}
                    {inFlight && ['sent', 'viewed'].includes(r.status) && (
                      <button className="btn-icon" title="Send reminder" onClick={() => remind(r.id)}>
                        <Bell size={14} />
                      </button>
                    )}
                    {inFlight && !['signed', 'declined'].includes(r.status) && (
                      <>
                        <button
                          className="btn-icon"
                          title="Change verification mode (2FA / Access Code)"
                          onClick={() => { setVerifyRec(r); setVerifyForm({ auth_method: r.auth_method || 'none', access_code: r.access_code || '' }); }}
                        >
                          <ShieldCheck size={14} />
                        </button>
                        <button
                          className="btn-icon"
                          title="Correct recipient"
                          onClick={() => { setEditRec(r); setRecForm({ name: r.name, email: r.email }); }}
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          className="btn-icon hover:!text-danger"
                          title="Cancel recipient action"
                          onClick={() => cancelRecipient(r)}
                        >
                          <UserX size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Metadata, Bundle Docs, Attachments & Cryptographic Seal */}
          <div className="space-y-4">
            <section className="card p-5 space-y-3 text-[13px]">
              <h2 className="section-title">Document Details</h2>
              <div className="space-y-2.5">
                {env.entity && (
                  <div className="flex justify-between gap-2">
                    <span className="text-soft flex items-center gap-1"><Building2 size={12} /> Client Entity</span>
                    <span className="text-right font-medium">{env.entity.name} ({env.entity.entity_type})</span>
                  </div>
                )}
                <div className="flex justify-between"><span className="text-soft">Category</span><span>{env.category || 'General'}</span></div>
                <div className="flex justify-between"><span className="text-soft">Documents</span><span>{env.documents?.length || 1} file{(env.documents?.length || 1) > 1 ? 's' : ''} ({env.page_count}p)</span></div>
                <div className="flex justify-between"><span className="text-soft">Created</span><span>{fmtDate(env.created_at)}</span></div>
                <div className="flex justify-between"><span className="text-soft">Sent</span><span>{fmtDateTime(env.sent_at)}</span></div>
                <div className="flex justify-between"><span className="text-soft">Completed</span><span>{fmtDateTime(env.completed_at)}</span></div>
                <div className="flex justify-between"><span className="text-soft">Expires</span><span>{env.expires_at ? fmtDate(env.expires_at) : 'Never'}</span></div>
                <div className="flex justify-between"><span className="text-soft">Signing mode</span><span className="capitalize">{env.signing_mode === 'whole' ? 'Sign entire document' : 'Signing placeholders'}</span></div>
                <div className="flex justify-between"><span className="text-soft">Rejection mode</span><span>{env.rejection_mode === 'by_document' ? 'Reject by document' : 'Reject entire bundle'}</span></div>
                <div className="flex justify-between"><span className="text-soft">Due date</span><span>{env.due_at ? fmtDate(env.due_at) : 'None'}</span></div>
                <div className="flex justify-between"><span className="text-soft">Reminders</span><span className="capitalize">{(env.reminder_mode || 'none').replace(/_/g, ' ')}{env.overdue_mode === 'weekly' ? ' · Weekly overdue' : ''}</span></div>
                {env.tags && (
                  <div className="flex justify-between gap-2">
                    <span className="text-soft">Tags</span>
                    <span className="text-right">{env.tags}</span>
                  </div>
                )}
              </div>
              {env.void_reason && (
                <div className="rounded-lg bg-danger/10 border border-danger/20 p-3 text-xs text-danger">
                  Void reason: {env.void_reason}
                </div>
              )}
            </section>

            {env.documents && env.documents.length > 0 && (
              <section className="card p-5 space-y-2.5">
                <h2 className="section-title">Included documents</h2>
                <div className="space-y-1.5">
                  {env.documents.map((d) => (
                    <div key={d.id} className="card-inner px-3 py-2 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <a
                          href={`/api/envelopes/${env.id}/documents/${d.id}/file`}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate text-fg hover:underline transition flex items-center gap-1.5 min-w-0"
                        >
                          <FileText size={13} className="text-soft shrink-0" />
                          <span className="truncate">{d.order_index}. {d.title}</span>
                        </a>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="chip uppercase">{d.action_type} · {d.page_count}p</span>
                          <a
                            href={`/api/envelopes/${env.id}/documents/${d.id}/file`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-soft hover:text-fg"
                            title="Preview individual PDF"
                          >
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      </div>
                      {d.rejected_reason && (
                        <div className="flex items-start gap-1.5 rounded bg-danger/10 border border-danger/25 px-2 py-1 text-[11px] text-danger">
                          <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                          <span>Client flagged: “{d.rejected_reason}”</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {env.attachments && env.attachments.length > 0 && (
              <section className="card p-5 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Paperclip size={14} className="text-[#ff63f9]" />
                  <h2 className="section-title">Client attachments ({env.attachments.length})</h2>
                </div>
                <div className="space-y-1.5">
                  {env.attachments.map((a) => (
                    <a
                      key={a.id}
                      href={`/api/envelopes/${env.id}/attachments/${a.id}`}
                      className="card-inner px-3 py-2 flex items-center justify-between text-xs hover:bg-card-hover transition"
                    >
                      <span className="truncate text-fg">{a.original_name}</span>
                      <Download size={13} className="text-soft shrink-0" />
                    </a>
                  ))}
                </div>
              </section>
            )}

            <section className="card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-brand" />
                  <h2 className="section-title">Cryptographic Seal</h2>
                </div>
                {auditCheck && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                    <span className={`h-1.5 w-1.5 rounded-full ${auditCheck.intact ? 'bg-emerald-500' : 'bg-red-500'}`} />
                    {auditCheck.intact ? 'Chain verified' : 'Chain alert'}
                  </span>
                )}
              </div>
              <div className="card-inner p-3 space-y-2">
                <div>
                  <div className="text-[10.5px] text-soft">Digital Signature Standard</div>
                  <div className="text-[11.5px] font-medium text-fg mt-0.5">Embedded PKCS#7 Detached (RSA-2048 / SHA-256)</div>
                </div>
                <div className="pt-2 border-t border-line">
                  <div className="text-[10.5px] text-soft">Original SHA-256</div>
                  <div className="font-mono text-[10.5px] break-all text-muted mt-0.5">{env.doc_hash || 'Pending send'}</div>
                </div>
                {env.completed_hash && (
                  <div className="pt-2 border-t border-line">
                    <div className="text-[10.5px] text-success">Sealed Signed Copy SHA-256</div>
                    <div className="font-mono text-[10.5px] break-all text-muted mt-0.5">{env.completed_hash}</div>
                  </div>
                )}
              </div>
              <Link to="/verify" className="btn-secondary btn-sm w-full">Open PDF Verifier</Link>
            </section>

            {/* SharePoint Auto-Filing Status Card */}
            {env.status === 'completed' && (
              <section className="card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="section-title">SharePoint Filing</h2>
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
                    <span className={`h-1.5 w-1.5 rounded-full ${
                      env.sharepoint_status === 'filed' ? 'bg-emerald-500'
                        : env.sharepoint_status === 'failed' ? 'bg-red-500'
                        : 'bg-amber-400'
                    }`} />
                    {env.sharepoint_status === 'filed' ? 'Filed' : env.sharepoint_status === 'failed' ? 'Failed' : 'Not filed'}
                  </span>
                </div>
                {env.sharepoint_path && (
                  <div className="card-inner p-2.5 text-[11.5px] font-mono text-muted break-all">{env.sharepoint_path}</div>
                )}
                {env.sharepoint_error && (
                  <div className="rounded-lg border border-danger/25 bg-danger/10 p-2.5 text-[11.5px] text-danger">{env.sharepoint_error}</div>
                )}
                <div className="flex items-center gap-2">
                  {env.sharepoint_url && (
                    <a href={env.sharepoint_url} target="_blank" rel="noreferrer" className="btn-secondary btn-sm flex-1 justify-center">
                      <ExternalLink size={13} /> Open Folder
                    </a>
                  )}
                  <button className="btn-secondary btn-sm flex-1 justify-center" onClick={openSharePointModal}>
                    <UploadCloud size={13} /> {env.sharepoint_status === 'filed' ? 'Re-file' : 'File to SharePoint'}
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {tab === 'preview' && (
        <div className="card p-4 overflow-hidden">
          <PdfPages
            url={`/api/envelopes/${env.id}/file`}
            maxWidth={800}
            overlay={(page) =>
              env.fields.filter((f) => f.page === page && f.value).map((f) => (
                <div
                  key={f.id}
                  className="absolute flex items-center overflow-hidden"
                  style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}
                >
                  {f.type === 'signature' || f.type === 'initials' ? (
                    <img src={f.value!} className="w-full h-full object-contain" />
                  ) : f.type === 'checkbox' ? (
                    f.value === 'true' ? <Check size={14} className="text-black mx-auto stroke-[3]" /> : null
                  ) : (
                    <span className="text-[12px] text-black px-1 truncate">{f.value}</span>
                  )}
                </div>
              ))
            }
          />
        </div>
      )}

      {tab === 'audit' && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="section-title">Audit Log</h2>
            </div>
            <div className="flex items-center gap-2">
              <div className="seg">
                {(['all', 'recipients', 'system'] as const).map((f) => (
                  <button key={f} onClick={() => setAuditFilter(f)} className={`seg-item capitalize ${auditFilter === f ? 'seg-active' : ''}`}>
                    {f}
                  </button>
                ))}
              </div>
              <a href={`/api/envelopes/${env.id}/audit.pdf`} className="btn-secondary btn-sm">
                <Download size={13} /> Download Audit PDF
              </a>
            </div>
          </div>
          <div className="divide-y divide-line">
            {env.events
              .filter((ev) => auditFilter === 'all' ? true : auditFilter === 'system' ? ev.actor === 'system' : ev.actor !== 'system')
              .map((ev) => (
              <div key={ev.id} className="px-5 py-3.5 flex items-start gap-3">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-card-inner">
                  {ev.type === 'completed' || ev.type === 'signed' ? <CheckCircle2 size={14} className="text-success" /> : <Clock size={14} className="text-soft" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[13px] font-medium capitalize text-fg">{ev.type.replace(/_/g, ' ')}</span>
                    <span className="font-mono text-[11px] text-soft">{fmtDateTime(ev.created_at)}</span>
                  </div>
                  <p className="text-[12.5px] text-muted mt-0.5">{ev.detail}</p>
                  {ev.ip && <div className="font-mono text-[11px] text-soft mt-1">IP {ev.ip}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Correct Recipient Modal */}
      <Modal
        open={!!editRec}
        onClose={() => setEditRec(null)}
        title="Edit Recipient"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setEditRec(null)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={saveCorrection}>Save &amp; Resend</button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Full name</label>
            <input className="input-line" value={recForm.name} onChange={(e) => setRecForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div>
            <label className="label">Email</label>
            <input type="email" className="input-line" value={recForm.email} onChange={(e) => setRecForm((f) => ({ ...f, email: e.target.value }))} />
          </div>
        </div>
      </Modal>

      {/* Change Verification Mode Modal */}
      <Modal
        open={!!verifyRec}
        onClose={() => setVerifyRec(null)}
        title="Recipient Verification"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setVerifyRec(null)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={saveVerification}>Save</button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label">Verification method</label>
            <Select
              value={verifyForm.auth_method}
              onChange={(v) => setVerifyForm((f) => ({ ...f, auth_method: v as AuthMethod }))}
              options={[
                { value: 'none', label: 'No Verification' },
                { value: 'otp_email', label: 'Email Verification (2FA)' },
                { value: 'access_code', label: 'PIN Code' },
              ]}
              className="w-full mt-1"
            />
          </div>
          {verifyForm.auth_method === 'access_code' && (
            <div>
              <label className="label">PIN code</label>
              <input
                className="input-line font-mono"
                placeholder="4829"
                value={verifyForm.access_code}
                onChange={(e) => setVerifyForm((f) => ({ ...f, access_code: e.target.value }))}
              />
            </div>
          )}
        </div>
      </Modal>

      {/* Push to Xero Files Modal */}
      <Modal
        open={xeroModal}
        onClose={() => !pushingXero && setXeroModal(false)}
        title="Send to Xero Files"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setXeroModal(false)} disabled={pushingXero}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={pushToXero} disabled={pushingXero || !xeroTarget}>
              {pushingXero ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />} Upload PDF
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="label">Xero organisation</label>
          <Select
            value={xeroTarget}
            onChange={setXeroTarget}
            options={xeroOrgs.map((o) => ({ value: o.tenantId, label: o.tenantName }))}
            placeholder="Select organisation"
            className="w-full"
          />
        </div>
      </Modal>

      {/* File to SharePoint Modal */}
      <Modal
        open={spModal}
        onClose={() => !filingSp && setSpModal(false)}
        title="File to SharePoint"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setSpModal(false)} disabled={filingSp}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={fileToSharePoint} disabled={filingSp || !spTarget.trim()}>
              {filingSp ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />} File Signed PDF
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {spFolders.length > 0 && (
            <div>
              <label className="label">Client group folder</label>
              <Select
                value={spFolders.some((f) => f.path === spTarget) ? spTarget : ''}
                onChange={setSpTarget}
                options={spFolders.map((f) => ({ value: f.path, label: f.name }))}
                placeholder="Select SharePoint client folder"
                className="w-full mt-1"
              />
            </div>
          )}
          <div>
            <label className="label">Folder path (relative to Clients drive)</label>
            <input
              className="input-line font-mono text-xs"
              placeholder="G9999_PKTEST Test Group/PKTEST_Test Client"
              value={spTarget}
              onChange={(e) => setSpTarget(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Controlled Post-Dispatch Document Amendment Modal */}
      <Modal
        open={amendOpen}
        onClose={() => !amending && setAmendOpen(false)}
        title="Amend Document"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setAmendOpen(false)} disabled={amending}>Cancel</button>
            <button form="amend-form" type="submit" className="btn-primary btn-sm" disabled={amending}>
              {amending ? <Loader2 size={13} className="animate-spin" /> : <Edit3 size={13} />} Replace &amp; Notify
            </button>
          </>
        }
      >
        <form id="amend-form" onSubmit={submitAmend} className="space-y-4">
          <div>
            <label className="label">Replacement PDF</label>
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setAmendFile(e.target.files?.[0] || null)}
              className="mt-1 block w-full text-xs text-muted file:mr-3 file:rounded-md file:border-0 file:bg-white/[0.08] file:px-3 file:py-1.5 file:text-xs file:text-fg"
              required
            />
          </div>
          <div>
            <label className="label">Audit reason</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="e.g. Updated FY26 assessment figures"
              value={amendReason}
              onChange={(e) => setAmendReason(e.target.value)}
              required
            />
          </div>
        </form>
      </Modal>

      {/* Void Modal */}
      <Modal
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        title="Void Document"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setVoidOpen(false)}>Cancel</button>
            <button className="btn-danger btn-sm" onClick={doVoid}>Void</button>
          </>
        }
      >
        <label className="label">Reason</label>
        <textarea className="textarea" rows={3} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
      </Modal>
    </div>
  );
}
