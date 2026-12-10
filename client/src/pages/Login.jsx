import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Icon } from '../components/ui';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { const r = await api.post('/auth/login', { email, password }); onLogin(r.user); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return <div className="login-wrap">
    <section className="login-art">
      <span className="pill"><Icon n="shield" sm /> ProwessIQ Information Systems Pvt Ltd</span>
      <div><h1>One look.<br /><em>We know it&apos;s you.</em></h1><p style={{ marginTop: 14 }}>Save a face once. Recognise it on any phone, tablet or laptop.</p></div>
      <small style={{ color: '#8fa6c4', position: 'relative', zIndex: 1 }}>FaceIQ</small>
    </section>
    <section className="login-form">
      <form className="login-box" onSubmit={submit}>
        <img src="/logo.png" alt="ProwessIQ" />
        <h2>Admin sign in</h2>
        <div className="sub">Needed to create users and see people.</div>
        {err && <div className="flash danger"><Icon n="alert" sm /><div>{err}</div></div>}
        <div className="field"><label>Email address</label><input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@prowessiq.com" /></div>
        <div className="field"><label>Password</label><div className="pw-wrap">
          <input type={show ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div></div>
        <button className="btn primary lg block" disabled={busy} style={{ marginTop: 8 }}>{busy ? 'Signing in…' : 'Sign in'} <Icon n="arrow" sm /></button>
        <p style={{ marginTop: 22 }}><Link to="/scan">Only want to scan? Go to Scan</Link></p>
      </form>
    </section>
  </div>;
}
