const FIREBASE_PROJECT_ID = 'solar-dashboard-login';
const FIREBASE_AUTH_ORIGIN = 'https://' + FIREBASE_PROJECT_ID + '.firebaseapp.com';
const FIREBASE_ISSUER = 'https://securetoken.google.com/' + FIREBASE_PROJECT_ID;
const FIREBASE_KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
import './reporting.js';
let signingKeys = null;
let signingKeysExpireAt = 0;
const aiUsage = new Map();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch (error) {
      return json({ error: 'Invalid URL path.' }, 400);
    }
    if (pathname.startsWith('/__/auth/') || pathname === '/__/firebase/init.json') {
      return proxyFirebaseAuth(request, pathname);
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const access = await authorize(request, env);
      if (!access.ok) return access.response;
      if (url.searchParams.get('session') === '1') return json({ ok: true, email: access.email });
      if (pathname === '/api/ai/outline') return generateOutline(request, env, access.email);
      return liveData(request, env);
    }
    if (pathname === '/history-data.js') {
      const access = await authorize(request, env);
      if (!access.ok) return access.response;
      return env.ASSETS.fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

async function proxyFirebaseAuth(request, pathname) {
  const upstream = new URL(pathname + new URL(request.url).search, FIREBASE_AUTH_ORIGIN);
  try {
    return await fetch(new Request(upstream.toString(), request));
  } catch (error) {
    return json({ error: 'Could not reach Firebase sign-in service.' }, 502);
  }
}

async function generateOutline(request, env, email) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  if (!env.GEMINI_API_KEY) return json({ error: 'The AI service is not configured.' }, 503);
  if (!env.SOLAR_SCRIPT_URL || !env.SOLAR_API_KEY) return json({ error: 'The live data service is not configured.' }, 503);

  const limited = checkAiRateLimit(email);
  if (!limited.allowed) return json({ error: 'AI outline limit reached. Try again after the cooldown.' }, 429, { 'Retry-After': String(limited.retryAfter) });

  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 24000) return json({ error: 'The outline request is too large.' }, 413);
  let input;
  try {
    const raw = await request.text();
    if (raw.length > 24000) return json({ error: 'The outline request is too large.' }, 413);
    input = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON request.' }, 400);
  }
  const year = Number(input.year), month = Number(input.month), slideCount = Number(input.slideCount);
  const sites = Array.isArray(input.sites) ? [...new Set(input.sites.map(value => String(value).trim()).filter(Boolean))] : [];
  const style = ['aml', 'executive', 'technical'].includes(input.style) ? input.style : 'aml';
  if (!Number.isInteger(year) || year < 2022 || year > 2035 || !Number.isInteger(month) || month < 1 || month > 12) return json({ error: 'Choose a valid reporting year and month.' }, 400);
  if (!Number.isInteger(slideCount) || slideCount < 5 || slideCount > 16) return json({ error: 'Choose between 5 and 16 slides.' }, 400);
  if (!sites.length || sites.length > 40 || sites.some(site => site.length > 100)) return json({ error: 'Select between 1 and 40 sites.' }, 400);

  try {
    const base = await appsScriptUrl(env);
    const general = await fetchSheetData(base, env, '');
    if (!Array.isArray(general.monthly) || !general.monthly.length) throw new Error('The monthly dashboard source is unavailable.');
    const history = await loadHistory(env);
    const availableSites = [...new Set(dashboardSiteNames(general.monthly).concat(Object.keys(history.sites || {})))];
    const normalizedAvailable = new Map(availableSites.map(name => [name.toLowerCase(), name]));
    const canonicalSites = sites.map(name => normalizedAvailable.get(name.toLowerCase()));
    if (canonicalSites.some(name => !name)) return json({ error: 'One or more selected sites are no longer on the dashboard. Refresh the page and select them again.' }, 400);

    const period = { year, month };
    const prior = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
    const currentRows = year >= 2026 ? await fetchSheetRows(base, env, period) : [];
    const previousRows = prior.year >= 2026 ? await fetchSheetRows(base, env, prior) : [];
    const asOfDate = /^\d{4}-\d{2}-\d{2}$/.test(String(general.dataUpdated || '')) ? general.dataUpdated : new Date().toISOString().slice(0, 10);
    const registerOnAir = registerOnAirDates(general.register || []);
    const siteInputs = canonicalSites.map(name => ({ name, onAirDate: registerOnAir.get(name.toLowerCase()) || '' }));
    const report = globalThis.SolarReporting.buildReport({
      year, month, sites: siteInputs, rows: currentRows, previousRows, history,
      source: `${monthName(month)}-${year}`,
      previousSource: `${monthName(prior.month)}-${prior.year}`,
      currentHistoryOnly: year < 2026, previousHistoryOnly: prior.year < 2026,
      sourceUpdatedAt: general.updated || null, asOfDate
    });
    if (!report.summary.sitesWithData) return json({ error: 'No selected site has data for this reporting month.' }, 422);

    const outline = await requestGeminiOutline(env, report, slideCount, style);
    const valid = validateOutline(outline, report, slideCount);
    return json({ report, outline: valid, generatedAt: new Date().toISOString(), model: env.GEMINI_MODEL || 'gemini-3.8-flash' });
  } catch (error) {
    const message = String(error && error.message || error);
    return json({ error: message.slice(0, 260) }, /AI provider|Gemini/i.test(message) ? 502 : 422);
  }
}

