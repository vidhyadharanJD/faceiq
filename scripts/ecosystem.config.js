/* pm2 process file - reads settings from /u01/reactJS/faceiq/faceiq.env */
const fs = require('fs');
const path = require('path');
const BASE = process.env.FACEIQ_BASE || '/u01/reactJS/faceiq';
const env = {};
for (const line of fs.readFileSync(path.join(BASE, 'faceiq.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  const q = m[2].match(/^'([\s\S]*)'$/);
  env[m[1]] = q ? q[1].replace(/'\\''/g, "'") : m[2];
}
module.exports = {
  apps: [{
    name: 'faceiq',
    cwd: path.join(BASE, 'app', 'server'),
    script: 'src/index.js',
    instances: 1, exec_mode: 'fork',   // one process on purpose: it holds all faces in memory and uses several threads
    max_memory_restart: '1800M',
    env,
    out_file: path.join(BASE, 'logs', 'app.out.log'),
    error_file: path.join(BASE, 'logs', 'app.err.log'),
    time: true,
  }],
};
