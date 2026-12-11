import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Camera from '../components/Camera';
import { useAuth } from '../components/Layout';
import { Icon, Field, Avatar, Badge, Empty, Loading, ErrorBox, useApi, useToast, fmtDate, ago } from '../components/ui';

/* ---------- create user ---------- */
export function Create() {
  const [f, setF] = useState({ name: '', code: '', login: '', consent: false });
  const [stage, setStage] = useState('form');
  const [r, setR] = useState(null);
  const body = useMemo(() => ({ ...f }), [f]);
  const done = useCallback((x) => { setR(x); setStage('done'); }, []);
  const again = () => { setF({ name: '', code: '', login: '', consent: false }); setR(null); setStage('form'); };
  return <>
    <div className="page-head"><div><h1>Create user</h1><p className="muted">Type the name, then take a live photo.</p></div></div>
    <div className="card" style={{ maxWidth: 560 }}><div className="card-b">
      {stage === 'form' && <form className="form" onSubmit={(e) => { e.preventDefault(); setStage('camera'); }}>
        <Field label="Name" req><input type="text" required minLength={2} maxLength={150} autoFocus autoComplete="off" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Person's full name" /></Field>
        <Field label="Employee code" hint="Optional"><input type="text" maxLength={40} autoComplete="off" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="APEX username" hint="Optional. The POS / APEX login this face opens, e.g. JD"><input type="text" maxLength={100} autoComplete="off" autoCapitalize="characters" value={f.login} onChange={(e) => setF({ ...f, login: e.target.value.toUpperCase() })} /></Field>
        <label className="consent"><input type="checkbox" required checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} />
          <span>This person agrees that FaceIQ may save their face to recognise them. They can ask an admin to delete it at any time.</span></label>
        <button className="btn primary big"><Icon n="face" /> Take live photo</button>
      </form>}
      {stage === 'camera' && <><h2 style={{ textAlign: 'center' }}>{f.name}</h2><Camera path="/enrol/start" body={body} onDone={done} auto label="Open camera" />
        <div style={{ textAlign: 'center' }}><button type="button" className="btn ghost sm" onClick={() => setStage('form')}>Change name</button></div></>}
      {stage === 'done' && <div className={`answer ${r.result === 'SAVED' ? 'good' : 'warn'}`}>
        <div className="answer-ic"><Icon n={r.result === 'SAVED' ? 'checkCircle' : 'alert'} /></div>
        {r.result === 'SAVED' ? <><h1>{r.name}</h1><p>Face saved. You can scan now.</p></> : <><h1>{r.result === 'DUPLICATE' ? 'Already saved' : 'Not saved'}</h1><p>{r.message}</p></>}
        <div className="row-btns">
          {r.result === 'SAVED' ? <Link className="btn primary big" to="/scan"><Icon n="face" /> Test scan</Link> : r.result !== 'DUPLICATE' && <button type="button" className="btn primary big" onClick={() => setStage('camera')}>Try again</button>}
          <button type="button" className="btn big" onClick={again}><Icon n="plus" /> Create another</button></div>
      </div>}
    </div></div>
  </>;
}

