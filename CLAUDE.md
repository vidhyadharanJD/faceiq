# FaceIQ - guide for Claude

Face recognition for ProwessIQ: create a user with a live photo, then scan and the app says who it is.
React (Vite) + Node.js/Express + Oracle Autonomous Database 26ai (schema FACEIQ, wallet). Built from the DeliverIQ Enterprise template.

## Layout
```
server/src/face/engine.js   pictures -> face, head turn, quality, real/photo score, 128 numbers (ONNX models in server/models)
server/src/face/session.js  the guided scan and ALL accept/reject rules (the browser decides nothing)
server/src/face/gallery.js  all saved faces in memory; find() = who is it
server/src/face/pool.js     worker threads running the engine (worker.js)
server/src/routes/          auth.js, face.js (scan = public, enrol = ADMIN), admin.js (people, logs, settings)
server/src/schema.js        SINGLE SOURCE of the tables -> npm run ddl -> db/02_tables.sql (never edit by hand)
client/src/components/Camera.jsx   the guided camera, used by Scan and Create user
scripts/                    00_check, 01_mkdir, 02_install (--upgrade = GitHub deploy), 03_runner_setup
```
Live copy: `/u01/reactJS/faceiq` (pm2 app `faceiq`, port 7020, Nginx HTTPS :8086). ONE pm2 process on purpose (faces and scans are in memory).

## Rules
- NEVER touch /u01/python, /u01/reactJS/deliveriq, their ports (7005, 7010, 8085), pm2 apps (deliveriq, gh-runner) or other Nginx files.
- Never commit passwords, wallet files, .env files, or photos of real people (also not in tests).
- FACE_KEY in faceiq.env encrypts saved faces. Losing or changing it makes every saved face unreadable.
- SQL must run on Oracle and the SQLite test copy: named binds, COALESCE, FETCH FIRST n ROWS ONLY, dates bound from JavaScript.
- A new model gives different numbers: change gallery.MODEL and everybody must be saved again.
- Loosening a limit in session.js lets photos in. Add a test for every change there.
- Colours only through CSS variables (5 themes).

## Commands
```
cd server && npm test            # must pass before a push
cd client && npm run build
git push origin main             # = deploy
cd server && DB_DRIVER=sqlite SQLITE_FILE=/tmp/f.db node src/index.js      # try it locally on http://localhost:7020
```
APEX login: server/src/face/token.js makes a signed one-time pass; apex/faceiq_login.sql checks it in the APEX app. Never send passwords.
Next ideas (not built): Apple Face ID passkeys, attendance and reports.
