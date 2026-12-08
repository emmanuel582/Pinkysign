import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { Bell, Check, CheckCircle2, ChevronRight, Copy, ExternalLink, Mail, Send, Trash2, XCircle } from 'lucide-react';
import { api, timeAgo } from '../lib/api';
import { playSound } from '../lib/sound';

interface NotifItem {
  id: string;
  kind: 'email' | 'signed' | 'viewed' | 'declined' | 'sent';
  title: string;
  preview: string;
  created_at: string;
  link?: string | null;
  signLink?: string | null;
}

function dateGroup(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, now)) return 'Today';
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (sameDay(d, yest)) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function toLocalPath(link: string) {
  try { return new URL(link).pathname; } catch { return link; }
}

const EVENT_TITLES: Record<string, string> = {
  completed: 'Document Completed',
  signed: 'Document Signed',
  viewed: 'Document Viewed',
  declined: 'Document Declined',
  document_rejected: 'Document Flagged',
  voided: 'Document Voided',
  reminder_sent: 'Reminder Sent',
  reassigned: 'Signing Delegated',
  attachment_uploaded: 'Attachment Uploaded',
};

/**
 * Exact pxxl.app Right Slide-Over Notification Drawer
 * (480px wide, 24px top inset, rounded-tl-[1.5rem], 120ms slide delay, 460ms ease-out)
 */
