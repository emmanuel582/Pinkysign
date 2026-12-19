import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, Copy, ExternalLink, Mail, RefreshCw } from 'lucide-react';
import { api, fmtDateTime } from '../lib/api';
import { EmptyState, PxxlPageHeader, Spinner, TableFrame } from '../components/ui';
import { BulkOutbox } from '../components/BulkIcons';

export default function Outbox() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await api('/outbox')); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const toLocalPath = (link: string) => {
    try { return new URL(link).pathname; } catch { return link; }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader
        icon={BulkOutbox}
        title="Sent Emails"
        action={<button className="btn-secondary btn-sm" onClick={load}><RefreshCw size={14} /> Refresh</button>}
      />

      <TableFrame>
        {loading ? (
          <div className="grid place-items-center py-20"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState icon={BulkOutbox} title="No sent emails" />
        ) : (
          <div className="divide-y divide-line">
            {rows.map((m) => (
              <div key={m.id} className="p-4 sm:px-5 space-y-2 hover:bg-white/[0.02] transition">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-[13.5px] text-fg truncate">{m.subject}</span>
                    <span className={`chip ${m.delivered ? 'text-success' : 'text-soft'}`}>
                      {m.delivered ? 'Sent' : 'Logged'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-soft">{fmtDateTime(m.created_at)}</span>
                </div>
                <div className="text-[12px] text-soft">To: <span className="text-muted">{m.to_email}</span></div>
                <p className="text-[12.5px] text-muted whitespace-pre-line line-clamp-3">{m.body}</p>
                {m.link && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link to={toLocalPath(m.link)} className="btn-primary btn-sm">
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
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </TableFrame>
    </div>
  );
}
