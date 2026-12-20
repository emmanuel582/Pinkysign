# PinkySign — Pink Strategic Accounting E-Sign

Internal electronic document signing platform for **Pink Accounting & Tax Solutions Pty Ltd** (`Pink Strategic Accounting`).

## Stack
- **Frontend (`client/`)**: React 19, TypeScript, Vite, Tailwind CSS, PDF.js (deployed on Vercel, Dark theme default)
- **Backend (`server/`)**: Node.js 22, Express 5, built-in `node:sqlite`, `pdf-lib`, `@pdf-lib/fontkit`, `@signpdf/*`, Microsoft 365 Graph Mail & SharePoint, Xero & XPM API Sync (hosted on Pink Accounting VPS)

## Capabilities
- **Embedded PKCS#7 Digital Signatures:** ISO 32000 `/ByteRange` + `/adbe.pkcs7.detached` RSA-2048/SHA-256 signatures embedded into both completed PDFs and standalone Audit Certificates (supports zero-code commercial Adobe AATL `.p12`/`.pfx` drop-in via environment variables)
- **FuseSign-Grade Print PDF Output:** Embedded Open Sans typography, pure-black print ink, per-signature centered Signature ID rules, untouched original document pages, and structured `Document Details`, `Document Signers`, `Document Audit Log`, and `More Information` audit pages
- **Security & Recovery:** Staff TOTP / Email MFA, server-side RBAC, per-document recipient permissions (`sign`, `view`, `no_access`), SHA-256 tamper-evident audit hash chain, and automated daily hot SQLite + file backup snapshots with verified restore
- **Workflow & Integrations:** Live Microsoft 365 Graph email with delivery/bounce state tracking, Brisbane-time automated reminders & expiry, live Xero/XPM client sync, automatic SharePoint filing (`Clients/<Group>/<Client>/Financial Years/<FY>/<Category>/Signed`), Needs Attention queue, Bulk CSV send, and bilingual (`EN | VI`) mobile-responsive client signing portal
