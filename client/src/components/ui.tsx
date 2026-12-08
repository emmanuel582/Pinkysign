import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';
import clsx from 'clsx';
import { initialsOf, type EnvStatus } from '../lib/api';
import { playSound } from '../lib/sound';
import { AsciiMatrix } from './AsciiMatrix';

export function Spinner({ size = 20, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={clsx('animate-spin text-soft', className)} />;
}

/** Exact pxxl.app flat solid avatar (used in topbar & tables — no neon border rings) */
export function Avatar({
  name,
  color,
  solid = false,
  size = 28,
  className,
}: {
  name: string;
  color?: string;
  solid?: boolean;
  size?: number;
  className?: string;
}) {
  if (solid) {
    return (
      <span
        className={clsx('inline-grid place-items-center rounded-full font-semibold text-white shrink-0 select-none', className)}
        style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.4)), background: color || '#d62828' }}
      >
        {initialsOf(name)}
      </span>
    );
  }
  const bg = color || '#a855f7';
  return (
    <span
      className={clsx('inline-grid place-items-center rounded-full font-medium shrink-0 select-none', className)}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.38)),
        background: `${bg}24`,
        color: bg,
        border: `1px solid ${bg}38`,
      }}
    >
      {initialsOf(name)}
    </span>
  );
}

