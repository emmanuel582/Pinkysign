import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import SendBundle from './pages/Send';
import Documents from './pages/Documents';
import DocumentDetail from './pages/DocumentDetail';
import Prepare from './pages/Prepare';
import Sign from './pages/Sign';
import Inbox from './pages/Inbox';
import Entities from './pages/Entities';
import Templates from './pages/Templates';
import BulkSend from './pages/BulkSend';
import Contacts from './pages/Contacts';
import Usage from './pages/Usage';
import Outbox from './pages/Outbox';
import Settings from './pages/Settings';
import Verify from './pages/Verify';
import PowerForm from './pages/PowerForm';

function Protected({ children, shell = true }: { children: React.ReactNode; shell?: boolean }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="min-h-screen bg-[var(--bg)] grid place-items-center"><Spinner size={24} /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return shell ? <Layout>{children}</Layout> : <>{children}</>;
}

function GuestOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen bg-[var(--bg)] grid place-items-center"><Spinner size={24} /></div>;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<GuestOnly><Auth mode="login" /></GuestOnly>} />
          <Route path="/signup" element={<GuestOnly><Auth mode="register" /></GuestOnly>} />
          <Route path="/sign/:token" element={<Sign />} />
          <Route path="/form/:slug" element={<PowerForm />} />
          <Route path="/verify" element={<Verify />} />

          <Route path="/" element={<Protected><Dashboard /></Protected>} />
          <Route path="/send" element={<Protected><SendBundle /></Protected>} />
          <Route path="/inbox" element={<Protected><Inbox /></Protected>} />
          <Route path="/documents" element={<Protected><Documents /></Protected>} />
          <Route path="/documents/:id" element={<Protected><DocumentDetail /></Protected>} />
          <Route path="/prepare/:id" element={<Protected shell={false}><Prepare /></Protected>} />
          <Route path="/entities" element={<Protected><Entities /></Protected>} />
          <Route path="/templates" element={<Protected><Templates /></Protected>} />
          <Route path="/bulk-send" element={<Protected><BulkSend /></Protected>} />
          <Route path="/contacts" element={<Protected><Contacts /></Protected>} />
          <Route path="/usage" element={<Protected><Usage /></Protected>} />
          <Route path="/outbox" element={<Protected><Outbox /></Protected>} />
          <Route path="/settings" element={<Protected><Settings /></Protected>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: '#141416',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.12)',
            fontSize: '12.5px',
            borderRadius: '8px',
          },
        }}
      />
    </AuthProvider>
  );
}
