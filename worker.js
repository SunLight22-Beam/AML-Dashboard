const FIREBASE_PROJECT_ID = 'solar-dashboard-login';
const FIREBASE_ISSUER = 'https://securetoken.google.com/' + FIREBASE_PROJECT_ID;
const FIREBASE_KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let signingKeys = null;
let signingKeysExpireAt = 0;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch (error) {
      return json({ error: 'Invalid URL path.' }, 400);
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const access = await authorize(request, env);
      if (!access.ok) return access.response;
      if (url.searchParams.get('session') === '1') return json({ ok: true, email: access.email });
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

async function authorize(request, env) {
  const denied = (message, status = 401) => ({
    ok: false,
    response: json({ error: message }, status, { 'WWW-Authenticate': 'Bearer' })
  });
  const match = String(request.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!match) return denied('Sign in with an approved Google account to continue.');

  let claims;
  try {
    claims = await verifyFirebaseToken(match[1]);
  } catch (error) {
    return denied('Your sign-in could not be verified. Please sign in again.');
  }

  const allowlist = String(env.SOLAR_ALLOWED_EMAILS || '')
    .split(/[;,\n]/).map(email => email.trim().toLowerCase()).filter(Boolean);
  if (!allowlist.length) return denied('The dashboard owner has not configured the approved email list yet.', 503);
  const email = String(claims.email || '').trim().toLowerCase();
  if (!email || claims.email_verified !== true || !allowlist.includes(email)) {
    return denied('This Google account is not on the approved list.', 403);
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
