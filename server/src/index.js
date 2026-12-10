/* FaceIQ enterprise API server */
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const config = require('./config');
const db = require('./db');
const A = require('./auth');
const { HttpError } = require('./util');
const pool = require('./face/pool');
const gallery = require('./face/gallery');

let VERSION = 'dev';
try { VERSION = fs.readFileSync(path.join(__dirname, '..', '..', 'VERSION'), 'utf8').trim(); } catch (e) { /* not installed by 02_install.sh */ }

function createApp() {
  const app = express();
  app.set('trust proxy', 'loopback');           // behind Nginx
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, crossOriginOpenerPolicy: false, hsts: false }));   // no HSTS while the certificate is self-signed
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use(A.loadUser, A.csrf);
  api.get('/health', (req, res) => res.status(pool.status === 'loading' ? 503 : 200).json({ status: pool.status === 'loading' ? 'starting' : 'ok', app: 'FaceIQ', version: VERSION, db: db.driver, engine: pool.status }));
  api.use('/auth', require('./routes/auth').router);
  api.use(require('./routes/face'));          // scan is public; create user checks the admin itself
  api.use(A.requireUser);
  api.use(require('./routes/admin'));
  api.use((req, res) => res.status(404).json({ error: 'Unknown API endpoint.' }));
  app.use('/api', api);

  // React app (built files). Nginx can serve these directly; Node serves them too so the app works without Nginx.
  if (fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '7d' }));
    app.use('/assets', (req, res) => res.status(404).set('Cache-Control', 'no-store').type('txt').send('Not found'));   // never answer a missing script with a page
    app.get('*', (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(config.clientDist, 'index.html'), { cacheControl: false }));
  }

  // errors -> JSON
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err instanceof HttpError ? err.status : (err.status || 500);
    if (status >= 500) console.error(new Date().toISOString(), req.method, req.originalUrl, err);
    let msg = status >= 500 ? 'Something went wrong on the server. The error has been logged.' : err.message;
    if (err.errorNum === 1) msg = 'That record already exists (duplicate value).';        // ORA-00001
    if (err.errorNum === 2292) msg = 'This record is in use and cannot be removed.';       // ORA-02292
    res.status(err.errorNum === 1 ? 400 : status).json({ error: msg, ...(err.extra || {}) });
  });
  return app;
}

if (require.main === module) {
  (async () => {
    await db.init();
    await gallery.reload();
    pool.start();
    if (process.env.NODE_ENV === 'production' && !/^[0-9a-f]{64}$/.test(process.env.FACE_KEY || '')) throw new Error('FACE_KEY is missing in faceiq.env');
    const app = createApp();
    const server = app.listen(config.port, config.host, () => console.log(`FaceIQ API listening on ${config.host}:${config.port} (db: ${db.driver})`));
    const stop = async () => { server.close(); await pool.stop(); await db.close(); process.exit(0); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
  })().catch((e) => { console.error('Startup failed:', e.message); process.exit(1); });
}

module.exports = { createApp };
