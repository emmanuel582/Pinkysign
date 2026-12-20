export type Role = 'signer' | 'approver' | 'viewer' | 'cc';
export type AuthMethod = 'none' | 'access_code' | 'otp_email';
export type DocAction = 'sign' | 'view' | 'approve';
export type FieldType =
  | 'signature' | 'initials' | 'date' | 'name' | 'email' | 'company' | 'title'
  | 'text' | 'checkbox' | 'dropdown' | 'stamp' | 'attachment' | 'radio';
export type EnvStatus = 'draft' | 'sent' | 'in_progress' | 'completed' | 'declined' | 'voided' | 'expired';

export const ACCOUNTING_CATEGORIES = [
  'Tax Return',
  'BAS / IAS',
  'Engagement Letter',
  'Financial Statements',
  'ATO / IRS Declaration',
  'ASIC / Corporate',
  'SMSF / Trust Deed',
  'Advisory & Fees',
  'General',
] as const;

export const ENTITY_TYPES = ['Company', 'Trust', 'Individual', 'SMSF', 'Partnership'] as const;

export interface MailStatus {
  configured: boolean;
  provider: 'graph' | 'smtp' | 'outbox';
  sender: string;
  mailboxes: string[];
}

export interface BundleDetailTemplate {
  id: string; name: string; subject: string; body: string; tags: string; category: string; created_at: string;
}

export interface BundleTag {
  id: string; name: string; created_at: string;
}

export interface TeamMember {
  id: string; name: string; email: string; company: string; job_title: string;
  firm_role: string; is_champion: boolean; mfa_enabled?: boolean; mfa_method?: string; created_at: string;
}

export interface User {
  id: string; name: string; email: string; company: string; job_title: string;
  firm_role?: string; is_champion?: boolean; mfa_enabled?: boolean; mfa_method?: string;
  signature: string | null; initials: string | null; created_at: string;
  settings: {
    notify_owner?: boolean; default_reminder_days?: number; default_expiry_days?: number;
    default_due_days?: number; default_signing_mode?: 'placeholders' | 'whole';
    default_reminder_mode?: string; default_overdue_mode?: string; auto_initials?: string;
    signed_filename_format?: string; attach_signed_pdf?: boolean; central_finalisation_email?: string;
    enforce_2fa?: boolean; firm_stamp?: string; tax_agent_no?: string; default_cover_message?: string;
    mail_provider?: 'graph' | 'smtp'; graph_sender?: string;
    sharepoint_drive_id?: string; sharepoint_auto_file?: boolean;
    smtp_host?: string; smtp_port?: number; smtp_user?: string; smtp_pass?: string; smtp_from_name?: string;
    brand_logo?: string; brand_banner_color?: string; brand_button_color?: string;
    email_greeting?: string; help_email?: string; help_text?: string;
    theme?: 'dark' | 'light';
  };
}
export interface ClientEntity {
  id: string; name: string; entity_type: string; abn_acn: string; tax_ref: string; notes: string;
  sharepoint_folder?: string;
  created_at: string; envelopes_count?: number;
  contacts?: { id: string; name: string; email: string; role_title: string; phone: string }[];
}
export interface BundleDocument {
  id: string; title: string; original_name: string; page_count: number; start_page: number;
  action_type: DocAction; order_index: number; doc_hash?: string | null; rejected_reason?: string | null;
}
export interface AttachmentRow {
  id: string; recipient_id?: string | null; field_id?: string | null; label: string;
  original_name: string; mime_type?: string; size_bytes: number; created_at: string;
}
export interface Recipient {
  id: string; name: string; email: string; phone?: string; role: Role; role_name?: string;
  order_index: number; color: string; auth_method?: AuthMethod;
  doc_permissions?: Record<string, 'sign' | 'view' | 'no_access'>;
  status: 'pending' | 'sent' | 'viewed' | 'signed' | 'declined';
  token?: string; access_code?: string | null; has_access_code?: boolean;
  sent_at?: string | null; viewed_at?: string | null; signed_at?: string | null;
  declined_reason?: string | null; ip?: string | null;
}
export interface Field {
  id: string; recipient_id: string | null; type: FieldType; page: number;
  x: number; y: number; w: number; h: number;
  required: boolean; label: string; options: string; value?: string | null; mine?: boolean;
}
export interface EventRow {
  id: number; envelope_id: string; type: string; actor: string | null; detail: string | null;
  ip: string | null; created_at: string; title?: string;
}
export interface Envelope {
  id: string; owner_id: string; entity_id?: string | null; entity_name?: string | null;
  entity?: { id: string; name: string; entity_type: string; abn_acn: string } | null;
  title: string; message: string; category?: string; status: EnvStatus; original_name: string;
  page_count: number; doc_count?: number; signing_order: 'parallel' | 'sequential';
  signing_mode?: 'placeholders' | 'whole'; rejection_mode?: 'entire_bundle' | 'by_document'; due_at?: string | null;
  reminder_mode?: 'none' | 'day_before' | 'on_due'; overdue_mode?: 'none' | 'weekly';
  tags?: string; archived_at?: string | null; sig_modes?: string; auto_initials?: string;
  is_template: boolean; template_description: string; powerform_slug?: string | null;
  allow_reassign?: boolean; expires_at: string | null; reminder_days: number;
  created_at: string; updated_at: string; sent_at: string | null; completed_at: string | null;
  void_reason: string | null; doc_hash: string | null; completed_hash: string | null;
  sharepoint_folder?: string; sharepoint_status?: string; sharepoint_url?: string;
  sharepoint_path?: string; sharepoint_filed_at?: string | null; sharepoint_error?: string;
  financial_year?: string;
  documents?: BundleDocument[]; recipients: Recipient[]; fields: Field[]; events: EventRow[];
  attachments?: AttachmentRow[]; owner?: { name: string; email: string; company: string }; field_count?: number;
}

