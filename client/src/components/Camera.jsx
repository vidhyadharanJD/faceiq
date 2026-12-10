/* Guided camera: shows the person's face in a circle, sends pictures to the server and shows what it asks for. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, postFrame } from '../api';
import { Icon } from './ui';

const SIZE = 560;                       // square picture sent to the server
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function cameraError(e) {
  if (!window.isSecureContext || !navigator.mediaDevices) return 'The camera only works on a secure (https) address.';
  if (e.name === 'NotAllowedError') return 'Camera permission was refused. Allow the camera for this site in your browser settings, then try again.';
  if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (e.name === 'NotReadableError') return 'The camera is being used by another app. Close that app and try again.';
  return 'The camera could not start: ' + e.message;
}

/* start: path + body that opens the session. onDone(result). label: text of the start button. */
export default function Camera({ path, body, onDone, label = 'Start', auto }) {
  const video = useRef(null), run = useRef(null);
  const [st, setSt] = useState({ phase: 'idle' });
  const stop = useCallback(() => {
    const r = run.current; run.current = null;
    if (r && r.stream) r.stream.getTracks().forEach((t) => t.stop());
    if (video.current) video.current.srcObject = null;
  }, []);
  useEffect(() => {
    const hide = () => { if (document.hidden && run.current) { stop(); setSt({ phase: 'idle' }); } };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); stop(); };
  }, [stop]);

  const go = useCallback(async () => {
    if (run.current) return;
    const me = { stream: null }; run.current = me;
    const alive = () => run.current === me;
    setSt({ phase: 'starting' });
    try {
      if (!window.isSecureContext || !navigator.mediaDevices) throw new Error('insecure');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!alive()) { stream.getTracks().forEach((t) => t.stop()); return; }
      me.stream = stream;
      const v = video.current; v.srcObject = stream; await v.play();
      for (let i = 0; i < 50 && !v.videoWidth; i++) await wait(60);
    } catch (e) { if (alive()) { stop(); setSt({ phase: 'error', msg: cameraError(e) }); } return; }

    const cv = document.createElement('canvas'); let fails = 0;
    try {
      const s = await api.post(path, body || {});
      if (!alive()) return;
      setSt({ phase: 'run', ...s });
      while (alive()) {
        const v = video.current, side = Math.min(v.videoWidth, v.videoHeight), out = Math.min(SIZE, side);
        cv.width = out; cv.height = out;
        cv.getContext('2d').drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, out, out);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.9));
        let r;
        try { r = await postFrame(`/face/${s.id}/frame`, blob); fails = 0; } catch (e) {
          if ([400, 401, 403, 410].includes(e.status) || ++fails > 6) throw e;
          await wait(300); continue;
        }
        if (!alive()) return;
        if (r.done) { stop(); setSt({ phase: 'done' }); onDone(r); return; }
        setSt({ phase: 'run', ...r });
        await wait(30);
      }
    } catch (e) { if (alive()) { stop(); setSt({ phase: 'error', msg: e.status ? e.message : 'The connection to the server was lost. Please try again.' }); } }
  }, [path, body, onDone, stop]);
  useEffect(() => { if (auto) go(); }, []);      // eslint-disable-line react-hooks/exhaustive-deps

  const on = st.phase === 'run', pct = on ? (st.at / st.total) : 0;
  return <div className="cam">
    <div className={`cam-ring ${on ? 'on' : ''}`} style={{ '--p': `${pct * 360}deg` }}>
      <div className="cam-circle">
        <video ref={video} playsInline muted autoPlay className={on ? '' : 'off'} />
        {!on && <div className="cam-idle"><Icon n="face" /></div>}
      </div>
      {on && (st.step === 'left' || st.step === 'right') && <div className={`cam-arrow ${st.step}`} aria-hidden="true"><Icon n="arrow" /></div>}
    </div>
    <div className="cam-text" role="status" aria-live="polite">
      {st.phase === 'starting' && 'Opening the camera…'}
      {on && <><b>{st.hint}</b>{st.total > 1 && <small>Step {Math.min(st.at + 1, st.total)} of {st.total}</small>}</>}
      {st.phase === 'error' && <span className="form-error">{st.msg}</span>}
    </div>
    {(st.phase === 'idle' || st.phase === 'error') && <button type="button" className="btn primary big" onClick={go}><Icon n="face" /> {st.phase === 'error' ? 'Try again' : label}</button>}
    {on && <button type="button" className="btn ghost" onClick={() => { stop(); setSt({ phase: 'idle' }); }}>Cancel</button>}
  </div>;
}
