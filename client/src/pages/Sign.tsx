import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import {
  AlertTriangle, ArrowDown, Check, Download, Flag, KeyRound,
  Loader2, Minus, Moon, Paperclip, Plus, Printer, Sun, UserCheck,
} from 'lucide-react';
import { api, ApiError, FIELD_META, fmtDate, type AttachmentRow, type BundleDocument, type Field, type Recipient } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PdfPages } from '../components/PdfPages';
import { SignaturePad } from '../components/SignaturePad';
import { BrandLogo, Modal, Spinner, StatusBadge } from '../components/ui';
import { BulkContacts, BulkDocuments, BulkSignature, BulkVerify } from '../components/BulkIcons';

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

const COPY = {
  en: {
    verifyReq: 'Verification Required',
    accessCodeReq: 'Access Code Required',
    sendCode: 'Send 6-Digit Verification Code',
    verifyOpen: 'Verify & Open',
    resend: 'Resend',
    requiredFields: 'Required fields',
    jumpNext: (n: number) => `Next required field (${n} left)`,
    reviewDone: 'Review completed fields',
    documents: 'Documents',
    preparedBy: 'Prepared by',
    practice: 'Practice',
    recipient: 'Recipient',
    dueDate: 'Due date',
    participants: 'Participants',
    consentText: 'I agree to sign electronically under the Australian ETA 1999.',
    consentError: 'Please tick the electronic signature agreement above before submitting.',
    finishSign: 'Finish & Sign',
    approve: 'Approve',
    acknowledge: 'Acknowledge',
    delegate: 'Delegate',
    decline: 'Decline',
    clickToSign: 'Click to sign',
    clickToInitial: 'Click to initial',
    change: 'Change',
    signedPdf: 'Download Signed PDF',
    certCompletion: 'Certificate of Completion',
    viewOnly: 'View only',
    signLabel: 'Sign',
    signedSealed: 'Signed and sealed',
    sigRecorded: 'Signature recorded',
    declinedTitle: 'Document declined',
    declinedDesc: 'Pink Accounting has been notified.',
    sealedDesc: 'Your signed PDF and Certificate of Completion are ready below.',
    waitingDesc: 'Waiting on remaining recipients.',
    adoptSig: 'Adopt Signature',
    adoptInit: 'Adopt Initials',
    applyAllSig: 'Apply to all signature fields',
    applyAllInit: 'Apply to all initial fields',
    cancel: 'Cancel',
    insert: 'Insert',
  },
  vi: {
    verifyReq: 'Yêu cầu xác minh',
    accessCodeReq: 'Yêu cầu mã truy cập',
    sendCode: 'Gửi mã xác minh 6 số',
    verifyOpen: 'Xác minh & Mở tài liệu',
    resend: 'Gửi lại mã',
    requiredFields: 'Mục bắt buộc',
    jumpNext: (n: number) => `Đi tới mục cần ký (còn ${n})`,
    reviewDone: 'Xem lại các mục đã điền',
    documents: 'Tài liệu',
    preparedBy: 'Người lập',
    practice: 'Văn phòng kế toán',
    recipient: 'Người nhận',
    dueDate: 'Hạn ký',
    participants: 'Người tham gia',
    consentText: 'Tôi đồng ý ký điện tử theo Đạo luật Giao dịch Điện tử Úc (ETA 1999).',
    consentError: 'Vui lòng tích chọn đồng ý ký điện tử trước khi hoàn tất.',
    finishSign: 'Hoàn tất & Ký',
    approve: 'Phê duyệt',
    acknowledge: 'Xác nhận đã xem',
    delegate: 'Ủy quyền ký',
    decline: 'Từ chối ký',
    clickToSign: 'Nhấn để ký tên',
    clickToInitial: 'Nhấn để ký nháy',
    change: 'Đổi chữ ký',
    signedPdf: 'Tải bản PDF đã ký',
    certCompletion: 'Chứng nhận hoàn tất',
    viewOnly: 'Chỉ xem',
    signLabel: 'Cần ký',
    signedSealed: 'Đã ký và đóng dấu số',
    sigRecorded: 'Đã ghi nhận chữ ký',
    declinedTitle: 'Đã từ chối tài liệu',
    declinedDesc: 'Pink Accounting đã được thông báo.',
    sealedDesc: 'Bản PDF đã ký và Chứng nhận hoàn tất sẵn sàng tải xuống bên dưới.',
    waitingDesc: 'Đang chờ các bên còn lại hoàn tất.',
    adoptSig: 'Tạo chữ ký',
    adoptInit: 'Tạo chữ ký nháy',
    applyAllSig: 'Áp dụng cho tất cả ô chữ ký',
    applyAllInit: 'Áp dụng cho tất cả ô ký nháy',
    cancel: 'Hủy',
    insert: 'Chèn chữ ký',
  },
} as const;

