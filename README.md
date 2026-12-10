# FaceIQ
Create a user with a live photo. Scan. FaceIQ says who it is. Works on iPhone, iPad, Android and laptops.

## Install (once, on jd-app)
Keep the source in `/u01/reactJS/faceiq-src`.
```
cd /u01/reactJS/faceiq-src/scripts
bash 00_check.sh            # only looks, changes nothing
sudo bash 01_mkdir.sh       # folders
bash 02_install.sh          # as oracle: database user, tables, first ADMIN login, pm2, HTTPS, Nginx
bash 03_runner_setup.sh     # as oracle: automatic deploys from GitHub
```
OCI: allow TCP 8086 into the application server. Open `https://140.245.203.251:8086/`.

## Daily use
- **Scan** is open to everyone. **Create user**, people, history and settings need the ADMIN login.
- Scan pictures are never saved. Each person's photo and face numbers are saved encrypted; deleting a person removes them.
- **Back up `/u01/reactJS/faceiq/faceiq.env` safely**: without its FACE_KEY the saved faces cannot be read.

## Admin
```
pm2 status | pm2 logs faceiq | pm2 restart faceiq
cd /u01/reactJS/faceiq/app/server && set -a && . ../../faceiq.env && set +a
node scripts/setup.js check
node scripts/setup.js create-admin "Name" name@prowessiq.com
node scripts/setup.js reset-password name@prowessiq.com
```
A real certificate later: replace the files in `/etc/nginx/ssl/faceiq/` and run `sudo systemctl reload nginx`.

## Models
YuNet (MIT) finds faces, SFace (Apache-2.0) recognises them, MiniFASNet (Apache-2.0, github.com/suriAI/face-antispoof-onnx) detects photos and screens.
