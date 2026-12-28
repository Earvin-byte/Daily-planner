# Blob Planner

Your personal butler daily planner: day / week / month views, brain dump
sorted by Gemini, short tips from Blob, reminders for tasks due within
7 days. Tasks are saved on your device (localStorage) and work offline;
only Blob's AI brain needs internet.

Stack: Vite front end + one Vercel serverless function (`api/gemini.js`).
The Gemini API key lives **only** in a server environment variable —
never in the code, never in the browser.

## Run locally

```bash
npm install
npm run dev
```

Note: `npm run dev` serves the front end only. The `/api/gemini` function
runs on Vercel (or via `npx vercel dev` with `GEMINI_API_KEY` in `.env`).
Without it, brain dump and tips fall back to local sorting — the app
still works.

## Deploy free (GitHub + Vercel)

1. **Push to GitHub**
   - Create a new empty repo on github.com (e.g. `blob-planner`).
   - In this folder:
     ```bash
     git init
     git add .
     git commit -m "Blob Planner"
     git branch -M main
     git remote add origin https://github.com/YOUR-USERNAME/blob-planner.git
     git push -u origin main
     ```
2. **Import into Vercel**
   - Go to vercel.com, sign in with GitHub.
   - "Add New → Project", pick the `blob-planner` repo.
   - Framework preset: **Vite** (auto-detected). Leave build settings as-is.
3. **Add your Gemini key (server-side)**
   - In the Vercel project: **Settings → Environment Variables**.
   - Name: `GEMINI_API_KEY`, Value: your key from aistudio.google.com.
   - Optional: `GEMINI_MODEL` to override the default model.
   - Never commit the key to GitHub or paste it into any file here.
4. **Deploy** — click Deploy. You get a free `*.vercel.app` link.
5. **Install on your phone** — open the link in Chrome, tap ⋮ →
   "Add to Home screen". It installs like an app (PWA).
6. **Notifications** — open the app, tap **🔔 Notify**, allow permission.
   Blob checks every 3 hours for tasks due within 7 days (best-effort:
   browsers only deliver while the app/browser can run; a true push
   server is a later upgrade).

Every `git push` to `main` auto-redeploys. Cost: $0 on Vercel's free
tier + Gemini free quota. Google Play ($25 one-time) is only needed if
you later sell it there.

## Files

- `src/main.js` — whole app UI, localStorage tasks, views, reminders
- `src/style.css` — palette: `#040811` base, `#1B54FF` blue, `#83F9FF` cyan, `#FEB122` amber, white
- `api/gemini.js` — serverless Gemini proxy (brain dump sort + tips)
- `public/manifest.webmanifest`, `public/sw.js` — PWA install + offline shell