/** Bespoke pxxl.app matte dropdown (replaces ugly native OS <select> menus everywhere) */
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export function Select({
  value,
  onChange,
  options,
  placeholder = 'Select',
  variant = 'default',
  size = 'md',
  className,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  variant?: 'default' | 'ghost' | 'line';
  size?: 'sm' | 'md';
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean }>({ top: 0, left: 0, width: 180, up: false });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  const updatePosition = () => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const menuH = Math.min(options.length * 34 + 12, 268);
    const spaceBelow = window.innerHeight - r.bottom;
    const up = spaceBelow < menuH + 12 && r.top > menuH + 12;
    const width = Math.max(r.width, variant === 'ghost' ? 170 : r.width);
    const left = Math.min(r.left, window.innerWidth - width - 12);
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: Math.max(12, left), width, up });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onScroll = () => updatePosition();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => { if (!disabled) { playSound('click'); setOpen((v) => !v); } }}
        className={clsx(
          'inline-flex items-center justify-between gap-2 text-left transition outline-none whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed',
          variant === 'default' && 'rounded-md border border-line bg-[var(--btn-surface)] hover:border-line-muted text-fg px-3',
          variant === 'line' && 'border-b border-line-muted bg-transparent hover:border-fg/40 text-fg px-0 rounded-none',
          variant === 'ghost' && 'rounded-md bg-transparent hover:bg-white/[0.06] light:hover:bg-black/[0.05] text-soft hover:text-fg px-2.5',
          size === 'sm' ? 'h-8 text-[12px]' : 'h-9 text-[13px]',
          open && variant === 'default' && 'border-line-muted',
          className
        )}
      >
        <span className={clsx('truncate', !selected && 'text-soft')}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown size={13} className={clsx('shrink-0 text-soft transition-transform duration-150', open && 'rotate-180')} />
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            minWidth: pos.width,
            maxWidth: 'calc(100vw - 24px)',
            transform: pos.up ? 'translateY(-100%)' : undefined,
          }}
          className="z-[1300] max-h-[260px] overflow-y-auto rounded-lg border border-line bg-[#161618] light:bg-white p-1 shadow-[0_14px_38px_rgba(0,0,0,0.55)] light:shadow-[0_12px_32px_rgba(0,0,0,0.12)] animate-fade-in"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={opt.disabled}
                onMouseEnter={() => playSound('hover')}
                onClick={() => {
                  if (opt.disabled) return;
                  playSound('click');
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={clsx(
                  'flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[12.5px] transition',
                  active
                    ? 'bg-white/[0.09] light:bg-black/[0.06] text-fg font-medium'
                    : 'text-muted hover:bg-white/[0.06] light:hover:bg-black/[0.04] hover:text-fg',
                  opt.disabled && 'opacity-40 cursor-not-allowed'
                )}
              >
                <span className="truncate">{opt.label}</span>
                {active && <Check size={13} className="shrink-0 text-[#ff63f9]" />}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
}

const STATUS_STYLE: Record<string, { label: string; cls: string; dot: string }> = {
  draft: { label: 'Draft', cls: 'bg-black/[0.05] dark:bg-white/[0.06] text-muted border-line', dot: 'bg-soft' },
  sent: { label: 'Sent', cls: 'bg-[#0284c7]/10 dark:bg-[#7cc4ff]/10 text-[#0284c7] dark:text-[#7cc4ff] border-[#0284c7]/20 dark:border-[#7cc4ff]/20', dot: 'bg-[#0284c7] dark:bg-[#7cc4ff]' },
  in_progress: { label: 'In Progress', cls: 'bg-[#d97706]/10 dark:bg-[#f59e0b]/10 text-[#b45309] dark:text-[#f59e0b] border-[#d97706]/25', dot: 'bg-[#d97706] dark:bg-[#f59e0b]' },
  completed: { label: 'Completed', cls: 'bg-[#16a34a]/10 dark:bg-[#22c55e]/10 text-[#15803d] dark:text-[#22c55e] border-[#16a34a]/25', dot: 'bg-[#16a34a] dark:bg-[#22c55e]' },
  signed: { label: 'Signed', cls: 'bg-[#16a34a]/10 dark:bg-[#22c55e]/10 text-[#15803d] dark:text-[#22c55e] border-[#16a34a]/25', dot: 'bg-[#16a34a] dark:bg-[#22c55e]' },
  viewed: { label: 'Viewed', cls: 'bg-[#a93bb5]/10 dark:bg-[#ff63f9]/12 text-[#9333ea] dark:text-[#e879f9] border-[#a93bb5]/25', dot: 'bg-[#a93bb5] dark:bg-[#e879f9]' },
  pending: { label: 'Waiting', cls: 'bg-black/[0.04] dark:bg-white/[0.05] text-soft border-line', dot: 'bg-soft' },
  declined: { label: 'Declined', cls: 'bg-[#dc2626]/10 text-[#dc2626] dark:text-[#ef4444] border-[#dc2626]/25', dot: 'bg-[#dc2626] dark:bg-[#ef4444]' },
  voided: { label: 'Voided', cls: 'bg-black/[0.04] dark:bg-white/[0.05] text-soft border-line', dot: 'bg-soft' },
  expired: { label: 'Expired', cls: 'bg-[#dc2626]/10 text-[#dc2626] dark:text-[#ef4444] border-[#dc2626]/25', dot: 'bg-[#dc2626] dark:bg-[#ef4444]' },
};

export function StatusBadge({ status }: { status: EnvStatus | string }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.draft;
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap', s.cls)}>
      <span className={clsx('h-1.5 w-1.5 rounded-full', s.dot)} />
      {s.label}
    </span>
  );
}

