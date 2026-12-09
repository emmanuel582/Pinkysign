import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileSearch, ShieldAlert, ShieldCheck, Upload } from 'lucide-react';
import { api, fmtDateTime } from '../lib/api';
import { BrandLogo, StatusBadge } from '../components/ui';

export default function Verify() {
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const check = async (file?: File) => {
    if (!file) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      setResult(await api('/verify', { body: fd }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-dash text-fg flex flex-col">
      <header className="h-14 border-b border-line bg-page px-6 flex items-center justify-between">
        <Link to="/"><BrandLogo /></Link>
        <Link to="/" className="btn-secondary btn-sm"><ArrowLeft size={14} /> Back to Dashboard</Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-[600px] space-y-6">
          <div className="text-center">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-brand-soft border border-brand/30 text-brand">
              <ShieldCheck size={22} />
            </div>
            <h1 className="font-satoshi font-bold text-2xl tracking-[-0.03em]">Verify Signed PDF</h1>
          </div>

          <label
            className="card flex flex-col items-center justify-center py-12 px-6 border-dashed border-2 border-line-muted hover:border-brand/60 cursor-pointer transition"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); check(e.dataTransfer.files[0]); }}
          >
            <Upload size={24} className="text-brand mb-2.5" />
            <div className="font-satoshi font-semibold text-[15px]">{busy ? 'Verifying…' : 'Drop PDF here or browse'}</div>
            <input type="file" accept="application/pdf" className="hidden" onChange={(e) => check(e.target.files?.[0])} />
          </label>

          {error && <div className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">{error}</div>}

          {result && (
            <div className="card p-5 space-y-4 animate-fade-in">
              {result.match ? (
                <>
                  <div className="flex items-start gap-3">
                    <CheckCircle2 size={22} className="text-success shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="font-satoshi font-bold text-[16px]">Authentic Pink Accounting Document</h2>
                        <StatusBadge status={result.status} />
                      </div>
                      <p className="text-[13px] text-soft mt-0.5">
                        Matches the {result.match === 'signed' ? 'sealed signed copy' : 'original uploaded file'} with zero byte modifications.
                      </p>
                    </div>
                  </div>
                  <div className="card-inner p-3.5 space-y-2 text-[13px]">
                    <div className="flex justify-between gap-2"><span className="text-soft">Title</span><span className="font-medium text-right">{result.title}</span></div>
                    <div className="flex justify-between gap-2"><span className="text-soft">Envelope ID</span><span className="font-mono text-xs">{result.id}</span></div>
                    <div className="flex justify-between gap-2"><span className="text-soft">Sender</span><span>{result.sender}{result.company ? ` (${result.company})` : ''}</span></div>
                    <div className="flex justify-between gap-2"><span className="text-soft">Completed</span><span>{fmtDateTime(result.completed_at)}</span></div>
                    <div className="pt-2 border-t border-line">
                      <div className="text-[11px] text-soft mb-1">SHA-256 Digest</div>
                      <div className="font-mono text-[11px] break-all text-muted">{result.hash}</div>
                    </div>
                  </div>
                  {result.signers?.length > 0 && (
                    <div>
                      <div className="label">Signers</div>
                      <div className="space-y-1.5">
                        {result.signers.map((s: any, i: number) => (
                          <div key={i} className="flex items-center justify-between text-[13px] card-inner px-3 py-2">
                            <span>{s.name}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-[11.5px] text-soft">{fmtDateTime(s.signed_at)}</span>
                              <StatusBadge status={s.status} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex items-start gap-3">
                  <ShieldAlert size={22} className="text-warning shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-satoshi font-bold text-[16px]">No matching record found</h2>
                    <p className="text-[13px] text-soft mt-1">
                      This PDF was either not signed through Pink Accounting or has been modified since signing.
                    </p>
                    <div className="mt-3 font-mono text-[11px] break-all text-soft bg-card-inner p-2.5 rounded-lg">
                      SHA-256: {result.hash}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {!result && !error && (
            <div className="flex items-center justify-center gap-2 text-[12px] text-soft">
              <FileSearch size={14} /> SHA-256 verification
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
