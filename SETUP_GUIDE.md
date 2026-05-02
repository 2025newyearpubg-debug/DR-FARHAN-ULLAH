# Dr. Farhan Ullah AI Assistant — Setup & Deployment Guide

## Project Structure

```
dr-farhan-app/
├── backend/
│   ├── app.py              ← Flask server (API + WebSocket)
│   ├── requirements.txt    ← Python dependencies
│   ├── .env.example        ← Environment variable template
│   └── Procfile            ← For Heroku / Gunicorn
└── frontend/
    ├── index.html          ← Main UI
    ├── style.css           ← Premium dark theme
    └── app.js              ← Frontend logic
```

---

## Step 1 — Get Your Anthropic API Key

1. Visit https://console.anthropic.com
2. Sign in → go to **API Keys**
3. Click **Create Key** and copy it

---

## Step 2 — Local Setup

```bash
# Clone / download the project
cd dr-farhan-app/backend

# Create virtual environment
python3 -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Create your .env file
cp .env.example .env
nano .env                          # Paste your API key here
```

Your `.env` should look like:
```
ANTHROPIC_API_KEY=sk-ant-XXXXXXXXXXXX
PORT=5000
FLASK_ENV=development
```

```bash
# Run the server
python app.py
```

Open http://localhost:5000 in your browser.

---

## Step 3 — Deploy to VPS (Ubuntu)

```bash
# On your VPS
sudo apt update && sudo apt install python3-pip python3-venv nginx -y

# Upload project files (from local)
scp -r dr-farhan-app/ user@your-vps-ip:/var/www/

# On VPS — set up the app
cd /var/www/dr-farhan-app/backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
pip install gunicorn gevent gevent-websocket

# Create systemd service
sudo nano /etc/systemd/system/drfarhan.service
```

Paste:
```ini
[Unit]
Description=Dr. Farhan Ullah AI Assistant
After=network.target

[Service]
User=www-data
WorkingDirectory=/var/www/dr-farhan-app/backend
Environment="ANTHROPIC_API_KEY=sk-ant-YOURKEY"
Environment="PORT=5000"
ExecStart=/var/www/dr-farhan-app/backend/venv/bin/gunicorn \
  --worker-class geventwebsocket.gunicorn.workers.GeventWebSocketWorker \
  -w 1 --bind 0.0.0.0:5000 app:app
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable drfarhan
sudo systemctl start drfarhan

# Nginx config
sudo nano /etc/nginx/sites-available/drfarhan
```

Paste:
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/drfarhan /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# SSL with Let's Encrypt
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d yourdomain.com
```

---

## Step 4 — Deploy to Heroku

```bash
# Install Heroku CLI, then:
heroku create dr-farhan-app
heroku config:set ANTHROPIC_API_KEY=sk-ant-YOURKEY
heroku config:set FLASK_ENV=production

# Heroku needs gevent workers
pip install gevent gevent-websocket
echo "gevent>=22.0.0\ngevent-websocket>=0.10.1" >> requirements.txt

git init
git add .
git commit -m "Initial deploy"
heroku git:remote -a dr-farhan-app
git push heroku main
```

---

## Step 5 — Deploy to Vercel (Serverless)

> Note: WebSockets aren't supported on Vercel. Use REST-only mode.

Create `vercel.json` in the backend folder:
```json
{
  "version": 2,
  "builds": [{ "src": "app.py", "use": "@vercel/python" }],
  "routes": [{ "src": "/(.*)", "dest": "app.py" }],
  "env": {
    "ANTHROPIC_API_KEY": "@anthropic_api_key"
  }
}
```

```bash
vercel env add ANTHROPIC_API_KEY
vercel --prod
```

---

## Features Summary

| Feature | Description |
|---------|-------------|
| 🧠 AI Engine | Claude claude-opus-4-5 via Anthropic API |
| ⚡ Real-time | WebSocket streaming for fast responses |
| 📥 Downloads | Auto-detect language → .py/.html/.java/.sh download |
| 🗂️ File History | Sidebar tracks all generated files per session |
| 🎤 Voice | Web Speech API reads responses aloud |
| 📷 Camera | getUserMedia for live camera feed + frame capture |
| 🖥️ Screen Share | getDisplayMedia for screen analysis |
| 👁️ Vision | Send captured frames to Claude for analysis |
| 📋 Copy Code | One-click copy for every code block |

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `ANTHROPIC_API_KEY` | ✅ Yes | Your Anthropic API key |
| `PORT` | No | Server port (default: 5000) |
| `FLASK_ENV` | No | `development` or `production` |
| `SECRET_KEY` | No | Flask session secret |

---

## Troubleshooting

**WebSocket not connecting?**
- Check that your Nginx config includes `proxy_http_version 1.1` and the `Upgrade` headers
- Ensure you're using `wss://` for HTTPS deployments

**API key errors?**
- Verify the key is in your `.env` file (no quotes needed)
- Check Anthropic console for usage/billing limits

**Voice not working?**
- Voice requires HTTPS in Chrome/Edge
- Click the Voice button to toggle ON, then wait for a response
