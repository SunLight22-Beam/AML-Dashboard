ASIA MEGA LINK - SOLAR DASHBOARD
Framework and idea developed by Aung Kaung Set.

LOCAL FILES
  index.html          dashboard and Google sign-in screen
  history-data.js     historical production and site-register data (must be protected when hosted)
  functions/          Cloudflare Pages Functions for authenticated data access
  build.mjs           makes the safe Pages output in dist/ (excludes source files and the ZIP)
  Code.gs             read-only Apps Script API used by the live Sheets service
  assets/             charts, fonts, and images

AUTHENTICATION DESIGN
  The site uses Firebase Authentication for Google sign-in, without Cloudflare Zero Trust.
  Cloudflare Pages Functions verifies each Firebase ID token and allows only addresses in the
  SOLAR_ALLOWED_EMAILS secret. Both /api and /history-data.js require an approved sign-in.
  Do not deploy the folder as a plain static site: that would make the history data public.

FIREBASE
  Firebase project: solar-dashboard-login
  Google sign-in is enabled. The Firebase web config in index.html is client configuration, not
  a password. Add the final Pages hostname under Firebase Authentication > Settings > Authorized
  domains before sign-in can work on that hostname.

CLOUDFLARE PAGES DEPLOYMENT
  Connect the private GitHub repository to a Cloudflare Pages project. Use:
    Build command:       node build.mjs
    Build output folder: dist
    Root directory:     /
  Keep functions/ at the repository root. Pages Functions are required; do not use Direct Upload.
  In Pages > Settings > Variables and Secrets, set these for Production:
    SOLAR_ALLOWED_EMAILS  Secret; comma-separated approved email addresses
    SOLAR_SCRIPT_URL      Secret; Apps Script web app URL ending in /exec
    SOLAR_API_KEY         Secret; same random key saved in Apps Script Script Properties
  Set the Apps Script Script Property SOLAR_API_KEY to the same random key. Do not put these
  server secrets in index.html, GitHub, or chat.

PROTECTED DATA
  The build output contains only files needed to serve the site. The historic dataset is served
  through Pages middleware only after a Firebase ID token has been verified and its email is on
  the allowlist. The live Sheets API is protected by the same check and by the Apps Script key.
  Keep the repository private and do not publish the Site Register CSV separately.

DATA REFRESH
  Apps Script caches production data for 15 seconds and Site Register data for 10 seconds. The
  browser checks every 15 seconds, so a sheet edit should usually appear within about 15-30 seconds.

INSIGHT TAB
  Select a month to view production, compare with the same month a year earlier, and see YIA/AWPT
  highlights and new sites on air. Export figures as CSV or use the browser print dialog to save PDF.
  AI features are not included yet.
