import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import {
  Building2, Check, Copy, Edit3, Hash, Loader2, Mail, Palette, PenLine, Plus, RefreshCw, Shield,
  Tag, Trash2, Upload, User as UserIcon, Users, Volume2, X,
} from 'lucide-react';
import {
  ACCOUNTING_CATEGORIES, api, fmtDateTime, type BundleDetailTemplate, type BundleTag, type TeamMember, type User,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import { isSoundEnabled, playSound, setSoundEnabled } from '../lib/sound';
import { SignaturePad } from '../components/SignaturePad';
import { Avatar, Modal, PxxlPageHeader, Select, SettingCard } from '../components/ui';
import { BulkContacts, BulkEntities, BulkOutbox, BulkPalette, BulkPractice, BulkSignature, BulkTemplates, BulkUser, BulkVerify } from '../components/BulkIcons';

type Tab = 'account' | 'practice' | 'branding' | 'email' | 'integrations' | 'team' | 'signature' | 'security';

interface XeroStatus {
  connected: boolean;
  xpmConnected: boolean;
  xpmTenantName?: string | null;
  hasFilesScope?: boolean;
  practiceOrg: { tenantId: string; tenantName: string } | null;
  organisations: { tenantId: string; tenantName: string }[];
  lastSyncedAt: string | null;
  syncPreferredNames: boolean;
  error?: string;
}

export default function Settings() {
  const { user, setUser, mailStatus, theme, setTheme, logout, refresh } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'account';
  const setTab = (t: Tab) => { playSound('click'); setSp(t === 'account' ? {} : { tab: t }); };

  const [soundOn, setSoundOn] = useState(isSoundEnabled);
  const [profile, setProfile] = useState({ name: '', company: 'Pink Accounting', job_title: '' });
  const [practice, setPractice] = useState({
    notify_owner: true,
    default_due_days: 7,
    default_expiry_days: 30,
    default_signing_mode: 'placeholders' as 'placeholders' | 'whole',
    default_reminder_mode: 'day_before',
    default_overdue_mode: 'weekly',
    default_reminder_days: 0,
    auto_initials: 'bottom_right',
    signed_filename_format: 'suffix_parens',
    attach_signed_pdf: true,
    central_finalisation_email: '',
    enforce_2fa: true,
    firm_stamp: 'APPROVED - PINK ACCOUNTING',
    tax_agent_no: '',
    default_cover_message: 'Please review and sign your accounting documents using the secure link below.',
    mail_provider: 'graph' as 'graph' | 'smtp',
    graph_sender: 'admin@pinktax.com.au',
    smtp_host: 'smtp.gmail.com',
    smtp_port: 465,
    smtp_user: 'hbpinkacc@gmail.com',
    smtp_pass: '',
    smtp_from_name: 'Pink Accounting',
    brand_logo: '',
    brand_banner_color: '#ffffff',
    brand_button_color: '#a342a0',
    email_greeting: 'Hi {First Name},',
    help_email: 'admin@pinktax.com.au',
    help_text: '',
  });
  const [saving, setSaving] = useState(false);
  const [showSmtp, setShowSmtp] = useState(false);

  // Xero / XPM & SharePoint Integration
  const [xero, setXero] = useState<XeroStatus | null>(null);
  const [xeroLoading, setXeroLoading] = useState(false);
  const [xeroTenant, setXeroTenant] = useState('');
  const [xeroPrefNames, setXeroPrefNames] = useState(false);
  const [xeroSyncing, setXeroSyncing] = useState(false);
  const [spStatus, setSpStatus] = useState<{ connected: boolean; driveName?: string; webUrl?: string; reason?: string } | null>(null);

  // Staff MFA & Backup/Recovery State
  const [mfaSetup, setMfaSetup] = useState<{ method: 'totp' | 'email'; secret?: string; otpauthUrl?: string; maskedEmail?: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaDisablePw, setMfaDisablePw] = useState('');
  const [backups, setBackups] = useState<{ filename: string; size_bytes: number; created_at: string }[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [certInfo, setCertInfo] = useState<any>(null);

  // Branding: Email Templates + Tags
  const [presets, setPresets] = useState<BundleDetailTemplate[]>([]);
  const [tags, setTags] = useState<BundleTag[]>([]);
  const [newTag, setNewTag] = useState('');
  const [presetModal, setPresetModal] = useState<BundleDetailTemplate | 'new' | null>(null);
  const [presetForm, setPresetForm] = useState({ name: '', category: 'Tax Return', subject: '', body: '', tags: '' });

  // Team
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [staffModal, setStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState({ name: '', email: '', job_title: 'Accountant', firm_role: 'accountant', is_champion: false });
  const [createdCreds, setCreatedCreds] = useState<{ name: string; email: string; tempPassword: string } | null>(null);

  // Signature & Security
  const [padOpen, setPadOpen] = useState<'signature' | 'initials' | null>(null);
  const [padDraft, setPadDraft] = useState<string | null>(null);
  const [pw, setPw] = useState({ current_password: '', new_password: '' });

  useEffect(() => {
    if (!user) return;
    const s = (user.settings || {}) as any;
    setProfile({ name: user.name, company: user.company || 'Pink Accounting', job_title: user.job_title || '' });
    setPractice((prev) => ({
      ...prev,
      notify_owner: s.notify_owner !== false,
      default_due_days: s.default_due_days ?? 7,
      default_expiry_days: s.default_expiry_days ?? 30,
      default_signing_mode: s.default_signing_mode || 'placeholders',
      default_reminder_mode: s.default_reminder_mode || 'day_before',
      default_overdue_mode: s.default_overdue_mode || 'weekly',
      default_reminder_days: s.default_reminder_days ?? 0,
      auto_initials: s.auto_initials || 'bottom_right',
      signed_filename_format: s.signed_filename_format || 'suffix_parens',
      attach_signed_pdf: s.attach_signed_pdf !== false,
      central_finalisation_email: s.central_finalisation_email || '',
      enforce_2fa: s.enforce_2fa !== false,
      firm_stamp: s.firm_stamp || prev.firm_stamp,
      tax_agent_no: s.tax_agent_no || '',
      default_cover_message: s.default_cover_message || prev.default_cover_message,
      mail_provider: s.mail_provider || 'graph',
      graph_sender: s.graph_sender || mailStatus.sender || 'admin@pinktax.com.au',
      smtp_host: s.smtp_host || 'smtp.gmail.com',
      smtp_port: s.smtp_port || 465,
      smtp_user: s.smtp_user || 'hbpinkacc@gmail.com',
      smtp_pass: s.smtp_pass || '',
      smtp_from_name: s.smtp_from_name || 'Pink Accounting',
      brand_logo: s.brand_logo || '',
      brand_banner_color: s.brand_banner_color || '#141416',
      brand_button_color: s.brand_button_color || '#a342a0',
      email_greeting: s.email_greeting ?? 'Hi {First Name},',
      help_email: s.help_email || 'admin@pinktax.com.au',
      help_text: s.help_text ?? '',
    }));
    if (s.mail_provider === 'smtp') setShowSmtp(true);
  }, [user, mailStatus.sender]);

  const loadPresetsAndTags = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([api<BundleDetailTemplate[]>('/bundle-templates'), api<BundleTag[]>('/tags')]);
      setPresets(p);
      setTags(t);
    } catch {}
  }, []);

  const loadTeam = useCallback(async () => {
    try { setTeam(await api<TeamMember[]>('/team')); } catch {}
  }, []);

  const loadXero = useCallback(async () => {
    setXeroLoading(true);
    try {
      const [st, sp] = await Promise.all([
        api<XeroStatus>('/integrations/xero'),
        api<{ connected: boolean; driveName?: string; webUrl?: string; reason?: string }>('/integrations/sharepoint').catch(() => null),
      ]);
      setXero(st);
      setSpStatus(sp);
      if (st.practiceOrg?.tenantId) setXeroTenant(st.practiceOrg.tenantId);
      setXeroPrefNames(!!st.syncPreferredNames);
    } catch {}
    finally { setXeroLoading(false); }
  }, []);

  const loadSecurity = useCallback(async () => {
    try {
      const [b, c] = await Promise.all([
        api<{ backups: { filename: string; size_bytes: number; created_at: string }[] }>('/admin/backups').catch(() => ({ backups: [] })),
        api('/signing-certificate').catch(() => null),
      ]);
      setBackups(b.backups || []);
      setCertInfo(c);
    } catch {}
  }, []);

  useEffect(() => {
    if (tab === 'branding') loadPresetsAndTags();
    if (tab === 'team') loadTeam();
    if (tab === 'integrations') loadXero();
    if (tab === 'security') loadSecurity();
  }, [tab, loadPresetsAndTags, loadTeam, loadXero, loadSecurity]);

  const saveAll = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const r = await api<{ user: User }>('/me', {
        method: 'PUT',
        body: { ...profile, settings: { ...practice, theme } },
      });
      setUser(r.user);
      await refresh();
      playSound('success');
      toast.success('Settings saved');
    } catch (err: any) { playSound('error'); toast.error(err.message); }
    finally { setSaving(false); }
  };

  const runXeroSync = async () => {
    setXeroSyncing(true);
    try {
      const r = await api<{ source: string; entitiesAdded: number; entitiesUpdated: number; contactsAdded: number; contactsUpdated: number }>('/integrations/xero/sync', {
        method: 'POST',
        body: { tenantId: xeroTenant || undefined, syncPreferredNames: xeroPrefNames },
      });
      playSound('success');
      toast.success(`Synced ${r.entitiesAdded + r.entitiesUpdated} clients & ${r.contactsAdded + r.contactsUpdated} contacts from ${r.source}`);
      loadXero();
    } catch (err: any) {
      playSound('error');
      toast.error(err.message);
    } finally {
      setXeroSyncing(false);
    }
  };

  const onLogoFile = (file?: File) => {
    if (!file) return;
    if (file.size > 400_000) { toast.error('Logo must be under 400 KB'); return; }
    const reader = new FileReader();
    reader.onload = () => setPractice((p) => ({ ...p, brand_logo: String(reader.result || '') }));
    reader.readAsDataURL(file);
  };

  const savePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (presetModal === 'new') await api('/bundle-templates', { method: 'POST', body: presetForm });
      else if (presetModal) await api(`/bundle-templates/${presetModal.id}`, { method: 'PUT', body: presetForm });
      toast.success(presetModal === 'new' ? 'Template created' : 'Template updated');
      setPresetModal(null);
      loadPresetsAndTags();
    } catch (err: any) { toast.error(err.message); }
  };

  const delPreset = async (p: BundleDetailTemplate) => {
    if (!confirm(`Delete "${p.name}"?`)) return;
    await api(`/bundle-templates/${p.id}`, { method: 'DELETE' });
    toast.success('Template deleted');
    loadPresetsAndTags();
  };

  const addTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTag.trim()) return;
    try {
      await api('/tags', { method: 'POST', body: { name: newTag.trim() } });
      setNewTag('');
      toast.success('Tag added');
      loadPresetsAndTags();
    } catch (err: any) { toast.error(err.message); }
  };

  const delTag = async (t: BundleTag) => {
    await api(`/tags/${t.id}`, { method: 'DELETE' });
    loadPresetsAndTags();
  };

  const addStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api<{ id: string; name: string; email: string; tempPassword: string; emailDelivered?: boolean; emailError?: string }>('/team', { method: 'POST', body: staffForm });
      setStaffModal(false);
      setStaffForm({ name: '', email: '', job_title: 'Accountant', firm_role: 'accountant', is_champion: false });
      setCreatedCreds({ name: r.name, email: r.email, tempPassword: r.tempPassword });
      playSound('success');
      toast.success(r.emailDelivered ? `Added ${r.name} — invitation email sent` : `Added ${r.name}${r.emailError ? ` (email error: ${r.emailError})` : ''}`);
      loadTeam();
    } catch (err: any) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const toggleStaffChampion = async (m: TeamMember) => {
    try {
      await api(`/team/${m.id}`, { method: 'PUT', body: { is_champion: !m.is_champion } });
      loadTeam();
    } catch (err: any) { toast.error(err.message); }
  };

  const updateStaffRole = async (m: TeamMember, firm_role: string) => {
    try {
      await api(`/team/${m.id}`, { method: 'PUT', body: { firm_role } });
      toast.success('Role updated');
      loadTeam();
    } catch (err: any) { toast.error(err.message); }
  };

  const delStaff = async (m: TeamMember) => {
    if (!confirm(`Remove ${m.name} (${m.email})?`)) return;
    try {
      await api(`/team/${m.id}`, { method: 'DELETE' });
      toast.success('Staff member removed');
      loadTeam();
    } catch (err: any) { toast.error(err.message); }
  };

  const saveSignature = async () => {
    if (!padOpen || !padDraft) return;
    setSaving(true);
    try {
      const r = await api<{ user: User }>('/me', { method: 'PUT', body: { [padOpen]: padDraft } });
      setUser(r.user);
      setPadOpen(null);
      playSound('success');
      toast.success(padOpen === 'signature' ? 'Signature saved' : 'Initials saved');
    } catch (err: any) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/me', { method: 'PUT', body: pw });
      setPw({ current_password: '', new_password: '' });
      playSound('success');
      toast.success('Password updated');
    } catch (err: any) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const deleteAccount = async () => {
    if (!confirm('Permanently delete this account? This cannot be undone.')) return;
    await api('/me', { method: 'DELETE' });
    toast.success('Account deleted');
    logout();
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) playSound('toggle-on');
  };

  const startMfaSetup = async (method: 'totp' | 'email') => {
    setSaving(true);
    try {
      const r = await api<{ method: 'totp' | 'email'; secret?: string; otpauthUrl?: string; maskedEmail?: string }>('/me/mfa/setup', { method: 'POST', body: { method } });
      setMfaSetup(r);
      setMfaCode('');
      toast.success(method === 'totp' ? 'Add the key to your authenticator app' : `Code sent to ${r.maskedEmail}`);
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const confirmMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaSetup) return;
    setSaving(true);
    try {
      const r = await api<{ user: User }>('/me/mfa/enable', { method: 'POST', body: { method: mfaSetup.method, code: mfaCode.trim() } });
      setUser(r.user);
      setMfaSetup(null);
      setMfaCode('');
      toast.success('Staff MFA enabled');
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const disableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api<{ user: User }>('/me/mfa/disable', { method: 'POST', body: { password: mfaDisablePw } });
      setUser(r.user);
      setMfaDisablePw('');
      toast.success('Staff MFA disabled');
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const runBackupNow = async () => {
    setBackupBusy(true);
    try {
      const r = await api<{ filename: string; fileCount: number }>('/admin/backups', { method: 'POST' });
      toast.success(`Backup created (${r.fileCount} files archived)`);
      loadSecurity();
    } catch (e: any) { toast.error(e.message); }
    finally { setBackupBusy(false); }
  };

  const verifyBackupFile = async (file?: File) => {
    if (!file) return;
    setBackupBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('dry_run', '1');
      const r = await api<{ ok: boolean; fileCount: number; counts: Record<string, number> }>('/admin/restore', { method: 'POST', body: fd });
      toast.success(`Backup verified: ${r.counts?.envelopes || 0} bundles, ${r.fileCount} files intact`);
    } catch (e: any) { toast.error(e.message); }
    finally { setBackupBusy(false); }
  };

  const tabs: { id: Tab; label: string; icon: any }[] = [
    { id: 'account', label: 'Profile', icon: BulkUser },
    { id: 'practice', label: 'Practice', icon: BulkPractice },
    { id: 'branding', label: 'Branding', icon: BulkPalette },
    { id: 'email', label: 'Email', icon: BulkOutbox },
    { id: 'integrations', label: 'Integrations', icon: BulkEntities },
    { id: 'team', label: 'Team', icon: BulkContacts },
    { id: 'signature', label: 'Signatures', icon: BulkSignature },
    { id: 'security', label: 'Security', icon: BulkVerify },
  ];

  const mailboxes = mailStatus.mailboxes?.length ? mailStatus.mailboxes : ['admin@pinktax.com.au', 'intake@pinktax.com.au', 'hb@pinktax.com.au'];
  const graphLive = mailStatus.configured && mailStatus.provider === 'graph';

  return (
    <div className="space-y-5 max-w-[980px] animate-fade-in">
      <PxxlPageHeader
        icon={
          tab === 'practice' ? BulkPractice
            : tab === 'branding' ? BulkPalette
            : tab === 'email' ? BulkOutbox
            : tab === 'integrations' ? BulkEntities
            : tab === 'team' ? BulkContacts
            : tab === 'security' ? BulkVerify
            : tab === 'signature' ? BulkSignature
            : BulkUser
        }
        title={tabs.find((t) => t.id === tab)?.label || 'Profile'}
        border
      />

      {/* Exact pxxl.app single-row .ptl horizontal sub-tab bar */}
      <div className="inline-flex items-center gap-1 rounded-[14px] border border-line bg-surface px-1.5 py-1.5 overflow-x-auto max-w-full">
        {tabs.map((t, idx) => (
          <div key={t.id} className="flex items-center gap-1 shrink-0">
            {idx > 0 && <span className="h-4 w-px bg-white/15 light:bg-black/15 mx-0.5 shrink-0" />}
            <button
              onMouseEnter={() => playSound('hover')}
              onClick={() => setTab(t.id)}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
                tab === t.id
                  ? 'bg-[#ff63f990] text-white ring-1 ring-[#ff63f9]/60 light:bg-white light:text-fg light:ring-black/10 light:shadow-sm'
                  : 'text-[#6A6A6A] hover:text-fg'
              )}
            >
              <t.icon size={14} /> {t.label}
            </button>
          </div>
        ))}
      </div>

      {/* PROFILE TAB */}
      {tab === 'account' && (
        <form onSubmit={saveAll} className="space-y-4">
          <SettingCard title="Account">
            <div className="flex items-center gap-4">
              <Avatar name={user?.name || 'U'} solid color="#d62828" size={52} />
              <div>
                <div className="text-sm font-medium text-fg">{user?.name}</div>
                <div className="text-xs text-soft mt-0.5">{user?.email} · {user?.company || 'Pink Accounting'}</div>
              </div>
            </div>
          </SettingCard>

          <SettingCard
            title="Personal Details"
            footer={
              <button type="submit" disabled={saving} className="btn-primary btn-sm">
                {saving && <Loader2 size={13} className="animate-spin" />} Save
              </button>
            }
          >
            <div className="grid sm:grid-cols-2 gap-6">
              <div><label className="label">Full name</label><input className="input-line" value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} required /></div>
              <div><label className="label">Practice name</label><input className="input-line" value={profile.company} onChange={(e) => setProfile((p) => ({ ...p, company: e.target.value }))} /></div>
              <div className="sm:col-span-2"><label className="label">Job title</label><input className="input-line" value={profile.job_title} onChange={(e) => setProfile((p) => ({ ...p, job_title: e.target.value }))} placeholder="Accountant" /></div>
            </div>
          </SettingCard>

          <SettingCard title="Preferences">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs text-fg">Theme</div>
                <div className="seg">
                  <button type="button" onClick={() => setTheme('dark')} className={clsx('seg-item', theme === 'dark' && 'seg-active')}>Dark</button>
                  <button type="button" onClick={() => setTheme('light')} className={clsx('seg-item', theme === 'light' && 'seg-active')}>Light</button>
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-line">
                <div className="flex items-center gap-2 text-xs text-fg">
                  <Volume2 size={14} className="text-soft" />
                  <span>Interface sounds</span>
                </div>
                <button type="button" onClick={toggleSound} className={clsx('switch', soundOn && 'switch-on')}><span /></button>
              </div>
            </div>
          </SettingCard>
        </form>
      )}

      {/* PRACTICE DEFAULTS TAB */}
      {tab === 'practice' && (
        <form onSubmit={saveAll} className="space-y-4">
          <SettingCard
            title="Signing & Document Output"
            footer={<button type="submit" disabled={saving} className="btn-primary btn-sm">{saving && <Loader2 size={13} className="animate-spin" />} Save</button>}
          >
            <div className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-6">
                <div>
                  <label className="label">Default signing mode</label>
                  <Select
                    value={practice.default_signing_mode}
                    onChange={(v) => setPractice((p) => ({ ...p, default_signing_mode: v as any }))}
                    options={[
                      { value: 'placeholders', label: 'Signature Fields' },
                      { value: 'whole', label: 'Sign Entire Document' },
                    ]}
                    className="w-full mt-1"
                  />
                </div>
                <div>
                  <label className="label">Auto-initial every page</label>
                  <Select
                    value={practice.auto_initials}
                    onChange={(v) => setPractice((p) => ({ ...p, auto_initials: v }))}
                    options={[
                      { value: 'none', label: 'Off' },
                      { value: 'bottom_right', label: 'Bottom Right' },
                      { value: 'bottom_left', label: 'Bottom Left' },
                    ]}
                    className="w-full mt-1"
                  />
                </div>
                <div>
                  <label className="label">Signed PDF filename format</label>
                  <Select
                    value={practice.signed_filename_format}
                    onChange={(v) => setPractice((p) => ({ ...p, signed_filename_format: v }))}
                    options={[
                      { value: 'suffix_parens', label: 'DOCUMENT NAME (SIGNED).pdf' },
                      { value: 'prefix_parens', label: '(SIGNED) DOCUMENT NAME.pdf' },
                      { value: 'prefix_brackets', label: '[SIGNED] DOCUMENT NAME.pdf' },
                      { value: 'suffix_brackets', label: 'DOCUMENT NAME [SIGNED].pdf' },
                    ]}
                    className="w-full mt-1"
                  />
                </div>
                <div>
                  <label className="label">Firm approval stamp</label>
                  <input className="input-line" value={practice.firm_stamp} onChange={(e) => setPractice((p) => ({ ...p, firm_stamp: e.target.value }))} />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-6">
                <div>
                  <label className="label">Tax Agent Number</label>
                  <input className="input-line" value={practice.tax_agent_no} onChange={(e) => setPractice((p) => ({ ...p, tax_agent_no: e.target.value }))} placeholder="TAN" />
                </div>
                <div>
                  <label className="label">Finalisation CC email</label>
                  <input className="input-line" type="email" value={practice.central_finalisation_email} onChange={(e) => setPractice((p) => ({ ...p, central_finalisation_email: e.target.value }))} placeholder="admin@pinktax.com.au" />
                </div>
              </div>
              <div>
                <label className="label">Default email message</label>
                <textarea className="textarea" rows={3} value={practice.default_cover_message} onChange={(e) => setPractice((p) => ({ ...p, default_cover_message: e.target.value }))} />
              </div>
            </div>
          </SettingCard>

          <SettingCard
            title="Reminders & Completion"
            footer={<button type="submit" disabled={saving} className="btn-primary btn-sm">Save</button>}
          >
            <div className="space-y-5">
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="label">Default due days</label>
                  <input type="number" min={0} max={90} className="input-line" value={practice.default_due_days} onChange={(e) => setPractice((d) => ({ ...d, default_due_days: Number(e.target.value) }))} />
                </div>
                <div>
                  <label className="label">Due-date reminder</label>
                  <Select
                    value={practice.default_reminder_mode}
                    onChange={(v) => setPractice((d) => ({ ...d, default_reminder_mode: v }))}
                    options={[
                      { value: 'none', label: 'Off' },
                      { value: 'day_before', label: 'Day before due' },
                      { value: 'on_due', label: 'On due date' },
                    ]}
                    className="w-full mt-1"
                  />
                </div>
                <div>
                  <label className="label">Overdue reminders</label>
                  <Select
                    value={practice.default_overdue_mode}
                    onChange={(v) => setPractice((d) => ({ ...d, default_overdue_mode: v }))}
                    options={[
                      { value: 'none', label: 'Off' },
                      { value: 'weekly', label: 'Weekly' },
                    ]}
                    className="w-full mt-1"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-line">
                <div className="text-[13px] text-fg">Attach signed PDF to completion emails</div>
                <button type="button" onClick={() => setPractice((d) => ({ ...d, attach_signed_pdf: !d.attach_signed_pdf }))} className={clsx('switch', practice.attach_signed_pdf && 'switch-on')}><span /></button>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-line">
                <div className="text-[13px] text-fg">Require 2FA email verification by default</div>
                <button type="button" onClick={() => setPractice((d) => ({ ...d, enforce_2fa: !d.enforce_2fa }))} className={clsx('switch', practice.enforce_2fa && 'switch-on')}><span /></button>
              </div>
            </div>
          </SettingCard>
        </form>
      )}

      {/* BRANDING & EMAIL TEMPLATES TAB */}
      {tab === 'branding' && (
        <div className="space-y-4">
          <form onSubmit={saveAll}>
            <SettingCard
              title="Branding"
              footer={
                <button type="submit" disabled={saving} className="btn-primary btn-sm">
                  {saving && <Loader2 size={13} className="animate-spin" />} Save
                </button>
              }
            >
              <div className="grid lg:grid-cols-[1fr_290px] gap-6">
                <div className="space-y-4">
                  <div>
                    <label className="label">Logo</label>
                    <div className="mt-1.5 flex items-center gap-3">
                      {practice.brand_logo ? (
                        <div className="flex items-center gap-2.5 rounded-lg border border-line bg-black/30 px-3 py-2">
                          <img src={practice.brand_logo} alt="Logo" className="h-7 max-w-[140px] object-contain" />
                          <button type="button" onClick={() => setPractice((p) => ({ ...p, brand_logo: '' }))} className="text-soft hover:text-danger"><X size={13} /></button>
                        </div>
                      ) : (
                        <span className="text-xs text-soft">Default logo</span>
                      )}
                      <label className="btn-secondary btn-sm cursor-pointer">
                        <Upload size={13} /> Upload
                        <input type="file" accept="image/png,image/jpeg,image/svg+xml" className="hidden" onChange={(e) => onLogoFile(e.target.files?.[0])} />
                      </label>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="label">Header colour</label>
                      <div className="mt-1 flex items-center gap-2">
                        <input type="color" value={practice.brand_banner_color} onChange={(e) => setPractice((p) => ({ ...p, brand_banner_color: e.target.value }))} className="h-9 w-11 rounded border border-line bg-transparent cursor-pointer" />
                        <input className="input-line font-mono text-xs" value={practice.brand_banner_color} onChange={(e) => setPractice((p) => ({ ...p, brand_banner_color: e.target.value }))} />
                      </div>
                    </div>
                    <div>
                      <label className="label">Button colour</label>
                      <div className="mt-1 flex items-center gap-2">
                        <input type="color" value={practice.brand_button_color} onChange={(e) => setPractice((p) => ({ ...p, brand_button_color: e.target.value }))} className="h-9 w-11 rounded border border-line bg-transparent cursor-pointer" />
                        <input className="input-line font-mono text-xs" value={practice.brand_button_color} onChange={(e) => setPractice((p) => ({ ...p, brand_button_color: e.target.value }))} />
                      </div>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="label">Email greeting</label>
                      <Select
                        value={practice.email_greeting}
                        onChange={(v) => setPractice((p) => ({ ...p, email_greeting: v }))}
                        options={[
                          { value: 'Hi {First Name},', label: 'Hi {First Name},' },
                          { value: 'Dear {First Name},', label: 'Dear {First Name},' },
                          { value: 'Hello {Full Name},', label: 'Hello {Full Name},' },
                          { value: '', label: 'None' },
                        ]}
                        className="w-full mt-1"
                      />
                    </div>
                    <div>
                      <label className="label">Support email</label>
                      <input className="input-line" type="email" value={practice.help_email} onChange={(e) => setPractice((p) => ({ ...p, help_email: e.target.value }))} />
                    </div>
                  </div>

                  <div>
                    <label className="label">Footer note</label>
                    <input className="input-line" value={practice.help_text} onChange={(e) => setPractice((p) => ({ ...p, help_text: e.target.value }))} placeholder="Optional" />
                  </div>
                </div>

                {/* Clean Purple-Accented White Email Preview (matches live outbound HTML) */}
                <div className="rounded-xl border border-[#eadcf0] bg-white text-[#111827] overflow-hidden self-start shadow-sm">
                  <div className="h-1 w-full" style={{ background: practice.brand_button_color || '#a342a0' }} />
                  <div className="px-4 py-3 border-b border-[#f0eaf4] flex items-center justify-between">
                    {practice.brand_logo ? (
                      <img src={practice.brand_logo} alt="Logo" className="h-6 max-w-[140px] object-contain" />
                    ) : (
                      <img src="/pink-logo.png" alt="Pink Accounting" className="h-6 w-auto object-contain" />
                    )}
                    <span className="rounded-full bg-[#f5eaf8] px-2 py-0.5 text-[9.5px] font-semibold text-[#8b2f88]">Document Portal</span>
                  </div>
                  <div className="p-4 space-y-2.5 text-[11px]">
                    <div className="text-[13px] font-semibold text-[#111827]">Quarterly BAS</div>
                    <div className="text-[#374151] leading-relaxed whitespace-pre-line">
                      {practice.email_greeting ? `${practice.email_greeting.replace('{First Name}', 'Client').replace('{Full Name}', 'Client')}\n` : ''}
                      Please review and sign your documents.
                    </div>
                    <div className="pt-1">
                      <span className="inline-block rounded-md px-3.5 py-1.5 text-[11px] font-semibold text-white" style={{ background: practice.brand_button_color || '#a342a0' }}>
                        Review &amp; Sign
                      </span>
                    </div>
                    <div className="pt-2 text-[10.5px] text-[#6b7280]">
                      Kind regards, {profile.name || 'Emmanuel Oyebimpe'}
                    </div>
                  </div>
                </div>
              </div>
            </SettingCard>
          </form>

          <SettingCard
            title="Email Templates"
            footer={
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => { setPresetForm({ name: '', category: 'Tax Return', subject: '', body: '', tags: '' }); setPresetModal('new'); }}
              >
                <Plus size={13} /> New Template
              </button>
            }
          >
            <div className="divide-y divide-line -mx-1">
              {presets.map((p) => (
                <div key={p.id} className="px-2 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] font-medium text-fg">{p.name}</span>
                      <span className="chip">{p.category}</span>
                      {p.tags && <span className="text-[11px] text-soft font-mono">{p.tags}</span>}
                    </div>
                    <div className="text-xs text-soft mt-0.5 truncate">{p.subject}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      className="btn-icon"
                      title="Edit"
                      onClick={() => { setPresetForm({ name: p.name, category: p.category, subject: p.subject, body: p.body, tags: p.tags }); setPresetModal(p); }}
                    >
                      <Edit3 size={14} />
                    </button>
                    <button type="button" className="btn-icon hover:!text-danger" title="Delete" onClick={() => delPreset(p)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
              {presets.length === 0 && <div className="py-6 text-center text-xs text-soft">No email templates yet</div>}
            </div>
          </SettingCard>

          <SettingCard title="Tags">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {tags.map((t) => (
                  <span key={t.id} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-black/25 light:bg-black/[0.04] px-3 py-1 text-xs text-fg">
                    <Tag size={11} className="text-[#ff63f9]" />
                    <span>{t.name}</span>
                    <button type="button" onClick={() => delTag(t)} className="text-soft hover:text-danger ml-0.5"><X size={12} /></button>
                  </span>
                ))}
              </div>
              <form onSubmit={addTag} className="flex items-center gap-2 max-w-sm">
                <div className="relative flex-1">
                  <Hash size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-soft" />
                  <input className="input !pl-8 !h-9 text-xs" placeholder="Tag name" value={newTag} onChange={(e) => setNewTag(e.target.value)} />
                </div>
                <button type="submit" className="btn-secondary btn-sm">Add</button>
              </form>
            </div>
          </SettingCard>
        </div>
      )}

      {/* EMAIL DELIVERY TAB — Clean pxxl.app status dot (ZERO green callout box!) */}
      {tab === 'email' && (
        <form onSubmit={saveAll} className="space-y-4">
          <SettingCard
            title="Microsoft 365 Mail"
            badge={
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <span className={clsx('size-1.5 rounded-full', mailStatus.configured ? 'bg-emerald-500' : 'bg-amber-400')} />
                {graphLive ? mailStatus.sender : mailStatus.configured ? 'SMTP' : 'Not configured'}
              </span>
            }
            footer={
              <button type="submit" disabled={saving} className="btn-primary btn-sm">
                {saving && <Loader2 size={13} className="animate-spin" />} Save
              </button>
            }
          >
            <div className="grid sm:grid-cols-2 gap-6">
              <div>
                <label className="label">Mail provider</label>
                <Select
                  value={practice.mail_provider}
                  onChange={(v) => {
                    const next = v as 'graph' | 'smtp';
                    setPractice((p) => ({ ...p, mail_provider: next }));
                    if (next === 'smtp') setShowSmtp(true);
                  }}
                  options={[
                    { value: 'graph', label: 'Microsoft 365 (Graph)' },
                    { value: 'smtp', label: 'Gmail / Custom SMTP' },
                  ]}
                  className="w-full mt-1"
                />
              </div>

              <div>
                <label className="label">Sender mailbox</label>
                <Select
                  value={practice.graph_sender}
                  onChange={(v) => setPractice((p) => ({ ...p, graph_sender: v }))}
                  options={mailboxes.map((mb) => ({ value: mb, label: mb }))}
                  className="w-full mt-1"
                />
              </div>
            </div>
          </SettingCard>

          <SettingCard
            title="SMTP Fallback"
            footer={
              <button type="button" className="btn-secondary btn-sm" onClick={() => setShowSmtp((v) => !v)}>
                {showSmtp ? 'Hide' : 'Configure SMTP'}
              </button>
            }
          >
            {showSmtp ? (
              <div className="grid sm:grid-cols-2 gap-6">
                <div><label className="label">SMTP email</label><input className="input-line" type="email" value={practice.smtp_user} onChange={(e) => setPractice((p) => ({ ...p, smtp_user: e.target.value }))} /></div>
                <div><label className="label">App password</label><input className="input-line font-mono" type="password" value={practice.smtp_pass} onChange={(e) => setPractice((p) => ({ ...p, smtp_pass: e.target.value }))} /></div>
                <div><label className="label">Sender name</label><input className="input-line" value={practice.smtp_from_name} onChange={(e) => setPractice((p) => ({ ...p, smtp_from_name: e.target.value }))} /></div>
                <div>
                  <label className="label">Host &amp; port</label>
                  <div className="flex gap-2">
                    <input className="input-line font-mono text-xs flex-1" value={practice.smtp_host} onChange={(e) => setPractice((p) => ({ ...p, smtp_host: e.target.value }))} />
                    <input className="input-line font-mono text-xs w-20" type="number" value={practice.smtp_port} onChange={(e) => setPractice((p) => ({ ...p, smtp_port: Number(e.target.value) }))} />
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-soft">Inactive · Using {practice.graph_sender}</div>
            )}
          </SettingCard>
        </form>
      )}

      {/* XERO & XPM INTEGRATIONS TAB */}
      {tab === 'integrations' && (
        <div className="space-y-4">
          <SettingCard
            title="Xero & XPM Sync"
            badge={
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <span className={clsx('size-1.5 rounded-full', xero?.connected ? 'bg-emerald-500' : 'bg-amber-400')} />
                {xeroLoading ? 'Checking…' : xero?.connected ? `${xero.organisations.length} Xero orgs connected` : 'Disconnected'}
              </span>
            }
            footer={
              <button type="button" onClick={runXeroSync} disabled={xeroSyncing || !xero?.connected} className="btn-primary btn-sm">
                {xeroSyncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Sync Clients &amp; Contacts
              </button>
            }
          >
            <div className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-6">
                <div>
                  <label className="label">Practice organisation</label>
                  <Select
                    value={xeroTenant}
                    onChange={setXeroTenant}
                    options={(xero?.organisations || []).map((o) => ({ value: o.tenantId, label: o.tenantName }))}
                    placeholder="Select organisation"
                    className="w-full mt-1"
                  />
                </div>
                <div>
                  <label className="label">Last synced</label>
                  <div className="border-b border-line py-2 text-[13px] text-fg">
                    {xero?.lastSyncedAt ? fmtDateTime(xero.lastSyncedAt) : 'Never'}
                  </div>
                </div>
              </div>

              <div className={clsx('grid gap-3 pt-2', xero?.xpmConnected ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
                <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-3">
                  <div className="text-[11px] text-soft">Xero Practice Contacts</div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-fg">
                    <span className={clsx('size-1.5 rounded-full', xero?.connected ? 'bg-emerald-500' : 'bg-white/30')} />
                    {xero?.connected ? 'Connected' : 'Not connected'}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-3">
                  <div className="text-[11px] text-soft">Xero Files</div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-fg">
                    <span className={clsx('size-1.5 rounded-full', xero?.hasFilesScope ? 'bg-emerald-500' : 'bg-white/30')} />
                    {xero?.hasFilesScope ? 'Connected' : 'Unavailable'}
                  </div>
                </div>
                {xero?.xpmConnected && (
                  <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-3">
                    <div className="text-[11px] text-soft">Xero Practice Manager</div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-fg">
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      {xero.xpmTenantName || 'Connected'}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-line">
                <div className="text-[13px] text-fg">Use preferred first names when syncing</div>
                <button type="button" onClick={() => setXeroPrefNames((v) => !v)} className={clsx('switch', xeroPrefNames && 'switch-on')}><span /></button>
              </div>
            </div>
          </SettingCard>

          <SettingCard
            title="SharePoint Auto-Filing"
            badge={
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <span className={clsx('size-1.5 rounded-full', spStatus?.connected ? 'bg-emerald-500' : 'bg-amber-400')} />
                {spStatus?.connected ? `Connected · ${spStatus.driveName || 'Clients'}` : 'Not connected'}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              {spStatus?.connected ? (
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-3">
                    <div className="text-[11px] text-soft">Target Document Library</div>
                    <div className="mt-1 font-medium text-fg">{spStatus.driveName || 'Clients'}</div>
                  </div>
                  <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-3">
                    <div className="text-[11px] text-soft">Filing Convention</div>
                    <div className="mt-1 font-mono text-[11px] text-fg">Financial Years / FY / Category / Signed</div>
                  </div>
                </div>
              ) : (
                <div className="text-soft">{spStatus?.reason || 'Connect Microsoft Graph credentials with Files.ReadWrite.All to auto-file signed PDFs.'}</div>
              )}
            </div>
          </SettingCard>
        </div>
      )}

      {/* TEAM TAB */}
      {tab === 'team' && (
        <div className="space-y-4">
          {createdCreds && (
            <div className="rounded-md border border-line bg-[var(--frame-inner)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-fg">
                {createdCreds.name} ({createdCreds.email}) · Temporary password: <code className="rounded bg-black/40 px-2 py-0.5 font-mono">{createdCreds.tempPassword}</code>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => { navigator.clipboard.writeText(`Email: ${createdCreds.email}\nPassword: ${createdCreds.tempPassword}`); toast.success('Copied'); }}
                >
                  <Copy size={13} /> Copy
                </button>
                <button type="button" className="btn-icon" onClick={() => setCreatedCreds(null)}><X size={14} /></button>
              </div>
            </div>
          )}

          <SettingCard
            title={`Team (${team.length})`}
            footer={
              <button type="button" className="btn-primary btn-sm" onClick={() => setStaffModal(true)}>
                <Plus size={14} /> Add Staff
              </button>
            }
          >
            <div className="divide-y divide-line -mx-1">
              {team.map((m) => (
                <div key={m.id} className="px-2 py-3 flex flex-wrap items-center gap-3">
                  <Avatar name={m.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] font-medium text-fg">{m.name}</span>
                      {m.id === user?.id && <span className="chip">You</span>}
                      {m.is_champion && <span className="chip">Admin</span>}
                    </div>
                    <div className="text-xs text-soft truncate">{m.email}{m.job_title ? ` · ${m.job_title}` : ''}</div>
                  </div>
                  <Select
                    value={m.firm_role || 'accountant'}
                    onChange={(v) => updateStaffRole(m, v)}
                    size="sm"
                    options={[
                      { value: 'partner', label: 'Partner' },
                      { value: 'accountant', label: 'Accountant' },
                      { value: 'admin', label: 'Practice Admin' },
                      { value: 'reviewer', label: 'Reviewer' },
                    ]}
                    className="w-[140px]"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-soft cursor-pointer select-none">
                    <input type="checkbox" checked={m.is_champion} onChange={() => toggleStaffChampion(m)} className="accent-[#ff63f9]" />
                    <span>Admin</span>
                  </label>
                  {m.id !== user?.id ? (
                    <button type="button" className="btn-icon hover:!text-danger" onClick={() => delStaff(m)} title="Remove">
                      <Trash2 size={14} />
                    </button>
                  ) : (
                    <span className="inline-block w-8 shrink-0" aria-hidden />
                  )}
                </div>
              ))}
            </div>
          </SettingCard>
        </div>
      )}

      {/* SIGNATURES TAB */}
      {tab === 'signature' && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            {(['signature', 'initials'] as const).map((kind) => {
              const val = kind === 'signature' ? user?.signature : user?.initials;
              return (
                <SettingCard
                  key={kind}
                  title={kind === 'signature' ? 'Saved Signature' : 'Saved Initials'}
                  footer={
                    <button className="btn-secondary btn-sm" onClick={() => { setPadDraft(null); setPadOpen(kind); }}>
                      <PenLine size={13} /> {val ? 'Update' : 'Create'}
                    </button>
                  }
                >
                  <div className="paper h-[120px] rounded-md grid place-items-center p-4">
                    {val ? <img src={val} className="max-h-[90px] max-w-full object-contain" /> : <span className="text-xs text-black/40">Not set</span>}
                  </div>
                </SettingCard>
              );
            })}
          </div>

          <SettingCard title="Firm Stamp">
            <div className="paper rounded-md p-6 grid place-items-center">
              <div className="border-2 border-[#732373] bg-[#faf2fa] px-5 py-2.5 text-center">
                <div className="text-xs font-bold tracking-[0.14em] text-[#732373] uppercase">{practice.firm_stamp}</div>
                {practice.tax_agent_no && <div className="text-[10px] font-mono text-[#732373]/80 mt-0.5">{practice.tax_agent_no}</div>}
              </div>
            </div>
          </SettingCard>
        </div>
      )}

      {/* SECURITY TAB */}
      {tab === 'security' && (
        <div className="space-y-4">
          <SettingCard
            title="Staff Multi-Factor Authentication (MFA)"
            badge={
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <span className={clsx('size-1.5 rounded-full', user?.mfa_enabled ? 'bg-emerald-500' : 'bg-amber-400')} />
                {user?.mfa_enabled ? `Enabled (${user.mfa_method === 'totp' ? 'Authenticator App' : 'Email OTP'})` : 'Off'}
              </span>
            }
          >
            {user?.mfa_enabled ? (
              <form onSubmit={disableMfa} className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className="label">Current password to disable MFA</label>
                  <input type="password" className="input-line" required value={mfaDisablePw} onChange={(e) => setMfaDisablePw(e.target.value)} />
                </div>
                <button type="submit" disabled={saving} className="btn-danger btn-sm">Disable MFA</button>
              </form>
            ) : mfaSetup ? (
              <form onSubmit={confirmMfa} className="space-y-4">
                {mfaSetup.method === 'totp' && mfaSetup.secret && (
                  <div className="rounded-lg border border-line bg-black/25 light:bg-black/[0.03] p-3.5 space-y-2 text-xs">
                    <div className="text-soft">Authenticator Setup Key (TOTP)</div>
                    <div className="font-mono text-sm tracking-widest text-fg select-all">{mfaSetup.secret}</div>
                  </div>
                )}
                {mfaSetup.method === 'email' && (
                  <div className="text-xs text-muted">Enter the 6-digit code sent to {mfaSetup.maskedEmail}.</div>
                )}
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-48">
                    <label className="label">6-digit code</label>
                    <input
                      className="input-line font-mono tracking-widest"
                      maxLength={6}
                      placeholder="000000"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                  </div>
                  <button type="submit" disabled={saving || mfaCode.length < 6} className="btn-primary btn-sm">Verify &amp; Enable</button>
                  <button type="button" onClick={() => setMfaSetup(null)} className="btn-secondary btn-sm">Cancel</button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5">
                <button type="button" disabled={saving} onClick={() => startMfaSetup('totp')} className="btn-primary btn-sm">
                  Enable Authenticator App (TOTP)
                </button>
                <button type="button" disabled={saving} onClick={() => startMfaSetup('email')} className="btn-secondary btn-sm">
                  Enable Email 6-Digit Code
                </button>
              </div>
            )}
          </SettingCard>

          {certInfo && (
            <SettingCard
              title="PDF Digital Signing Certificate"
              footer={
                <a href="/api/signing-certificate.cer" className="btn-secondary btn-sm">
                  Download Public Certificate (.cer)
                </a>
              }
            >
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-2.5">
                  <div className="text-[11px] text-soft">Subject</div>
                  <div className="mt-0.5 font-medium text-fg truncate">{certInfo.subjectCN}</div>
                </div>
                <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-2.5">
                  <div className="text-[11px] text-soft">Algorithm</div>
                  <div className="mt-0.5 font-mono text-[11px] text-fg">{certInfo.algorithm}</div>
                </div>
                <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-2.5">
                  <div className="text-[11px] text-soft">Serial Number</div>
                  <div className="mt-0.5 font-mono text-[11px] text-fg truncate">{certInfo.serialNumber}</div>
                </div>
                <div className="rounded-lg border border-line bg-black/20 light:bg-black/[0.02] px-3.5 py-2.5">
                  <div className="text-[11px] text-soft">Certificate Type</div>
                  <div className="mt-0.5 font-medium text-fg">
                    {certInfo.selfSigned ? 'Firm X.509 (AATL .p12 upgrade ready)' : 'External CA Certificate'}
                  </div>
                </div>
              </div>
            </SettingCard>
          )}

          <SettingCard
            title="Backups & Disaster Recovery"
            footer={
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn-secondary btn-sm cursor-pointer">
                  Verify Backup File
                  <input type="file" accept=".gz" className="hidden" onChange={(e) => verifyBackupFile(e.target.files?.[0])} />
                </label>
                <button type="button" onClick={runBackupNow} disabled={backupBusy} className="btn-primary btn-sm">
                  {backupBusy && <Loader2 size={13} className="animate-spin" />} Create Snapshot
                </button>
              </div>
            }
          >
            <div className="divide-y divide-line -mx-1">
              {backups.slice(0, 6).map((b) => (
                <div key={b.filename} className="px-2 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono text-fg truncate">{b.filename}</div>
                    <div className="text-[11px] text-soft">{fmtDateTime(b.created_at)} · {Math.max(1, Math.round(b.size_bytes / 1024))} KB</div>
                  </div>
                  <a href={`/api/admin/backups/${encodeURIComponent(b.filename)}`} className="btn-secondary btn-sm">Download</a>
                </div>
              ))}
              {backups.length === 0 && <div className="py-3 text-xs text-soft">No snapshots yet. Daily snapshots run automatically.</div>}
            </div>
          </SettingCard>

          <form onSubmit={changePassword}>
            <SettingCard
              title="Password"
              footer={<button type="submit" disabled={saving} className="btn-primary btn-sm">Update Password</button>}
            >
              <div className="grid sm:grid-cols-2 gap-6">
                <div><label className="label">Current password</label><input type="password" className="input-line" required value={pw.current_password} onChange={(e) => setPw((p) => ({ ...p, current_password: e.target.value }))} /></div>
                <div><label className="label">New password</label><input type="password" className="input-line" minLength={8} required value={pw.new_password} onChange={(e) => setPw((p) => ({ ...p, new_password: e.target.value }))} /></div>
              </div>
            </SettingCard>
          </form>

          <SettingCard
            title="Delete Account"
            footer={<button className="btn-danger btn-sm" onClick={deleteAccount}>Delete Account</button>}
          >
            <p className="text-xs text-soft">Removes this login and associated records permanently.</p>
          </SettingCard>
        </div>
      )}

      {/* Email Template Modal */}
      <Modal
        open={!!presetModal}
        onClose={() => setPresetModal(null)}
        title={presetModal === 'new' ? 'New Email Template' : 'Edit Email Template'}
        width={540}
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setPresetModal(null)}>Cancel</button>
            <button form="preset-form" type="submit" className="btn-primary btn-sm"><Check size={13} /> Save</button>
          </>
        }
      >
        <form id="preset-form" onSubmit={savePreset} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div><label className="label">Template name</label><input className="input-line" required value={presetForm.name} onChange={(e) => setPresetForm((f) => ({ ...f, name: e.target.value }))} /></div>
            <div>
              <label className="label">Category</label>
              <Select
                value={presetForm.category}
                onChange={(v) => setPresetForm((f) => ({ ...f, category: v }))}
                options={ACCOUNTING_CATEGORIES.map((c) => ({ value: c, label: c }))}
                className="w-full mt-1"
              />
            </div>
          </div>
          <div><label className="label">Email subject</label><input className="input-line" value={presetForm.subject} onChange={(e) => setPresetForm((f) => ({ ...f, subject: e.target.value }))} /></div>
          <div><label className="label">Email message</label><textarea className="textarea" rows={3} value={presetForm.body} onChange={(e) => setPresetForm((f) => ({ ...f, body: e.target.value }))} /></div>
          <div><label className="label">Tags</label><input className="input-line" value={presetForm.tags} onChange={(e) => setPresetForm((f) => ({ ...f, tags: e.target.value }))} placeholder="#FY26, #TaxReturn" /></div>
        </form>
      </Modal>

      {/* Add Staff Modal */}
      <Modal
        open={staffModal}
        onClose={() => setStaffModal(false)}
        title="Add Staff Member"
        width={480}
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setStaffModal(false)}>Cancel</button>
            <button form="staff-form" type="submit" disabled={saving} className="btn-primary btn-sm">
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add
            </button>
          </>
        }
      >
        <form id="staff-form" onSubmit={addStaff} className="space-y-4">
          <div><label className="label">Full name</label><input className="input-line" required value={staffForm.name} onChange={(e) => setStaffForm((f) => ({ ...f, name: e.target.value }))} /></div>
          <div><label className="label">Work email</label><input type="email" className="input-line" required value={staffForm.email} onChange={(e) => setStaffForm((f) => ({ ...f, email: e.target.value }))} /></div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div><label className="label">Job title</label><input className="input-line" value={staffForm.job_title} onChange={(e) => setStaffForm((f) => ({ ...f, job_title: e.target.value }))} /></div>
            <div>
              <label className="label">Role</label>
              <Select
                value={staffForm.firm_role}
                onChange={(v) => setStaffForm((f) => ({ ...f, firm_role: v }))}
                options={[
                  { value: 'accountant', label: 'Accountant' },
                  { value: 'partner', label: 'Partner' },
                  { value: 'admin', label: 'Practice Admin' },
                  { value: 'reviewer', label: 'Reviewer' },
                ]}
                className="w-full mt-1"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-fg cursor-pointer pt-1">
            <input type="checkbox" checked={staffForm.is_champion} onChange={(e) => setStaffForm((f) => ({ ...f, is_champion: e.target.checked }))} className="accent-[#ff63f9]" />
            <span>Practice Administrator</span>
          </label>
        </form>
      </Modal>

      {/* Signature Pad Modal */}
      <Modal
        open={!!padOpen}
        onClose={() => setPadOpen(null)}
        title={padOpen === 'initials' ? 'Saved Initials' : 'Saved Signature'}
        width={540}
        footer={
          <>
            <button className="btn-secondary btn-sm" onClick={() => setPadOpen(null)}>Cancel</button>
            <button className="btn-primary btn-sm" disabled={!padDraft || saving} onClick={saveSignature}>Save</button>
          </>
        }
      >
        {padOpen && <SignaturePad kind={padOpen} defaultName={user?.name || ''} onChange={setPadDraft} />}
      </Modal>
    </div>
  );
}
