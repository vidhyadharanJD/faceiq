import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import Camera from '../components/Camera';
import { Icon } from '../components/ui';

function say(text) {
  try { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } catch (e) { /* no voice on this device */ }
}

export function Home() {
  const [ver, setVer] = useState('');
  useEffect(() => { api.get('/health').then((r) => setVer(r.version)).catch(() => {}); }, []);
  return <div className="face-page">
    <Top />
    <div className="face-body">
      <h1 className="face-title">Face<em>IQ</em></h1>
      <p className="muted">Your face is your name.</p>
      <div className="choices">
        <Link className="choice choice-main" to="/scan"><Icon n="face" /><b>Scan my face</b><span>Find out who you are</span></Link>
        <Link className="choice" to="/create"><Icon n="plus" /><b>Create user</b><span>Save a new face (admin)</span></Link>
      </div>
    </div>
    {ver && <footer className="face-foot">FaceIQ version {ver}</footer>}
  </div>;
}

export function Top() {
  return <header className="face-top"><Link to="/"><img src="/logo.png" alt="ProwessIQ" /></Link><Link className="btn" to="/people"><Icon n="user" sm /> Admin</Link></header>;
}

const VIEW = {
  NO_LOGIN: ['warn', 'user'], MATCH: ['good', 'checkCircle'], UNKNOWN: ['warn', 'user'], PHOTO: ['bad', 'alert'], TIMEOUT: ['warn', 'clock'],
};
export default function Scan() {
  const [q] = useSearchParams();
  const back = q.get('back'), item = q.get('item');
  const body = useMemo(() => (back ? { back, item } : {}), [back, item]);   // opened from an APEX login page
  const [r, setR] = useState(null);
  const [auto, setAuto] = useState(!!back);
  const done = useCallback((x) => {
    setR(x);
    if (x.redirect) { say(`Welcome ${x.name}`); setTimeout(() => window.location.replace(x.redirect), 700); return; }
    say(x.result === 'MATCH' ? `You are ${x.name}` : x.result === 'PHOTO' ? 'Please show your real face' : x.result === 'UNKNOWN' ? 'Not recognised' : 'Please try again');
  }, []);
  const v = r && (VIEW[r.result] || VIEW.TIMEOUT);
  return <div className="face-page">
    <Top />
    <div className="face-body">
      {!r ? <><h1 className="face-title sm">Who are you?</h1><Camera path="/scan/start" body={body} onDone={done} label="Start scan" auto={auto} /></>
        : <div className={`answer ${v[0]}`} role="status">
          <div className="answer-ic"><Icon n={v[1]} /></div>
          {r.result === 'MATCH' ? <><small>You are</small><h1>{r.name}</h1>{r.code && <div className="chip">{r.code}</div>}
            <p className="muted">{r.redirect ? 'Signing you in…' : `Match score ${Math.round(r.score * 100)} · ${r.seconds} seconds`}</p></>
            : <><h1>{r.result === 'UNKNOWN' ? 'Not recognised' : r.result === 'PHOTO' ? 'Real face needed' : r.result === 'NO_LOGIN' ? r.name : 'Try again'}</h1><p>{r.message}</p></>}
          {!r.redirect && <>
          <button type="button" className="btn primary big" onClick={() => { setAuto(true); setR(null); }}><Icon n="face" /> Scan again</button>
          {r.back ? <a className="btn ghost" href={r.back}>Back to login with password</a> : <Link to="/" className="btn ghost">Home</Link>}</>}
        </div>}
    </div>
  </div>;
}
