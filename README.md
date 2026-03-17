# DCE Web (Survey)

Static HTML/JS survey frontend + Node.js backend that stores submissions into a SQLite database, with **offline-first** caching and automatic sync when the browser is back online.

## Requirements

- **Node.js** (recommended: Node 18+)
- **npm** (bundled with Node.js)
- (Production, recommended) **Nginx** as a reverse proxy / static file server (so the site works on **port 80/443**)

## Install & run (Windows)

### 1) Install Node.js

- Install the LTS version of Node.js from `https://nodejs.org/`
- Verify:

```powershell
node -v
npm -v
```

### 2) Install dependencies

Open PowerShell in the project folder:

```powershell
npm install
```

If `npm install` fails while compiling `better-sqlite3`, install build tools:

- Install **Visual Studio Build Tools** (C++ workload) and retry `npm install`

### 3) Run the server

```powershell
npm run start
```

Open:

- App: `http://localhost:3000`
- Admin: `http://localhost:3000/admin.html`

### 4) Run in the background (Windows service)

Recommended: **NSSM** (Non-Sucking Service Manager).

1) Download NSSM and place `nssm.exe` somewhere like `C:\nssm\nssm.exe`
2) Run an elevated PowerShell (Run as Administrator)
3) Create the service:

```powershell
C:\nssm\nssm.exe install dce-web
```

In the NSSM UI:

- **Path**: `C:\Program Files\nodejs\node.exe`
- **Startup directory**: `C:\path\to\DCE Web`
- **Arguments**: `server.js`

Optional (recommended):

- Set environment variables:
  - `PORT=3000`
  - `DB_PATH=C:\dce-web\data.sqlite`

Then start:

```powershell
sc start dce-web
```

Stop / remove:

```powershell
sc stop dce-web
C:\nssm\nssm.exe remove dce-web confirm
```

### 5) Run on port 80 (Windows)

To serve on **port 80** you typically run a reverse proxy (IIS/Nginx) in front of Node.
If you must bind Node directly to port 80, you need Administrator privileges and set:

- `PORT=80`

Note: for production, prefer the **Ubuntu + Nginx** approach below (or IIS reverse proxy).

## Install & run (Linux / Ubuntu)

### 1) Install Node.js + npm

Ubuntu has Node packages in apt, but the version can be old. For a recent LTS, use NodeSource:

```bash
sudo apt update
sudo apt install -y ca-certificates curl gnupg
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v
npm -v
```

### 2) Install dependencies

```bash
cd /path/to/DCE\ Web
npm install
```

### 3) Run the server

```bash
npm run start
```

Open:

- App: `http://localhost:3000`
- Admin: `http://localhost:3000/admin.html`

### 4) Run in the background (systemd service)

Create `/etc/systemd/system/dce-web.service`:

```ini
[Unit]
Description=DCE Web backend
After=network.target

[Service]
Type=simple
WorkingDirectory=/var/www/dce-web
Environment=PORT=3000
Environment=DB_PATH=/var/lib/dce-web/data.sqlite
ExecStart=/usr/bin/node /var/www/dce-web/server.js
Restart=always
RestartSec=2
User=www-data
Group=www-data

[Install]
WantedBy=multi-user.target
```

Enable + start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now dce-web
sudo systemctl status dce-web --no-pager
```

Logs:

```bash
sudo journalctl -u dce-web -f
```

Restart / stop:

```bash
sudo systemctl restart dce-web
sudo systemctl stop dce-web
```

### 5) Firewall notes (Ubuntu)

If using Nginx:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```

Keep the Node port (e.g. 3000) bound to `127.0.0.1` (default in `nginx/dce-web.conf`) so it’s not exposed publicly.

## Run locally (any OS)

```bash
npm install
npm run start
```

Then open `http://localhost:3000`.

## Backend API

- `GET /api/health`
- `POST /api/responses`
  - Body example:

```json
{
  "client_submission_id": "uuid",
  "client_id": "uuid",
  "created_at": "2026-03-17T00:00:00.000Z",
  "payload": { "q0": "..." }
}
```

