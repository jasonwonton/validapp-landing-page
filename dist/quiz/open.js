// Only /app/ receives the site's frame protection and no-cache headers.
// Preserve the challenge identifier, without forwarding unrelated query data.
if (window.top === window) {
    const play = new URL('/app/quiz/', location.origin);
    const code = new URL(location.href).searchParams.get('c');
    if (code) play.searchParams.set('c', code);
    location.replace(play.href);
}