export function NotificationDrawer({
  open,
  onClose,
  onUnreadChange,
}: {
  open: boolean;
  onClose: () => void;
  onUnreadChange?: (count: number) => void;
}) {
  const nav = useNavigate();
  const [mounted, setMounted] = useState(false);
  const [backdropIn, setBackdropIn] = useState(false);
  const [slideIn, setSlideIn] = useState(false);

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<NotifItem[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('pinky_notif_read') || '[]')); } catch { return new Set(); }
  });
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('pinky_notif_dismissed') || '[]')); } catch { return new Set(); }
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchFeed = useCallback(async () => {
    setLoading(true);
    try {
      const [outbox, stats] = await Promise.all([
        api<any[]>('/outbox').catch(() => []),
        api<any>('/stats').catch(() => ({ activity: [] })),
      ]);

      const emailItems: NotifItem[] = outbox.slice(0, 25).map((m) => {
        const signPath = m.link ? toLocalPath(m.link) : null;
        return {
          id: `mail_${m.id}`,
          kind: 'email',
          title: m.subject || 'Email sent',
          preview: m.to_email,
          created_at: m.created_at,
          link: m.envelope_id ? `/documents/${m.envelope_id}` : signPath,
          signLink: signPath && signPath.startsWith('/sign/') ? signPath : null,
        };
      });

      // Only include meaningful recipient events (avoid duplicating raw "created"/"envelope_sent" logs)
      const eventItems: NotifItem[] = (stats.activity || [])
        .filter((ev: any) => EVENT_TITLES[ev.type])
        .slice(0, 20)
        .map((ev: any) => ({
          id: `ev_${ev.id}`,
          kind: ev.type === 'completed' || ev.type === 'signed' ? 'signed' : ev.type === 'declined' || ev.type === 'voided' ? 'declined' : 'viewed',
          title: `${EVENT_TITLES[ev.type]} · ${ev.title || 'Document'}`,
          preview: ev.actor || ev.detail || '',
          created_at: ev.created_at,
          link: ev.envelope_id ? `/documents/${ev.envelope_id}` : null,
        }));

      const merged = [...emailItems, ...eventItems].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setItems(merged);
    } finally {
      setLoading(false);
    }
  }, []);

  // Poll gently every 30s so unread dot updates live without opening the drawer
  useEffect(() => {
    fetchFeed();
    const id = window.setInterval(fetchFeed, 30_000);
    return () => clearInterval(id);
  }, [fetchFeed]);

  // Exact pxxl.app choreography: mount -> rAF backdrop -> 120ms slide -> 460ms unmount
  useEffect(() => {
    if (open) {
      setMounted(true);
      fetchFeed();
      document.body.style.overflow = 'hidden';
      const r1 = requestAnimationFrame(() => setBackdropIn(true));
      const t1 = window.setTimeout(() => setSlideIn(true), 100);
      return () => {
        cancelAnimationFrame(r1);
        clearTimeout(t1);
      };
    } else {
      setSlideIn(false);
      setBackdropIn(false);
      document.body.style.overflow = '';
      const t2 = window.setTimeout(() => setMounted(false), 460);
      return () => clearTimeout(t2);
    }
  }, [open, fetchFeed]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const visible = useMemo(() => items.filter((i) => !dismissedIds.has(i.id)), [items, dismissedIds]);
  const unreadCount = useMemo(() => visible.filter((i) => !readIds.has(i.id)).length, [visible, readIds]);

  useEffect(() => {
    onUnreadChange?.(unreadCount);
  }, [unreadCount, onUnreadChange]);

  const persist = (key: string, s: Set<string>) => {
    try { localStorage.setItem(key, JSON.stringify([...s].slice(-200))); } catch {}
  };

  const markRead = (id: string) => {
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      persist('pinky_notif_read', next);
      return next;
    });
  };

  const markAllRead = () => {
    playSound('click');
    setReadIds((prev) => {
      const next = new Set(prev);
      visible.forEach((i) => next.add(i.id));
      persist('pinky_notif_read', next);
      return next;
    });
  };

  const dismiss = (id: string) => {
    playSound('click');
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      persist('pinky_notif_dismissed', next);
      return next;
    });
  };

  const grouped = useMemo(() => {
    const map = new Map<string, NotifItem[]>();
    for (const item of visible) {
      const g = dateGroup(item.created_at);
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(item);
    }
    return [...map.entries()];
  }, [visible]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      className={clsx(
        'fixed inset-0 z-[1100] flex justify-end transition-[background-color,backdrop-filter] duration-[460ms] ease-out',
        backdropIn ? 'bg-black/25 backdrop-blur-md' : 'bg-black/0 backdrop-blur-[0px]'
      )}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className={clsx(
          'mt-6 flex h-[calc(100%-1.5rem)] w-full max-w-[30rem] flex-col overflow-hidden rounded-tl-[1.5rem] bg-[#1c1c1c] light:bg-white text-fg shadow-2xl border-l border-t border-line will-change-transform transition-transform duration-[460ms] ease-out',
          slideIn ? 'translate-x-0' : 'translate-x-full'
        )}
      >
        {/* Header — exact pxxl.app */}
        <header className="flex items-center justify-between gap-3 p-5 pb-4 md:p-8 md:pb-5">
          <h3 className="truncate text-lg font-medium leading-tight text-fg sm:text-xl sm:leading-7">
            Notifications
          </h3>
          <button
            type="button"
            aria-label="Close panel"
            onClick={() => { playSound('click'); onClose(); }}
            className="shrink-0 rounded-md bg-[var(--skeleton-bg)] p-2.5 transition-colors hover:bg-[var(--skeleton-bg-strong)] text-fg"
          >
            <ChevronRight size={18} />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 pb-8 md:px-8">
          {loading && visible.length === 0 ? (
            <div className="grid gap-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-md bg-[var(--skeleton-bg)]" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="grid place-items-center gap-2 py-20 text-center">
              <Bell size={28} strokeWidth={1.5} className="text-soft" />
              <div className="text-sm text-fg">No notifications yet</div>
            </div>
          ) : (
            <div className="space-y-5">
              {grouped.map(([group, list]) => (
                <div key={group}>
                  <h4 className="pb-1.5 text-xs font-medium text-soft">{group}</h4>
                  <ul className="space-y-0.5">
                    {list.map((item) => {
                      const unread = !readIds.has(item.id);
                      return (
                        <li
                          key={item.id}
                          className="group relative -mx-3 flex gap-3 rounded-lg px-3 py-3 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.04]"
                        >
                          <span
                            className={clsx(
                              'mt-0.5 shrink-0',
                              item.kind === 'declined' ? 'text-danger'
                                : item.kind === 'signed' ? 'text-success'
                                : unread ? 'text-fg' : 'text-soft'
                            )}
                          >
                            {item.kind === 'email' ? <Mail size={16} />
                              : item.kind === 'signed' ? <CheckCircle2 size={16} />
                              : item.kind === 'declined' ? <XCircle size={16} />
                              : <Send size={16} />}
                          </span>

                          <button
                            type="button"
                            onClick={() => {
                              markRead(item.id);
                              if (item.link) { onClose(); nav(item.link); }
                            }}
                            className="min-w-0 flex-1 pr-14 text-left"
                          >
                            <span className={clsx('block text-sm leading-5 truncate', unread ? 'font-medium text-fg' : 'text-soft')}>
                              {item.title}
                            </span>
                            {item.preview && (
                              <span className="mt-0.5 block truncate text-xs leading-5 text-soft">
                                {item.preview}
                              </span>
                            )}
                          </button>

                          <div className="absolute right-3 top-3 flex items-center gap-1.5 text-[11px] leading-5 tabular-nums text-soft group-hover:hidden">
                            <span>{timeAgo(item.created_at)}</span>
                            {unread && <span className="size-1.5 rounded-full bg-[#ff63f9]" />}
                          </div>

                          <div className="absolute right-2 top-2 hidden items-center gap-1 group-hover:flex">
                            {item.signLink && (
                              <button
                                type="button"
                                title="Copy signing link"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(`${window.location.origin}${item.signLink}`);
                                  setCopiedId(item.id);
                                  toast.success('Signing link copied');
                                  setTimeout(() => setCopiedId(null), 1400);
                                }}
                                className="btn-icon !h-7 !w-7"
                              >
                                {copiedId === item.id ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                              </button>
                            )}
                            {item.link && (
                              <Link
                                to={item.link}
                                onClick={() => { markRead(item.id); onClose(); }}
                                title="Open"
                                className="btn-icon !h-7 !w-7"
                              >
                                <ExternalLink size={13} />
                              </Link>
                            )}
                            {unread && (
                              <button type="button" title="Mark read" onClick={() => markRead(item.id)} className="btn-icon !h-7 !w-7">
                                <Check size={13} />
                              </button>
                            )}
                            <button type="button" title="Remove" onClick={() => dismiss(item.id)} className="btn-icon !h-7 !w-7 hover:!text-danger">
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer — exact pxxl.app */}
        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-4 md:px-8">
          <button
            type="button"
            onClick={() => { playSound('click'); onClose(); nav('/settings?tab=email'); }}
            className="btn-ghost btn-sm"
          >
            Preferences
          </button>
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={markAllRead}
            className="btn-secondary btn-sm"
          >
            Mark all read
          </button>
        </footer>
      </aside>
    </div>,
    document.body
  );
}
