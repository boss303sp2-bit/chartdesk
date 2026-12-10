# ChartDesk

A TradingView-style charting terminal for SPX/SPY with a SPY options chain, stop/target risk management,
a trade journal and Schwab connectivity. One codebase, three ways to run it:

| Where | What you get | How it's built |
|---|---|---|
| Windows | A real installer (`ChartDesk_x.y.z_x64-setup.exe`) | GitHub Actions → **Desktop app** workflow |
| iPhone / Android | Installable web app (Safari → Share → **Add to Home Screen**) | GitHub Actions → **Web app** workflow (GitHub Pages) |
| Any browser | Same web app | Same GitHub Pages link |

It starts on **sample prices** and **practice orders**. Switch to live data in **Settings → Data source** once the
Schwab helper is running.

## One-time GitHub setup

1. Create a repository and upload this folder (or let Claude push it).
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. Push to `main`. The **Web app** workflow publishes to `https://<your-username>.github.io/<repo>/`.
4. **Actions → Desktop app → Run workflow.** When it finishes, the Windows installer is under **Releases**.

## Schwab live data (Windows PC)

1. Get approved for **Trader API – Individual** at developer.schwab.com and create an app with callback URL
   `https://127.0.0.1:8182`.
2. Install Python 3.11+ from python.org.
3. In the `server` folder:
   ```
   pip install -r requirements.txt
   copy config.example.json config.json   (then paste your App Key and Secret into it)
   python helper.py --debug
   ```
   A browser opens for the Schwab login the first time. Schwab asks you to log in again about every 7 days.
4. In ChartDesk: **Settings (gear) → Data source → Schwab**. The helper address is `http://localhost:8787`.
5. Optional: **Send real orders to Schwab**. Every order then asks you to confirm before it is sent.

On iPhone, the phone needs to reach the helper on your PC. The simplest way is **Tailscale** (free) on both
devices; then set the helper address to `http://<pc-name>:8787` and start the helper with `--host 0.0.0.0`.

> The helper is a first draft and has not yet been run against a live Schwab account. Stops on SPX/SPY levels
> are watched by the app, so they only work while ChartDesk and the helper are running.

## Develop locally (optional)

```
npm install
npm run dev            # web app at http://localhost:1420
npm run tauri dev      # desktop app (needs Rust: https://rustup.rs)
```

## Project layout

```
src/core/        data feeds, bars & sessions, indicators, options & Greeks, risk & journal, alerts, app state
src/chart/       chart engine (Lightweight Charts + overlay canvas) and the 33 drawing tools
src/components/  React UI: top bar, toolbars, chart view, panels, order ticket, dialogs
src-tauri/       Windows desktop shell
server/          Schwab helper (Python)
.github/         build workflows
```

## Not done yet

- Multi-chart layouts (2–4 charts) from the single-page version
- Pine-style scripting, screener, news, economic calendar
- Native iPhone app (needs a Mac or an Apple developer account; the web app covers it for now)
