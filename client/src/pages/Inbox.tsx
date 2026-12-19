import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowRight, Inbox as InboxIcon, PenLine } from 'lucide-react';
import { api, fmtDate, timeAgo } from '../lib/api';
import { EmptyState, PxxlPageHeader, Spinner, StatusBadge, TableFrame } from '../components/ui';
import { BulkInbox } from '../components/BulkIcons';

export default function Inbox() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await api('/inbox')); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader icon={BulkInbox} title="Inbox" />

      <TableFrame>
        {loading ? (
          <div className="grid place-items-center py-20"><Spinner /></div>
        ) : items.length === 0 ? (
          <EmptyState icon={BulkInbox} title="No documents awaiting signature" />
        ) : (
          <div className="divide-y divide-line">
            {items.map((item) => (
              <div key={item.token} className="px-5 py-4 flex flex-wrap items-center gap-4 hover:bg-white/[0.025] transition">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft border border-brand/30 text-brand">
                  <PenLine size={17} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-satoshi font-semibold text-[14.5px] text-fg">{item.title}</span>
                    <span className="chip capitalize">{item.role}</span>
                    <StatusBadge status={item.recipient_status} />
                  </div>
                  <div className="text-[12px] text-soft mt-0.5">
                    From {item.sender_name} ({item.sender_email}) · Received {timeAgo(item.received_at)}
                    {item.expires_at && ` · Expires ${fmtDate(item.expires_at)}`}
                  </div>
                </div>
                <Link to={`/sign/${item.token}`} className="btn-primary btn-sm">
                  Review & {item.role === 'approver' ? 'Approve' : item.role === 'viewer' ? 'View' : 'Sign'} <ArrowRight size={14} />
                </Link>
              </div>
            ))}
          </div>
        )}
      </TableFrame>
    </div>
  );
}