function checkAiRateLimit(email) {
  const now = Date.now(), windowMs = 15 * 60 * 1000, limit = 6;
  const key = String(email || '').toLowerCase();
  const entry = aiUsage.get(key) || { since: now, count: 0 };
  if (now - entry.since >= windowMs) { entry.since = now; entry.count = 0; }
  if (entry.count >= limit) return { allowed: false, retryAfter: Math.max(1, Math.ceil((windowMs - (now - entry.since)) / 1000)) };
  entry.count++;
  aiUsage.set(key, entry);
  if (aiUsage.size > 1000) for (const [user, data] of aiUsage) if (now - data.since >= windowMs) aiUsage.delete(user);
  return { allowed: true };
}

function monthName(month) {
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1];
}

function dashboardSiteNames(rows) {
  const headers = rows[0] || [], counts = new Map(), seen = new Map(), result = [];
  headers.forEach((value, index) => { const name = String(value || '').trim(); if (index >= 2 && name) counts.set(name, (counts.get(name) || 0) + 1); });
  headers.forEach((value, index) => {
    const name = String(value || '').trim();
    if (index < 2 || !name) return;
    const occurrence = (seen.get(name) || 0) + 1; seen.set(name, occurrence);
    result.push((counts.get(name) || 0) > 1 ? name + ' #' + occurrence : name);
  });
  return result;
}

function registerOnAirDates(rows) {
  const dates = new Map();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const date = String(row[13] || '').trim();
    const names = [row[1], row[3]].map(value => String(value || '').trim().toLowerCase()).filter(Boolean);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    names.forEach(name => { if (!dates.has(name) || date < dates.get(name)) dates.set(name, date); });
  }
  return dates;
}

async function appsScriptUrl(env) {
  let url;
  try { url = new URL(env.SOLAR_SCRIPT_URL); } catch { throw new Error('The live data service URL is invalid.'); }
  if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' || !url.pathname.startsWith('/macros/s/')) throw new Error('The live data service URL is not a valid Apps Script web app URL.');
  return url;
}

async function fetchSheetData(base, env, month) {
  const url = new URL(base);
  url.searchParams.set('key', env.SOLAR_API_KEY);
  if (month) url.searchParams.set('month', `${monthName(month.month)}-${month.year}`);
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error('Google Sheets returned HTTP ' + response.status + '.');
  const data = await response.json();
  if (data && data.error) throw new Error('Google Sheets error: ' + String(data.error).slice(0, 180));
  return data;
}

async function fetchSheetRows(base, env, period) {
  const data = await fetchSheetData(base, env, period);
  return Array.isArray(data.rows) ? data.rows : [];
}

async function loadHistory(env) {
  const response = await env.ASSETS.fetch(new Request('https://solar-dashboard-assets/history-data.js'));
  if (!response.ok) throw new Error('Saved production history is unavailable.');
  const code = await response.text();
  const prefix = 'window.HIST=';
  const start = code.indexOf(prefix);
  const end = code.lastIndexOf(';');
  if (start < 0 || end <= start) throw new Error('Saved production history could not be read.');
  try { return JSON.parse(code.slice(start + prefix.length, end)); }
  catch { throw new Error('Saved production history contains invalid data.'); }
}

