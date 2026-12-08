import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import {
  AlertTriangle, ArrowDown, Check, CheckCircle2, Download, FileCheck2, FileText, Flag, KeyRound, Loader2,
  Paperclip, PenLine, ShieldCheck, UserCheck, XCircle,
} from 'lucide-react';
import { api, ApiError, FIELD_META, fmtDate, type AttachmentRow, type BundleDocument, type Field, type Recipient } from '../lib/api';
import { PdfPages } from '../components/PdfPages';
import { SignaturePad } from '../components/SignaturePad';
import { BrandLogo, Modal, Spinner, StatusBadge } from '../components/ui';

interface SignPayload {
  envelope: {
    id: string; title: string; category?: string; message: string; status: string; page_count: number;
    signing_order: string; signing_mode?: 'placeholders' | 'whole'; rejection_mode?: 'entire_bundle' | 'by_document';
    due_at?: string | null; allow_reassign: boolean; expires_at: string | null; void_reason: string | null; completed_at: string | null;
  };
  recipient: Recipient;
  canAct: boolean;
  branding?: { logo?: string; bannerColor?: string; buttonColor?: string; helpText?: string; helpEmail?: string };
  owner: { name: string; email: string; company: string };
  documents: BundleDocument[];
  recipients: Recipient[];
  fields: Field[];
  attachments: AttachmentRow[];
}

