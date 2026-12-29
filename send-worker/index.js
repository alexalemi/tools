// Short links for send.html: send.ides.club/#four-dice-words-here, or send.ides.club/four-dice-words-here for people typing.
// The words are what keeps a transfer private. After a # they never leave the browser, which carries them across the
// redirect itself, so that is the form send.html hands out. In a path they do reach this worker, which moves them behind a #.
export default {
  fetch(request) {
    const words = new URL(request.url).pathname.replace(/%[0-9a-f]{2}/gi, ' ').toLowerCase().match(/[a-z]+/g);
    return new Response(null, {
      status: 302,
      headers: {
        'Location': 'https://alexalemi.com/tools/send.html' + (words ? '#' + words.join('-') : ''),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  },
};
