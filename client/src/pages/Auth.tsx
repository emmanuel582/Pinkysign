import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { api, type User } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AuthFlatMap } from '../components/AuthFlatMap';

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const nav = useNavigate();
  const loc = useLocation();
  const { setUser, refresh } = useAuth();
  const [name, setName] = useState('');
  const [company, setCompany] = useState('Pink Tax Accounting');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);

  const isLogin = mode === 'login';
  const from = (loc.state as any)?.from || '/';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLogin && password !== confirm) {
      toast.error('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ user: User }>(isLogin ? '/auth/login' : '/auth/register', {
        body: isLogin ? { email, password } : { name, company, email, password },
      });
      setUser(r.user);
      refresh().catch(() => {});
      toast.success(isLogin ? 'Signed in' : 'Account created');
      nav(from, { replace: true });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen flex-col bg-[#000000] text-white lg:flex-row">
      {/* Left Column — exact pxxl.app 40% auth column (ZERO footer clutter, ZERO irregular tags) */}
      <div className="h-screen w-full overflow-y-auto p-6 sm:p-8 lg:w-2/5 lg:p-10 flex flex-col">
        <div className="font-satoshi m-auto w-full max-w-md px-2 sm:px-6 py-4">
          <div className="mb-8 sm:mb-10">
            <Link to="/" className="inline-flex items-center">
              <img src="/pink-logo-dark.png" alt="Pink Strategic Accounting" className="h-9 w-auto object-contain" />
            </Link>
          </div>

          <div className="mb-7 text-start">
            <h1 className="font-satoshi text-[1.75rem] font-bold leading-[1.1] tracking-[-0.03em] text-white md:text-[2.125rem]">
              {isLogin ? 'Sign in' : 'Create account'}
            </h1>
          </div>

          <form onSubmit={submit} className="space-y-5">
            {!isLogin && (
              <div>
                <label className="block text-[13px] font-medium text-white/50">Full name</label>
                <input
                  className="mt-1 w-full rounded-none border-b border-white/15 bg-transparent px-0 py-3 text-[15px] text-white placeholder:text-white/35 outline-none transition-colors hover:border-white/30 focus:border-[#ff63f9]"
                  placeholder="Emmanuel Oyebimpe"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  autoFocus
                />
              </div>
            )}

            {!isLogin && (
              <div>
                <label className="block text-[13px] font-medium text-white/50">Practice</label>
                <input
                  className="mt-1 w-full rounded-none border-b border-white/15 bg-transparent px-0 py-3 text-[15px] text-white placeholder:text-white/35 outline-none transition-colors hover:border-white/30 focus:border-[#ff63f9]"
                  placeholder="Pink Tax Accounting"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>
            )}

            <div>
              <label className="block text-[13px] font-medium text-white/50">Email</label>
              <input
                type="email"
                className="mt-1 w-full rounded-none border-b border-white/15 bg-transparent px-0 py-3 text-[15px] text-white placeholder:text-white/35 outline-none transition-colors hover:border-white/30 focus:border-[#ff63f9]"
                placeholder="emmanuel@pinktax.com.au"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus={isLogin}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-white/50">Password</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  className="mt-1 w-full rounded-none border-b border-white/15 bg-transparent px-0 py-3 pr-10 text-[15px] text-white placeholder:text-white/35 outline-none transition-colors hover:border-white/30 focus:border-[#ff63f9]"
                  placeholder="Your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-white/45 hover:text-white transition"
                  tabIndex={-1}
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {!isLogin && (
              <div>
                <label className="block text-[13px] font-medium text-white/50">Confirm password</label>
                <input
                  type={showPw ? 'text' : 'password'}
                  className="mt-1 w-full rounded-none border-b border-white/15 bg-transparent px-0 py-3 text-[15px] text-white placeholder:text-white/35 outline-none transition-colors hover:border-white/30 focus:border-[#ff63f9]"
                  placeholder="Re-enter password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
            )}

            <div className="pt-3 space-y-3">
              {/* Exact pxxl.app luminous pink Login button */}
              <button
                type="submit"
                disabled={busy}
                className="relative isolate flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-lg bg-[#ff63f9] hover:bg-[#ff2ec4] ring-1 ring-[#ff63f9]/80 text-sm font-semibold font-cabinet text-white shadow-sm transition-colors duration-200 active:scale-[0.97] disabled:opacity-50 before:pointer-events-none before:absolute before:inset-x-0 before:-top-1/2 before:h-full before:rounded-[50%] before:bg-white/25 before:blur-md before:content-[''] after:pointer-events-none after:absolute after:inset-x-1 after:bottom-px after:h-px after:bg-black/15 after:content-['']"
              >
                {busy && <Loader2 size={15} className="animate-spin" />}
                {isLogin ? 'Login' : 'Create Account'}
              </button>

              <Link
                to="/verify"
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-white/[0.07] hover:bg-white/[0.11] text-sm font-semibold font-cabinet text-white/90 transition-colors"
              >
                <ShieldCheck size={15} className="text-[#ff63f9]" /> Verify signed PDF
              </Link>
            </div>
          </form>

          <div className="mt-7 flex justify-center">
            <p className="text-center text-xs sm:text-sm text-white/50">
              {isLogin ? (
                <>Need an account? <Link to="/signup" className="font-bold text-white hover:text-[#ff63f9] transition-colors">Create an Account</Link></>
              ) : (
                <>Have an account? <Link to="/login" className="font-bold text-white hover:text-[#ff63f9] transition-colors">Sign in</Link></>
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="hidden h-screen bg-[#121212] lg:flex lg:w-3/5 relative overflow-hidden">
        <div className="absolute inset-0 m-2 overflow-hidden rounded-[1rem] bg-[#0d0d0d]">
          <AuthFlatMap />
        </div>
      </div>
    </div>
  );
}