export default function Sign() {
  const { token = '' } = useParams();
  const [data, setData] = useState<SignPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  // Access code / 2FA OTP gates
  const [gate, setGate] = useState<{ mode: 'code' | 'otp'; title: string; sender: string; maskedEmail?: string } | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authHdrs, setAuthHdrs] = useState<Record<string, string>>({});

  const [values, setValues] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<AttachmentRow[]>([]);
  const [consent, setConsent] = useState(true);
  const [savedSig, setSavedSig] = useState<string | null>(null);
  const [savedInit, setSavedInit] = useState<string | null>(null);
  const [padModal, setPadModal] = useState<{ fieldId: string; kind: 'signature' | 'initials' } | null>(null);
  const [padDraft, setPadDraft] = useState<string | null>(null);

  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [rejectDoc, setRejectDoc] = useState<BundleDocument | null>(null);
  const [rejectDocReason, setRejectDocReason] = useState('');
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignForm, setReassignForm] = useState({ name: '', email: '', reason: '' });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ completed: boolean; declined?: boolean; reassigned?: boolean } | null>(null);

  const fieldEls = useRef<Record<string, HTMLDivElement | null>>({});
  const pageEls = useRef<Record<number, HTMLDivElement | null>>({});

  const load = useCallback(async (hdrs: Record<string, string> = {}) => {
    setLoading(true); setErr('');
    try {
      const res = await api<SignPayload>(`/sign/${token}`, { headers: hdrs });
      setData(res);
      setAttachments(res.attachments || []);
      setGate(null);
      setAuthHdrs(hdrs);

      const init: Record<string, string> = {};
      const today = new Date().toLocaleDateString();
      for (const f of res.fields) {
        if (f.value != null) init[f.id] = f.value;
        else if (f.mine) {
          if (f.type === 'date') init[f.id] = today;
          else if (f.type === 'name') init[f.id] = res.recipient.name;
          else if (f.type === 'email') init[f.id] = res.recipient.email;
          else if (f.type === 'stamp') init[f.id] = f.label || 'APPROVED - PINK TAX ACCOUNTING';
        }
      }
      setValues(init);

      if (res.canAct) api(`/sign/${token}/view`, { method: 'POST', headers: hdrs }).catch(() => {});
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 403 && (e.data?.needsCode || e.data?.needsOtp)) {
        setGate({ mode: e.data.needsOtp ? 'otp' : 'code', title: e.data.title, sender: e.data.sender, maskedEmail: e.data.maskedEmail });
        if (Object.keys(hdrs).length) toast.error('Verification failed — check code');
      } else setErr(e.message || 'Could not open signing link');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const sendOtp = async () => {
    try {
      const r = await api<{ maskedEmail: string }>(`/sign/${token}/otp/send`, { method: 'POST' });
      setOtpSent(true);
      toast.success(`Verification code sent to ${r.maskedEmail}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ otpToken: string }>(`/sign/${token}/otp/verify`, { method: 'POST', body: { code: codeInput.trim() } });
      await load({ 'x-otp-token': r.otpToken });
    } catch (err: any) { toast.error(err.message); }
  };

  const myFields = useMemo(() => (data ? data.fields.filter((f) => f.mine) : []), [data]);
  const requiredFields = useMemo(() => myFields.filter((f) => f.required), [myFields]);
  const isFilled = (f: Field) => {
    if (f.type === 'attachment') return attachments.some((a) => a.field_id === f.id);
    const v = values[f.id];
    if (f.type === 'checkbox') return f.required ? v === 'true' : true;
    return Boolean(v && v.trim());
  };
  const missing = useMemo(() => requiredFields.filter((f) => !isFilled(f)), [requiredFields, values, attachments]);
  const completedCount = requiredFields.length - missing.length;

  const jumpToNext = () => {
    const target = missing[0] || myFields[0];
    if (!target) return;
    fieldEls.current[target.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (target.type === 'signature' || target.type === 'initials') openPad(target);
  };

  const openPad = (f: Field) => {
    const kind = f.type === 'initials' ? 'initials' : 'signature';
    const cached = kind === 'signature' ? savedSig : savedInit;
    if (cached && !values[f.id]) { setValues((v) => ({ ...v, [f.id]: cached })); return; }
    setPadDraft(null);
    setPadModal({ fieldId: f.id, kind });
  };

  const applyPad = () => {
    if (!padModal || !padDraft) return;
    if (padModal.kind === 'signature') setSavedSig(padDraft);
    else setSavedInit(padDraft);
    if (padModal.fieldId !== '__whole__') {
      setValues((v) => ({ ...v, [padModal.fieldId]: padDraft }));
    }
    setPadModal(null);
  };

  const uploadAttachment = async (fieldId: string, label: string, file?: File) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('field_id', fieldId);
    fd.append('label', label || 'Supporting attachment');
    try {
      const a = await api<AttachmentRow>(`/sign/${token}/attachments`, { headers: authHdrs, body: fd });
      setAttachments((prev) => [...prev, a]);
      toast.success(`Uploaded ${a.original_name}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const finish = async () => {
    if (!data) return;
    if (data.envelope.signing_mode === 'whole' && data.recipient.role === 'signer' && !savedSig && !myFields.some((f) => f.type === 'signature' && values[f.id])) {
      setPadDraft(null);
      setPadModal({ fieldId: '__whole__', kind: 'signature' });
      return;
    }
    if (missing.length > 0) {
      toast.error(`Please complete ${missing.length} required field${missing.length > 1 ? 's' : ''}`);
      jumpToNext();
      return;
    }
    if (!consent) { toast.error('Please agree to use electronic signatures'); return; }
    setSubmitting(true);
    try {
      const r = await api<{ ok: boolean; completed: boolean }>(`/sign/${token}/complete`, {
        method: 'POST', headers: authHdrs, body: { consent, values, signature: savedSig },
      });
      setDone({ completed: r.completed });
      toast.success(r.completed ? 'Bundle completed & sealed!' : 'Signature submitted!');
      load(authHdrs);
    } catch (e: any) { toast.error(e.message); }
    finally { setSubmitting(false); }
  };

  const decline = async () => {
    if (!declineReason.trim()) { toast.error('Please enter a reason'); return; }
    setSubmitting(true);
    try {
      await api(`/sign/${token}/decline`, { method: 'POST', headers: authHdrs, body: { reason: declineReason } });
      setDeclineOpen(false);
      setDone({ completed: false, declined: true });
      load(authHdrs);
    } catch (e: any) { toast.error(e.message); }
    finally { setSubmitting(false); }
  };

  const submitRejectDoc = async () => {
    if (!rejectDoc || !rejectDocReason.trim()) { toast.error('Please enter why this document needs changes'); return; }
    setSubmitting(true);
    try {
      await api(`/sign/${token}/reject-document`, { method: 'POST', headers: authHdrs, body: { doc_id: rejectDoc.id, reason: rejectDocReason } });
      toast.success(`Flagged "${rejectDoc.title}" — your accountant has been notified`);
      setRejectDoc(null);
      setRejectDocReason('');
      load(authHdrs);
    } catch (e: any) { toast.error(e.message); }
    finally { setSubmitting(false); }
  };

  const reassign = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api(`/sign/${token}/reassign`, { method: 'POST', headers: authHdrs, body: reassignForm });
      setReassignOpen(false);
      setDone({ completed: false, reassigned: true });
      toast.success(`Reassigned to ${reassignForm.name}`);
    } catch (err: any) { toast.error(err.message); }
    finally { setSubmitting(false); }
  };

  const downloadSigned = async () => {
    const res = await fetch(`/api/sign/${token}/download`, { headers: authHdrs });
    if (!res.ok) { toast.error('Could not download signed PDF'); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${data?.envelope.title || 'document'} (signed).pdf`; a.click();
  };

  if (loading) return <div className="min-h-screen bg-dash grid place-items-center text-fg"><Spinner size={24} /></div>;

  // 2FA OTP / Access Code Security Gate (FuseSign Standard Security)
  if (gate) {
    return (
      <div className="min-h-screen bg-[var(--bg)] grid place-items-center p-6 text-fg">
        <div className="w-full max-w-[440px] rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-7 space-y-5">
          <BrandLogo />
          <div>
            <div className="inline-flex items-center gap-1.5 text-[#ff63f9] text-xs font-medium mb-1">
              {gate.mode === 'otp' ? <ShieldCheck size={14} /> : <KeyRound size={14} />}
              {gate.mode === 'otp' ? '2FA Verification Required' : 'Access Code Required'}
            </div>
            <h1 className="text-lg font-medium">{gate.title}</h1>
            <p className="text-xs text-soft mt-1">
              {gate.mode === 'otp'
                ? `${gate.sender} requires a one-time 6-digit security code sent to ${gate.maskedEmail} before opening this bundle.`
                : `${gate.sender} protected this signing pack with an access code.`}
            </p>
          </div>

          {gate.mode === 'otp' && !otpSent ? (
            <button onClick={sendOtp} className="btn-primary w-full h-10 text-xs">
              Send 6-Digit Verification Code
            </button>
          ) : (
            <form
              onSubmit={gate.mode === 'otp' ? verifyOtp : (e) => { e.preventDefault(); load({ 'x-access-code': codeInput.trim() }); }}
              className="space-y-4"
            >
              <input
                className="input-line font-mono tracking-widest text-base"
                placeholder={gate.mode === 'otp' ? 'Enter 6-digit code' : 'Enter access code'}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                autoFocus
                required
              />
              <div className="flex items-center gap-2">
                {gate.mode === 'otp' && (
                  <button type="button" onClick={sendOtp} className="btn-secondary btn-sm">Resend</button>
                )}
                <button type="submit" className="btn-primary flex-1 h-10 text-xs">Verify &amp; Unlock Bundle</button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (done?.reassigned) {
    return (
      <div className="min-h-screen bg-[var(--bg)] grid place-items-center p-6 text-fg">
        <div className="card max-w-md p-8 text-center space-y-3">
          <UserCheck size={28} className="mx-auto text-success" />
          <h1 className="text-lg font-medium">Bundle reassigned</h1>
          <p className="text-xs text-soft">We’ve sent a fresh signing link to {reassignForm.name} ({reassignForm.email}) and logged the delegation in the audit trail.</p>
        </div>
      </div>
    );
  }

  if (err || !data) {
    return (
      <div className="min-h-screen bg-[var(--bg)] grid place-items-center p-6 text-fg">
        <div className="card max-w-md p-8 text-center space-y-4">
          <AlertTriangle size={26} className="mx-auto text-danger" />
          <h1 className="text-lg font-medium">Unable to open signing link</h1>
          <p className="text-xs text-soft">{err || 'This link may have expired or been replaced.'}</p>
          <Link to="/" className="btn-secondary btn-sm inline-flex">Back to Pink Tax Accounting</Link>
        </div>
      </div>
    );
  }

  const { envelope, recipient, canAct, owner, documents, branding } = data;
  const verb = recipient.role === 'approver' ? 'Approve' : recipient.role === 'viewer' ? 'Acknowledge' : 'Finish & Sign';
  const btnStyle = branding?.buttonColor ? { backgroundColor: branding.buttonColor } : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-fg">
      {/* Crisp Client Portal Header — Pink Strategic Accounting logo + neat single-row actions */}
      <header
        className="sticky top-0 z-30 h-16 border-b border-line bg-[var(--bg-secondary)] dark:bg-[#0d0d0d] px-4 sm:px-6 flex items-center gap-4"
        style={branding?.bannerColor && branding.bannerColor !== '#141416' ? { backgroundColor: branding.bannerColor } : undefined}
      >
        {branding?.logo ? (
          <img src={branding.logo} alt={owner.company || 'Pink Strategic Accounting'} className="h-7 max-w-[140px] object-contain shrink-0" />
        ) : (
          <BrandLogo compact />
        )}
        <div className="h-5 w-px bg-line shrink-0 hidden sm:block" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-medium text-[14.5px] text-fg truncate">{envelope.title}</h1>
            <StatusBadge status={envelope.status} />
          </div>
          <div className="text-[11.5px] text-soft truncate">
            {recipient.name} · {recipient.email}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canAct && envelope.signing_mode === 'whole' && recipient.role === 'signer' && (
            <button onClick={() => { setPadDraft(null); setPadModal({ fieldId: '__whole__', kind: 'signature' }); }} className="btn-secondary btn-sm">
              <PenLine size={13} /> {savedSig ? 'Signature Ready' : 'Adopt Signature'}
            </button>
          )}
          {canAct && myFields.length > 0 && (
            <button onClick={jumpToNext} className="btn-secondary btn-sm">
              <ArrowDown size={13} />
              {missing.length > 0 ? `Next (${completedCount}/${requiredFields.length})` : 'All Complete'}
            </button>
          )}
          {canAct && envelope.allow_reassign && (
            <button onClick={() => setReassignOpen(true)} className="btn-ghost btn-sm hidden md:inline-flex">
              <UserCheck size={13} /> Delegate
            </button>
          )}
          {canAct && (
            <>
              <button onClick={() => setDeclineOpen(true)} className="btn-ghost btn-sm text-danger hover:bg-danger/10">Decline</button>
              <button onClick={finish} disabled={submitting} className="btn-primary btn-sm" style={btnStyle}>
                {submitting ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {verb}
              </button>
            </>
          )}
          {envelope.status === 'completed' && (
            <button onClick={downloadSigned} className="btn-primary btn-sm" style={btnStyle}>
              <Download size={13} /> Download Signed PDF
            </button>
          )}
        </div>
      </header>

      {/* Multi-Document Navigation Strip */}
      {documents.length > 1 && (
        <div className="sticky top-16 z-20 border-b border-line bg-[var(--bg)] px-4 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto">
          <span className="text-[11px] font-medium text-soft shrink-0">{documents.length} Documents</span>
          {documents.map((d) => (
            <div key={d.id} className="inline-flex items-center rounded-md border border-line bg-[var(--bg-secondary)] dark:bg-white/[0.05] overflow-hidden shrink-0">
              <button
                onClick={() => pageEls.current[d.start_page]?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="inline-flex items-center gap-1.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1 text-[11.5px] text-fg whitespace-nowrap transition"
              >
                <FileText size={12} className="text-soft" />
                <span>{d.order_index}. {d.title}</span>
                <span className={clsx('text-[10px] uppercase', d.action_type === 'view' ? 'text-info' : 'text-[#a93bb5] dark:text-[#ff63f9]')}>{d.action_type}</span>
                {d.rejected_reason && <span className="rounded bg-danger/15 px-1.5 py-0.5 text-[9.5px] text-danger" title={d.rejected_reason}>Flagged</span>}
              </button>
              {canAct && envelope.rejection_mode === 'by_document' && !d.rejected_reason && (
                <button
                  type="button"
                  onClick={() => { setRejectDoc(d); setRejectDocReason(''); }}
                  title={`Reject "${d.title}"`}
                  className="px-2 py-1 text-soft hover:text-danger hover:bg-danger/10 border-l border-line transition"
                >
                  <Flag size={11} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {done && !done.reassigned && (
        <div className={clsx('border-b px-6 py-3 text-xs flex items-center justify-center gap-2', done.declined ? 'bg-danger/10 border-danger/25 text-danger' : 'bg-success/10 border-success/25 text-success')}>
          {done.declined ? <XCircle size={16} /> : <CheckCircle2 size={16} />}
          <span>
            {done.declined
              ? 'You declined this bundle. The accounting firm has been notified.'
              : done.completed
              ? 'All parties have signed! Your final sealed PDF with Certificate of Completion is ready to download.'
              : 'Your signature has been recorded and the next recipient has been notified.'}
          </span>
        </div>
      )}

      {!canAct && !done && (
        <div className="border-b border-line bg-surface px-6 py-2.5 text-center text-xs text-muted">
          {envelope.status === 'completed'
            ? `Completed on ${fmtDate(envelope.completed_at)}. Download your sealed copy above.`
            : envelope.status === 'voided'
            ? `This bundle was voided${envelope.void_reason ? `: "${envelope.void_reason}"` : ''}.`
            : envelope.status === 'declined'
            ? 'This bundle was declined.'
            : recipient.status === 'signed'
            ? 'You have completed your part. Waiting on remaining recipients.'
            : 'It is not your turn to sign yet.'}
        </div>
      )}

      {envelope.message && canAct && (
        <div className="max-w-[860px] w-full mx-auto mt-4 px-4">
          <div className="card px-4 py-3 text-xs text-muted flex items-start gap-2.5">
            <FileCheck2 size={15} className="text-[#ff63f9] shrink-0 mt-0.5" />
            <div><span className="text-fg font-medium">Note from {owner.company || owner.name}: </span><span className="whitespace-pre-line">{envelope.message}</span></div>
          </div>
        </div>
      )}

      {/* PDF Canvas with interactive fields */}
      <main className="flex-1 overflow-y-auto pb-28">
        <PdfPages
          url={`/api/sign/${token}/file`}
          headers={authHdrs}
          maxWidth={860}
          onPageRef={(p, el) => { pageEls.current[p] = el; }}
          overlay={(page) =>
            data.fields
              .filter((f) => f.page === page)
              .map((f) => {
                const mine = f.mine && canAct;
                const val = values[f.id] ?? f.value ?? '';
                const c = recipient.color || '#ff63f9';
                const filled = isFilled(f);
                const att = attachments.find((a) => a.field_id === f.id);

                if (!mine) {
                  if (!val && !att) return null;
                  return (
                    <div key={f.id} className="absolute flex items-center overflow-hidden pointer-events-none"
                      style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}>
                      {f.type === 'signature' || f.type === 'initials' ? <img src={val} className="w-full h-full object-contain" />
                        : f.type === 'checkbox' ? (val === 'true' ? <Check size={14} className="text-black mx-auto stroke-[3]" /> : null)
                        : f.type === 'stamp' ? <div className="w-full h-full grid place-items-center border border-[#943d92] bg-[#faf2fa] text-[#732373] font-bold text-[10px] px-1 truncate">{val}</div>
                        : <span className="text-[12px] text-black px-1 truncate">{val || att?.original_name}</span>}
                    </div>
                  );
                }

                return (
                  <div
                    key={f.id}
                    ref={(el) => { fieldEls.current[f.id] = el; }}
                    className={clsx('absolute rounded-[4px] flex items-center', !filled && f.required && 'ring-2 ring-[#ff63f9]/80')}
                    style={{
                      left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%`,
                      background: filled ? 'rgba(255,255,255,0.92)' : `${c}26`,
                      border: `1.5px solid ${filled ? '#22c55e' : c}`,
                    }}
                  >
                    {(f.type === 'signature' || f.type === 'initials') && (
                      <button type="button" onClick={() => openPad(f)} className="w-full h-full flex items-center justify-center gap-1.5 px-1.5 text-[11px] font-semibold text-black hover:bg-white/60 transition cursor-pointer">
                        {val ? <img src={val} className="max-w-full max-h-full object-contain" /> : <><PenLine size={12} style={{ color: c }} /><span className="truncate">{f.label || (f.type === 'initials' ? 'Initial' : 'Click to sign')}</span></>}
                      </button>
                    )}

                    {f.type === 'attachment' && (
                      <label className="w-full h-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium text-black cursor-pointer truncate">
                        <Paperclip size={12} style={{ color: filled ? '#16a34a' : c }} className="shrink-0" />
                        <span className="truncate">{att ? att.original_name : (f.label || 'Upload attachment')}</span>
                        <input type="file" className="hidden" onChange={(e) => uploadAttachment(f.id, f.label, e.target.files?.[0])} />
                      </label>
                    )}

                    {f.type === 'stamp' && (
                      <button type="button" onClick={() => setValues((v) => ({ ...v, [f.id]: v[f.id] ? '' : (f.label || 'APPROVED - PINK TAX ACCOUNTING') }))}
                        className="w-full h-full grid place-items-center text-[10.5px] font-bold tracking-wide text-[#732373] px-1 truncate cursor-pointer">
                        {val || 'Click to apply stamp'}
                      </button>
                    )}

                    {f.type === 'checkbox' && (
                      <button type="button" onClick={() => setValues((v) => ({ ...v, [f.id]: val === 'true' ? 'false' : 'true' }))} className="w-full h-full grid place-items-center bg-white/90 text-black cursor-pointer">
                        {val === 'true' && <Check size={14} className="stroke-[3]" />}
                      </button>
                    )}

                    {f.type === 'radio' && (
                      <div className="w-full h-full flex items-center justify-around bg-white/95 px-1.5 text-[11px] text-black">
                        {(f.options || 'Yes, No').split(',').map((o) => o.trim()).filter(Boolean).map((opt) => (
                          <label key={opt} className="inline-flex items-center gap-1 cursor-pointer">
                            <input type="radio" name={f.id} checked={val === opt} onChange={() => setValues((v) => ({ ...v, [f.id]: opt }))} className="accent-[#ff63f9]" />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    )}

                    {f.type === 'dropdown' && (
                      <select value={val} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} className="w-full h-full bg-white/95 text-black text-[12px] px-1.5 outline-none">
                        <option value="">{f.label || 'Select…'}</option>
                        {f.options.split(',').map((o) => o.trim()).filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    )}

                    {!['signature', 'initials', 'checkbox', 'dropdown', 'radio', 'stamp', 'attachment'].includes(f.type) && (
                      <input value={val} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} placeholder={f.label || FIELD_META[f.type].label}
                        className="w-full h-full bg-white/92 text-black text-[12px] px-1.5 outline-none placeholder:text-black/45" />
                    )}
                  </div>
                );
              })
          }
        />
      </main>

      {/* Clean Opaque Consent Footer */}
      {canAct && (
        <div className="fixed bottom-0 inset-x-0 z-30 border-t border-line bg-[var(--bg-secondary)] dark:bg-[#0d0d0d] px-4 sm:px-6 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.18)]">
          <div className="max-w-[920px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2.5 text-xs text-muted cursor-pointer select-none">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="h-4 w-4 accent-[#ff63f9] rounded" />
              <span>I agree to sign electronically under Australian ETA 1999 &amp; ESIGN.</span>
            </label>
            <div className="flex items-center gap-3 ml-auto">
              {branding?.helpEmail && (
                <a href={`mailto:${branding.helpEmail}`} className="text-[11.5px] text-soft hover:text-fg hidden md:inline">
                  {branding.helpEmail}
                </a>
              )}
              <button onClick={finish} disabled={submitting} className="btn-primary btn-sm" style={btnStyle}>
                {submitting ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {verb}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Adopt Signature Modal */}
      <Modal open={!!padModal} onClose={() => setPadModal(null)} title={padModal?.kind === 'initials' ? 'Adopt Initials' : 'Adopt Signature'} width={540}
        footer={<><button className="btn-secondary btn-sm" onClick={() => setPadModal(null)}>Cancel</button><button className="btn-primary btn-sm" disabled={!padDraft} onClick={applyPad}>Insert</button></>}>
        {padModal && <SignaturePad kind={padModal.kind} defaultName={recipient.name} onChange={setPadDraft} />}
      </Modal>

      {/* Delegate / Reassign Modal */}
      <Modal open={reassignOpen} onClose={() => setReassignOpen(false)} title="Delegate Signing"
        footer={<><button className="btn-secondary btn-sm" onClick={() => setReassignOpen(false)}>Cancel</button><button form="reassign-form" type="submit" className="btn-primary btn-sm" disabled={submitting}>Delegate</button></>}>
        <form id="reassign-form" onSubmit={reassign} className="space-y-4">
          <div><label className="label">Full name</label><input className="input-line" required value={reassignForm.name} onChange={(e) => setReassignForm((f) => ({ ...f, name: e.target.value }))} /></div>
          <div><label className="label">Email</label><input type="email" className="input-line" required value={reassignForm.email} onChange={(e) => setReassignForm((f) => ({ ...f, email: e.target.value }))} /></div>
          <div><label className="label">Reason</label><input className="input-line" value={reassignForm.reason} onChange={(e) => setReassignForm((f) => ({ ...f, reason: e.target.value }))} /></div>
        </form>
      </Modal>

      {/* Reject Individual Document Modal */}
      <Modal open={!!rejectDoc} onClose={() => setRejectDoc(null)} title={`Reject "${rejectDoc?.title || ''}"`}
        footer={<><button className="btn-secondary btn-sm" onClick={() => setRejectDoc(null)}>Cancel</button><button className="btn-danger btn-sm" disabled={submitting} onClick={submitRejectDoc}>Reject Document</button></>}>
        <label className="label">Reason</label>
        <textarea className="textarea" rows={3} value={rejectDocReason} onChange={(e) => setRejectDocReason(e.target.value)} />
      </Modal>

      {/* Decline Modal */}
      <Modal open={declineOpen} onClose={() => setDeclineOpen(false)} title="Decline to Sign"
        footer={<><button className="btn-secondary btn-sm" onClick={() => setDeclineOpen(false)}>Cancel</button><button className="btn-danger btn-sm" disabled={submitting} onClick={decline}>Decline</button></>}>
        <label className="label">Reason</label>
        <textarea className="textarea" rows={3} value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} />
      </Modal>
    </div>
  );
}