async function requestGeminiOutline(env, report, slideCount, style) {
  const evidence = report.sites.map(site => ({
    site: site.site, onAirDate: site.onAirDate || null, totalKwh: site.totalKwh,
    previousMonth: site.previousMonth.totalKwh, monthOverMonth: site.monthOverMonth,
    readingDays: site.readingDays, expectedDays: site.expectedDays,
    missingDates: site.missingDates, invalidDates: site.invalidDates,
    rank: site.rank, sources: [site.evidence.currentSheet, site.evidence.previousSheet]
  }));
  const facts = evidence.map((site, index) => ({ id: `site-${index + 1}`, site: site.site, totalKwh: site.totalKwh, comparison: site.monthOverMonth, missingDays: site.missingDates.length, rank: site.rank }));
  const payload = {
    period: report.period,
    summary: report.summary,
    facts,
    style,
    slideCount,
    layouts: ['cover', 'summary', 'kpis', 'trend', 'comparison', 'finding', 'recommendations', 'closing']
  };
  const schema = {
    type: 'OBJECT', properties: {
      title: { type: 'STRING' },
      slides: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
        layout: { type: 'STRING', enum: ['cover', 'summary', 'kpis', 'trend', 'comparison', 'finding', 'recommendations', 'closing'] },
        title: { type: 'STRING' }, subtitle: { type: 'STRING' }, body: { type: 'STRING' }, imageIdea: { type: 'STRING' },
        bullets: { type: 'ARRAY', items: { type: 'STRING' } }, evidenceIds: { type: 'ARRAY', items: { type: 'STRING' } }
      }, required: ['layout', 'title', 'subtitle', 'body', 'imageIdea', 'bullets', 'evidenceIds'] } }
    }, required: ['title', 'slides']
  };
  const model = env.GEMINI_MODEL || 'gemini-3.8-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const prompt = `Create an executive solar-monitoring slide outline. Use only supplied verified facts. Do not invent numbers, causes, equipment failures, or claims. Do not put numbers or site names into generated prose; the application adds verified figures, site names, tables, and charts itself. Each data-specific bullet must cite one or more supplied evidence IDs. Recommendations must be investigative steps, not root-cause conclusions. Suggest a concise, replaceable image concept for each slide in imageIdea, without generating the image. Use exactly ${slideCount} slides, with a cover first and closing last. Vary layouts where useful. Keep prose concise and suitable for management. Data: ${JSON.stringify(payload)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: 6000 } }),
    signal: AbortSignal.timeout(35000)
  });
  if (!response.ok) {
    let detail = '';
    try {
      const raw = await response.text();
      const failure = JSON.parse(raw);
      detail = failure && failure.error && failure.error.message || failure && failure.message || raw;
    } catch {
      detail = 'Google returned a non-JSON error response.';
    }
    detail = String(detail || 'No error details returned.').replace(/\b(?:AIza|AQ\.)[A-Za-z0-9._-]{10,}\b/g, '[redacted key]').replace(/[\r\n\t]+/g, ' ').slice(0, 360);
    throw new Error('Gemini provider returned HTTP ' + response.status + ': ' + detail);
  }
  const body = await response.json();
  const text = body && body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts && body.candidates[0].content.parts[0] && body.candidates[0].content.parts[0].text;
  if (!text) throw new Error('Gemini provider returned no outline.');
  try { return JSON.parse(text); } catch { throw new Error('Gemini provider returned an invalid outline.'); }
}

function validateOutline(outline, report, slideCount) {
  if (!outline || typeof outline.title !== 'string' || !Array.isArray(outline.slides) || outline.slides.length !== slideCount) throw new Error('AI outline failed schema validation. Try generating it again.');
  const known = new Set(report.sites.map((_, index) => `site-${index + 1}`));
  const layouts = new Set(['cover', 'summary', 'kpis', 'trend', 'comparison', 'finding', 'recommendations', 'closing']);
  const result = { title: outline.title.slice(0, 180), slides: outline.slides.map((slide, index) => {
    if (!slide || !layouts.has(slide.layout) || typeof slide.title !== 'string') throw new Error('AI outline contains an invalid slide.');
    const evidenceIds = Array.isArray(slide.evidenceIds) ? [...new Set(slide.evidenceIds.map(String))] : [];
    if (evidenceIds.some(id => !known.has(id))) throw new Error('AI outline references evidence that is not in the report.');
    const bullets = Array.isArray(slide.bullets) ? slide.bullets.slice(0, 5).map(value => String(value).slice(0, 240)) : [];
    if (index > 0 && (slide.body || bullets.length) && evidenceIds.length === 0 && ['finding', 'recommendations', 'summary'].includes(slide.layout)) throw new Error('AI outline is missing evidence references.');
    const imageIdea = String(slide.imageIdea || '').slice(0, 180);
    const words = [outline.title, slide.title, slide.subtitle, slide.body, imageIdea, ...bullets].join(' ').replaceAll(String(report.period.year), '');
    if (/\d/.test(words)) throw new Error('AI outline included a numeric claim in prose. Regenerate the outline.');
    if (/\b(failure|failed|fault|malfunction|broken|damaged|defect|caused by|due to)\b/i.test(words)) throw new Error('AI outline inferred a cause or equipment failure. Regenerate the outline.');
    return { layout: slide.layout, title: slide.title.slice(0, 160), subtitle: String(slide.subtitle || '').slice(0, 200), body: String(slide.body || '').slice(0, 900), imageIdea, bullets, evidenceIds };
  }) };
  if (result.slides[0].layout !== 'cover' || result.slides[result.slides.length - 1].layout !== 'closing') throw new Error('AI outline must start with a cover and end with a closing slide.');
  return result;
}

