import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Moon, Sun } from 'lucide-react';
import { api, fmtDateTime } from '../lib/api';
import { useAuth } from '../lib/auth';
import { BrandLogo, PxxlPageHeader, Spinner, StatusBadge } from '../components/ui';
import { BulkDocuments, BulkUpload, BulkVerify } from '../components/BulkIcons';

export default function Verify() {
  const { theme, setTheme } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<any>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');

  const check = async (file?: File) => {
    if (!file) return;
    setFileName(file.name);
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      setResult(await api('/verify', { body: fd }));
    } catch (e: any) {
      setError(e.message || 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setResult(null);
    setError('');
    setFileName('');
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-fg flex flex-col">
      {/* Seamless pxxl.app Shell Topbar */}
      <header className="h-16 bg-[var(--bg)] px-4 sm:px-6 flex items-center justify-between gap-4">
        <Link to="/"><BrandLogo compact /></Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="btn-icon"
            title="Switch theme"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <Link to="/" className="btn-secondary btn-sm">
            <ArrowLeft size={13} /> Dashboard
          </Link>
        </div>
      </header>

      {/* Main Inset Rounded Canvas (#1c1c1c dark / #ffffff light) */}
      <div className="flex-1 px-2.5 sm:px-3 pb-3 flex flex-col">
        <main className="flex-1 rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-transparent light:border-line px-4 sm:px-8 py-6">
          <div className="max-w-[820px] mx-auto space-y-6 animate-fade-in">
            <PxxlPageHeader
              icon={BulkVerify}
              title="Verify Signed PDF"
              action={
                result ? (
                  <button type="button" onClick={reset} className="btn-secondary btn-sm">
                    Check another file
                  </button>
                ) : undefined
              }
            />

            {/* Calm pxxl.app /preview dot-grid drop surface */}
            {!result && (
              <div className="rounded-[1rem] bg-[var(--frame-outer)] p-1.5">
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); check(e.dataTransfer.files[0]); }}
                  onClick={() => !busy && inputRef.current?.click()}
                  className={`rounded-[0.75rem] border pxxl-dot-canvas min-h-[340px] flex items-center justify-center p-6 cursor-pointer transition-colors ${
                    dragging ? 'border-line-muted' : 'border-[var(--arch-border)]'
                  }`}
                >
                  <div className="w-full max-w-[380px] rounded-[0.75rem] bg-[var(--pxxl-project-info-bg)] border border-[var(--color-project-border)] px-6 py-8 text-center space-y-4">
                    {busy ? (
                      <div className="py-4 space-y-4">
                        <Spinner size={28} />
                        <div className="text-[13px] font-medium text-fg truncate">{fileName}</div>
                      </div>
                    ) : (
                      <>
                        <div className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-[var(--frame-inner)] text-soft">
                          <BulkUpload size={20} />
                        </div>
                        <div className="text-[15px] font-medium text-fg">Drop a signed PDF</div>
                        <div>
                          <span className="btn-secondary btn-sm inline-flex">Choose PDF</span>
                        </div>
                      </>
                    )}
                    <input
                      ref={inputRef}
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      onChange={(e) => check(e.target.files?.[0])}
                    />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-danger/25 bg-danger/10 px-4 py-3 text-[13px] text-danger">
                {error}
              </div>
            )}

            {result && (
              <div className="rounded-[1rem] bg-[var(--frame-outer)] p-1.5 animate-fade-in">
                <div className="rounded-[0.75rem] bg-[var(--pxxl-project-info-bg)] border border-[var(--color-project-border)] p-6 space-y-5">
                  {result.match ? (
                    <>
                      <div className="flex items-center justify-between gap-3 pb-4 border-b border-line">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-500/12 text-emerald-500">
                            <BulkVerify size={20} />
                          </div>
                          <div className="min-w-0">
                            <h2 className="text-[15px] font-medium text-fg truncate">Authentic Pink Accounting Document</h2>
                            <div className="text-[12px] text-soft truncate">{fileName}</div>
                          </div>
                        </div>
                        <StatusBadge status={result.status} />
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-[12.5px]">
                        <div className="rounded-lg bg-[var(--frame-inner)] px-3.5 py-2.5">
                          <div className="text-[11px] text-soft">Title</div>
                          <div className="mt-0.5 font-medium text-fg truncate">{result.title}</div>
                        </div>
                        <div className="rounded-lg bg-[var(--frame-inner)] px-3.5 py-2.5">
                          <div className="text-[11px] text-soft">Document ID</div>
                          <div className="mt-0.5 font-mono text-[12px] text-fg">{result.id}</div>
                        </div>
                        <div className="rounded-lg bg-[var(--frame-inner)] px-3.5 py-2.5">
                          <div className="text-[11px] text-soft">Prepared By</div>
                          <div className="mt-0.5 text-fg truncate">{result.sender}{result.company ? ` · ${result.company}` : ''}</div>
                        </div>
                        <div className="rounded-lg bg-[var(--frame-inner)] px-3.5 py-2.5">
                          <div className="text-[11px] text-soft">Completed</div>
                          <div className="mt-0.5 text-fg">{fmtDateTime(result.completed_at)}</div>
                        </div>
                      </div>

                      <div className="rounded-lg bg-[var(--frame-inner)] px-3.5 py-2.5">
                        <div className="text-[11px] text-soft">SHA-256 Digest</div>
                        <div className="mt-0.5 font-mono text-[11.5px] break-all text-muted">{result.hash}</div>
                      </div>

                      {result.signers?.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[12px] font-medium text-soft">Signers</div>
                          <div className="divide-y divide-line rounded-lg border border-line overflow-hidden">
                            {result.signers.map((s: any, i: number) => (
                              <div key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px]">
                                <span className="font-medium text-fg">{s.name}</span>
                                <div className="flex items-center gap-3">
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
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500/12 text-amber-400">
                          <BulkDocuments size={20} />
                        </div>
                        <div>
                          <h2 className="text-[15px] font-medium text-fg">No matching record found</h2>
                          <div className="text-[12px] text-soft">{fileName}</div>
                        </div>
                      </div>
                      <div className="rounded-lg bg-[var(--frame-inner)] px-3.5 py-2.5">
                        <div className="text-[11px] text-soft">SHA-256 Digest</div>
                        <div className="mt-0.5 font-mono text-[11.5px] break-all text-muted">{result.hash}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
