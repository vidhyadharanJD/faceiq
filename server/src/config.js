/* Configuration from environment (loaded from /u01/reactJS/faceiq/faceiq.env by pm2). */
const path = require('path');
const os = require('os');

const env = process.env;
module.exports = {
  port: Number(env.PORT || 7020),
  host: env.HOST || '127.0.0.1',            // Nginx proxies to this; not exposed directly
  jwtSecret: env.JWT_SECRET || 'dev-only-secret-change-me',
  faceKey: env.FACE_KEY || '0'.repeat(64),  // 64 hex characters: encrypts saved faces. If it is lost, saved faces cannot be read.
  cookieSecure: env.COOKIE_SECURE === '1',
  sessionHours: Number(env.SESSION_HOURS || 10),
  clientDist: env.CLIENT_DIST || path.join(__dirname, '..', '..', 'client', 'dist'),
  faceWorkers: Number(env.FACE_WORKERS || Math.max(1, Math.min(3, os.cpus().length - 1))),
  db: {
    driver: env.DB_DRIVER || 'oracle',
    user: env.DB_USER || 'faceiq',
    password: env.DB_PASSWORD,
    connectString: env.DB_CONNECT_STRING,     // ATP: tns alias e.g. octane_tp
    configDir: env.DB_CONFIG_DIR,             // folder with the unzipped wallet (tnsnames.ora, ewallet.pem)
    walletPassword: env.DB_WALLET_PASSWORD,
    poolMin: Number(env.DB_POOL_MIN || 2),
    poolMax: Number(env.DB_POOL_MAX || 6),
    sqliteFile: env.SQLITE_FILE,
  },
};