async function authorize(request, env) {
  const denied = (message, status = 401) => ({
    ok: false,
    response: json({ error: message }, status, { 'WWW-Authenticate': 'Bearer' })
  });
  const match = String(request.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!match) return denied('Sign in with a Google account to continue.');

  let claims;
  try {
    claims = await verifyFirebaseToken(match[1]);
  } catch (error) {
    return denied('Your sign-in could not be verified. Please sign in again.');
  }

  const email = String(claims.email || '').trim().toLowerCase();
  if (!email || claims.email_verified !== true) {
    return denied('Use a verified Google account to view the dashboard.', 403);
  }
  return { ok: true, email };
}

async function liveData(request, env) {
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
  if (!env.SOLAR_SCRIPT_URL || !env.SOLAR_API_KEY) return json({ error: 'The live data service is not configured.' }, 503);

  const incoming = new URL(request.url);
  const month = incoming.searchParams.get('month') || '';
  if (month && !/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4}$/.test(month)) {
    return json({ error: 'Invalid month.' }, 400);
  }

  let upstream;
  try {
    upstream = new URL(env.SOLAR_SCRIPT_URL);
  } catch (error) {
    return json({ error: 'The live data service URL is invalid.' }, 500);
  }
  if (upstream.protocol !== 'https:' || upstream.hostname !== 'script.google.com' || !upstream.pathname.startsWith('/macros/s/')) {
    return json({ error: 'The live data service URL is not an Apps Script web app URL.' }, 500);
  }
  if (month) upstream.searchParams.set('month', month);
  upstream.searchParams.set('key', env.SOLAR_API_KEY);

  try {
    const result = await fetch(upstream.toString(), { headers: { Accept: 'application/json' } });
    const body = await result.text();
    return new Response(body, {
      status: result.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (error) {
    return json({ error: 'Could not reach Google Apps Script.' }, 502);
  }
}

async function verifyFirebaseToken(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const header = JSON.parse(decodeText(parts[0]));
  const claims = JSON.parse(decodeText(parts[1]));
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported token');

  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== FIREBASE_PROJECT_ID || claims.iss !== FIREBASE_ISSUER ||
      !claims.sub || claims.exp <= now || claims.iat > now + 60) {
    throw new Error('Invalid token claims');
  }

  const key = await getSigningKey(header.kid);
  if (!key) throw new Error('Unknown signing key');
  const cryptoKey = await crypto.subtle.importKey(
    'jwk', key, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', cryptoKey, decodeBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1])
  );
  if (!valid) throw new Error('Invalid signature');
  return claims;
}

async function getSigningKey(kid) {
  if (!signingKeys || Date.now() >= signingKeysExpireAt) {
    const response = await fetch(FIREBASE_KEYS_URL);
    if (!response.ok) throw new Error('Could not load Firebase signing keys');
    const data = await response.json();
    signingKeys = data.keys || [];
    const cacheHeader = response.headers.get('Cache-Control') || '';
    const maxAge = Number((cacheHeader.match(/max-age=(\d+)/i) || [])[1]) || 3600;
    signingKeysExpireAt = Date.now() + Math.min(maxAge, 21600) * 1000;
  }
  return signingKeys.find(key => key.kid === kid) || null;
}

function decodeBytes(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}

function decodeText(value) {
  return new TextDecoder().decode(decodeBytes(value));
}

function json(value, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      ...extraHeaders
    }
  });
}