/* ---------- people ---------- */
export function People() {
  const { data, error, reload } = useApi('/people');
  const [q, setQ] = useState('');
  const [view, setView] = useState(null);
  const toast = useToast();
  const del = async (p) => {
    if (!window.confirm(`Delete ${p.name} and their saved face? This cannot be undone.`)) return;
    try { await api.del(`/people/${p.id}`); toast(`${p.name} was deleted.`); reload(); } catch (x) { toast(x.message, 'danger'); }
  };
  const rename = async (p) => {
    const n = window.prompt('Name', p.name); if (!n) return;
    const l = window.prompt('APEX username (leave empty for none)', p.login_user || ''); if (l === null) return;
    try { await api.put(`/people/${p.id}`, { name: n, person_code: p.person_code, login_user: l.trim().toUpperCase() }); reload(); } catch (x) { toast(x.message, 'danger'); }
  };
  if (error) return <ErrorBox error={error} />;
  const rows = (data || []).filter((p) => `${p.name} ${p.person_code || ''}`.toLowerCase().includes(q.toLowerCase()));
  return <>
    <div className="page-head"><div><h1>People</h1><p className="muted">{data ? `${data.length} face${data.length === 1 ? '' : 's'} saved` : ''}</p></div>
      <Link className="btn primary" to="/create"><Icon n="plus" sm /> Create user</Link></div>
    {data && data.length > 0 && <input className="find" type="search" placeholder="Find a name or code" aria-label="Find" value={q} onChange={(e) => setQ(e.target.value)} />}
    <div className="card">{!data ? <Loading /> : !rows.length ? <Empty icon="face">{data.length ? 'No one matches.' : 'No faces yet. Create the first user.'}</Empty>
      : rows.map((p) => <div className="person" key={p.id}>
        <Avatar name={p.name} o /><div className="person-t"><b>{p.name}</b><small>{p.login_user ? `APEX: ${p.login_user} · ` : ''}{p.person_code ? `${p.person_code} · ` : ''}{p.last_seen ? `Last scan ${ago(p.last_seen)}` : 'Not scanned yet'}</small></div>
        <button className="iconbtn" title="See photo" aria-label={`See photo of ${p.name}`} onClick={() => setView(p)}><Icon n="face" /></button>
        <button className="iconbtn" title="Edit name / APEX username" aria-label={`Edit ${p.name}`} onClick={() => rename(p)}><Icon n="edit" /></button>
        <button className="iconbtn" title="Delete" aria-label={`Delete ${p.name}`} onClick={() => del(p)}><Icon n="trash" /></button></div>)}</div>
    {view && <div className="pop" onClick={() => setView(null)}><figure><img src={`/api/people/${view.id}/photo`} alt={view.name} width="240" height="240" /><figcaption>{view.name}</figcaption></figure></div>}
  </>;
}

