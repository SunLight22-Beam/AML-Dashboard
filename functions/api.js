const CALLBACK_RE = /^amlSolar_[A-Za-z0-9_]{1,40}$/;

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
  }

  if (!env.SOLAR_SCRIPT_URL || !env.SOLAR_API_KEY) {
    return json({ error: 'The live data service is not configured.' }, 503);
  }

  const incoming = new URL(request.url);
  const callback = incoming.searchParams.get('callback') || '';
  const month = incoming.searchParams.get('month') || '';
  if (callback && !CALLBACK_RE.test(callback)) return json({ error: 'Invalid callback.' }, 400);
  if (month && !/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4}$/.test(month)) {
    return json({ error: 'Invalid month.' }, 400);
  }

  let upstream;
  try {
    upstream = new URL(env.SOLAR_SCRIPT_URL);
  } catch {
    return json({ error: 'The live data service URL is invalid.' }, 500);
  }
  if (upstream.protocol !== 'https:' || upstream.hostname !== 'script.google.com' || !upstream.pathname.startsWith('/macros/s/')) {
    return json({ error: 'The live data service URL is not an Apps Script web app URL.' }, 500);
  }

  if (callback) upstream.searchParams.set('callback', callback);
  if (month) upstream.searchParams.set('month', month);
  upstream.searchParams.set('key', env.SOLAR_API_KEY);

  try {
    const result = await fetch(upstream.toString(), { headers: { Accept: 'application/json, application/javascript' } });
    const body = await result.text();
    return new Response(body, {
      status: result.status,
      headers: {
        'Content-Type': callback ? 'application/javascript; charset=utf-8' : 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch {
    return json({ error: 'Could not reach Google Apps Script.' }, 502);
  }
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' }
  });
}
