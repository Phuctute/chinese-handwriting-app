/**
 * Cloudflare Worker CORS Proxy + Key Rotation for SenseNova API
 * Deploy on Cloudflare Workers -> Settings -> Variables -> Add Secret:
 *   SENSENOVA_KEYS = "sk-key1,sk-key2,..." (comma-separated)
 */
const TARGET_URL = 'https://token.sensenova.ai/v1/chat/completions';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400'
};

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      });
    }

    const rawKeys = (env.SENSENOVA_KEYS || '')
      .split(/[\s,]+/)
      .map(k => k.trim())
      .filter(Boolean);

    const authHeader = request.headers.get('Authorization') || '';
    const clientKey = authHeader.replace(/^Bearer\s+/i, '').trim();
    const keys = rawKeys.length ? rawKeys : (clientKey ? [clientKey] : []);

    if (!keys.length) {
      return new Response(JSON.stringify({ error: 'No SenseNova API keys configured' }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      });
    }

    const bodyText = await request.text();
    const startIdx = Math.floor(Math.random() * keys.length);
    let lastStatus = 502;
    let lastBody = '{"error":"All keys failed"}';

    for (let i = 0; i < keys.length; i++) {
      const key = keys[(startIdx + i) % keys.length];
      try {
        const resp = await fetch(TARGET_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${key}`
          },
          body: bodyText
        });
        lastStatus = resp.status;
        lastBody = await resp.text();
        if (resp.ok || (resp.status >= 400 && resp.status < 429 && resp.status !== 401 && resp.status !== 403)) {
          return new Response(lastBody, {
            status: resp.status,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
          });
        }
      } catch (err) {
        lastBody = JSON.stringify({ error: err.message });
      }
    }

    return new Response(lastBody, {
      status: lastStatus,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
  }
};
