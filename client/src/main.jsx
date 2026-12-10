import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './app.css';
import './extra.css';
import './themes.css';
import './face.css';
import { applyTheme, effectiveTheme } from './themes';
import { api } from './api';
import Layout, { AuthCtx } from './components/Layout';
import { ToastProvider, Loading } from './components/ui';
import Login from './pages/Login';
import Scan, { Home } from './pages/Scan';
import { Create, People, Logs, Settings, Profile } from './pages/Admin';

function App() {
  const [user, setUser] = useState(undefined);
  const refresh = useCallback(() => api.get('/auth/me').then((r) => setUser(r.user)).catch(() => setUser(null)), []);
  useEffect(() => {
    refresh();
    const out = () => setUser(null);
    const must = () => refresh();
    window.addEventListener('fiq:logout', out); window.addEventListener('fiq:mustchange', must);
    return () => { window.removeEventListener('fiq:logout', out); window.removeEventListener('fiq:mustchange', must); };
  }, [refresh]);
  useEffect(() => {
    if (user) applyTheme(effectiveTheme(user));
    else if (user === null) api.get('/auth/theme').then((r) => applyTheme(r.company_theme)).catch(() => {});
  }, [user]);
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); setUser(null); };
  if (user === undefined) return <Loading />;
  const admin = !user ? <Login onLogin={setUser} /> : <AuthCtx.Provider value={{ user, refresh }}><Layout user={user} onLogout={logout} onUserChanged={refresh} /></AuthCtx.Provider>;
  return <Routes>
    <Route index element={<Home />} />
    <Route path="scan" element={<Scan />} />
    <Route element={admin}>
      <Route path="create" element={<Create />} />
      <Route path="people" element={<People />} />
      <Route path="logs" element={<Logs />} />
      <Route path="settings" element={<Settings />} />
      <Route path="profile" element={<Profile />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

createRoot(document.getElementById('root')).render(
  <StrictMode><BrowserRouter><ToastProvider><App /></ToastProvider></BrowserRouter></StrictMode>,
);
