import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp,
  Copy, FilePlus2, GripVertical, KeyRound, Loader2, MousePointerClick,
  PenLine, Plus, Save, Send, ShieldCheck, Trash2, Users,
} from 'lucide-react';
import {
  ACCOUNTING_CATEGORIES, api, uid, COLORS, FIELD_META,
  type AuthMethod, type BundleDetailTemplate, type BundleTag, type ClientEntity, type DocAction, type Envelope, type Field, type FieldType, type Recipient, type Role,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import { PdfPages } from '../components/PdfPages';
import { Avatar, Modal, Select, Spinner } from '../components/ui';
import {
  BulkAttach, BulkCalendar, BulkCheck, BulkDocuments, BulkDropdown, BulkEntities, BulkInitials,
  BulkOutbox, BulkPractice, BulkRadio, BulkSignature, BulkStamp, BulkText, BulkUser,
} from '../components/BulkIcons';

export const FIELD_ICONS: Record<FieldType, any> = {
  signature: BulkSignature, initials: BulkInitials, date: BulkCalendar, name: BulkUser, email: BulkOutbox, company: BulkEntities,
  title: BulkPractice, text: BulkText, checkbox: BulkCheck, dropdown: BulkDropdown,
  radio: BulkRadio, stamp: BulkStamp, attachment: BulkAttach,
};
const PALETTE: FieldType[] = [
  'signature', 'initials', 'date', 'name', 'email', 'company', 'title',
  'text', 'checkbox', 'dropdown', 'radio', 'stamp', 'attachment',
];
const ROLE_LABEL: Record<Role, string> = { signer: 'Needs to sign', approver: 'Needs to approve', viewer: 'Needs to view', cc: 'Receives a copy' };

type Step = 'recipients' | 'fields' | 'review';

export default function Prepare() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [env, setEnv] = useState<Envelope | null>(null);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [fields, setFields] = useState<Field[]>([]);
  const [meta, setMeta] = useState({
    title: '', message: '', category: 'General', entity_id: '' as string,
    signing_order: 'parallel' as 'parallel' | 'sequential',
    signing_mode: 'placeholders' as 'placeholders' | 'whole',
    rejection_mode: 'entire_bundle' as 'entire_bundle' | 'by_document',
    due_at: '' as string, reminder_mode: 'day_before' as 'none' | 'day_before' | 'on_due',
    overdue_mode: 'weekly' as 'none' | 'weekly', tags: '' as string, auto_initials: 'bottom_right',
    allow_reassign: true, expires_at: '' as string, reminder_days: 0, template_description: '',
    sharepoint_folder: '' as string, financial_year: '' as string,
  });
  const isSelf = sp.get('self') === '1';
  const [step, setStep] = useState<Step>(isSelf ? 'fields' : 'recipients');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const e = await api<Envelope>(`/envelopes/${id}`);
    if (e.status !== 'draft') { nav(`/documents/${e.id}`, { replace: true }); return; }
    setEnv(e);
    setRecipients(e.recipients);
    setFields(e.fields);
    setMeta({
      title: e.title, message: e.message || '', category: e.category || 'General', entity_id: e.entity_id || '',
      signing_order: e.signing_order, signing_mode: e.signing_mode || 'placeholders',
      rejection_mode: e.rejection_mode || 'entire_bundle',
      due_at: e.due_at ? e.due_at.slice(0, 10) : '',
      reminder_mode: e.reminder_mode || 'day_before', overdue_mode: e.overdue_mode || 'weekly',
      tags: e.tags || '', auto_initials: e.auto_initials || 'bottom_right',
      allow_reassign: e.allow_reassign !== false,
      expires_at: e.expires_at ? e.expires_at.slice(0, 10) : '', reminder_days: e.reminder_days || 0,
      template_description: e.template_description || '',
      sharepoint_folder: e.sharepoint_folder || '',
      financial_year: e.financial_year || '',
    });
  }, [id, nav]);
  useEffect(() => { load().catch((e) => { toast.error(e.message); nav('/documents'); }); }, [load, nav]);

  const save = useCallback(async (quiet = false) => {
    if (!env) return null;
    setSaving(true);
    try {
      const body = {
        ...meta,
        entity_id: meta.entity_id || null,
        due_at: meta.due_at ? new Date(meta.due_at + 'T23:59:59').toISOString() : null,
        expires_at: meta.expires_at ? new Date(meta.expires_at + 'T23:59:59').toISOString() : null,
        recipients,
        fields,
      };
      const e = await api<Envelope>(`/envelopes/${env.id}`, { method: 'PUT', body });
      setEnv(e); setRecipients(e.recipients); setFields(e.fields); setDirty(false);
      if (!quiet) toast.success(env.is_template ? 'Template saved' : 'Draft saved');
      return e;
    } catch (err: any) { toast.error(err.message); return null; } finally { setSaving(false); }
  }, [env, meta, recipients, fields]);

  const updMeta = (patch: Partial<typeof meta>) => { setMeta((m) => ({ ...m, ...patch })); setDirty(true); };

  if (!env || !user) return <div className="h-screen grid place-items-center bg-dash"><Spinner /></div>;
  const isTemplate = env.is_template;

  const steps: { id: Step; label: string }[] = isSelf
    ? [{ id: 'fields', label: 'Fields' }, { id: 'review', label: 'Sign' }]
    : [{ id: 'recipients', label: isTemplate ? 'Roles & Files' : 'Recipients & Files' }, { id: 'fields', label: 'Signature Fields' }, { id: 'review', label: isTemplate ? 'Save' : 'Review & Send' }];
  const stepIdx = steps.findIndex((s) => s.id === step);

  const validateRecipients = () => {
    if (!recipients.some((r) => r.role !== 'cc')) { toast.error(isTemplate ? 'Add at least one signing role' : 'Add at least one signer'); return false; }
    if (!isTemplate) {
      for (const r of recipients) {
        if (!r.name.trim()) { toast.error('Every recipient needs a name'); return false; }
        if (!/^\S+@\S+\.\S+$/.test(r.email)) { toast.error(`"${r.email || r.name}" is not a valid email`); return false; }
      }
    }
    return true;
  };

  const go = async (to: Step) => {
    if (step === 'recipients' && to !== 'recipients' && !validateRecipients()) return;
    await save(true);
    setStep(to);
  };

  const send = async () => {
    const saved = await save(true);
    if (!saved) return;
    if (isTemplate) { toast.success('Template saved'); nav('/templates'); return; }
    setSending(true);
    try {
      const r = await api<Envelope & { signUrl: string | null }>(`/envelopes/${env.id}/send`, { body: {} });
      if (r.signUrl && (isSelf || r.recipients.filter((x) => x.role !== 'cc').length === 1)) { nav(r.signUrl); return; }
      toast.success(isSelf ? 'Ready to sign' : 'Bundle sent for signature');
      nav(`/documents/${env.id}${r.signUrl ? '?signNow=1' : ''}`);
    } catch (e: any) { toast.error(e.message); } finally { setSending(false); }
  };

  return (
    <div className="h-screen flex flex-col bg-dash text-fg">
      {/* Topbar — exact pxxl.app flat shell bar + .ptl segmented step pill */}
      <header className="h-14 shrink-0 flex items-center gap-3 px-4 bg-[var(--bg)]">
        <Link to={isTemplate ? '/templates' : '/documents'} className="btn-icon" title="Back"><ArrowLeft size={16} /></Link>
        <div className="h-5 w-px bg-line" />
        <BulkDocuments size={16} className="text-soft shrink-0" />
        <input
          value={meta.title}
          onChange={(e) => updMeta({ title: e.target.value })}
          className="bg-transparent outline-none font-medium text-[14px] min-w-0 w-[200px] xl:w-[260px] truncate hover:bg-white/[0.06] light:hover:bg-black/[0.04] focus:bg-white/[0.06] light:focus:bg-black/[0.04] rounded-md px-2 py-1"
        />
        {isTemplate && <span className="chip shrink-0">Template</span>}
        <div className="flex-1" />
        <nav className="hidden md:flex items-center gap-0.5 rounded-[14px] border border-line bg-[var(--color-surface)] p-1 shrink-0">
          {steps.map((s, i) => {
            const active = s.id === step;
            return (
              <button
                key={s.id}
                onClick={() => i < stepIdx ? setStep(s.id) : go(s.id)}
                className={clsx(
                  'flex items-center gap-2 px-3 py-1.5 rounded-[10px] text-[12px] font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'bg-[#ff63f990] text-white ring-1 ring-[#ff63f9]/60 light:bg-white light:text-fg light:ring-black/10 light:shadow-sm'
                    : 'text-[#6A6A6A] hover:text-fg'
                )}
              >
                <span className={clsx('grid place-items-center h-4 w-4 rounded-full text-[10px] font-semibold shrink-0', active ? 'bg-white/20 text-white light:bg-black/10 light:text-fg' : i < stepIdx ? 'bg-white/15 text-fg light:bg-black/10' : 'bg-white/[0.06] text-soft light:bg-black/[0.06]')}>
                  {i < stepIdx ? <Check size={10} /> : i + 1}
                </span>
                {s.label}
              </button>
            );
          })}
        </nav>
        <div className="flex-1" />
        <span className="text-[11.5px] text-soft hidden xl:block whitespace-nowrap">{saving ? 'Saving…' : dirty ? 'Unsaved' : 'Saved'}</span>
        <button className="btn-secondary btn-sm shrink-0" onClick={() => save()} disabled={saving}><Save size={13} /> Save</button>
        {stepIdx < steps.length - 1 ? (
          <button className="btn-primary btn-sm shrink-0" onClick={() => go(steps[stepIdx + 1].id)}>Next <ArrowRight size={13} /></button>
        ) : (
          <button className="btn-primary btn-sm shrink-0" onClick={send} disabled={sending}>
            {sending ? <Loader2 size={13} className="animate-spin" /> : isTemplate ? <Check size={13} /> : isSelf ? <PenLine size={13} /> : <Send size={13} />}
            {isTemplate ? 'Save Template' : isSelf ? 'Sign Now' : 'Send'}
          </button>
        )}
      </header>

      {step === 'recipients' && (
        <RecipientsStep env={env} onEnvRefresh={(e: Envelope) => setEnv(e)} recipients={recipients} setRecipients={(r: Recipient[]) => { setRecipients(r); setDirty(true); }} meta={meta} updMeta={updMeta} me={user} />
      )}
      {step === 'fields' && (
        <FieldsStep env={env} recipients={recipients} fields={fields} setFields={(f) => { setFields(f); setDirty(true); }} isSelf={isSelf} />
      )}
      {step === 'review' && (
        <ReviewStep env={env} recipients={recipients} fields={fields} meta={meta} isSelf={isSelf} onSend={send} sending={sending} onEdit={setStep} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Step 1: Multi-Doc Bundle + Client Entity + Recipients + 2FA
function RecipientsStep({ env, onEnvRefresh, recipients, setRecipients, meta, updMeta, me }: any) {
  const isTemplate = env.is_template;
  const [contacts, setContacts] = useState<any[]>([]);
  const [entities, setEntities] = useState<ClientEntity[]>([]);
  const [presets, setPresets] = useState<BundleDetailTemplate[]>([]);
  const [firmTags, setFirmTags] = useState<BundleTag[]>([]);
  const [addingDoc, setAddingDoc] = useState(false);

  useEffect(() => {
    api('/contacts').then(setContacts).catch(() => {});
    api<ClientEntity[]>('/entities').then(setEntities).catch(() => {});
    api<BundleDetailTemplate[]>('/bundle-templates').then(setPresets).catch(() => {});
    api<BundleTag[]>('/tags').then(setFirmTags).catch(() => {});
  }, []);

  const applyPreset = (presetId: string) => {
    const p = presets.find((x) => x.id === presetId);
    if (!p) return;
    updMeta({
      title: p.subject || meta.title,
      message: p.body || meta.message,
      category: p.category || meta.category,
      tags: p.tags || meta.tags,
    });
    toast.success(`Applied preset "${p.name}"`);
  };

  const toggleTag = (tagName: string) => {
    const list = (meta.tags || '').split(',').map((s: string) => s.trim()).filter(Boolean);
    const idx = list.findIndex((t: string) => t.toLowerCase() === tagName.toLowerCase());
    const next = idx >= 0 ? list.filter((_: string, i: number) => i !== idx) : [...list, tagName];
    updMeta({ tags: next.join(', ') });
  };

  const sequential = meta.signing_order === 'sequential';
  const docs = env.documents || [];

  const addDocs = async (files: FileList | null) => {
    if (!files?.length) return;
    setAddingDoc(true);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      const updated = await api<Envelope>(`/envelopes/${env.id}/documents`, { body: fd });
      onEnvRefresh(updated);
      toast.success(`Added ${files.length} document${files.length > 1 ? 's' : ''} to bundle`);
    } catch (e: any) { toast.error(e.message); }
    finally { setAddingDoc(false); }
  };

  const updateDocAction = async (docId: string, action_type: DocAction) => {
    try {
      const updated = await api<Envelope>(`/envelopes/${env.id}/documents/${docId}`, { method: 'PUT', body: { action_type } });
      onEnvRefresh(updated);
    } catch (e: any) { toast.error(e.message); }
  };

  const removeDoc = async (docId: string) => {
    try {
      const updated = await api<Envelope>(`/envelopes/${env.id}/documents/${docId}`, { method: 'DELETE' });
      onEnvRefresh(updated);
      toast.success('Document removed from bundle');
    } catch (e: any) { toast.error(e.message); }
  };

  const add = (p: Partial<Recipient> = {}) => {
    const i = recipients.length;
    setRecipients([...recipients, { id: uid(), name: '', email: '', phone: '', role: 'signer', role_name: isTemplate ? `Signer ${i + 1}` : '', order_index: i + 1, color: COLORS[i % COLORS.length], auth_method: 'none', status: 'pending', ...p }]);
  };
  const upd = (id: string, patch: Partial<Recipient>) => setRecipients(recipients.map((r: Recipient) => (r.id === id ? { ...r, ...patch } : r)));
  const remove = (id: string) => setRecipients(recipients.filter((r: Recipient) => r.id !== id).map((r: Recipient, i: number) => ({ ...r, order_index: i + 1 })));
  const move = (i: number, d: number) => {
    const arr = [...recipients];
    const j = i + d; if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setRecipients(arr.map((r, k) => ({ ...r, order_index: k + 1 })));
  };

  const importEntityContacts = (entityId: string) => {
    const ent = entities.find((e) => e.id === entityId);
    updMeta({ entity_id: entityId, ...(ent?.sharepoint_folder ? { sharepoint_folder: ent.sharepoint_folder } : {}) });
    if (!ent?.contacts?.length) return;
    const existingEmails = new Set(recipients.map((r: Recipient) => r.email.toLowerCase()));
    const fresh = ent.contacts
      .filter((c) => !existingEmails.has(c.email.toLowerCase()))
      .map((c, idx) => ({
        id: uid(), name: c.name, email: c.email, phone: c.phone || '', role: 'signer' as Role,
        role_name: c.role_title || '', order_index: recipients.length + idx + 1,
        color: COLORS[(recipients.length + idx) % COLORS.length], auth_method: 'otp_email' as AuthMethod, status: 'pending' as const,
      }));
    if (fresh.length) {
      setRecipients([...recipients, ...fresh]);
      toast.success(`Added ${fresh.length} signer${fresh.length > 1 ? 's' : ''} from ${ent.name}`);
    }
  };

  const hasMe = recipients.some((r: Recipient) => r.email.toLowerCase() === me.email.toLowerCase());

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-[880px] mx-auto px-6 py-8 space-y-5">
        <h1 className="page-title">{isTemplate ? 'Template Setup' : 'Prepare Documents'}</h1>

        {/* Documents */}
        <section className="rounded-md bg-[var(--frame-outer)] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3">
            <h2 className="text-sm font-medium text-fg">Documents ({docs.length || 1} · {env.page_count}p)</h2>
            <label className="btn-secondary btn-sm cursor-pointer">
              {addingDoc ? <Loader2 size={13} className="animate-spin" /> : <FilePlus2 size={13} />} Add PDF
              <input type="file" multiple accept="application/pdf,image/png,image/jpeg" className="hidden" onChange={(e) => addDocs(e.target.files)} />
            </label>
          </div>
          <div className="rounded-md bg-[var(--frame-inner)] divide-y divide-line">
            {docs.map((d: any) => (
              <div key={d.id} className="px-4 py-3 flex flex-wrap items-center gap-3 text-xs">
                <BulkDocuments size={16} className="text-soft shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-fg truncate">{d.title}</div>
                  <div className="text-[11px] text-soft">Pages {d.start_page}–{d.start_page + d.page_count - 1}</div>
                </div>
                <Select
                  value={d.action_type}
                  onChange={(v) => updateDocAction(d.id, v as DocAction)}
                  size="sm"
                  options={[
                    { value: 'sign', label: 'Sign' },
                    { value: 'view', label: 'View Only' },
                    { value: 'approve', label: 'Approve' },
                  ]}
                  className="w-[130px]"
                />
                {docs.length > 1 && (
                  <button className="btn-icon hover:!text-danger" onClick={() => removeDoc(d.id)} title="Remove">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Client & Category */}
        <section className="rounded-md bg-[var(--frame-outer)] overflow-hidden">
          <div className="px-5 py-3">
            <h2 className="text-sm font-medium text-fg">Client &amp; Category</h2>
          </div>
          <div className="rounded-md bg-[var(--frame-inner)] px-5 py-4 grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Client</label>
              <Select
                value={meta.entity_id}
                onChange={(v) => importEntityContacts(v)}
                options={[
                  { value: '', label: 'None' },
                  ...entities.map((e) => ({ value: e.id, label: `${e.name} (${e.entity_type})` })),
                ]}
                className="w-full"
              />
            </div>
            <div>
              <label className="label">Category</label>
              <Select
                value={meta.category}
                onChange={(v) => updMeta({ category: v })}
                options={ACCOUNTING_CATEGORIES.map((c) => ({ value: c, label: c }))}
                className="w-full"
              />
            </div>
          </div>
        </section>

        {/* Recipients */}
        <section className="rounded-md bg-[var(--frame-outer)] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3">
            <div className="flex items-center gap-2">
              <Users size={15} className="text-soft" />
              <h2 className="text-sm font-medium text-fg">{isTemplate ? 'Roles' : 'Recipients'}</h2>
              <span className="chip">{recipients.length}</span>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted cursor-pointer select-none">
              <span>Signing order</span>
              <button type="button" role="switch" aria-checked={sequential} onClick={() => updMeta({ signing_order: sequential ? 'parallel' : 'sequential' })} className={clsx('switch', sequential && 'switch-on')}><span /></button>
            </label>
          </div>

          <div className="rounded-md bg-[var(--frame-inner)] p-4 space-y-2.5">
            {recipients.length === 0 && (
              <div className="rounded-lg border border-dashed border-line-muted py-8 text-center text-xs text-soft">
                No {isTemplate ? 'roles' : 'recipients'} added
              </div>
            )}
            {recipients.map((r: Recipient, i: number) => (
              <div key={r.id} className="rounded-lg bg-black/25 light:bg-black/[0.03] border border-line p-3.5 flex items-start gap-3" style={{ boxShadow: `inset 3px 0 0 ${r.color}` }}>
                {sequential ? (
                  <div className="flex flex-col items-center pt-0.5 gap-0.5">
                    <button className="text-soft hover:text-fg" onClick={() => move(i, -1)}><ChevronUp size={13} /></button>
                    <span className="grid place-items-center h-6 w-6 rounded-md bg-btn-hover text-[11px] font-mono">{i + 1}</span>
                    <button className="text-soft hover:text-fg" onClick={() => move(i, 1)}><ChevronDown size={13} /></button>
                  </div>
                ) : (
                  <GripVertical size={15} className="mt-2.5 text-soft/50" />
                )}

                <div className="flex-1 grid gap-3 md:grid-cols-2">
                  {isTemplate && (
                    <input className="input-line md:col-span-2 !text-[13px]" placeholder="Role name" value={r.role_name || ''} onChange={(e) => upd(r.id, { role_name: e.target.value })} />
                  )}
                  <ContactInput value={r.name} placeholder="Full name" contacts={contacts} onChange={(name: string) => upd(r.id, { name })} onPick={(c: any) => upd(r.id, { name: c.name, email: c.email, phone: c.phone || '' })} />
                  <input className="input-line !text-[13px]" type="email" placeholder="Email" value={r.email} onChange={(e) => upd(r.id, { email: e.target.value })} />

                  <div className="md:col-span-2 flex flex-wrap items-center gap-2 pt-1">
                    <Select
                      value={r.role}
                      onChange={(v) => upd(r.id, { role: v as Role })}
                      size="sm"
                      options={(Object.keys(ROLE_LABEL) as Role[]).map((k) => ({ value: k, label: ROLE_LABEL[k] }))}
                      className="w-[165px]"
                    />

                    <div className="inline-flex items-center gap-1.5">
                      <ShieldCheck size={13} className="text-soft" />
                      <Select
                        value={r.auth_method || 'none'}
                        onChange={(v) => upd(r.id, { auth_method: v as AuthMethod })}
                        size="sm"
                        options={[
                          { value: 'none', label: 'No Verification' },
                          { value: 'otp_email', label: 'Email Verification (2FA)' },
                          { value: 'access_code', label: 'PIN Code' },
                        ]}
                        className="w-[185px]"
                      />
                    </div>

                    {r.auth_method === 'access_code' && (
                      <div className="relative flex items-center">
                        <KeyRound size={12} className="absolute left-2.5 text-soft" />
                        <input
                          className="input !h-8 !pl-7 w-[140px] text-xs"
                          placeholder="PIN code"
                          value={r.access_code || ''}
                          onChange={(e) => upd(r.id, { access_code: e.target.value })}
                        />
                      </div>
                    )}

                    <div className="flex items-center gap-1 ml-auto">
                      {COLORS.slice(0, 6).map((c) => (
                        <button key={c} onClick={() => upd(r.id, { color: c })} className={clsx('h-3.5 w-3.5 rounded-full transition', r.color === c ? 'ring-2 ring-white/70 scale-110' : 'opacity-55 hover:opacity-100')} style={{ background: c }} />
                      ))}
                    </div>
                  </div>

                  {docs.length > 1 && (
                    <div className="md:col-span-2 pt-2 mt-1 border-t border-line space-y-1.5">
                      <div className="text-[11px] font-medium text-soft">Per-document access</div>
                      <div className="grid sm:grid-cols-2 gap-1.5">
                        {docs.map((d: any) => {
                          const cur = r.doc_permissions?.[d.id] || (r.role === 'viewer' || r.role === 'cc' ? 'view' : d.action_type || 'sign');
                          return (
                            <div key={d.id} className="flex items-center justify-between gap-2 rounded bg-white/[0.03] light:bg-black/[0.03] px-2.5 py-1.5 text-[11.5px]">
                              <span className="truncate text-muted">{d.title}</span>
                              <select
                                value={cur}
                                onChange={(e) => upd(r.id, { doc_permissions: { ...(r.doc_permissions || {}), [d.id]: e.target.value as any } })}
                                className="bg-transparent text-fg text-[11px] font-medium outline-none cursor-pointer"
                              >
                                <option value="sign">Sign</option>
                                <option value="view">View only</option>
                                <option value="no_access">No access</option>
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                <button className="btn-icon opacity-60 hover:opacity-100 hover:!text-danger" onClick={() => remove(r.id)} title="Remove"><Trash2 size={14} /></button>
              </div>
            ))}

            <div className="flex flex-wrap gap-2 pt-2">
              <button className="btn-secondary btn-sm" onClick={() => add()}><Plus size={13} /> Add {isTemplate ? 'Role' : 'Recipient'}</button>
              {!isTemplate && !hasMe && <button className="btn-ghost btn-sm" onClick={() => add({ name: me.name, email: me.email })}><BulkUser size={14} /> Add Myself</button>}
            </div>
          </div>
        </section>

        {/* Message & Delivery */}
        <section className="rounded-md bg-[var(--frame-outer)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
            <h2 className="text-sm font-medium text-fg">Email &amp; Signing Options</h2>
            {presets.length > 0 && (
              <Select
                value=""
                onChange={(v) => { if (v) applyPreset(v); }}
                placeholder="Apply email template"
                size="sm"
                options={presets.map((p) => ({ value: p.id, label: p.name }))}
                className="w-[210px]"
              />
            )}
          </div>
          <div className="rounded-md bg-[var(--frame-inner)] px-5 py-4 space-y-4">
            <div>
              <label className="label">Email subject</label>
              <input className="input-line" value={meta.title} onChange={(e) => updMeta({ title: e.target.value })} />
            </div>
            <div>
              <label className="label">Email message</label>
              <textarea className="textarea" rows={3} value={meta.message} onChange={(e) => updMeta({ message: e.target.value })} />
            </div>
            {isTemplate && (
              <div>
                <label className="label">Template note</label>
                <input className="input-line" value={meta.template_description} onChange={(e) => updMeta({ template_description: e.target.value })} />
              </div>
            )}
            <div className="grid md:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="label">Signing mode</label>
                <Select
                  value={meta.signing_mode}
                  onChange={(v) => updMeta({ signing_mode: v as any })}
                  options={[
                    { value: 'placeholders', label: 'Signature Fields' },
                    { value: 'whole', label: 'Sign Entire Document' },
                  ]}
                  className="w-full"
                />
              </div>
              <div>
                <label className="label">Rejection mode</label>
                <Select
                  value={meta.rejection_mode}
                  onChange={(v) => updMeta({ rejection_mode: v as any })}
                  options={[
                    { value: 'entire_bundle', label: 'Decline Entire Request' },
                    { value: 'by_document', label: 'Reject Individual Document' },
                  ]}
                  className="w-full"
                />
              </div>
              <div className="md:col-span-2 space-y-2">
                <label className="label">Tags</label>
                <input className="input-line" placeholder="#FY26, #BAS" value={meta.tags} onChange={(e) => updMeta({ tags: e.target.value })} />
                {firmTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {firmTags.map((t) => {
                      const active = (meta.tags || '').toLowerCase().includes(t.name.toLowerCase());
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => toggleTag(t.name)}
                          className={clsx(
                            'rounded-full px-2.5 py-0.5 text-[11px] border transition',
                            active ? 'border-[#ff63f9]/70 bg-[#ff63f9]/20 text-fg' : 'border-line text-soft hover:text-fg hover:border-line-muted'
                          )}
                        >
                          {t.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              {!isTemplate && (
                <div>
                  <label className="label">Due date</label>
                  <input type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={meta.due_at} onChange={(e) => updMeta({ due_at: e.target.value })} />
                </div>
              )}
              <div>
                <label className="label">Due-date reminder</label>
                <Select
                  value={meta.reminder_mode}
                  onChange={(v) => updMeta({ reminder_mode: v as any })}
                  options={[
                    { value: 'none', label: 'Off' },
                    { value: 'day_before', label: 'Day before due' },
                    { value: 'on_due', label: 'On due date' },
                  ]}
                  className="w-full"
                />
              </div>
              <div>
                <label className="label">Overdue reminders</label>
                <Select
                  value={meta.overdue_mode}
                  onChange={(v) => updMeta({ overdue_mode: v as any })}
                  options={[
                    { value: 'none', label: 'Off' },
                    { value: 'weekly', label: 'Weekly' },
                  ]}
                  className="w-full"
                />
              </div>
              {meta.signing_mode === 'whole' ? (
                <div>
                  <label className="label">Auto-initial every page</label>
                  <Select
                    value={meta.auto_initials}
                    onChange={(v) => updMeta({ auto_initials: v })}
                    options={[
                      { value: 'none', label: 'Off' },
                      { value: 'bottom_right', label: 'Bottom Right' },
                      { value: 'bottom_left', label: 'Bottom Left' },
                    ]}
                    className="w-full"
                  />
                </div>
              ) : (
                !isTemplate && (
                  <div>
                    <label className="label">Expiry date</label>
                    <input type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={meta.expires_at} onChange={(e) => updMeta({ expires_at: e.target.value })} />
                  </div>
                )
              )}
            </div>
            <div className="grid md:grid-cols-2 gap-4 pt-3 border-t border-line">
              <div>
                <label className="label">SharePoint auto-file folder</label>
                <input
                  className="input-line font-mono text-xs"
                  placeholder="G9999_PKTEST Test Group/PKTEST_Test Client"
                  value={meta.sharepoint_folder}
                  onChange={(e) => updMeta({ sharepoint_folder: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Financial year</label>
                <input
                  className="input-line font-mono text-xs"
                  placeholder="2027"
                  value={meta.financial_year}
                  onChange={(e) => updMeta({ financial_year: e.target.value })}
                />
              </div>
            </div>
            <label className="flex items-center justify-between pt-3 border-t border-line text-xs cursor-pointer">
              <span className="text-fg font-medium">Allow recipient to delegate signing</span>
              <button type="button" onClick={() => updMeta({ allow_reassign: !meta.allow_reassign })} className={clsx('switch', meta.allow_reassign && 'switch-on')}><span /></button>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}

function ContactInput({ value, onChange, onPick, contacts, placeholder }: any) {
  const [open, setOpen] = useState(false);
  const matches = useMemo(() => (value ? contacts.filter((c: any) => (c.name + c.email).toLowerCase().includes(value.toLowerCase())).slice(0, 5) : []), [value, contacts]);
  return (
    <div className="relative">
      <input className="input-line !text-[13px]" placeholder={placeholder} value={value} onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {open && matches.length > 0 && (
        <div className="menu absolute z-20 left-0 right-0 top-full mt-1">
          {matches.map((c: any) => (
            <button key={c.id} className="menu-item" onMouseDown={() => { onPick(c); setOpen(false); }}>
              <Avatar name={c.name} size={20} />
              <span className="truncate">{c.name}</span>
              <span className="text-soft text-[11px] truncate ml-auto">{c.email}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Step 2: Tagging Fields across Multi-Doc Bundle
function FieldsStep({ env, recipients, fields, setFields, isSelf }: { env: Envelope; recipients: Recipient[]; fields: Field[]; setFields: (f: Field[]) => void; isSelf: boolean }) {
  const actionable = recipients.filter((r) => r.role === 'signer' || r.role === 'approver');
  const [active, setActive] = useState<string>(actionable[0]?.id || recipients[0]?.id || '');
  const [selected, setSelected] = useState<string | null>(null);
  const [armed, setArmed] = useState<FieldType | null>(null);
  const pageEls = useRef<Record<number, HTMLDivElement | null>>({});
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const activeRec = recipients.find((r) => r.id === active);
  const sel = fields.find((f) => f.id === selected) || null;
  const colorOf = (rid: string | null) => recipients.find((r) => r.id === rid)?.color || '#888';
  const docs = env.documents || [];

  const place = (type: FieldType, page: number, cx: number, cy: number) => {
    const m = FIELD_META[type];
    const el = pageEls.current[page];
    const ratio = el ? el.clientWidth / el.clientHeight : 0.77;
    const w = m.w, h = type === 'checkbox' ? m.w * ratio : m.h;
    const f: Field = {
      id: uid(), recipient_id: active || null, type, page,
      x: Math.max(0, Math.min(1 - w, cx - w / 2)), y: Math.max(0, Math.min(1 - h, cy - h / 2)), w, h,
      required: true,
      label: type === 'attachment' ? 'Supporting Document' : type === 'stamp' ? 'APPROVED - PINK ACCOUNTING' : '',
      options: type === 'dropdown' ? 'Option 1, Option 2, Option 3' : type === 'radio' ? 'Yes, No' : '',
      value: type === 'stamp' ? 'APPROVED - PINK ACCOUNTING' : null,
    };
    setFields([...fieldsRef.current, f]);
    setSelected(f.id);
  };
  const upd = (id: string, patch: Partial<Field>) => setFields(fieldsRef.current.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const del = (id: string) => { setFields(fieldsRef.current.filter((f) => f.id !== id)); setSelected(null); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected || (e.target as HTMLElement).closest('input,textarea,select')) return;
      const f = fieldsRef.current.find((x) => x.id === selected); if (!f) return;
      const step = e.shiftKey ? 0.01 : 0.002;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(selected); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); upd(f.id, { x: Math.max(0, f.x - step) }); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); upd(f.id, { x: Math.min(1 - f.w, f.x + step) }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); upd(f.id, { y: Math.max(0, f.y - step) }); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); upd(f.id, { y: Math.min(1 - f.h, f.y + step) }); }
      else if ((e.ctrlKey || e.metaKey) && e.key === 'd') { e.preventDefault(); const c = { ...f, id: uid(), y: Math.min(1 - f.h, f.y + f.h + 0.01) }; setFields([...fieldsRef.current, c]); setSelected(c.id); }
      else if (e.key === 'Escape') { setSelected(null); setArmed(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const startDrag = (e: React.PointerEvent, f: Field, mode: 'move' | 'resize') => {
    e.stopPropagation(); e.preventDefault();
    setSelected(f.id);
    const el = pageEls.current[f.page]; if (!el) return;
    const rect = el.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, o = { ...f };
    const mv = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / rect.width, dy = (ev.clientY - sy) / rect.height;
      if (mode === 'move') upd(f.id, { x: Math.max(0, Math.min(1 - o.w, o.x + dx)), y: Math.max(0, Math.min(1 - o.h, o.y + dy)) });
      else upd(f.id, { w: Math.max(0.02, Math.min(1 - o.x, o.w + dx)), h: Math.max(0.015, Math.min(1 - o.y, o.h + dy)) });
    };
    const upH = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', upH); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', upH);
  };

  const counts = useMemo(() => Object.fromEntries(recipients.map((r) => [r.id, fields.filter((f) => f.recipient_id === r.id).length])), [recipients, fields]);

  return (
    <div className="flex-1 flex min-h-0 bg-[var(--bg)] px-2.5 pb-2.5 gap-2.5">
      {/* Left: recipients + 13-field palette (calm pxxl neutral panel) */}
      <aside className="w-[252px] shrink-0 rounded-[1rem] border border-[var(--arch-card-border)] bg-[var(--dashboard-page-bg)] flex flex-col min-h-0 overflow-hidden">
        {!isSelf && (
          <div className="p-3 border-b border-line">
            <div className="label !mb-2">Placing fields for</div>
            <div className="space-y-1">
              {recipients.filter((r) => r.role !== 'cc').map((r) => (
                <button key={r.id} onClick={() => setActive(r.id)} className={clsx('w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition', active === r.id ? 'bg-[var(--stat-card-bg)] text-fg' : 'text-muted hover:text-fg hover:bg-white/[0.04] light:hover:bg-black/[0.04]')}>
                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: r.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] truncate">{r.name || r.role_name || 'Unnamed'}</span>
                    <span className="block text-[10.5px] text-soft truncate">{r.role_name && r.name ? r.role_name : r.role}</span>
                  </span>
                  <span className="text-[11px] font-mono text-soft">{counts[r.id] || 0}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="p-3 overflow-y-auto flex-1">
          <div className="label !mb-2">Fields</div>
          <div className="grid grid-cols-1 gap-0.5">
            {PALETTE.map((t) => {
              const Icon = FIELD_ICONS[t];
              return (
                <div key={t} draggable onDragStart={(e) => { e.dataTransfer.setData('text/field-type', t); e.dataTransfer.effectAllowed = 'copy'; }}
                  onClick={() => setArmed(armed === t ? null : t)}
                  className={clsx('flex items-center gap-2.5 rounded-lg px-2.5 h-8 text-[12.5px] cursor-grab active:cursor-grabbing transition', armed === t ? 'bg-[var(--stat-card-bg)] text-fg ring-1 ring-line-muted' : 'text-muted hover:text-fg hover:bg-white/[0.04] light:hover:bg-black/[0.04]')}>
                  <span className="grid place-items-center h-5 w-5 rounded bg-white/[0.06] light:bg-black/[0.05] text-soft"><Icon size={12} /></span>
                  {FIELD_META[t].label}
                  {armed === t ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#ff63f9]" /> : <GripVertical size={12} className="ml-auto text-soft/40" />}
                </div>
              );
            })}
          </div>
          {armed && <p className="mt-2.5 text-[11.5px] text-muted flex items-center gap-1.5"><MousePointerClick size={13} className="text-soft" /> Click page to place {FIELD_META[armed].label}</p>}
        </div>
      </aside>

      {/* Center: Exact pxxl.app /preview #0b0b0b (#efeaf1 light) 20x20 dot-grid preparation canvas */}
      <main className="flex-1 flex flex-col min-w-0 rounded-[20px] border border-[var(--arch-border)] pxxl-dot-canvas overflow-hidden">
        {docs.length > 1 && (
          <div className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 border-b border-[var(--arch-border)] bg-[var(--arch-control)]/80 overflow-x-auto">
            {docs.map((d) => (
              <button
                key={d.id}
                onClick={() => pageEls.current[d.start_page]?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--arch-control-border)] bg-[var(--arch-control)] hover:bg-white/[0.06] light:hover:bg-black/[0.04] px-2.5 py-1 text-[11.5px] text-fg whitespace-nowrap transition"
              >
                <BulkDocuments size={13} className="text-soft" />
                <span>{d.order_index}. {d.title}</span>
                <span className="text-[10px] text-soft uppercase">({d.action_type})</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-4 py-6" onClick={() => setSelected(null)}>
          <PdfPages url={`/api/envelopes/${env.id}/file`} maxWidth={820}
            onPageRef={(p, el) => { pageEls.current[p] = el; }}
            pageProps={(page) => ({
              onDragOver: (e) => e.preventDefault(),
              onDrop: (e) => {
                e.preventDefault();
                const t = e.dataTransfer.getData('text/field-type') as FieldType; if (!t) return;
                const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
                place(t, page, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
              },
              onClick: (e) => {
                if (!armed) return;
                e.stopPropagation();
                const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
                place(armed, page, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
              },
              style: { cursor: armed ? 'crosshair' : undefined },
            })}
            overlay={(page) => fields.filter((f) => f.page === page).map((f) => {
              const Icon = FIELD_ICONS[f.type];
              const c = colorOf(f.recipient_id);
              const isSel = f.id === selected;
              const rec = recipients.find((r) => r.id === f.recipient_id);
              return (
                <div key={f.id} onPointerDown={(e) => startDrag(e, f, 'move')} onClick={(e) => e.stopPropagation()}
                  className={clsx('absolute flex items-center gap-1 rounded-[4px] cursor-move select-none text-[11px] font-medium overflow-hidden', isSel && 'z-10')}
                  style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%`, background: `${c}26`, border: `1.5px ${isSel ? 'solid' : 'dashed'} ${c}`, color: '#1a1a1a', boxShadow: isSel ? `0 0 0 3px ${c}40` : undefined, justifyContent: f.type === 'checkbox' ? 'center' : undefined, paddingLeft: f.type === 'checkbox' ? 0 : 6 }}>
                  <Icon size={12} style={{ color: c, flexShrink: 0 }} />
                  {f.type !== 'checkbox' && <span className="truncate">{f.label || FIELD_META[f.type].label}{f.required ? '' : ' (opt)'}</span>}
                  {isSel && !isSelf && rec && f.type !== 'checkbox' && <span className="ml-auto mr-1 truncate text-[9px] opacity-60">{rec.name || rec.role_name}</span>}
                  {isSel && <span onPointerDown={(e) => startDrag(e, f, 'resize')} className="absolute right-0 bottom-0 h-2.5 w-2.5 cursor-se-resize" style={{ background: c }} />}
                </div>
              );
            })}
          />
        </div>
      </main>

      {/* Right: Field Properties (calm pxxl neutral panel) */}
      <aside className="w-[260px] shrink-0 rounded-[1rem] border border-[var(--arch-card-border)] bg-[var(--dashboard-page-bg)] p-4 overflow-y-auto hidden lg:block">
        {sel ? (
          <div className="space-y-4 animate-fade-in">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">{(() => { const I = FIELD_ICONS[sel.type]; return <I size={14} />; })()} {FIELD_META[sel.type].label}</div>
              <span className="text-[11px] font-mono text-soft">p.{sel.page}</span>
            </div>
            {!isSelf && (
              <div>
                <label className="label">Assigned to</label>
                <Select
                  value={sel.recipient_id || ''}
                  onChange={(v) => upd(sel.id, { recipient_id: v })}
                  options={recipients.filter((r) => r.role !== 'cc').map((r) => ({ value: r.id, label: r.name || r.role_name || 'Unnamed' }))}
                  className="w-full"
                />
              </div>
            )}
            <div>
              <label className="label">{sel.type === 'stamp' ? 'Stamp text' : 'Label / placeholder'}</label>
              <input className="input-line !text-[13px]" value={sel.label} placeholder={FIELD_META[sel.type].label} onChange={(e) => upd(sel.id, { label: e.target.value, ...(sel.type === 'stamp' ? { value: e.target.value } : {}) })} />
            </div>
            {(sel.type === 'dropdown' || sel.type === 'radio') && (
              <div>
                <label className="label">Options (comma separated)</label>
                <textarea className="textarea" rows={3} value={sel.options} onChange={(e) => upd(sel.id, { options: e.target.value })} />
              </div>
            )}
            {sel.type !== 'date' && (
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Required</span>
                <button type="button" onClick={() => upd(sel.id, { required: !sel.required })} className={clsx('switch', sel.required && 'switch-on')}><span /></button>
              </label>
            )}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button className="btn-secondary btn-sm" onClick={() => { const c = { ...sel, id: uid(), y: Math.min(1 - sel.h, sel.y + sel.h + 0.01) }; setFields([...fields, c]); setSelected(c.id); }}><Copy size={12} /> Duplicate</button>
              <button className="btn-danger btn-sm" onClick={() => del(sel.id)}><Trash2 size={12} /> Delete</button>
            </div>
          </div>
        ) : (
          <div className="text-center pt-14 px-2">
            <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-xl bg-[var(--frame-inner)] text-soft"><MousePointerClick size={17} /></div>
            <div className="font-medium text-sm">No field selected</div>
            <div className="mt-6 text-left space-y-2">
              {recipients.filter((r) => r.role !== 'cc').map((r) => (
                <div key={r.id} className="flex items-center gap-2 text-xs">
                  <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
                  <span className="truncate flex-1">{r.name || r.role_name}</span>
                  <span className={clsx('font-mono text-[11px] whitespace-nowrap', r.role === 'signer' && !counts[r.id] ? 'text-warning' : 'text-soft')}>{counts[r.id] || 0} fields</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

// ------------------------------------------------------------------ Step 3: Review & Send
function ReviewStep({ env, recipients, fields, meta, isSelf, onSend, sending, onEdit }: any) {
  const isTemplate = env.is_template;
  const issues: string[] = [];
  if (meta.signing_mode !== 'whole') {
    for (const r of recipients as Recipient[]) {
      if (r.role === 'signer' && !fields.some((f: Field) => f.recipient_id === r.id)) issues.push(`${r.name || r.role_name} has no fields to complete.`);
    }
  }
  const [showMsg, setShowMsg] = useState(false);
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-[760px] mx-auto px-6 py-10 space-y-5">
        <div>
          <h1 className="page-title">{isTemplate ? 'Save template' : isSelf ? 'Ready to sign' : 'Review & send bundle'}</h1>
          <p className="page-sub">{isTemplate ? 'Confirm roles and fields, then save to your library.' : isSelf ? 'You’ll open the signing view to place your signature and stamp.' : 'Verify bundle files, 2FA settings, and recipients before dispatching.'}</p>
        </div>
        {issues.length > 0 && (
          <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-xs text-warning space-y-1">
            {issues.map((i) => <div key={i}>• {i}</div>)}
            <button className="underline mt-1" onClick={() => onEdit('fields')}>Back to fields</button>
          </div>
        )}
        <div className="card p-5 flex items-center gap-4">
          <div className="grid h-11 w-9 place-items-center rounded-md bg-[var(--frame-inner)] text-soft"><BulkDocuments size={18} /></div>
          <div className="min-w-0 flex-1">
            <div className="font-medium truncate">{meta.title}</div>
            <div className="text-xs text-soft mt-0.5">{(env.documents?.length || 1)} doc{(env.documents?.length || 1) > 1 ? 's' : ''} · {env.page_count} page{env.page_count > 1 ? 's' : ''} · {fields.length} field{fields.length === 1 ? '' : 's'} · {meta.category}</div>
          </div>
          {!isSelf && <button className="btn-secondary btn-sm" onClick={() => setShowMsg(true)}>Preview email</button>}
        </div>
        {!isSelf && (
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
              <h2 className="section-title">Recipients</h2>
              <span className="text-xs text-soft">{meta.signing_order === 'sequential' ? 'Sequential signing order' : 'Parallel signing'}</span>
            </div>
            {(recipients as Recipient[]).map((r, i) => (
              <div key={r.id} className="flex items-center gap-3 px-5 py-3 border-b border-line last:border-0">
                {meta.signing_order === 'sequential' && <span className="text-xs font-mono text-soft w-4">{i + 1}</span>}
                <Avatar name={r.name || r.role_name || '?'} color={r.color} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] truncate">{r.name || <span className="text-soft">{r.role_name}</span>}</div>
                  <div className="text-xs text-soft truncate">{r.email || 'Filled when template is used'}</div>
                </div>
                {r.auth_method === 'otp_email' && <span className="chip text-emerald-400">2FA OTP</span>}
                {r.auth_method === 'access_code' && <span className="chip text-warning">PIN Code</span>}
                <span className="chip">{ROLE_LABEL[r.role as Role]}</span>
                <span className="text-xs font-mono text-soft whitespace-nowrap">{fields.filter((f: Field) => f.recipient_id === r.id).length} fields</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-secondary" onClick={() => onEdit('fields')}>Back to fields</button>
          <button className="btn-primary" onClick={onSend} disabled={sending}>
            {sending ? <Loader2 size={14} className="animate-spin" /> : isTemplate ? <Check size={14} /> : isSelf ? <PenLine size={14} /> : <Send size={14} />}
            {isTemplate ? 'Save template' : isSelf ? 'Continue to sign' : 'Send bundle'}
          </button>
        </div>
      </div>
      <Modal open={showMsg} onClose={() => setShowMsg(false)} title="Client email preview" width={520}>
        <div className="rounded-lg bg-[var(--frame-inner)] p-5 text-[13px] space-y-3">
          <div className="text-soft text-xs">Subject: <span className="text-fg">Please sign “{meta.title}”</span></div>
          <div className="font-medium text-base">Please sign “{meta.title}”</div>
          <p className="text-muted whitespace-pre-line">{meta.message || 'You have been requested to sign this accounting bundle.'}</p>
          <span className="inline-block btn-primary btn-sm pointer-events-none">Review &amp; sign</span>
        </div>
      </Modal>
    </div>
  );
}
