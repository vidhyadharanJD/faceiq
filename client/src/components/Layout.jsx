import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Icon, Avatar, useToast } from './ui';
import { THEMES, applyTheme, effectiveTheme } from '../themes';

export const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);
function ThemePicker({ user, onChanged }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const toast = useToast();
  useEffect(() => {
    const f = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('click', f); return () => document.removeEventListener('click', f);
  }, []);
  const cur = effectiveTheme(user);
  const canCompany = true;
  const nameOf = (k) => (THEMES.find((t) => t.key === k) || THEMES[0]).name;
  const pick = async (key) => {                       // key null = follow the company default
    const prev = user.theme;
    applyTheme(key || user.company_theme);           // instant, no reload
    try { await api.post('/auth/theme', { theme: key }); onChanged(); }
    catch (x) { applyTheme(prev || user.company_theme); toast(x.message, 'danger'); }
  };
  const setCompany = async () => {
    try {
      await api.post('/auth/company-theme', { theme: cur });
      toast(`Company default theme is now ${nameOf(cur)}. It applies to everyone who has not picked their own.`, 'success');
      onChanged();
    } catch (x) { toast(x.message, 'danger'); }
  };
  return <div style={{ position: 'relative' }} ref={ref}>
    <button className="iconbtn" type="button" title="Colour theme" onClick={() => setOpen(!open)}><Icon n="palette" /></button>
    {open && <div className="dropdown theme-menu open">
      <div className="hd">Colour theme</div>
      {THEMES.map((t) => <button type="button" key={t.key} className={`theme-opt ${user.theme === t.key ? 'on' : ''}`} onClick={() => pick(t.key)}>
        <span className="sw">{t.sw.map((c) => <i key={c} style={{ background: c }} />)}</span>
        <span className="tx"><b>{t.name}</b><small className="muted">{t.desc}</small></span>
        {user.theme === t.key && <span className="ok"><Icon n="check" sm /></span>}
      </button>)}
      <div className="sep" />
      <button type="button" className={`theme-opt ${!user.theme ? 'on' : ''}`} onClick={() => pick(null)}>
        <span className="tx"><b>Company default</b><small className="muted">Currently {nameOf(user.company_theme)}</small></span>
        {!user.theme && <span className="ok"><Icon n="check" sm /></span>}
      </button>
      {canCompany && <div className="co">
        <span>{user.company_theme === cur ? `${nameOf(cur)} is the company default` : `Make ${nameOf(cur)} the company default`}</span>
        {user.company_theme !== cur && <button type="button" onClick={setCompany}>Set</button>}
      </div>}
    </div>}
  </div>;
}

function UserMenu({ user, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const f = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('click', f); return () => document.removeEventListener('click', f);
  }, []);
  return <div className="userchip" ref={ref} onClick={() => setOpen(!open)}>
    <Avatar name={user.name} o />
    <div className="who"><b>{user.name}</b><small>{user.role_label}</small></div>
    {open && <div className="dropdown open">
      <Link to="/profile"><Icon n="key" sm /> Profile &amp; password</Link>
      <a onClick={onLogout} style={{ cursor: 'pointer' }}><Icon n="logout" sm /> Sign out</a>
    </div>}
  </div>;
}

export default function Layout({ user, onLogout, onUserChanged }) {
  const [side, setSide] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => setSide(false), [loc.pathname]);
  useEffect(() => { if (user.must_change_pw && loc.pathname !== '/profile') nav('/profile'); }, [user, loc.pathname, nav]);
  const L = ({ to, icon, children, end }) => <NavLink to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}><Icon n={icon} /> {children}</NavLink>;
  return <div className="shell">
    {side && <div className="side-shade" onClick={() => setSide(false)} />}
    <aside className={`sidebar ${side ? 'open' : ''}`}>
      <div className="brand"><img src="/logo.png" alt="ProwessIQ Information Systems" />
        <div className="app"><span className="dot" />FaceIQ</div></div>
      <nav className="nav">
        <div className="sec">Faces</div>
        <L to="/scan" icon="face">Scan</L>
        <L to="/create" icon="plus">Create user</L>
        <L to="/people" icon="users">People</L>
        <div className="sec">Admin</div>
        <L to="/logs" icon="activity">Scan history</L>
        <L to="/settings" icon="target">Settings</L>
      </nav>
      <div className="side-foot">© {new Date().getFullYear()} ProwessIQ Information Systems Pvt Ltd</div>
    </aside>
    <div className="main">
      <header className="topbar">
        <button className="iconbtn menu-toggle" type="button" aria-label="Menu" onClick={() => setSide(!side)}><Icon n="menu" /></button>
        <div className="spacer" />
        <ThemePicker user={user} onChanged={onUserChanged} />
        <UserMenu user={user} onLogout={onLogout} />
      </header>
      <main className="content"><Outlet /></main>
    </div>
  </div>;
}
