import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

const base = (size = 18) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true as const });

/** Exact pxxl.app bulk duotone icon aesthetic: weighted solid-body opacity .38 + crisp solid primary detail */
export function BulkOverview({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor" fillOpacity="0.35" />
      <path d="M12 13.5L16 9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="13.5" r="2" fill="currentColor" />
      <path d="M7.5 14a4.5 4.5 0 0 1 9 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function BulkSend({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M3.5 11.2 19.6 4.4c1-.4 2 .6 1.6 1.6L14.4 22c-.4 1-1.9.9-2.2-.1l-1.9-5.8-5.8-1.9c-1-.3-1.1-1.8 0-2Z" fill="currentColor" fillOpacity="0.35" />
      <path d="M10.3 15.7 19.8 5.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="19.2" cy="5.8" r="1.6" fill="currentColor" />
    </svg>
  );
}

export function BulkDocuments({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M6 3h7.5L19 8.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="currentColor" fillOpacity="0.35" />
      <path d="M13.5 3V8.5H19L13.5 3Z" fill="currentColor" />
      <rect x="7.5" y="12" width="8" height="1.8" rx="0.9" fill="currentColor" />
      <rect x="7.5" y="15.5" width="5.5" height="1.8" rx="0.9" fill="currentColor" />
    </svg>
  );
}

export function BulkInbox({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="4" width="18" height="16" rx="4" fill="currentColor" fillOpacity="0.35" />
      <path d="M3 13h5.2a1.5 1.5 0 0 1 1.3.8l.5.9a2.2 2.2 0 0 0 4 0l.5-.9a1.5 1.5 0 0 1 1.3-.8H21v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-3Z" fill="currentColor" />
    </svg>
  );
}

export function BulkEntities({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M4 20V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v14H4Z" fill="currentColor" fillOpacity="0.35" />
      <path d="M15 10h3a2 2 0 0 1 2 2v8h-5V10Z" fill="currentColor" fillOpacity="0.55" />
      <rect x="7" y="7.5" width="2.2" height="2.2" rx="0.6" fill="currentColor" />
      <rect x="10.8" y="7.5" width="2.2" height="2.2" rx="0.6" fill="currentColor" />
      <rect x="7" y="11.5" width="2.2" height="2.2" rx="0.6" fill="currentColor" />
      <rect x="10.8" y="11.5" width="2.2" height="2.2" rx="0.6" fill="currentColor" />
      <rect x="8.2" y="16" width="2.6" height="4" rx="0.6" fill="currentColor" />
    </svg>
  );
}

export function BulkTemplates({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="3" width="18" height="18" rx="4" fill="currentColor" fillOpacity="0.35" />
      <rect x="6" y="6" width="12" height="4.2" rx="1.4" fill="currentColor" />
      <rect x="6" y="12.2" width="5.2" height="5.8" rx="1.4" fill="currentColor" fillOpacity="0.85" />
      <rect x="12.8" y="12.2" width="5.2" height="5.8" rx="1.4" fill="currentColor" fillOpacity="0.55" />
    </svg>
  );
}

export function BulkCsv({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="4" width="18" height="16" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <rect x="3" y="4" width="18" height="5" rx="2.5" fill="currentColor" />
      <rect x="6.5" y="12" width="4.5" height="2" rx="0.8" fill="currentColor" />
      <rect x="13" y="12" width="4.5" height="2" rx="0.8" fill="currentColor" />
      <rect x="6.5" y="15.5" width="4.5" height="2" rx="0.8" fill="currentColor" />
      <rect x="13" y="15.5" width="4.5" height="2" rx="0.8" fill="currentColor" />
    </svg>
  );
}

export function BulkContacts({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="9.5" cy="8" r="3.6" fill="currentColor" />
      <path d="M3.5 18.2c0-2.9 2.7-4.7 6-4.7s6 1.8 6 4.7c0 1-.8 1.8-1.8 1.8H5.3c-1 0-1.8-.8-1.8-1.8Z" fill="currentColor" fillOpacity="0.38" />
      <circle cx="16.5" cy="9.2" r="2.6" fill="currentColor" fillOpacity="0.65" />
      <path d="M15.8 14c2.4.2 4.7 1.5 4.7 4 0 .9-.7 1.6-1.6 1.6h-2.1" fill="currentColor" fillOpacity="0.28" />
    </svg>
  );
}

