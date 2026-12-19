import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { BarChart3, Download } from 'lucide-react';
import { api } from '../lib/api';
import { PxxlPageHeader, SettingCard, Spinner } from '../components/ui';
import { BulkUsage } from '../components/BulkIcons';

export default function Usage() {
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('30d');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api(`/analytics?range=${range}`)); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, [range]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-5 animate-fade-in">
      <PxxlPageHeader
        icon={BulkUsage}
        title="Reports"
        border
        action={
          <div className="flex items-center gap-2">
            {/* Exact pxxl.app 24h | 7d | 30d segmented range toggle */}
            <div className="inline-flex items-center rounded-md border border-line bg-surface p-0.5">
              {(['24h', '7d', '30d'] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={clsx(
                    'h-7 rounded px-2.5 text-[11px] font-medium uppercase transition',
                    range === r ? 'bg-card-inner text-fg' : 'text-soft hover:text-fg'
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
            <a href="/api/envelopes/export.csv" className="btn-secondary btn-sm">
              <Download size={13} /> Export CSV
            </a>
          </div>
        }
      />

      {loading || !data ? (
        <div className="grid place-items-center py-24"><Spinner /></div>
      ) : (
        <div className="space-y-4">
          {/* Exact pxxl.app 4-column hairline usage grid (gap-px bg-line over bg-[#1f1f1f]) */}
          <SettingCard
            title="Signing Volume"
            badge={<span className="inline-flex items-center gap-1.5 text-xs text-muted"><span className="size-1.5 rounded-full bg-emerald-500" />Live</span>}
          >
            <div className="grid gap-px rounded-lg overflow-hidden bg-line sm:grid-cols-2 lg:grid-cols-4 border border-line">
              {[
                { label: 'Sent', val: data.sent, sub: range, pct: Math.min(100, data.sent * 10) },
                { label: 'Completed', val: data.completed, sub: `${data.completionRate}%`, pct: data.completionRate },
                {
                  label: 'Avg. Turnaround',
                  val: data.avgHours == null ? '—' : data.avgHours < 1 ? `${Math.max(1, Math.round(data.avgHours * 60))}m` : `${data.avgHours.toFixed(1)}h`,
                  sub: 'sent to signed',
                  pct: data.avgHours == null ? 0 : Math.max(15, 100 - Math.min(85, data.avgHours * 2)),
                },
                {
                  label: 'Pages',
                  val: data.pages,
                  sub: `${data.attachments?.n || 0} attachments`,
                  pct: Math.min(100, data.pages * 4),
                },
              ].map((m) => (
                <div key={m.label} className="bg-[var(--dashboard-page-bg)] p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-soft">{m.label}</div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-2xl font-semibold tabular-nums text-fg">{m.val}</span>
                      <span className="text-[11px] text-soft">{m.sub}</span>
                    </div>
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/[0.08] light:bg-black/[0.08] overflow-hidden">
                    <div className="h-full rounded-full bg-[#ff63f9]/80 transition-all" style={{ width: `${m.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </SettingCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <SettingCard title="By Category">
              {data.byCategory.length === 0 ? (
                <div className="py-8 text-center text-xs text-soft">No data yet</div>
              ) : (
                <div className="space-y-3">
                  {data.byCategory.map((c: any) => {
                    const pct = c.total ? Math.round((c.completed / c.total) * 100) : 0;
                    return (
                      <div key={c.category} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-fg font-medium">{c.category}</span>
                          <span className="tabular-nums text-soft">{c.completed}/{c.total} sealed ({pct}%)</span>
                        </div>
                        <div className="h-1 rounded-full bg-white/[0.08] light:bg-black/[0.08] overflow-hidden">
                          <div className="h-full rounded-full bg-[#ff63f9]/75" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SettingCard>

            <SettingCard title="Top Clients">
              {data.byEntity.length === 0 ? (
                <div className="py-8 text-center text-xs text-soft">No client activity yet</div>
              ) : (
                <div className="divide-y divide-line">
                  {data.byEntity.map((e: any) => (
                    <div key={e.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div className="min-w-0">
                        <Link to={`/documents?entity_id=${e.id}`} className="text-fg font-medium hover:underline truncate">{e.name}</Link>
                        <span className="ml-2 chip">{e.entity_type}</span>
                      </div>
                      <span className="tabular-nums text-soft shrink-0">{e.completed}/{e.total} completed</span>
                    </div>
                  ))}
                </div>
              )}
            </SettingCard>
          </div>
        </div>
      )}
    </div>
  );
}