export class ApiError extends Error {
  status: number; data: any;
  constructor(status: number, msg: string, data: any) { super(msg); this.status = status; this.data = data; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; headers?: Record<string, string> } = {}): Promise<T> {
  const isForm = opts.body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      credentials: 'include',
      headers: { ...(opts.body && !isForm ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) },
      body: opts.body ? (isForm ? opts.body : JSON.stringify(opts.body)) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Unable to reach Pink Accounting server — check your connection and try again.', null);
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) throw new ApiError(res.status, (data && typeof data === 'object' && data.error) || res.statusText || 'Request failed', data);
  return data as T;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 8);

export const COLORS = ['#ff63f9', '#7cc4ff', '#22c55e', '#f59e0b', '#a78bfa', '#f97316', '#2dd4bf', '#f43f5e'];

export const FIELD_META: Record<FieldType, { label: string; w: number; h: number }> = {
  signature: { label: 'Signature', w: 0.24, h: 0.055 },
  initials: { label: 'Initials', w: 0.09, h: 0.045 },
  date: { label: 'Date signed', w: 0.16, h: 0.03 },
  name: { label: 'Full name', w: 0.22, h: 0.03 },
  email: { label: 'Email', w: 0.26, h: 0.03 },
  company: { label: 'Entity / Company', w: 0.22, h: 0.03 },
  title: { label: 'Title / Capacity', w: 0.2, h: 0.03 },
  text: { label: 'Text', w: 0.22, h: 0.03 },
  checkbox: { label: 'Checkbox', w: 0.026, h: 0.02 },
  dropdown: { label: 'Dropdown', w: 0.2, h: 0.03 },
  radio: { label: 'Yes / No Radio', w: 0.18, h: 0.03 },
  stamp: { label: 'Firm Stamp', w: 0.22, h: 0.045 },
  attachment: { label: 'ID / Attachment', w: 0.22, h: 0.038 },
};

export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
export const fmtDateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
export function timeAgo(iso?: string | null) {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(iso);
}
export const initialsOf = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
