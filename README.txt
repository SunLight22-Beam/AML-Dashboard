ASIA MEGA LINK - SOLAR DASHBOARD
Framework and idea developed by Aung Kaung Set.

LOCAL FILES
  index.html          dashboard and Google sign-in screen
  history-data.js     historical production and site-register data
  worker.js           Cloudflare Worker: verifies login and protects data/API
  wrangler.jsonc      deploys the Worker and safe static assets to the existing workers.dev URL
  build.mjs           copies only the website files into dist/ for deployment
  functions/          unused Pages prototype; the existing Worker is deployed from worker.js
  Code.gs             read-only Apps Script API used by the live Sheets service
  assets/             charts, fonts, and images

AUTHENTICATION
  Firebase project: solar-dashboard-login. Google sign-in is enabled.
  The Worker verifies Firebase ID tokens and allows only addresses in the
  SOLAR_ALLOWED_EMAILS secret. Both /api and /history-data.js require an approved sign-in.
  Do not deploy only the static files: the history data would then be public.

DEPLOY THE EXISTING CLOUDFLARE WORKER
  From this folder, run:
    node build.mjs
    npx wrangler deploy
  wrangler.jsonc uses the existing Worker name solar-dashboard-private and serves the files in
  dist/ from its existing workers.dev URL. The build excludes Code.gs, the ZIP, and local notes.

WORKER SECRETS
  In Cloudflare Workers & Pages > solar-dashboard-private > Settings > Variables and Secrets,
  add these as encrypted secrets for Production:
    SOLAR_ALLOWED_EMAILS  approved email addresses, separated by commas
    SOLAR_SCRIPT_URL      Apps Script web app URL ending in /exec
    SOLAR_API_KEY         same random key saved in Apps Script Script Properties
  Do not put these secrets in index.html, GitHub, or chat. If no email list is configured, access
  is denied to everyone.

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
  AI features are not included yet.