export default function Sign() {
  const { token = '' } = useParams();
  const { theme, setTheme } = useAuth();
  const [lang, setLang] = useState<'en' | 'vi'>('en');
  const t = COPY[lang];
  const [data, setData] = useState<SignPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [zoom, setZoom] = useState(1);

  // Access code / 2FA OTP gates
  const [gate, setGate] = useState<{ mode: 'code' | 'otp'; title: string; sender: string; maskedEmail?: string } | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authHdrs, setAuthHdrs] = useState<Record<string, string>>({});

  const [values, setValues] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<AttachmentRow[]>([]);
  const [consent, setConsent] = useState(false);
  const [consentWarn, setConsentWarn] = useState(false);
  const [savedSig, setSavedSig] = useState<string | null>(null);
  const [savedInit, setSavedInit] = useState<string | null>(null);
  const [padModal, setPadModal] = useState<{ fieldId: string; kind: 'signature' | 'initials' } | null>(null);
  const [padDraft, setPadDraft] = useState<string | null>(null);
  const [applyToAll, setApplyToAll] = useState(true);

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
      const today = new Date().toLocaleDateString('en-AU');
      for (const f of res.fields) {
        if (f.value != null) init[f.id] = f.value;
        else if (f.mine) {
          if (f.type === 'date') init[f.id] = today;
          else if (f.type === 'name') init[f.id] = res.recipient.name;
          else if (f.type === 'email') init[f.id] = res.recipient.email;
          else if (f.type === 'stamp') init[f.id] = f.label || 'APPROVED - PINK ACCOUNTING';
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
  const pct = requiredFields.length ? Math.round((completedCount / requiredFields.length) * 100) : 100;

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
      setValues((v) => {
        const next = { ...v, [padModal.fieldId]: padDraft };
        if (applyToAll && data) {
          for (const f of data.fields) {
            if (f.mine && f.type === padModal.kind && !next[f.id]) {
              next[f.id] = padDraft;
            }
          }
        }
        return next;
      });
    }
    setPadModal(null);
  };

  const printDocument = async () => {
    try {
      const endpoint = data?.envelope.status === 'completed' ? 'download' : 'original';
      const res = await fetch(`/api/sign/${token}/${endpoint}`, { headers: authHdrs });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank');
      if (win) setTimeout(() => { try { win.print(); } catch {} }, 600);
    } catch {
      toast.error('Could not open print preview');
    }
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
    if (!consent) {
      setConsentWarn(true);
      toast.error(t.consentError);
      return;
    }
    setConsentWarn(false);
    setSubmitting(true);
    try {
      const r = await api<{ ok: boolean; completed: boolean }>(`/sign/${token}/complete`, {
        method: 'POST', headers: authHdrs, body: { consent, values, signature: savedSig },
      });
      setDone({ completed: r.completed });
      toast.success(r.completed ? 'Document signed and sealed' : 'Signature submitted');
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
    if (!rejectDoc || !rejectDocReason.trim()) { toast.error('Please enter a reason'); return; }
    setSubmitting(true);
    try {
      await api(`/sign/${token}/reject-document`, { method: 'POST', headers: authHdrs, body: { doc_id: rejectDoc.id, reason: rejectDocReason } });
      toast.success(`Flagged "${rejectDoc.title}"`);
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
      toast.success(`Delegated to ${reassignForm.name}`);
    } catch (err: any) { toast.error(err.message); }
    finally { setSubmitting(false); }
  };

  const downloadFile = async (endpoint: 'original' | 'download' | 'certificate', filename: string) => {
    const res = await fetch(`/api/sign/${token}/${endpoint}`, { headers: authHdrs });
    if (!res.ok) { toast.error('Could not download file'); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (loading) return <div className="min-h-screen bg-[var(--bg)] grid place-items-center text-fg"><Spinner size={24} /></div>;

  // 2FA OTP / Access Code Security Gate
  if (gate) {
    return (
      <div className="min-h-screen bg-[var(--bg)] grid place-items-center p-6 text-fg">
        <div className="w-full max-w-[440px] rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-7 space-y-5">
          <BrandLogo />
          <div>
            <div className="inline-flex items-center gap-1.5 text-muted text-xs font-medium mb-1">
              {gate.mode === 'otp' ? <BulkVerify size={15} /> : <KeyRound size={14} />}
              {gate.mode === 'otp' ? 'Verification Required' : 'Access Code Required'}
            </div>
            <h1 className="text-lg font-medium">{gate.title}</h1>
            <p className="text-xs text-soft mt-1">
              {gate.mode === 'otp'
                ? `${gate.sender} requires a 6-digit verification code sent to ${gate.maskedEmail}.`
                : `${gate.sender} protected this document with an access code.`}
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
                <button type="submit" className="btn-primary flex-1 h-10 text-xs">Verify &amp; Open</button>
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
        <div className="w-full max-w-md rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-8 text-center space-y-3">
          <UserCheck size={28} className="mx-auto text-emerald-500" />
          <h1 className="text-lg font-medium">Signing Delegated</h1>
          <p className="text-xs text-soft">A fresh signing link has been sent to {reassignForm.name} ({reassignForm.email}).</p>
        </div>
      </div>
    );
  }

  if (err || !data) {
    return (
      <div className="min-h-screen bg-[var(--bg)] grid place-items-center p-6 text-fg">
        <div className="w-full max-w-md rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-8 text-center space-y-4">
          <AlertTriangle size={26} className="mx-auto text-danger" />
          <h1 className="text-lg font-medium">Unable to open signing link</h1>
          <p className="text-xs text-soft">{err || 'This link may have expired or been replaced.'}</p>
          <Link to="/login" className="btn-secondary btn-sm inline-flex">Return to Pink Accounting</Link>
        </div>
      </div>
    );
  }

  const { envelope, recipient, canAct, owner, documents, recipients, branding } = data;
  const verb = recipient.role === 'approver' ? t.approve : recipient.role === 'viewer' ? t.acknowledge : t.finishSign;
  const safeTitle = envelope.title.replace(/[^\w\- ]+/g, '').trim() || 'document';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-fg">
      {/* Seamless pxxl.app Shell Topbar (blends directly into #000000 dark / #f7f4f8 light — zero harsh white stripe) */}
      <header className="sticky top-0 z-30 h-16 bg-[var(--bg)] px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {branding?.logo ? (
            <img src={branding.logo} alt={owner.company || 'Pink Accounting'} className="h-7 max-w-[140px] object-contain shrink-0" />
          ) : (
            <BrandLogo compact />
          )}
          <span className="h-5 w-px bg-line shrink-0 hidden sm:block" />
          <h1 className="text-[14px] font-medium text-fg truncate">{envelope.title}</h1>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* English / Vietnamese Client Language Switch */}
          <div className="inline-flex items-center rounded-lg border border-line bg-[var(--dashboard-page-bg)] p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={clsx('px-2 py-1 rounded-md transition', lang === 'en' ? 'bg-white/[0.1] light:bg-black/[0.08] text-fg' : 'text-soft hover:text-fg')}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('vi')}
              className={clsx('px-2 py-1 rounded-md transition', lang === 'vi' ? 'bg-white/[0.1] light:bg-black/[0.08] text-fg' : 'text-soft hover:text-fg')}
            >
              VI
            </button>
          </div>

          {/* Clean Zoom Controls */}
          <div className="hidden md:flex items-center rounded-lg border border-line bg-[var(--dashboard-page-bg)] p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.1).toFixed(2)))}
              className="grid h-7 w-7 place-items-center rounded-md text-soft hover:text-fg transition"
              title="Zoom out"
            >
              <Minus size={13} />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-2 text-[11.5px] font-medium tabular-nums text-muted hover:text-fg"
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))}
              className="grid h-7 w-7 place-items-center rounded-md text-soft hover:text-fg transition"
              title="Zoom in"
            >
              <Plus size={13} />
            </button>
          </div>

          <button
            type="button"
            onClick={printDocument}
            className="btn-icon hidden sm:inline-grid"
            title="Print document"
          >
            <Printer size={15} />
          </button>

          <button
            type="button"
            onClick={() => downloadFile(envelope.status === 'completed' ? 'download' : 'original', envelope.status === 'completed' ? `${safeTitle} (signed).pdf` : `${safeTitle}.pdf`)}
            className="btn-secondary btn-sm"
            title={envelope.status === 'completed' ? 'Download Signed PDF' : 'Download Original PDF'}
          >
            <Download size={13} />
            <span className="hidden sm:inline">{envelope.status === 'completed' ? 'Signed PDF' : 'Download'}</span>
          </button>

          {envelope.status === 'completed' && (
            <button
              type="button"
              onClick={() => downloadFile('certificate', `${safeTitle} - Certificate of Completion.pdf`)}
              className="btn-secondary btn-sm hidden sm:inline-flex"
            >
              <BulkVerify size={14} /> Certificate
            </button>
          )}

          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="btn-icon"
            title="Switch theme"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {/* Main Two-Pane Workspace (pxxl.app left matte rail + inset rounded document canvas) */}
      <div className="flex-1 flex flex-col lg:flex-row gap-3 px-2.5 sm:px-3 pb-3 min-h-0">
        {/* Left FuseSign Control & Bundle Sidebar */}
        <aside className="w-full lg:w-[310px] shrink-0 flex flex-col gap-3">
          {/* Status & Progress Panel */}
          <div className="rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <StatusBadge status={envelope.status} />
              <span className="text-[11.5px] text-soft tabular-nums">
                {envelope.page_count} {envelope.page_count === 1 ? 'page' : 'pages'}
              </span>
            </div>

            {done && !done.reassigned && (
              <div className="rounded-[0.6rem] border border-[var(--color-project-border)] bg-[var(--pxxl-project-info-bg)] px-3.5 py-3 space-y-1">
                <div className="flex items-center gap-2 text-[12.5px] font-medium text-fg">
                  <span className={clsx('h-1.5 w-1.5 rounded-full shrink-0', done.declined ? 'bg-red-500' : 'bg-emerald-500')} />
                  <span>{done.declined ? t.declinedTitle : done.completed ? t.signedSealed : t.sigRecorded}</span>
                </div>
                <div className="text-[11.5px] text-soft pl-3.5">
                  {done.declined ? t.declinedDesc : done.completed ? t.sealedDesc : t.waitingDesc}
                </div>
              </div>
            )}

            {!canAct && !done && (
              <div className="rounded-lg bg-[var(--frame-inner)] px-3 py-2.5 text-[12px] text-muted">
                {envelope.status === 'completed'
                  ? `Completed ${fmtDate(envelope.completed_at)}.`
                  : envelope.status === 'voided'
                  ? `Voided${envelope.void_reason ? `: ${envelope.void_reason}` : ''}.`
                  : envelope.status === 'declined'
                  ? 'This document bundle was declined.'
                  : recipient.status === 'signed'
                  ? 'You have signed. Waiting on remaining recipients.'
                  : 'Waiting on an earlier signer in the signing order.'}
              </div>
            )}

            {canAct && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-muted">{t.requiredFields}</span>
                  <span className="font-medium text-fg tabular-nums">{completedCount} / {requiredFields.length}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.06] light:bg-black/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300 bg-[#ff63f990] light:bg-[#a93bb5]"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {myFields.length > 0 && (
                  <button type="button" onClick={jumpToNext} className="btn-secondary btn-sm w-full justify-center">
                    <ArrowDown size={13} />
                    {missing.length > 0 ? t.jumpNext(missing.length) : t.reviewDone}
                  </button>
                )}

                {envelope.signing_mode === 'whole' && recipient.role === 'signer' && (
                  <button
                    type="button"
                    onClick={() => { setPadDraft(null); setPadModal({ fieldId: '__whole__', kind: 'signature' }); }}
                    className="btn-secondary btn-sm w-full justify-center"
                  >
                    <BulkSignature size={14} /> {savedSig ? 'Update Signature' : 'Adopt Signature'}
                  </button>
                )}
              </div>
            )}

            {envelope.status === 'completed' && (
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => downloadFile('download', `${safeTitle} (signed).pdf`)}
                  className="btn-primary btn-sm w-full justify-center"
                >
                  <Download size={13} /> {t.signedPdf}
                </button>
                <button
                  type="button"
                  onClick={() => downloadFile('certificate', `${safeTitle} - Certificate of Completion.pdf`)}
                  className="btn-secondary btn-sm w-full justify-center"
                >
                  <BulkVerify size={14} /> {t.certCompletion}
                </button>
              </div>
            )}
          </div>

          {/* FuseSign Bundle Documents List */}
          <div className="rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-fg">Documents</span>
              <span className="text-[11px] text-soft tabular-nums">{documents.length || 1}</span>
            </div>
            <div className="space-y-1.5">
              {(documents.length > 0
                ? documents
                : [{ id: envelope.id, title: envelope.title, start_page: 1, page_count: envelope.page_count, action_type: 'sign', order_index: 1 } as BundleDocument]
              ).map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[var(--frame-inner)] px-3 py-2 hover:bg-white/[0.06] light:hover:bg-black/[0.04] transition"
                >
                  <button
                    type="button"
                    onClick={() => pageEls.current[d.start_page]?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <BulkDocuments size={15} className="text-soft shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium text-fg truncate">{d.title}</div>
                      <div className="text-[11px] text-soft flex items-center gap-1.5">
                        <span>{d.page_count}p</span>
                        <span>·</span>
                        <span className={d.action_type === 'view' ? 'text-muted' : 'text-[#c084fc] light:text-[#8b2f88]'}>
                          {d.action_type === 'view' ? 'View only' : 'Sign'}
                        </span>
                        {d.rejected_reason && <span className="text-red-400">· Flagged</span>}
                      </div>
                    </div>
                  </button>
                  {canAct && envelope.rejection_mode === 'by_document' && !d.rejected_reason && (
                    <button
                      type="button"
                      onClick={() => { setRejectDoc(d); setRejectDocReason(''); }}
                      title={`Flag "${d.title}"`}
                      className="btn-icon !h-7 !w-7 hover:!text-danger shrink-0"
                    >
                      <Flag size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Sender Note & Bundle Metadata */}
          <div className="rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-4 space-y-3">
            {envelope.message && (
              <div className="rounded-lg bg-[var(--frame-inner)] px-3 py-2.5 text-[12px] text-muted leading-relaxed whitespace-pre-line border-l-2 border-[#a342a0]">
                {envelope.message}
              </div>
            )}

            <div className="space-y-2 text-[12px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-soft">Prepared by</span>
                <span className="text-fg font-medium truncate">{owner.name}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-soft">Practice</span>
                <span className="text-muted truncate">{owner.company || 'Pink Accounting'}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-soft">Recipient</span>
                <span className="text-muted truncate">{recipient.name}</span>
              </div>
              {envelope.due_at && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-soft">Due date</span>
                  <span className="text-muted">{fmtDate(envelope.due_at)}</span>
                </div>
              )}
              {recipients.length > 0 && (
                <div className="pt-2 border-t border-line space-y-2">
                  <div className="flex items-center justify-between text-[11.5px] font-medium text-fg">
                    <span className="inline-flex items-center gap-1.5"><BulkContacts size={13} className="text-soft" /> Participants</span>
                    <span className="text-soft tabular-nums">{recipients.filter((r) => r.status === 'signed').length}/{recipients.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {recipients.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="text-muted truncate">{p.name || p.email}</span>
                        <StatusBadge status={p.status} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Single Intentional Execution Block */}
          {canAct && (
            <div className={clsx('rounded-[1rem] bg-[var(--dashboard-page-bg)] border p-4 space-y-3.5 lg:mt-auto transition-colors', consentWarn ? 'border-amber-400/60' : 'border-line')}>
              <label className="flex items-start gap-2.5 text-[11.5px] leading-snug text-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => { setConsent(e.target.checked); if (e.target.checked) setConsentWarn(false); }}
                  className="mt-0.5 h-3.5 w-3.5 accent-[#a342a0] rounded shrink-0"
                />
                <span>{t.consentText}</span>
              </label>

              <button type="button" onClick={finish} disabled={submitting} className="btn-primary w-full h-10 text-[13px]">
                {submitting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>{verb}</span>
              </button>

              <div className="flex items-center justify-between pt-0.5 text-[12px]">
                {envelope.allow_reassign ? (
                  <button type="button" onClick={() => setReassignOpen(true)} className="inline-flex items-center gap-1.5 text-soft hover:text-fg transition">
                    <UserCheck size={13} /> {t.delegate}
                  </button>
                ) : <span />}
                <button type="button" onClick={() => setDeclineOpen(true)} className="text-soft hover:text-red-400 transition">
                  {t.decline}
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* Right Inset Rounded Document Canvas (exact pxxl.app /preview #0b0b0b / #efeaf1 20x20 dot-grid) */}
        <main className="flex-1 min-w-0 rounded-[20px] border border-[var(--arch-border)] pxxl-dot-canvas overflow-y-auto px-3 sm:px-6 py-6">
          <PdfPages
            url={`/api/sign/${token}/file`}
            headers={authHdrs}
            maxWidth={Math.round(820 * zoom)}
            onPageRef={(p, el) => { pageEls.current[p] = el; }}
            overlay={(page) =>
              data.fields
                .filter((f) => f.page === page)
                .map((f) => {
                  const mine = f.mine && canAct;
                  const val = values[f.id] ?? f.value ?? '';
                  const accent = '#a342a0';
                  const filled = isFilled(f);
                  const att = attachments.find((a) => a.field_id === f.id);

                  if (!mine) {
                    if (!val && !att) return null;
                    return (
                      <div key={f.id} className="absolute flex items-center overflow-hidden pointer-events-none"
                        style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}>
                        {f.type === 'signature' || f.type === 'initials' ? <img src={val} className="w-full h-full object-contain" />
                          : f.type === 'checkbox' ? (val === 'true' ? <Check size={14} className="text-black mx-auto stroke-[3]" /> : null)
                          : f.type === 'stamp' ? <div className="w-full h-full grid place-items-center border border-[#a342a0] bg-[#faf2fa] text-[#732373] font-bold text-[10px] px-1 truncate">{val}</div>
                          : <span className="text-[12px] text-black px-1 truncate">{val || att?.original_name}</span>}
                      </div>
                    );
                  }

                  const isSig = f.type === 'signature' || f.type === 'initials';
                  return (
                    <div
                      key={f.id}
                      ref={(el) => { fieldEls.current[f.id] = el; }}
                      className="absolute rounded-[5px] flex items-center transition-all group/fld"
                      style={{
                        left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%`,
                        colorScheme: 'light',
                        backgroundColor: isSig
                          ? (filled ? 'rgba(255,255,255,0.96)' : '#faf5fc')
                          : '#ffffff',
                        border: isSig
                          ? (filled ? '1px solid #d8cde0' : '1.5px dashed #a342a0')
                          : (filled ? '1px solid #d4c6dc' : '1.5px solid #a342a0'),
                        boxShadow: !filled && f.required ? '0 1px 4px rgba(163,66,160,0.14)' : 'none',
                      }}
                    >
                      {isSig && (
                        <button
                          type="button"
                          onClick={() => openPad(f)}
                          className="w-full h-full flex items-center justify-center gap-2 px-2.5 text-[12px] font-medium cursor-pointer transition hover:bg-[#f4e8f9]/70 rounded-[4px]"
                          style={{ color: '#4a1d48', backgroundColor: 'transparent' }}
                        >
                          {val ? (
                            <>
                              <img src={val} alt="Signature" className="max-w-full max-h-full object-contain" />
                              <span className="pointer-events-none absolute top-1 right-1 opacity-0 group-hover/fld:opacity-100 rounded bg-[#18121e]/80 px-1.5 py-0.5 text-[9.5px] font-medium text-white transition">
                                Change
                              </span>
                            </>
                          ) : (
                            <>
                              <BulkSignature size={14} className="text-[#a342a0] shrink-0" />
                              <span className="truncate">{f.label || (f.type === 'initials' ? t.clickToInitial : t.clickToSign)}</span>
                            </>
                          )}
                        </button>
                      )}

                      {f.type === 'attachment' && (
                        <label
                          className="w-full h-full flex items-center justify-center gap-1.5 px-2 text-[11.5px] font-medium cursor-pointer truncate"
                          style={{ color: '#18121e' }}
                        >
                          <Paperclip size={12} style={{ color: filled ? '#16a34a' : accent }} className="shrink-0" />
                          <span className="truncate">{att ? att.original_name : (f.label || 'Upload attachment')}</span>
                          <input type="file" className="hidden" onChange={(e) => uploadAttachment(f.id, f.label, e.target.files?.[0])} />
                        </label>
                      )}

                      {f.type === 'stamp' && (
                        <button
                          type="button"
                          onClick={() => setValues((v) => ({ ...v, [f.id]: v[f.id] ? '' : (f.label || 'APPROVED - PINK ACCOUNTING') }))}
                          className="w-full h-full grid place-items-center text-[10.5px] font-bold tracking-wide px-1 truncate cursor-pointer"
                          style={{ color: '#732373', backgroundColor: 'transparent' }}
                        >
                          {val || 'Click to apply stamp'}
                        </button>
                      )}

                      {f.type === 'checkbox' && (
                        <button
                          type="button"
                          onClick={() => setValues((v) => ({ ...v, [f.id]: val === 'true' ? 'false' : 'true' }))}
                          className="w-full h-full grid place-items-center cursor-pointer rounded-[4px]"
                          style={{ backgroundColor: '#ffffff', color: '#111827' }}
                        >
                          {val === 'true' && <Check size={14} className="stroke-[3] text-[#a342a0]" />}
                        </button>
                      )}

                      {f.type === 'radio' && (
                        <div className="w-full h-full flex items-center justify-around px-1.5 text-[11.5px]" style={{ backgroundColor: '#ffffff', color: '#111827' }}>
                          {(f.options || 'Yes, No').split(',').map((o) => o.trim()).filter(Boolean).map((opt) => (
                            <label key={opt} className="inline-flex items-center gap-1 cursor-pointer">
                              <input type="radio" name={f.id} checked={val === opt} onChange={() => setValues((v) => ({ ...v, [f.id]: opt }))} className="accent-[#a342a0]" />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      )}

                      {f.type === 'dropdown' && (
                        <select
                          value={val}
                          onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
                          className="w-full h-full text-[12px] px-2 outline-none rounded-[4px]"
                          style={{ backgroundColor: '#ffffff', color: '#111827', colorScheme: 'light' }}
                        >
                          <option value="">{f.label || 'Select'}</option>
                          {f.options.split(',').map((o) => o.trim()).filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      )}

                      {!['signature', 'initials', 'checkbox', 'dropdown', 'radio', 'stamp', 'attachment'].includes(f.type) && (
                        <input
                          value={val}
                          onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
                          placeholder={f.label || FIELD_META[f.type].label}
                          className="w-full h-full text-[12.5px] font-medium px-2.5 outline-none rounded-[4px] placeholder:text-zinc-400"
                          style={{ backgroundColor: '#ffffff', color: '#111827', colorScheme: 'light' }}
                        />
                      )}
                    </div>
                  );
                })
            }
          />
        </main>
      </div>

      {/* Responsive Mobile Sticky Action Bar (phones & tablets only — desktop uses sidebar) */}
      {canAct && (
        <div className="lg:hidden sticky bottom-0 z-30 border-t border-line bg-[var(--dashboard-page-bg)]/95 backdrop-blur px-3 py-2.5 space-y-2">
          <label className="flex items-start gap-2 text-[11px] leading-snug text-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => { setConsent(e.target.checked); if (e.target.checked) setConsentWarn(false); }}
              className="mt-0.5 h-3.5 w-3.5 accent-[#a342a0] rounded shrink-0"
            />
            <span>{t.consentText}</span>
          </label>
          <div className="flex items-center gap-2">
            {myFields.length > 0 && missing.length > 0 && (
              <button type="button" onClick={jumpToNext} className="btn-secondary btn-sm flex-1 justify-center">
                <ArrowDown size={13} /> {missing.length} left
              </button>
            )}
            <button type="button" onClick={finish} disabled={submitting} className="btn-primary btn-sm flex-1 justify-center">
              {submitting ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {verb}
            </button>
          </div>
        </div>
      )}

      {/* Adopt Signature Modal */}
      <Modal open={!!padModal} onClose={() => setPadModal(null)} title={padModal?.kind === 'initials' ? 'Adopt Initials' : 'Adopt Signature'} width={540}
        footer={
          <div className="flex items-center justify-between w-full gap-3">
            <label className="inline-flex items-center gap-2 text-[12px] text-muted cursor-pointer select-none">
              <input type="checkbox" checked={applyToAll} onChange={(e) => setApplyToAll(e.target.checked)} className="h-3.5 w-3.5 accent-[#a342a0]" />
              <span>Apply to all {padModal?.kind === 'initials' ? 'initial' : 'signature'} fields</span>
            </label>
            <div className="flex items-center gap-2">
              <button className="btn-secondary btn-sm" onClick={() => setPadModal(null)}>Cancel</button>
              <button className="btn-primary btn-sm" disabled={!padDraft} onClick={applyPad}>Insert</button>
            </div>
          </div>
        }>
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
      <Modal open={!!rejectDoc} onClose={() => setRejectDoc(null)} title={`Flag "${rejectDoc?.title || ''}"`}
        footer={<><button className="btn-secondary btn-sm" onClick={() => setRejectDoc(null)}>Cancel</button><button className="btn-danger btn-sm" disabled={submitting} onClick={submitRejectDoc}>Flag Document</button></>}>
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