/* ---------- scan history ---------- */
const RES = { MATCH: ['Recognised', 'green'], UNKNOWN: ['Not recognised', 'amber'], PHOTO: ['Photo rejected', 'red'], TIMEOUT: ['Timed out', 'gray'] };
const deviceOf = (ua) => (/iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac / iPad' : /Windows/.test(ua) ? 'Windows' : 'Other');
export function Logs() {
  const { data, error } = useApi('/logs');
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return <>
    <div className="page-head"><div><h1>Scan history</h1><p className="muted">Last 100 scans. Camera pictures from scans are never saved.</p></div></div>
    <div className="card"><div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>Result</th><th>Person</th><th>Match</th><th>Real face</th><th>Seconds</th><th>Device</th></tr></thead>
      <tbody>{data.scans.map((s) => <tr key={s.id}><td>{fmtDate(s.created_at, true)}</td><td><Badge map={RES} v={s.result} /></td><td>{s.name || '—'}</td><td>{s.match_score ?? '—'}</td><td>{s.real_score ?? '—'}</td><td>{s.seconds}</td><td>{deviceOf(s.device || '')}</td></tr>)}</tbody></table></div>
      {!data.scans.length && <Empty icon="face">No scans yet.</Empty>}</div>
    <h2 style={{ margin: '26px 0 12px' }}>Admin activity</h2>
    <div className="card"><div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
      <tbody>{data.activity.map((a) => <tr key={a.id}><td>{fmtDate(a.created_at, true)}</td><td>{a.name || '—'}</td><td>{a.action}</td><td>{a.details}</td></tr>)}</tbody></table></div></div>
  </>;
}

/* ---------- settings ---------- */
export function Settings() {
  const { data, error, reload } = useApi('/settings');
  const [f, setF] = useState(null);
  const [secret, setSecret] = useState('');
  const toast = useToast();
  useEffect(() => { if (data) setF(data.settings); }, [data]);
  const showSecret = async () => { try { setSecret((await api.get('/settings/login-secret')).secret); } catch (x) { toast(x.message, 'danger'); } };
  if (error) return <ErrorBox error={error} />;
  if (!f) return <Loading />;
  const save = async (e) => { e.preventDefault(); try { await api.put('/settings', { match_min: f.match_min, real_min: f.real_min, turn_check: f.turn_check, login_back: f.login_back }); toast('Settings saved.'); reload(); } catch (x) { toast(x.message, 'danger'); } };
  return <>
    <div className="page-head"><div><h1>Settings</h1><p className="muted">{data.faces} faces in memory · engine: {data.engine}</p></div></div>
    <form className="card" style={{ maxWidth: 620 }} onSubmit={save}><div className="card-b form">
      <Field label={`Match pass mark: ${f.match_min}`} hint="Higher = fewer mistakes, but real people may be refused more often. Start at 0.5."><input type="range" min="0.35" max="0.8" step="0.01" value={f.match_min} onChange={(e) => setF({ ...f, match_min: Number(e.target.value) })} /></Field>
      <Field label={`Real-face pass mark: ${f.real_min}`} hint="Higher = stricter against photos. If real people keep seeing 'Checking', lower it a little."><input type="range" min="-2" max="8" step="0.5" value={f.real_min} onChange={(e) => setF({ ...f, real_min: Number(e.target.value) })} /></Field>
      <label className="consent"><input type="checkbox" checked={!!f.turn_check} onChange={(e) => setF({ ...f, turn_check: e.target.checked ? 1 : 0 })} /><span><b>Ask for a head turn when scanning.</b> Safer against photos. Turning it off makes scanning faster but easier to cheat.</span></label>
      <h2 style={{ marginTop: 10 }}>APEX login</h2>
      <Field label="Allowed APEX login addresses" hint="FaceIQ only sends people back to addresses starting with one of these (one per line), e.g. https://uat-jewpos.titanrts.com/tjd/r/tjdpos/pos/"><textarea rows={3} value={f.login_back} onChange={(e) => setF({ ...f, login_back: e.target.value })} /></Field>
      <Field label="Secret for the APEX app" hint="Paste it into faceiq_login.sql. Keep it private: anyone with it could sign in as any user.">
        {secret ? <input type="text" readOnly value={secret} onFocus={(e) => e.target.select()} /> : <button type="button" className="btn" onClick={showSecret}><Icon n="key" sm /> Show secret</button>}</Field>
      <button className="btn primary">Save</button></div></form>
  </>;
}

/* ---------- profile ---------- */
export function Profile() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [pw, setPw] = useState({ current: '', new: '', confirm: '' });
  const [err, setErr] = useState('');
  const go = async (e) => { e.preventDefault(); setErr(''); try { await api.post('/auth/password', pw); toast('Password updated.'); setPw({ current: '', new: '', confirm: '' }); refresh(); } catch (x) { setErr(x.message); } };
  const i = (k, l, hint) => <Field label={l} hint={hint}><input type="password" required value={pw[k]} onChange={(e) => setPw({ ...pw, [k]: e.target.value })} /></Field>;
  return <><div className="page-head"><div><h1>{user.name}</h1><p className="muted">{user.email}</p></div></div>
    <form className="card" style={{ maxWidth: 480 }} onSubmit={go}><div className="card-h"><h2><Icon n="key" /> Change password</h2></div><div className="card-b form">
      {user.must_change_pw && <div className="note o">You are using a temporary password. Set your own password to continue.</div>}
      {err && <div className="form-error">{err}</div>}
      {i('current', 'Current password')}{i('new', 'New password', 'At least 8 characters, with letters and numbers.')}{i('confirm', 'Confirm new password')}
      <button className="btn primary">Update password</button></div></form></>;
}
