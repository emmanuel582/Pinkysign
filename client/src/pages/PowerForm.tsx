import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowRight, FileText, Loader2, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { BrandLogo, Spinner } from '../components/ui';

export default function PowerForm() {
  const { slug = '' } = useParams();
  const nav = useNavigate();
  const [form, setForm] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [people, setPeople] = useState<{ id: string; role_name: string; role: string; name: string; email: string }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/forms/${slug}`)
      .then((d) => {
        setForm(d);
        setPeople(d.roles.map((r: any, i: number) => ({ id: r.id, role_name: r.role_name || `Signer ${i + 1}`, role: r.role, name: '', email: '' })));
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [slug]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ id: string; signUrl: string }>(`/forms/${slug}/start`, { method: 'POST', body: { recipients: people } });
      nav(r.signUrl);
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="min-h-screen bg-[var(--bg)] grid place-items-center"><Spinner /></div>;
  if (err || !form) {
    return (
      <div className="min-h-screen bg-[var(--bg)] grid place-items-center p-6 text-fg">
        <div className="card max-w-md p-8 text-center space-y-4">
          <h1 className="text-lg font-medium">Signing form unavailable</h1>
          <p className="text-xs text-soft">{err || 'This PowerForm link is disabled or does not exist.'}</p>
          <Link to="/login" className="btn-secondary btn-sm">Sign in to Pink Tax Accounting</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-fg flex flex-col">
      <header className="h-[68px] border-b border-line px-6 flex items-center justify-between">
        <BrandLogo />
        <span className="inline-flex items-center gap-1.5 text-xs text-soft">
          <ShieldCheck size={14} className="text-success" /> Secure Signing Form
        </span>
      </header>

      <main className="flex-1 grid place-items-center p-6">
        <div className="w-full max-w-[480px] rounded-[1rem] bg-[var(--dashboard-page-bg)] border border-line p-6 sm:p-7 space-y-6">
          <div className="flex items-start gap-3.5">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-soft">
              <FileText size={18} />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-soft">{form.firm} · {form.category || 'Document'}</div>
              <h1 className="text-lg font-medium text-fg mt-0.5">{form.title}</h1>
              {form.description && <p className="text-xs text-soft mt-1">{form.description}</p>}
            </div>
          </div>

          <form onSubmit={submit} className="space-y-5">
            {people.map((p, idx) => (
              <div key={p.id} className="space-y-3 rounded-lg bg-[var(--frame-inner)] p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-fg">{p.role_name}</span>
                  <span className="chip capitalize">{p.role}</span>
                </div>
                <div>
                  <label className="label">Full name</label>
                  <input
                    className="input-line"
                    required
                    value={p.name}
                    onChange={(e) => setPeople((arr) => arr.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                  />
                </div>
                <div>
                  <label className="label">Email</label>
                  <input
                    type="email"
                    className="input-line"
                    required
                    value={p.email}
                    onChange={(e) => setPeople((arr) => arr.map((x, i) => (i === idx ? { ...x, email: e.target.value } : x)))}
                  />
                </div>
              </div>
            ))}

            <button type="submit" disabled={busy} className="btn-primary w-full h-10 text-[13px]">
              {busy ? <Loader2 size={15} className="animate-spin" /> : null}
              Continue to Sign <ArrowRight size={14} />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
