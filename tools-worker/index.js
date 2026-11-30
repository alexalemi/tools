// Redirects tools.alexalemi.com/anything to alexalemi.com/tools/anything. Browsers carry any #fragment along.
export default {
  fetch(request) {
    const { pathname, search } = new URL(request.url);
    return Response.redirect('https://alexalemi.com/tools' + pathname + search, 302);
  },
};
