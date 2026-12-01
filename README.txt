ASIA MEGA LINK - SOLAR DASHBOARD
Framework and idea developed by Aung Kaung Set.

LOCAL FILES
  index.html          dashboard and Google sign-in screen
  reporting.js        deterministic monthly/daily report calculations
  pptx-renderer.js    editable slide and native chart renderer
  history-data.js     historical production and site-register data
  worker.js           Cloudflare Worker: verifies login and protects data/API
  wrangler.jsonc      deploys the Worker and safe static assets to the existing workers.dev URL
  build.mjs           builds the site and bundles the local PptxGenJS browser library into dist/
  package.json        pinned PptxGenJS dependency and build command
  functions/          unused Pages prototype; the existing Worker is deployed from worker.js
  Code.gs             read-only Apps Script API used by the live Sheets service
  assets/             charts, fonts, and images

AUTHENTICATION
  Firebase project: solar-dashboard-login. Google sign-in is enabled.
  The Worker verifies Firebase ID tokens and requires a verified Google account.
  Any Google account holder with the website URL can view the dashboard. Both /api and
  /history-data.js require a signed-in Google account.
  Do not deploy only the static files: the history data would then be public.

DEPLOY THE EXISTING CLOUDFLARE WORKER
  From this folder, run:
    npm ci
    npm run build
    npx wrangler deploy
  wrangler.jsonc uses the existing Worker name solar-dashboard-private and serves the files in
  dist/ from its existing workers.dev URL. The build excludes Code.gs, the ZIP, and local notes.

WORKER SECRETS
  In Cloudflare Workers & Pages > solar-dashboard-private > Settings > Variables and Secrets,
  add these as encrypted secrets for Production:
    SOLAR_SCRIPT_URL      Apps Script web app URL ending in /exec
    SOLAR_API_KEY         same random key saved in Apps Script Script Properties
  Do not put these secrets in index.html, GitHub, or chat. The old SOLAR_ALLOWED_EMAILS secret is
  no longer used by the code.

AI POWERPOINT STUDIO
  Add GEMINI_API_KEY as an encrypted Production secret in the existing Worker settings.
  Optional plain-text variable GEMINI_MODEL overrides the default gemini-3.8-flash model.
  The outline endpoint is POST /api/ai/outline and requires the existing verified Google sign-in.
  It reads the selected month and prior month from Apps Script, computes totals/comparisons in
  reporting.js, then sends only selected report facts to Gemini. It does not send the full sheet
  or Site Register. AI prose is checked for unsupported numeric claims and causal language;
  charts, tables, and metrics are inserted from the deterministic report, and evidence IDs validated.

  PowerPoint files are generated in the browser as editable text, tables, shapes, and native charts
  using PptxGenJS. Drafts and replaceable images are saved in that browser's local storage; they do
  not sync between browsers or devices. PDF export opens the browser's Print / Save as PDF dialog.
  AI outline requests have a best-effort per-Worker-process limit of six per 15 minutes.

FIREBASE DOMAIN
  Add the site's hostname (without https:// or a trailing slash) in Firebase Authentication >
  Settings > Authorized domains. The Google sign-in button uses the Firebase web SDK.

PROTECTED DATA
  Static assets are served directly. Requests for /history-data.js and /api run through worker.js
  first and require an approved Firebase account. The live Sheets API also requires the Apps Script
  key. Keep the GitHub repository private and do not publish the Site Register CSV separately.

DATA REFRESH
  Apps Script caches production data for 15 seconds and Site Register data for 10 seconds. The
  browser checks every 15 seconds, so a sheet edit should usually appear within about 15-30 seconds.

INSIGHT TAB
  Select a month to view production, compare with the same month a year earlier, and see YIA/AWPT
  highlights and new sites on air. Export figures as CSV or use the browser print dialog to save PDF.
  AI PowerPoint Studio lets a signed-in user select a reporting month and sites, generate an AI
  outline, edit/reorder slides, replace images, adjust chart data, save a local draft, and export
  PPTX or PDF. Review AI wording and source figures before sharing a report.