- `POST /api/sync`
  - Body: `{ "submissions": [ ...same objects as above... ] }`

## Admin (list + CSV export)

Open `admin.html` (when served by the backend/Nginx) to browse stored submissions:

- Page: `/admin.html`
- API:
  - `GET /api/admin/responses?limit=50&offset=0`
  - `GET /api/admin/responses.csv` (downloads CSV)

Security note: these admin endpoints/pages have **no authentication** by default.

## Offline / sync behavior (frontend)

When the user clicks **Submit**:

- The frontend tries to send to `/api/responses`.
- If the request fails (offline / backend unreachable), the submission is stored in **IndexedDB** (`dce_offline` → `outbox`).
- When the browser is online again, the app automatically syncs queued items to the backend (bulk endpoint `/api/sync`).

## Deploy behind Nginx (recommended)

This repo includes an example Nginx config at `nginx/dce-web.conf`.

This deployment makes the app available on **port 80** (and optionally 443 with TLS), while the Node backend runs on an internal port (default `3000`).

### 1) Install Node.js and Nginx

On Ubuntu/Debian:

```bash
sudo apt update
sudo apt install -y nginx nodejs npm
```

If you installed Node via NodeSource already, you may omit `nodejs` above.

### 2) Copy the app to a server directory

Example:

```bash
sudo mkdir -p /var/www/dce-web
sudo rsync -a --delete ./ /var/www/dce-web/
cd /var/www/dce-web
sudo npm ci --omit=dev || sudo npm install
```

### 3) Put SQLite DB somewhere persistent

By default the backend writes `data.sqlite` in the app folder.
For production, it’s better to place it under `/var/lib`:

```bash
sudo mkdir -p /var/lib/dce-web
sudo chown -R www-data:www-data /var/lib/dce-web
```

Set the backend env var:

- `DB_PATH=/var/lib/dce-web/data.sqlite`

### 4) Create a systemd service for the backend

Use the systemd service definition in the **Linux / Ubuntu** section above.

### 5) Configure Nginx

Copy the provided config and edit `server_name` + `root`:

```bash
sudo cp /var/www/dce-web/nginx/dce-web.conf /etc/nginx/sites-available/dce-web.conf
sudo ln -s /etc/nginx/sites-available/dce-web.conf /etc/nginx/sites-enabled/dce-web.conf
sudo nginx -t
sudo systemctl reload nginx
```

Now the site should be reachable on:

- `http://YOUR_DOMAIN/` (port **80**)
- Admin: `http://YOUR_DOMAIN/admin.html`

### 6) Protect the admin page (recommended)

The admin page and `/api/admin/*` endpoints have **no auth by default**.
To protect them with Nginx Basic Auth:

```bash
sudo apt install -y apache2-utils
sudo mkdir -p /etc/nginx/auth
sudo htpasswd -c /etc/nginx/auth/dce-web.htpasswd admin
```

Then open `nginx/dce-web.conf` and **uncomment** the `location = /admin.html` and `location /api/admin/` blocks.

Reload:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

### 6) (Optional) Add HTTPS with Certbot

Use your preferred method (e.g. `certbot --nginx`), then update Nginx to listen on 443 and redirect HTTP to HTTPS.

## Backups

SQLite is a single file. If your DB is at `/var/lib/dce-web/data.sqlite`, a simple backup is:

```bash
sudo systemctl stop dce-web
sudo cp /var/lib/dce-web/data.sqlite /var/lib/dce-web/data.sqlite.bak.$(date +%F_%H%M%S)
sudo systemctl start dce-web
```

## Updating / redeploying

Typical update flow on Ubuntu:

```bash
cd /var/www/dce-web
sudo rsync -a --delete /path/to/new/build/ ./
sudo npm ci --omit=dev || sudo npm install
sudo systemctl restart dce-web
sudo systemctl reload nginx
```

## Environment variables

- `PORT`: backend listen port (default `3000`)
- `DB_PATH`: SQLite file path (default `./data.sqlite`)

