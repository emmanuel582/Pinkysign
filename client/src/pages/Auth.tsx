import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { api, type User } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AuthFlatMap } from '../components/AuthFlatMap';

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const nav = useNavigate();
  const loc = useLocation();
  const { setUser, refresh } = useAuth();
  const [name, setName] = useState('');
  const [company, setCompany] = useState('Pink Accounting');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  // Staff MFA Challenge State
  const [mfa, setMfa] = useState<{ token: string; method: string; maskedEmail?: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const isLogin = mode === 'login';
  const from = (loc.state as any)?.from || '/';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!isLogin && password !== confirm) {
      setFormError('Passwords do not match');
      toast.error('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ user?: User; mfaRequired?: boolean; mfaMethod?: string; mfaToken?: string; maskedEmail?: string }>(
        isLogin ? '/auth/login' : '/auth/register',
        { body: isLogin ? { email: email.trim(), password } : { name, company, email: email.trim(), password } }
      );
      if (r.mfaRequired && r.mfaToken) {
        setMfa({ token: r.mfaToken, method: r.mfaMethod || 'email', maskedEmail: r.maskedEmail });
        setMfaCode('');
        toast.success(r.mfaMethod === 'totp' ? 'Enter your authenticator code' : `Verification code sent to ${r.maskedEmail}`);
        return;
      }
      if (!r.user) {
        setFormError('Sign-in did not return an active session. Please try again.');
        return;
      }
      setUser(r.user);
      refresh().catch(() => {});
      toast.success(isLogin ? 'Signed in' : 'Account created');
      nav(from, { replace: true });
    } catch (err: any) {
      const msg = err?.message || 'Sign-in failed. Please check your credentials.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const submitMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfa) return;
    setFormError('');
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/auth/mfa/verify', {
        body: { mfaToken: mfa.token, code: mfaCode.trim() },
      });
      setUser(r.user);
      refresh().catch(() => {});
      toast.success('Signed in');
      nav(from, { replace: true });
    } catch (err: any) {
      const msg = err?.message || 'Invalid verification code';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#000000] text-white lg:h-screen lg:flex-row">
      {/* Left Column — exact pxxl.app 40% auth column */}
      <div className="min-h-screen lg:h-screen w-full overflow-y-auto p-6 sm:p-8 lg:w-2/5 lg:p-10 flex flex-col">
        <div className="font-satoshi m-auto w-full max-w-md px-1 sm:px-6 py-4">
          <div className="mb-8 sm:mb-10">
            <Link to="/" className="inline-flex items-center">
              <img src="/pink-logo-dark.png" alt="Pink Accounting" className="h-9 w-auto object-contain" />
            </Link>
          </div>

          <div className="mb-6 text-start">
            <h1 className="font-satoshi text-[1.75rem] font-bold leading-[1.1] tracking-[-0.03em] text-white md:text-[2.125rem]">
              {mfa ? 'Verify sign in' : isLogin ? 'Sign in' : 'Create account'}
            </h1>
          </div>

          {formError && (
            <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-300">
              <AlertCircle size={15} className="mt-0.5 shrink-0 text-red-400" />
              <span>{formError}</span>
            </div>
          )}

          {mfa ? (
            <form onSubmit={submitMfa} className="space-y-5">
              <p className="text-[13px] text-white/60 leading-relaxed">
                {mfa.method === 'totp'
                  ? 'Enter the 6-digit code from your authenticator app.'
                  : `Enter the 6-digit code sent to ${mfa.maskedEmail}.`}
              </p>
              <div>
                <label className="block text-[13px] font-medium text-white/50">Security code</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="mt-1 w-full rounded-none border-b border-white/15 bg-transparent px-0 py-3 font-mono text-xl tracking-[0.35em] text-white placeholder:text-white/35 outline-none transition-colors hover:border-white/30 focus:border-[#ff63f9]"
                  placeholder="000000"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  autoFocus
                />
              </div>
              <div className="pt-2 space-y-3">
                <button
                  type="submit"
                  disabled={busy || mfaCode.length < 6}
                  className="relative isolate flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-lg bg-[#ff63f9] hover:bg-[#ff2ec4] ring-1 ring-[#ff63f9]/80 text-sm font-semibold font-cabinet text-white shadow-sm transition-colors duration-200 active:scale-[0.97] disabled:opacity-50"
                >
                  {busy && <Loader2 size={15} className="animate-spin" />}
                  Verify &amp; Continue
                </button>
                <button
                  type="button"
                  onClick={() => { setMfa(null); setFormError(''); }}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-white/[0.07] hover:bg-white/[0.11] text-xs font-medium text-white/80 transition-colors"
                >
                  <ArrowLeft size={14} /> Back to sign in
                </button>
              </div>
            </form>
          ) : (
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
                    placeholder="Pink Accounting"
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
                  onChange={(e) => { setEmail(e.target.value); if (formError) setFormError(''); }}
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
                    onChange={(e) => { setPassword(e.target.value); if (formError) setFormError(''); }}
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
          )}

          {!mfa && (
            <div className="mt-7 flex justify-center">
              <p className="text-center text-xs sm:text-sm text-white/50">
                {isLogin ? (
                  <>Need an account? <Link to="/signup" className="font-bold text-white hover:text-[#ff63f9] transition-colors">Create an Account</Link></>
                ) : (
                  <>Have an account? <Link to="/login" className="font-bold text-white hover:text-[#ff63f9] transition-colors">Sign in</Link></>
                )}
              </p>
            </div>
          )}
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
