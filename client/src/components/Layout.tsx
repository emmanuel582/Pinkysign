import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import {
  ChevronDown, ChevronLeft, ChevronsUpDown, FileText, Menu, Moon, Plus, Search, Sun, Trash2, Upload, User as UserIcon, X,
} from 'lucide-react';
import {
  BulkBell, BulkContacts, BulkCsv, BulkDocuments, BulkEntities, BulkInbox, BulkOutbox, BulkOverview,
  BulkPower, BulkPractice, BulkSend, BulkSettings, BulkSignature, BulkTemplates, BulkUsage, BulkVerify,
} from './BulkIcons';
import { playSound } from '../lib/sound';
import { ACCOUNTING_CATEGORIES, api, type ClientEntity, type Envelope } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, BrandLogo, Modal, Select } from './ui';
import { NotificationDrawer } from './NotificationDrawer';

const NAV = [
  { to: '/', label: 'Overview', icon: BulkOverview, end: true },
  { to: '/send', label: 'Send Documents', icon: BulkSend },
  { to: '/documents', label: 'Documents', icon: BulkDocuments },
  { to: '/entities', label: 'Clients', icon: BulkEntities },
  { to: '/templates', label: 'Templates', icon: BulkTemplates },
  { to: '/usage', label: 'Reports', icon: BulkUsage },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Overview',
  '/send': 'Send Documents',
  '/documents': 'Documents',
  '/inbox': 'Inbox',
  '/entities': 'Clients',
  '/templates': 'Templates',
  '/bulk-send': 'Bulk Send',
  '/contacts': 'Contacts',
  '/usage': 'Reports',
  '/outbox': 'Sent Emails',
  '/settings': 'Settings',
};

