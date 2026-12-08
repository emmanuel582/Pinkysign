# PinkySign — Pink Strategic Accounting E-Sign

Internal electronic document signing platform for **Pink Accounting & Tax Solutions Pty Ltd** (`Pink Strategic Accounting`).

## Stack
- **Frontend (`client/`)**: React 19, TypeScript, Vite, Tailwind CSS, PDF.js
- **Backend (`server/`)**: Node.js 22, Express 5, built-in `node:sqlite`, `pdf-lib`, Microsoft 365 Graph Mail, Xero & XPM API Sync

## Features
- Multi-PDF signing requests (`Sign`, `View Only`, `Approve`) & **Sign Entire Document** with per-page auto-initials
- 13 interactive PDF field types (Signature, Initials, Date, Name, Email, Company, Title, Text, Checkbox, Dropdown, Yes/No Radio, Firm Stamp, Supporting Attachment)
- Sequential & parallel routing, 6-digit 2FA Email Verification, PIN access codes, delegation, Reject by Document, and mid-flight recipient controls
- Live Microsoft 365 Graph email delivery (`admin@pinktax.com.au`) with CID-embedded firm logo, structured details, and formal signature block
- Live Xero Contacts & Client sync + direct signed PDF upload to Xero Files + native XPM v3.1 support
- Reusable Templates, Public Signing Links, Bulk CSV Send (up to 500 rows), Automated Due/Overdue Reminders, Standalone Audit Report PDF, and SHA-256 PDF Verifier
