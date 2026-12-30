// Both signed-in readers and guests can request pictures. The Data API
// enforces the same post RLS on every request, before Storage is contacted.
const origin = Deno.env.get('SUPABASE_URL')!;
const published = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}').default
  || Deno.env.get('SUPABASE_ANON_KEY')!;
const secret = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default
  || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const objectName = new RegExp('^' + uuid + '/' + uuid + '[.]webp$');
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-region, traceparent, tracestate, baggage',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
};
const reject = (status=404) => new Response(null, { status, headers });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return reject(204);
  if (req.method !== 'POST') return reject(405);
  if (Number(req.headers.get('content-length')) > 512) return reject(413);
  try {
    const payload = await req.json().catch(() => null);
    const path = payload?.path;
    if (typeof path !== 'string' || path.length !== 78 || !objectName.test(path)) return reject();
    const postId = path.split('/')[0];

    if (payload.ticket !== undefined) {
      // A short-lived, post-specific, revocable ticket authorizes only
      // the photos attached to the exact version just unlocked.
      const ticket = payload.ticket;
      if (typeof ticket !== 'string' || !/^[0-9a-f]{64}$/.test(ticket)) return reject();
      const result = await fetch(origin + '/rest/v1/rpc/diary_photo_allowed', {
        method: 'POST', redirect: 'error',
        headers: { apikey: published, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_path: path, p_ticket: ticket }),
      });
      if (!result.ok || await result.json() !== true) return reject();
    } else {
      const caller = new Headers({ apikey: published });
      const auth = req.headers.get('Authorization');
      if (auth && auth !== 'Bearer ' + published) caller.set('Authorization', auth);
      const result = await fetch(origin + '/rest/v1/diary_posts?select=images&id=eq.' + postId, {
        headers: caller, redirect: 'error',
      });
      if (!result.ok) return reject();
      const rows = await result.json();
      if (rows.length !== 1 || !Array.isArray(rows[0]?.images) || !rows[0].images.includes(path)) return reject();
    }

    // Retrieve exactly the authorized, immutable WebP object. No storage URL,
    // signed access token or upstream cache header is exposed to the browser.
    const asset = await fetch(origin + '/storage/v1/object/diary-images/' + path, {
      headers: { apikey: secret }, redirect: 'error',
    });
    if (!asset.ok || !asset.body || asset.headers.get('content-type')?.split(';')[0] !== 'image/webp') return reject();
    return new Response(asset.body, {
      headers: { ...headers, 'Content-Type': 'application/octet-stream' },
    });
  } catch {
    return reject(503);
  }
});