export function Layout({ children }: { children: ReactNode }) {
  const { user, theme, setTheme, logout } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();

  const [mobileNav, setMobileNav] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [createMenu, setCreateMenu] = useState(false);
  const [wsMenu, setWsMenu] = useState(false);
  const [uploadModal, setUploadModal] = useState<{ mode: 'send' | 'self' | 'template' } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [inboxCount, setInboxCount] = useState(0);
  const [settingsQ, setSettingsQ] = useState('');

  const createRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<HTMLDivElement>(null);

  const isSettings = loc.pathname.startsWith('/settings');
  const activeSettingsTab = new URLSearchParams(loc.search).get('tab') || 'account';

  useEffect(() => {
    api<any[]>('/inbox').then((r) => setInboxCount(r.length)).catch(() => {});
  }, [loc.pathname]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (createRef.current && !createRef.current.contains(e.target as Node)) setCreateMenu(false);
      if (wsRef.current && !wsRef.current.contains(e.target as Node)) setWsMenu(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const currentTitle =
    ROUTE_TITLES[loc.pathname] ||
    (loc.pathname.startsWith('/documents/') ? 'Document Details' : 'Overview');

  const createBtnLabel = loc.pathname.startsWith('/documents')
    ? 'New Request'
    : loc.pathname.startsWith('/templates')
    ? 'New Template'
    : loc.pathname.startsWith('/entities')
    ? 'New Request'
    : 'Create';

  const handleUpload = async (payload: { files: File[]; title: string; category: string; entity_id: string }) => {
    if (!payload.files.length || !uploadModal) return;
    setUploading(true);
    try {
      const fd = new FormData();
      payload.files.forEach((f) => fd.append('files', f));
      if (payload.title.trim()) fd.append('title', payload.title.trim());
      if (payload.category) fd.append('category', payload.category);
      if (payload.entity_id) fd.append('entity_id', payload.entity_id);
      if (uploadModal.mode === 'template') fd.append('is_template', '1');
      if (uploadModal.mode === 'self') fd.append('self', '1');
      const env = await api<Envelope>('/envelopes', { body: fd });
      const mode = uploadModal.mode;
      setUploadModal(null);
      toast.success(mode === 'template' ? 'Template created' : `${payload.files.length} document${payload.files.length > 1 ? 's' : ''} uploaded`);
      nav(`/prepare/${env.id}${mode === 'self' ? '?self=1' : ''}`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Real Pink Strategic Accounting Logo Header with tactile hover sound */}
      <div className="flex shrink-0 items-center justify-between px-4 pt-5 pb-3">
        <Link
          to="/"
          onMouseEnter={() => playSound('hover')}
          onMouseDown={() => playSound('click')}
          className="group flex min-w-0 items-center"
          onClick={() => setMobileNav(false)}
        >
          <span className="transition-transform duration-150 group-hover:scale-[1.03]">
            <BrandLogo />
          </span>
        </Link>
        <button className="btn-icon md:hidden" onClick={() => setMobileNav(false)}><X size={16} /></button>
      </div>

      {/* Scrollable Nav OR Settings Context Sidebar — exact pxxl.app */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3">
        {isSettings ? (
          <div className="mt-2 pt-2 space-y-2.5">
            <Link
              to="/"
              onClick={() => setMobileNav(false)}
              className="flex items-center gap-2 px-3 py-1.5 text-[12.5px] text-soft hover:text-fg transition"
            >
              <ChevronLeft size={14} /> Settings
            </Link>

            <div className="relative mx-1">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-soft" />
              <input
                value={settingsQ}
                onChange={(e) => setSettingsQ(e.target.value)}
                placeholder="Search settings"
                className="w-full h-9 rounded-lg border border-line bg-transparent pl-8 pr-7 text-[12.5px] text-fg placeholder:text-soft outline-none focus:border-line-muted"
              />
              <kbd className="kbd absolute right-2 top-1/2 -translate-y-1/2 !h-5 !min-w-5">/</kbd>
            </div>

            <nav className="space-y-0.5 pt-1">
              {[
                { id: 'account', label: 'Profile', icon: UserIcon, to: '/settings' },
                { id: 'practice', label: 'Practice Defaults', icon: BulkPractice, to: '/settings?tab=practice' },
                { id: 'branding', label: 'Branding & Templates', icon: BulkTemplates, to: '/settings?tab=branding' },
                { id: 'email', label: 'Email Delivery', icon: BulkOutbox, to: '/settings?tab=email' },
                { id: 'integrations', label: 'Xero & XPM', icon: BulkEntities, to: '/settings?tab=integrations' },
                { id: 'team', label: 'Team', icon: BulkContacts, to: '/settings?tab=team' },
                { id: 'signature', label: 'Signatures', icon: BulkSignature, to: '/settings?tab=signature' },
                { id: 'usage', label: 'Reports', icon: BulkUsage, to: '/usage' },
                { id: 'security', label: 'Security', icon: BulkVerify, to: '/settings?tab=security' },
              ]
                .filter((i) => !settingsQ || i.label.toLowerCase().includes(settingsQ.toLowerCase()))
                .map((item) => {
                  const active = activeSettingsTab === item.id;
                  return (
                    <Link
                      key={item.id}
                      to={item.to}
                      onMouseEnter={() => playSound('hover')}
                      onMouseDown={() => playSound('click')}
                      onClick={() => setMobileNav(false)}
                      className={clsx(
                        'flex items-center gap-3 rounded-lg px-3 py-2 text-[12.5px] transition',
                        active
                          ? 'bg-[var(--sidebar-active)] text-fg'
                          : 'text-[var(--sidebar-text)] hover:text-fg hover:bg-[var(--sidebar-hover)]'
                      )}
                    >
                      <span className="flex w-5 shrink-0 justify-center"><item.icon size={17} /></span>
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              {/* Exact pxxl.app power.svg Sign out button */}
              <button
                type="button"
                onMouseEnter={() => playSound('hover')}
                onMouseDown={() => playSound('click')}
                onClick={() => { setMobileNav(false); logout(); }}
                className="group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[12.5px] text-[var(--sidebar-text)] transition-all duration-150 hover:bg-[var(--sidebar-hover)] hover:text-red-400"
              >
                <span className="flex w-5 shrink-0 justify-center"><BulkPower size={16} /></span>
                <span className="min-w-0 flex-1 truncate">Sign out</span>
              </button>
            </nav>
          </div>
        ) : (
          <>
            <nav className="mt-2 space-y-0.5 pt-2 pb-2">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onMouseEnter={() => playSound('hover')}
                  onMouseDown={() => playSound('click')}
                  onClick={() => setMobileNav(false)}
                  className={({ isActive }) =>
                    clsx(
                      'group flex max-w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-[12.5px] transition-all duration-150',
                      isActive
                        ? 'bg-[var(--sidebar-active)] text-fg font-medium'
                        : 'text-[var(--sidebar-text)] hover:text-fg hover:bg-[var(--sidebar-hover)]'
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className={clsx('flex w-5 shrink-0 justify-center transition-colors', isActive ? 'text-fg' : 'text-[var(--sidebar-text)] group-hover:text-fg')}>
                        <item.icon size={18} />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.to === '/documents' && inboxCount > 0 && (
                        <span className="rounded-full bg-[#ff63f9]/70 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                          {inboxCount}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
          </>
        )}
      </div>

      {/* Exact pxxl.app Pinned Bottom Footer with bulk duotone icons + hover sound */}
      <div className="shrink-0 border-t border-[#FFFFFF08] light:border-line px-2 py-3 space-y-0.5">
        <Link
          to="/verify"
          onMouseEnter={() => playSound('hover')}
          onMouseDown={() => playSound('click')}
          className="group flex items-center gap-3 rounded-lg px-3 py-2 text-[12.5px] text-[var(--sidebar-text)] hover:text-fg hover:bg-[var(--sidebar-hover)] transition"
        >
          <span className="flex w-5 shrink-0 justify-center"><BulkVerify size={18} /></span>
          <span>Verify PDF</span>
        </Link>
        <NavLink
          to="/settings"
          onMouseEnter={() => playSound('hover')}
          onMouseDown={() => playSound('click')}
          onClick={() => setMobileNav(false)}
          className={({ isActive }) =>
            clsx(
              'group flex items-center gap-3 rounded-lg px-3 py-2 text-[12.5px] transition',
              isActive
                ? 'bg-[var(--sidebar-active)] text-fg'
                : 'text-[var(--sidebar-text)] hover:text-fg hover:bg-[var(--sidebar-hover)]'
            )
          }
        >
          <span className="flex w-5 shrink-0 justify-center"><BulkSettings size={18} /></span>
          <span>Settings</span>
        </NavLink>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-fg">
      {/* Fixed Left Sidebar (220px) */}
      <aside className="fixed left-0 top-0 z-40 hidden h-full w-[220px] flex-col bg-[var(--bg)] md:flex">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNav && (
        <div className="fixed inset-0 z-50 bg-black/70 md:hidden" onClick={() => setMobileNav(false)}>
          <div className="h-full w-[240px] bg-[var(--bg)] border-r border-line" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Fixed Topbar (h-[68px]) — exact pxxl.app */}
      <header className="fixed top-0 left-0 right-0 md:left-[220px] z-30 h-[68px] bg-[var(--bg)] px-4 md:px-5 flex items-center gap-2">
        <button className="btn-icon md:hidden" onClick={() => setMobileNav(true)}><Menu size={18} /></button>

        {/* Left Breadcrumb & Workspace Switcher */}
        <div className="flex items-center gap-1 min-w-0">
          <div className="relative" ref={wsRef}>
            <button
              type="button"
              onClick={() => setWsMenu((v) => !v)}
              className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-muted hover:bg-[var(--sidebar-hover)] hover:text-fg transition"
            >
              <Avatar name={user?.company || user?.name || 'PA'} solid color="#d62828" size={24} />
              <span className="hidden sm:inline max-w-[160px] truncate text-fg">
                {user?.company || 'Pink Tax Accounting'}
              </span>
              <span className="hidden sm:inline-block rounded-full bg-[#ff63f9]/50 px-2.5 py-1 text-[10px] font-semibold leading-none text-white">
                Internal
              </span>
              <ChevronsUpDown size={12} className="hidden sm:block text-soft" />
            </button>

            {wsMenu && (
              <div className="menu absolute left-0 top-full mt-1.5 w-60 z-50 animate-fade-in">
                <div className="px-2.5 py-2 border-b border-line mb-1">
                  <div className="text-[12.5px] font-medium text-fg truncate">{user?.name}</div>
                  <div className="text-[11px] text-soft truncate">{user?.email}</div>
                </div>
                <button className="menu-item" onClick={() => { setWsMenu(false); nav('/settings'); }}>
                  <BulkSettings size={15} className="text-soft" /> Profile
                </button>
                <button className="menu-item" onClick={() => { setWsMenu(false); nav('/settings?tab=practice'); }}>
                  <BulkPractice size={15} className="text-soft" /> Practice Defaults
                </button>
                <button className="menu-item" onClick={() => { setWsMenu(false); nav('/settings?tab=branding'); }}>
                  <BulkTemplates size={15} className="text-soft" /> Branding &amp; Templates
                </button>
                <button className="menu-item" onClick={() => { setWsMenu(false); nav('/settings?tab=email'); }}>
                  <BulkOutbox size={15} className="text-soft" /> Email Delivery
                </button>
                <button className="menu-item" onClick={() => { setWsMenu(false); nav('/settings?tab=integrations'); }}>
                  <BulkEntities size={15} className="text-soft" /> Xero &amp; XPM
                </button>
                <button className="menu-item" onClick={() => { setWsMenu(false); nav('/settings?tab=team'); }}>
                  <BulkContacts size={15} className="text-soft" /> Team
                </button>
                <button className="menu-item" onClick={() => { setWsMenu(false); nav('/settings?tab=signature'); }}>
                  <BulkSignature size={15} className="text-soft" /> Signatures
                </button>
                <div className="my-1 h-px bg-line" />
                <button className="menu-item text-red-400 hover:!text-red-400" onClick={() => { setWsMenu(false); logout(); }}>
                  <BulkPower size={15} /> Sign out
                </button>
              </div>
            )}
          </div>

          <span className="hidden lg:inline text-white/20 light:text-black/20 text-lg select-none">/</span>
          <span className="hidden lg:inline px-2 py-1 text-xs text-soft whitespace-nowrap">PinkySign</span>
          <span className="hidden sm:inline text-white/20 light:text-black/20 text-lg select-none">/</span>
          <span className="hidden sm:inline truncate px-2 py-1 text-xs text-fg whitespace-nowrap">{currentTitle}</span>
        </div>

        <div className="flex-1" />

        {/* Right Controls — exact pxxl.app pill + dividers + icons + Split Create Button */}
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/inbox"
            title="Documents waiting for your signature"
            className="hidden sm:flex h-7 items-center gap-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.07] px-2.5 text-xs text-muted hover:text-fg transition"
          >
            <BulkInbox size={14} className="text-soft" />
            <span className="tabular-nums font-medium text-fg">{inboxCount}</span>
            <span className="text-soft text-[11px] hidden xl:inline">awaiting</span>
          </Link>

          <span className="hidden sm:block w-px h-5 bg-black/15 dark:bg-[#FFFFFF15]" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="btn-icon !h-8 !w-8 rounded-full"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              onClick={() => { playSound('click'); setNotifOpen(true); }}
              className="relative inline-grid btn-icon !h-8 !w-8 rounded-full"
              title="Notifications"
              aria-label="Notifications"
            >
              <BulkBell size={16} />
              {unreadNotifs > 0 && (
                <span className="pointer-events-none absolute right-[7px] top-[6px] size-1.5 rounded-full bg-[#ff63f9] ring-[1.5px] ring-black light:ring-[#f7f4f8]" />
              )}
            </button>
          </div>

          <span className="hidden sm:block w-px h-5 bg-black/15 dark:bg-[#FFFFFF15]" />

          {/* Exact pxxl.app Split Create Button */}
          <div className="relative flex items-center" ref={createRef}>
            <button
              type="button"
              onClick={() => { setCreateMenu(false); setUploadModal({ mode: loc.pathname.startsWith('/templates') ? 'template' : 'send' }); }}
              className="btn-primary !h-8 !px-3.5 !text-[11px] !rounded-r-none"
            >
              <Plus size={14} strokeWidth={2} />
              <span>{createBtnLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateMenu((v) => !v)}
              aria-label="More create options"
              className="btn-primary !h-8 !px-2.5 !rounded-l-none border-l border-black/20"
            >
              <ChevronDown size={12} className={clsx('transition-transform duration-150', createMenu && 'rotate-180')} />
            </button>

            {createMenu && (
              <div className="menu absolute right-0 top-full mt-1.5 min-w-[200px] z-[999] animate-fade-in">
                <button className="menu-item" onClick={() => { setCreateMenu(false); setUploadModal({ mode: 'send' }); }}>
                  <BulkDocuments size={15} className="text-soft" /> New Signing Request
                </button>
                <button className="menu-item" onClick={() => { setCreateMenu(false); setUploadModal({ mode: 'self' }); }}>
                  <BulkSignature size={15} className="text-soft" /> Sign Myself
                </button>
                <button className="menu-item" onClick={() => { setCreateMenu(false); setUploadModal({ mode: 'template' }); }}>
                  <BulkTemplates size={15} className="text-soft" /> New Template
                </button>
                <button className="menu-item" onClick={() => { setCreateMenu(false); nav('/bulk-send'); }}>
                  <BulkCsv size={15} className="text-soft" /> Bulk Send (CSV)
                </button>
                <div className="my-1 h-px bg-line" />
                <button className="menu-item" onClick={() => { setCreateMenu(false); nav('/entities'); }}>
                  <BulkEntities size={15} className="text-soft" /> Clients
                </button>
                <button className="menu-item" onClick={() => { setCreateMenu(false); nav('/send'); }}>
                  <BulkSend size={15} className="text-soft" /> Send Documents
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Inset Rounded Dashboard Canvas (#1c1c1c inside #000 frame) */}
      <div className="md:pl-[220px] pt-[68px] md:pr-2 pb-2 min-h-screen flex flex-col">
        <main className="flex-1 rounded-t-[1rem] md:rounded-[1rem] bg-[var(--dashboard-page-bg)] px-3 pt-3 pb-6 md:px-5 md:pt-4 min-w-0 border border-transparent light:border-line">
          {children}
        </main>
      </div>

      {/* Exact pxxl.app Right Slide-Over Notification Drawer */}
      <NotificationDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        onUnreadChange={setUnreadNotifs}
      />

      {/* Multi-Document Upload Modal */}
      <UploadModal
        open={!!uploadModal}
        mode={uploadModal?.mode || 'send'}
        uploading={uploading}
        onClose={() => !uploading && setUploadModal(null)}
        onUpload={handleUpload}
      />
    </div>
  );
}

export function UploadModal({
  open,
  mode,
  uploading,
  defaultTitle = '',
  onClose,
  onUpload,
}: {
  open: boolean;
  mode: 'send' | 'self' | 'template';
  uploading: boolean;
  defaultTitle?: string;
  onClose: () => void;
  onUpload: (payload: { files: File[]; title: string; category: string; entity_id: string }) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState(defaultTitle);
  const [category, setCategory] = useState<string>('Tax Return');
  const [entityId, setEntityId] = useState('');
  const [entities, setEntities] = useState<ClientEntity[]>([]);

  useEffect(() => {
    if (open) {
      setFiles([]);
      setTitle(defaultTitle);
      api<ClientEntity[]>('/entities').then(setEntities).catch(() => {});
    }
  }, [open, defaultTitle]);

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    const arr = Array.from(list);
    setFiles((prev) => {
      const next = [...prev, ...arr];
      if (!title && next[0]) {
        setTitle(next.length > 1 ? `${next[0].name.replace(/\.[^.]+$/, '')} Pack` : next[0].name.replace(/\.[^.]+$/, ''));
      }
      return next;
    });
  };

  const headings = {
    send: 'New Signing Request',
    self: 'Sign Myself',
    template: 'New Template',
  }[mode];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={headings}
      width={540}
      footer={
        <>
          <button className="btn-secondary btn-sm" onClick={onClose} disabled={uploading}>Cancel</button>
          <button
            className="btn-primary btn-sm"
            disabled={!files.length || uploading}
            onClick={() => onUpload({ files, title, category, entity_id: entityId })}
          >
            {uploading ? 'Uploading…' : `Continue (${files.length} file${files.length === 1 ? '' : 's'})`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label
          className={clsx(
            'flex flex-col items-center justify-center rounded-xl border border-dashed py-8 px-6 text-center cursor-pointer transition',
            files.length ? 'border-[#ff63f9]/50 bg-[#ff63f9]/[0.05]' : 'border-line-muted hover:border-[#ff63f9]/45 bg-[var(--frame-inner)]'
          )}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
        >
          <Upload size={22} className="text-soft" />
          <div className="mt-2 text-[13.5px] font-medium text-fg">
            Upload PDF or image files
          </div>
          <div className="mt-1 text-[11px] text-soft">
            PDF, PNG, JPG · Max 25 MB each
          </div>
          <input type="file" multiple accept="application/pdf,image/png,image/jpeg" className="hidden" onChange={(e) => addFiles(e.target.files)} />
        </label>

        {files.length > 0 && (
          <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
            {files.map((f, idx) => (
              <div key={`${f.name}-${idx}`} className="flex items-center gap-2.5 rounded-lg bg-[var(--frame-inner)] px-3 py-2 text-[12.5px]">
                <FileText size={14} className="text-soft shrink-0" />
                <span className="truncate flex-1 text-fg">{f.name}</span>
                <span className="text-[11px] font-mono text-soft">{(f.size / 1024).toFixed(0)} KB</span>
                <button type="button" onClick={() => setFiles((arr) => arr.filter((_, i) => i !== idx))} className="text-soft hover:text-danger">
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div>
          <label className="label">Document title</label>
          <input
            className="input-line"
            placeholder="e.g. FY26 Tax Return — Smith Family Trust"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="label">Category</label>
            <Select
              value={category}
              onChange={setCategory}
              options={ACCOUNTING_CATEGORIES.map((c) => ({ value: c, label: c }))}
              className="w-full"
            />
          </div>
          {mode !== 'template' && (
            <div>
              <label className="label">Client</label>
              <Select
                value={entityId}
                onChange={setEntityId}
                options={[{ value: '', label: 'None' }, ...entities.map((e) => ({ value: e.id, label: `${e.name} (${e.entity_type})` }))]}
                className="w-full"
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
