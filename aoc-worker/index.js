// Fetches an Advent of Code input (/year/day) or puzzle (/year/day/puzzle) for lunapad, since adventofcode.com doesn't let other sites' pages read it.
// The session token comes with each request and is passed on to adventofcode.com only: nothing is stored or logged.
const allowed = origin => origin === 'https://alexalemi.com' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (!allowed(origin)) return new Response('forbidden', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Cache-Control': 'no-store' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400' } });
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405, headers });

    const path = /^\/(20\d\d)\/([1-9]|1\d|2[0-5])(\/puzzle)?$/.exec(new URL(request.url).pathname);
    const token = /^Bearer ([0-9a-f]{32,256})$/.exec(request.headers.get('Authorization') || '');
    if (!path) return new Response('ask for /year/day or /year/day/puzzle', { status: 404, headers });
    if (!token) return new Response('that does not look like a session token', { status: 401, headers });

    const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!success) return new Response('slow down', { status: 429, headers });

    try {
      const res = await fetch(`https://adventofcode.com/${path[1]}/day/${path[2]}${path[3] ? '' : '/input'}`, {
        headers: { 'Cookie': `session=${token[1]}`, 'User-Agent': 'lunapad (keeps what it fetches; fetches by hand)' },
        redirect: 'manual',
      });
      if (res.ok && path[3]) {
        const parts = (await res.text()).match(/<article class="day-desc">[\s\S]*?<\/article>(?:\s*<p>Your puzzle answer was[\s\S]*?<\/p>)?/g);
        return parts ? new Response(parts.join('\n'), { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } }) : new Response('no puzzle found on that page', { status: 502, headers });
      }
      if (res.ok) return new Response(await res.text(), { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
      const why = { 400: 'adventofcode.com did not accept the token', 500: 'adventofcode.com had an error: is the token right?', 404: 'that day is not out yet' }[res.status];
      return new Response(why || `adventofcode.com said ${res.status}`, { status: why ? res.status : 502, headers });
    } catch {
      return new Response('adventofcode.com could not be reached', { status: 502, headers });
    }
  },
};
