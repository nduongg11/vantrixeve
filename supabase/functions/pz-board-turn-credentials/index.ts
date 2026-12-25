// Issues short-lived Cloudflare TURN ICE servers only to a valid PEAKZONE guest session.
// The Cloudflare TURN key secret is kept in Supabase Edge Function secrets and never sent to clients.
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

  let token = '', roomId = '';
  try {
    const body = await req.json();
    token = String(body?.p_token || '');
    roomId = String(body?.p_room_id || '');
  } catch (_) {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  if (token.length < 32 || token.length > 256 || !/^[0-9a-f-]{36}$/i.test(roomId)) {
    return json({ error: 'Invalid guest token or room ID' }, 401);
  }

  // The guest token is checked by the same database-side session validator used by board-room RPCs.
  const authResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/pz_board_voice_auth`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    },
    body: JSON.stringify({ p_token: token, p_room_id: roomId }),
  });
  if (!authResponse.ok) return json({ error: 'Guest session could not be verified' }, 401);
  const actor = await authResponse.json().catch(() => null);
  if (actor?.status !== 'ok' || !actor?.member_id) return json({ error: 'Guest session expired' }, 401);

  const turnResponse = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnKeyId)}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${turnKeySecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ttl: 3600, customIdentifier: `pz-${actor.member_id}` }),
    },
  );
  if (!turnResponse.ok) {
    // Do not leak Cloudflare response bodies or secrets into the public client response.
    return json({ error: 'TURN credential generation failed' }, 502);
  }
  const turnData = await turnResponse.json().catch(() => null);
  if (!Array.isArray(turnData?.iceServers) || !turnData.iceServers.length) {
    return json({ error: 'TURN returned an invalid ICE server list' }, 502);
  }
  return json({ iceServers: turnData.iceServers, ttl: 3600 });
});
