// Short-lived Cloudflare TURN credentials for Trà đá Vân Trì lobby calls.
// Secrets stay in Supabase Edge Function environment; client receives only temporary ICE credentials.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

function getPublishableKey(): string {
  const legacy = Deno.env.get('SUPABASE_ANON_KEY');
  if (legacy) return legacy;
  const raw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (!raw) return '';
  try {
    const keys = JSON.parse(raw);
    if (typeof keys === 'string') return keys;
    if (keys && typeof keys === 'object') {
      const preferred = keys.default || Object.values(keys)[0];
      if (typeof preferred === 'string') return preferred;
      if (preferred && typeof preferred === 'object') return String((preferred as Record<string, unknown>).api_key || '');
    }
  } catch (_) {
    return raw;
  }
  return '';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseKey = getPublishableKey();
  const turnKeyId = Deno.env.get('TURN_KEY_ID');
  const turnKeySecret = Deno.env.get('TURN_KEY_API_TOKEN');
  if (!supabaseUrl || !supabaseKey) return json({ error: 'Missing Supabase function configuration' }, 500);
  if (!turnKeyId || !turnKeySecret) return json({ error: 'TURN is not configured' }, 503);

  let token = '';
  try {
    const body = await req.json();
    token = String(body?.p_token || '');
  } catch (_) {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  if (token.length < 32 || token.length > 256) return json({ error: 'Invalid lobby session token' }, 401);

  const authResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/pz_lobby_voice_auth`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    },
    body: JSON.stringify({ p_token: token }),
  });
  if (!authResponse.ok) return json({ error: 'Lobby session could not be verified' }, 401);
  const actor = await authResponse.json().catch(() => null);
  if (actor?.status !== 'ok' || !actor?.member_id) return json({ error: 'Lobby session expired' }, 401);

  const turnResponse = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnKeyId)}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${turnKeySecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ttl: 3600, customIdentifier: `pz-lobby-${actor.member_id}` }),
    },
  );
  if (!turnResponse.ok) return json({ error: 'TURN credential generation failed' }, 502);
  const turnData = await turnResponse.json().catch(() => null);
  if (!Array.isArray(turnData?.iceServers) || !turnData.iceServers.length) {
    return json({ error: 'TURN returned an invalid ICE server list' }, 502);
  }
  return json({ iceServers: turnData.iceServers, ttl: 3600 });
});