/** Exact pxxl.app dialog modal — crisp title alone (no chatty subtext) */
export function Modal({
  open,
  onClose,
  title,
  width = 500,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: number;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in" onClick={onClose}>
      <div
        className="w-full rounded-[1.25rem] border border-line bg-dash shadow-2xl animate-scale-in overflow-hidden flex flex-col max-h-[90vh]"
        style={{ maxWidth: width }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-line">
          <h3 className="text-[15.5px] font-medium leading-tight text-fg truncate">{title}</h3>
          <button onClick={onClose} className="btn-icon -mr-1.5 shrink-0" aria-label="Close"><X size={15} /></button>
        </div>
        <div className="px-6 py-5 overflow-y-auto">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-line bg-black/15 light:bg-black/[0.02]">{footer}</div>}
      </div>
    </div>
  );
}

/** Exact pxxl.app empty state with live hover-reactive ASCII number matrix */
export function EmptyState({ icon: Icon, title, action }: { icon: any; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="relative overflow-hidden flex flex-col items-center justify-center text-center py-16 px-6 min-h-[280px] rounded-[inherit]">
      <AsciiMatrix />
      <Icon
        size={130}
        strokeWidth={1.1}
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-7 -right-5 z-[1] text-fg opacity-[0.045] rotate-[-10deg]"
      />
      <div className="relative z-10 mb-3 grid h-11 w-11 place-items-center rounded-xl bg-[var(--stat-card-bg)] border border-line text-soft">
        <Icon size={19} strokeWidth={1.6} />
      </div>
      <h3 className="relative z-10 text-[15px] font-medium text-fg">{title}</h3>
      {action && <div className="relative z-10 mt-4 flex items-center gap-2">{action}</div>}
    </div>
  );
}

/** Real Pink Strategic Accounting logo — pixel-perfect white/pink in dark mode, black/pink in light mode */
export function BrandLogo({ compact = false, forceLight = false }: { compact?: boolean; forceLight?: boolean }) {
  return (
    <span className="inline-flex items-center select-none shrink-0">
      {forceLight ? (
        <img
          src="/pink-logo.png"
          alt="Pink Strategic Accounting"
          className={clsx('w-auto object-contain', compact ? 'h-6' : 'h-8')}
        />
      ) : (
        <>
          <img
            src="/pink-logo-dark.png"
            alt="Pink Strategic Accounting"
            className={clsx('w-auto object-contain light:hidden', compact ? 'h-6' : 'h-8')}
          />
          <img
            src="/pink-logo.png"
            alt="Pink Strategic Accounting"
            className={clsx('w-auto object-contain hidden light:block', compact ? 'h-6' : 'h-8')}
          />
        </>
      )}
    </span>
  );
}

/**
 * EXACT pxxl.app 3D CSS preserve-3d Isometric Architectural Pedestal Header —
 * Clean heading alone (zero verbose subtext)
 */
export function PxxlPageHeader({
  icon: Icon,
  title,
  action,
  border = false,
}: {
  icon: any;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  border?: boolean;
}) {
  return (
    <div className={clsx('flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4 sm:mb-5', border && 'border-b border-line pb-4 sm:pb-5')}>
      <div className="flex min-w-0 items-center gap-5">
        <div aria-hidden="true" className="relative hidden h-[84px] w-[124px] shrink-0 overflow-hidden sm:block select-none">
          <div className="absolute inset-0 origin-center" style={{ transform: 'scale(0.345) translate(-6px, -22px)' }}>
            <div className="relative size-full">
              <div className="absolute left-1/2 top-1/2 size-0" style={{ transform: 'translateY(60px)' }}>
                <div style={{ transform: 'rotateX(55deg) rotateZ(-45deg)', transformStyle: 'preserve-3d' }}>
                  <div className="absolute h-0 border-t border-dashed" style={{ left: -144, top: 70, width: 26, borderColor: 'var(--pedestal-edge)' }} />
                  <div className="absolute h-0 border-t border-dashed" style={{ left: 118, top: -70, width: 26, borderColor: 'var(--pedestal-edge)' }} />
                  <div className="absolute h-0 border-t border-dashed" style={{ left: 110, top: 78, width: 26, transformOrigin: '0 0', transform: 'rotate(90deg)', borderColor: 'var(--pedestal-edge)' }} />
                  <div className="absolute h-0 border-t border-dashed" style={{ left: -110, top: -104, width: 26, transformOrigin: '0 0', transform: 'rotate(90deg)', borderColor: 'var(--pedestal-edge)' }} />

                  <div className="absolute" style={{ width: 220, height: 140, transform: 'translate3d(-110px, -70px, 0px)', transformStyle: 'preserve-3d' }}>
                    <div className="absolute left-0 border" style={{ top: 140, width: 220, height: 10, transformOrigin: 'center top', transform: 'translateZ(10px) rotateX(-90deg)', borderColor: 'var(--pedestal-edge)', background: 'var(--lp-panel)' }} />
                    <div className="absolute top-0 border" style={{ left: 220, width: 10, height: 140, transformOrigin: 'left center', transform: 'translateZ(10px) rotateY(90deg)', borderColor: 'var(--pedestal-edge)', background: 'var(--lp-panel)' }} />
                    <div className="absolute inset-0 border" style={{ transform: 'translateZ(10px)', borderColor: 'var(--pedestal-edge)', background: 'var(--lp-panel)' }}>
                      <span
                        className="pointer-events-none absolute inset-[8px] border"
                        style={{
                          borderColor: 'var(--pedestal-hatch)',
                          backgroundImage: 'repeating-linear-gradient(90deg, transparent 0, transparent 9px, var(--pedestal-hatch) 9px, var(--pedestal-hatch) 10px)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="absolute" style={{ width: 80, height: 80, transform: 'translate3d(-40px, -40px, 10px)', transformStyle: 'preserve-3d' }}>
                    <div className="absolute left-0 border" style={{ top: 80, width: 80, height: 46, transformOrigin: 'center top', transform: 'translateZ(46px) rotateX(-90deg)', borderColor: 'var(--pedestal-cube-border)', background: 'var(--pedestal-cube-front)' }} />
                    <div className="absolute top-0 border" style={{ left: 80, width: 46, height: 80, transformOrigin: 'left center', transform: 'translateZ(46px) rotateY(90deg)', borderColor: 'var(--pedestal-cube-border)', background: 'var(--pedestal-cube-side)' }} />
                    <div className="absolute inset-0 grid place-items-center border" style={{ transform: 'translateZ(46px)', borderColor: 'var(--pedestal-cube-border)', background: 'var(--pedestal-cube-top)' }}>
                      <Icon size={28} strokeWidth={1.8} className="text-[#d946ef] dark:text-[#ff63f9]" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <h1 className="text-lg font-medium leading-tight md:text-xl text-fg truncate">{title}</h1>
      </div>

      {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

/** Exact pxxl.app .dashboard-table-frame container with integrated search bar & ⌘F badges */
export function TableFrame({
  search,
  onSearch,
  searchPlaceholder = 'Search...',
  toolbar,
  children,
}: {
  search?: string;
  onSearch?: (v: string) => void;
  searchPlaceholder?: string;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pxxl-frame space-y-1.5">
      {(onSearch || toolbar) && (
        <div className="flex flex-wrap items-center gap-2 rounded-[0.6rem] bg-[var(--frame-inner)] px-4 min-h-[40px] py-1">
          {onSearch && (
            <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-soft shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                value={search || ''}
                onChange={(e) => onSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-[13px] text-fg placeholder:text-soft outline-none"
              />
            </div>
          )}
          {toolbar}
          {onSearch && (
            <div className="hidden sm:flex items-center gap-1.5 ml-1 shrink-0" aria-label="Keyboard shortcut: Command F">
              <kbd className="kbd">⌘</kbd>
              <kbd className="kbd">F</kbd>
            </div>
          )}
        </div>
      )}
      <div className="pxxl-frame-inner overflow-visible">{children}</div>
    </section>
  );
}

/** Exact pxxl.app grouped settings card — clean heading alone + optional flat status badge */
export function SettingCard({
  title,
  badge,
  footer,
  children,
}: {
  title: string;
  description?: string;
  badge?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-md bg-[var(--frame-outer)] overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
        <h4 className="text-sm font-medium text-fg">{title}</h4>
        {badge && <div className="flex shrink-0 items-center gap-2">{badge}</div>}
      </header>
      <div className="rounded-md bg-[var(--frame-inner)] px-4 py-4 sm:px-5">
        {children}
        {footer && (
          <footer className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--pxxl-project-border)] pt-4">
            {footer}
          </footer>
        )}
      </div>
    </section>
  );
}