export function BulkUsage({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="3" width="18" height="18" rx="4" fill="currentColor" fillOpacity="0.32" />
      <rect x="6.8" y="12.5" width="2.5" height="5.5" rx="1.2" fill="currentColor" />
      <rect x="10.8" y="8.5" width="2.5" height="9.5" rx="1.2" fill="currentColor" />
      <rect x="14.8" y="10.5" width="2.5" height="7.5" rx="1.2" fill="currentColor" />
    </svg>
  );
}

export function BulkOutbox({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="5" width="18" height="14" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <path d="M4.5 7.5 12 13l7.5-5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BulkVerify({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 2.8 19.5 6v5.5c0 4.8-3.1 8.4-7.5 9.8-4.4-1.4-7.5-5-7.5-9.8V6L12 2.8Z" fill="currentColor" fillOpacity="0.35" />
      <path d="M9 12.2 11.1 14.3 15.3 9.8" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BulkSettings({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M10.3 3.2c.5-1.1 2.9-1.1 3.4 0l.7 1.5c.3.7 1.1 1 1.8.8l1.6-.4c1.2-.3 2.4.9 2.1 2.1l-.4 1.6c-.2.7.1 1.5.8 1.8l1.5.7c1.1.5 1.1 2.9 0 3.4l-1.5.7c-.7.3-1 1.1-.8 1.8l.4 1.6c.3 1.2-.9 2.4-2.1 2.1l-1.6-.4c-.7-.2-1.5.1-1.8.8l-.7 1.5c-.5 1.1-2.9 1.1-3.4 0l-.7-1.5c-.3-.7-1.1-1-1.8-.8l-1.6.4c-1.2.3-2.4-.9-2.1-2.1l.4-1.6c.2-.7-.1-1.5-.8-1.8l-1.5-.7c-1.1-.5-1.1-2.9 0-3.4l1.5-.7c.7-.3 1-1.1.8-1.8l-.4-1.6c-.3-1.2.9-2.4 2.1-2.1l1.6.4c.7.2 1.5-.1 1.8-.8l.7-1.5Z" fill="currentColor" fillOpacity="0.35" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
    </svg>
  );
}

export function BulkSignature({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="4" width="18" height="16" rx="4" fill="currentColor" fillOpacity="0.32" />
      <path d="M7 15.5c1.5-4 3-6.5 4.2-6.5 1.1 0 .5 4.8 1.6 4.8 1 0 2.2-2.6 3.7-2.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="6.5" y="17.2" width="11" height="1.5" rx="0.75" fill="currentColor" fillOpacity="0.7" />
    </svg>
  );
}

export function BulkPractice({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="5" width="18" height="14" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <path d="M8.5 5V4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1" stroke="currentColor" strokeWidth="1.9" />
      <rect x="3" y="10.5" width="18" height="2.2" fill="currentColor" fillOpacity="0.6" />
      <rect x="10.4" y="9.8" width="3.2" height="3.6" rx="0.9" fill="currentColor" />
    </svg>
  );
}

/** Exact pxxl.app /icons/bulk/power.svg Sign-Out icon (two-tone filled circle + power glyph) */
export function BulkPower({ size = 16, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="12" cy="12" r="9.5" fill="currentColor" fillOpacity="0.32" />
      <path d="M12 6.8v4.8" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M8.5 8.8a5 5 0 1 0 7 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function BulkGlobe({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.35" />
      <ellipse cx="12" cy="12" rx="4.2" ry="9" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3.5 12h17M5 8h14M5 16h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function BulkStamp({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3.5" y="14" width="17" height="5" rx="2" fill="currentColor" fillOpacity="0.38" />
      <path d="M10 14V9.5c0-1-.7-1.6-1-2.5a3.2 3.2 0 1 1 6 0c-.3.9-1 1.5-1 2.5V14" fill="currentColor" />
      <rect x="5" y="20" width="14" height="1.8" rx="0.9" fill="currentColor" />
    </svg>
  );
}


/** Bell / Notifications icon — exact replica of pxxl.app /icons/bulk/bell.svg */
export function BulkBell({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5v3.28c0 .9-.32 1.77-.9 2.46l-.94 1.12A1.5 1.5 0 0 0 4.81 18.3h14.38a1.5 1.5 0 0 0 1.15-2.44l-.94-1.12a3.8 3.8 0 0 1-.9-2.46V9A6.5 6.5 0 0 0 12 2.5Z"
        fill="currentColor"
        opacity="0.45"
      />
      <path d="M9.17 19.5a3 3 0 0 0 5.66 0H9.17Z" fill="currentColor" />
    </svg>
  );
}

export function BulkUpload({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="12.5" width="18" height="8" rx="3" fill="currentColor" fillOpacity="0.35" />
      <path d="M12 15V5.5M12 5.5 8.5 9M12 5.5 15.5 9" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BulkCalendar({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="5" width="18" height="16" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <path d="M3 8.5A3.5 3.5 0 0 1 6.5 5h11A3.5 3.5 0 0 1 21 8.5V10H3V8.5Z" fill="currentColor" />
      <rect x="7" y="2.8" width="2" height="3.8" rx="1" fill="currentColor" />
      <rect x="15" y="2.8" width="2" height="3.8" rx="1" fill="currentColor" />
      <circle cx="8.5" cy="14" r="1.2" fill="currentColor" />
      <circle cx="12" cy="14" r="1.2" fill="currentColor" />
      <circle cx="15.5" cy="14" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function BulkUser({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="12" cy="8" r="4" fill="currentColor" />
      <path d="M4.5 19.2c0-3.2 3.3-5.2 7.5-5.2s7.5 2 7.5 5.2c0 1-.8 1.8-1.8 1.8H6.3c-1 0-1.8-.8-1.8-1.8Z" fill="currentColor" fillOpacity="0.35" />
    </svg>
  );
}

export function BulkInitials({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="4" width="18" height="16" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <path d="M7.5 9h9M12 9v7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

export function BulkText({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="5" width="18" height="14" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <rect x="6.5" y="9.5" width="11" height="2" rx="1" fill="currentColor" />
      <rect x="6.5" y="13" width="7" height="2" rx="1" fill="currentColor" fillOpacity="0.8" />
    </svg>
  );
}

export function BulkCheck({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="currentColor" fillOpacity="0.35" />
      <path d="M8.5 12.2 10.9 14.6 15.8 9.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BulkDropdown({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3" y="5" width="18" height="14" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <rect x="6.5" y="11" width="6.5" height="2" rx="1" fill="currentColor" />
      <path d="M15 10.5 17 12.8 19 10.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BulkRadio({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="12" cy="12" r="8.5" fill="currentColor" fillOpacity="0.35" />
      <circle cx="12" cy="12" r="3.8" fill="currentColor" />
    </svg>
  );
}

export function BulkAttach({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="4" y="3" width="16" height="18" rx="3.5" fill="currentColor" fillOpacity="0.35" />
      <path d="M14.5 9.2v5.3a2.5 2.5 0 0 1-5 0V8.2a1.5 1.5 0 0 1 3 0v5.5a.6.6 0 0 1-1.2 0V9.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function BulkPalette({ size = 18, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 2.1-3.8 1.8 1.8 0 0 1 1.5-2.7H18a3 3 0 0 0 3-3A8.5 8.5 0 0 0 12 3Z" fill="currentColor" fillOpacity="0.35" />
      <circle cx="8.5" cy="10" r="1.4" fill="currentColor" />
      <circle cx="12" cy="7.8" r="1.4" fill="currentColor" />
      <circle cx="15.5" cy="10" r="1.4" fill="currentColor" />
      <circle cx="8.5" cy="14" r="1.4" fill="currentColor" />
    </svg>
  );
}
