// Short links for the tools people share by link: send.ides.club/#four-dice-words-here, and the same for call and pad.
// Also takes send.ides.club/four-dice-words-here, for people typing.
// The words are what keeps a transfer, call or pad private. After a # they never leave the browser, which carries them across
// the redirect itself, so that is the form the pages hand out. In a path they do reach this worker, which moves them behind a #.
const PAGES = {
  'send.ides.club': 'https://alexalemi.com/tools/send.html',
  'call.ides.club': 'https://alexalemi.com/tools/call.html',
  'pad.ides.club': 'https://alexalemi.com/tools/txtpad/',
};

export default {
  fetch(request) {
    const { hostname, pathname } = new URL(request.url);
    if (!Object.hasOwn(PAGES, hostname)) return new Response('not found', { status: 404 });
    const words = pathname.replace(/%[0-9a-f]{2}/gi, ' ').toLowerCase().match(/[a-z]+/g);
    return new Response(null, {
      status: 302,
      headers: {
        'Location': PAGES[hostname] + (words ? '#' + words.join('-') : ''),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  },
};
