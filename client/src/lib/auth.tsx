import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { api, type MailStatus, type User } from './api';
import { playSound } from './sound';

interface AuthCtx {
  user: User | null;
  loading: boolean;
  mailConfigured: boolean;
  mailStatus: MailStatus;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>(null!);

// Track last pointer coordinates for exact pxxl.app circular View-Transition theme animation
let lastPointer: { x: number; y: number; at: number } | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => { lastPointer = { x: e.clientX, y: e.clientY, at: Date.now() }; },
    { capture: true, passive: true }
  );
}

function applyTheme(t: 'dark' | 'light') {
  const root = document.documentElement;
  root.classList.toggle('dark', t === 'dark');
  root.classList.toggle('light', t === 'light');
  root.setAttribute('data-theme', t);
  root.style.colorScheme = t;
  localStorage.setItem('pinkysign_theme', t);
}

/** Exact pxxl.app circular clipPath View-Transition theme toggle animation */
function animateThemeSwitch(mutate: () => void) {
  if (typeof window === 'undefined') return mutate();
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduced) return mutate();

  const p = lastPointer && Date.now() - lastPointer.at < 1500 ? lastPointer : null;
  const x = p?.x ?? window.innerWidth - 40;
  const y = p?.y ?? 40;
  const maxR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  const root = document.documentElement;
  root.classList.add('theme-switching');

  const vt = doc.startViewTransition(mutate);
  vt.ready
    .then(() => {
      const toDark = root.classList.contains('dark');
      root.classList.toggle('theme-switching-collapse', toDark);
      const from = `circle(0px at ${x}px ${y}px)`;
      const to = `circle(${maxR}px at ${x}px ${y}px)`;
      const anim = root.animate(
        { clipPath: toDark ? [to, from] : [from, to] },
        {
          duration: toDark ? 520 : 600,
          easing: toDark ? 'cubic-bezier(0.55, 0, 0.75, 0.2)' : 'cubic-bezier(0.65, 0, 0.35, 1)',
          fill: 'forwards',
          pseudoElement: toDark ? '::view-transition-old(root)' : '::view-transition-new(root)',
        }
      );
      vt.finished.finally(() => anim.cancel());
    })
    .catch(() => {});

  vt.finished.finally(() => root.classList.remove('theme-switching', 'theme-switching-collapse'));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mailConfigured, setMailConfigured] = useState(false);
  const [mailStatus, setMailStatus] = useState<MailStatus>({ configured: false, provider: 'outbox', sender: 'admin@pinktax.com.au', mailboxes: ['admin@pinktax.com.au'] });
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => (localStorage.getItem('pinkysign_theme') === 'light' ? 'light' : 'dark'));

  useEffect(() => { applyTheme(theme); }, []);

  const setTheme = useCallback((t: 'dark' | 'light') => {
    playSound(t === 'dark' ? 'toggle-off' : 'toggle-on');
    animateThemeSwitch(() => {
      flushSync(() => {
        setThemeState(t);
        applyTheme(t);
      });
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User; mail: boolean; mailStatus?: MailStatus }>('/auth/me');
      setUser(r.user);
      setMailConfigured(r.mail);
      if (r.mailStatus) setMailStatus(r.mailStatus);
      if (r.user.settings?.theme && !localStorage.getItem('pinkysign_theme')) {
        setThemeState(r.user.settings.theme);
        applyTheme(r.user.settings.theme);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const logout = useCallback(async () => {
    playSound('click');
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, mailConfigured, mailStatus, theme, setTheme, refresh, setUser, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
