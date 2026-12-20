import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AlertTriangle, Check, Copy, ExternalLink, Loader2, RefreshCw, Send } from 'lucide-react';
import { api, fmtDateTime } from '../lib/api';
import { EmptyState, Modal, PxxlPageHeader, Spinner, TableFrame } from '../components/ui';
import { BulkOutbox } from '../components/BulkIcons';

const STATUS_META: Record<string, { label: string; dot: string }> = {
  delivered: { label: 'Delivered', dot: 'bg-emerald-500' },
  submitted: { label: 'Submitted', dot: 'bg-sky-400' },
  queued: { label: 'Queued', dot: 'bg-amber-400' },
  bounced: { label: 'Bounced', dot: 'bg-red-500' },
  failed: { label: 'Failed', dot: 'bg-red-500' },
  superseded: { label: 'Resent', dot: 'bg-zinc-400' },
};

export default function Outbox() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [resendRow, setResendRow] = useState<any | null>(null);
  const [resendEmail, setResendEmail] = useState('');
  const [resending, setResending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await api('/outbox')); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const checkBounces = async () => {
    setChecking(true);
    try {
      const r = await api<{ bouncesFound: number }>('/outbox/check-bounces', { method: 'POST' });
      toast.success(r.bouncesFound > 0 ? `Detected ${r.bouncesFound} bounced email${r.bouncesFound > 1 ? 's' : ''}` : 'No new bounces found');
      load();
    } catch (e: any) { toast.error(e.message); }
    finally { setChecking(false); }
  };

  const doResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resendRow) return;
    setResending(true);
    try {
      await api(`/outbox/${resendRow.id}/resend`, { method: 'POST', body: { email: resendEmail.trim() } });
      toast.success(`Resent to ${resendEmail.trim()}`);
      setResendRow(null);
      load();
    } catch (err: any) { toast.error(err.message); }
    finally { setResending(false); }
  };

  const toLocalPath = (link: string) => {
    try { return new URL(link).pathname; } catch { return link; }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader
        icon={BulkOutbox}
        title="Sent Emails"
        action={
          <div className="flex items-center gap-2">
            <button className="btn-secondary btn-sm" onClick={checkBounces} disabled={checking}>
              {checking ? <Loader2 size={13} className="animate-spin" /> : <AlertTriangle size={13} />} Check Bounces
            </button>
            <button className="btn-secondary btn-sm" onClick={load}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        }
      />

      <TableFrame>
        {loading ? (
          <div className="grid place-items-center py-20"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState icon={BulkOutbox} title="No sent emails" />
        ) : (
          <div className="divide-y divide-line">
            {rows.map((m) => {
              const stKey = m.status || (m.delivered ? 'delivered' : m.error ? 'failed' : 'queued');
              const meta = STATUS_META[stKey] || STATUS_META.queued;
              const isProblem = stKey === 'bounced' || stKey === 'failed';
              return (
                <div key={m.id} className="p-4 sm:px-5 space-y-2 hover:bg-white/[0.02] transition">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-medium text-[13.5px] text-fg truncate">{m.subject}</span>
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted shrink-0">
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                        {meta.label}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-soft">{fmtDateTime(m.created_at)}</span>
                  </div>
                  <div className="text-[12px] text-soft">To: <span className="text-muted">{m.to_email}</span></div>
                  {(m.bounce_reason || m.error) && (
                    <div className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-[12px] text-danger">
                      {m.bounce_reason || m.error}
                    </div>
                  )}
                  <p className="text-[12.5px] text-muted whitespace-pre-line line-clamp-3">{m.body}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {isProblem && (
                      <button
                        className="btn-primary btn-sm"
                        onClick={() => { setResendRow(m); setResendEmail(m.to_email); }}
                      >
                        <Send size={13} /> Update Email &amp; Resend
                      </button>
                    )}
                    {m.link && (
                      <>
                        <Link to={toLocalPath(m.link)} className={isProblem ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}>
                          <ExternalLink size={13} /> Open Signing Link
                        </Link>
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() => {
                            navigator.clipboard.writeText(`${window.location.origin}${toLocalPath(m.link)}`);
                            setCopiedId(m.id);
                            toast.success('Link copied');
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                        >
                          {copiedId === m.id ? <Check size={13} className="text-success" /> : <Copy size={13} />} Copy link
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </TableFrame>

      <Modal
        open={!!resendRow}
        onClose={() => !resending && setResendRow(null)}
        title="Update Email & Resend"
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setResendRow(null)} disabled={resending}>Cancel</button>
            <button form="resend-form" type="submit" className="btn-primary btn-sm" disabled={resending}>
              {resending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Resend
            </button>
          </>
        }
      >
        <form id="resend-form" onSubmit={doResend} className="space-y-4">
          <div>
            <label className="label">Recipient email</label>
            <input
              type="email"
              className="input-line"
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              required
              autoFocus
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
