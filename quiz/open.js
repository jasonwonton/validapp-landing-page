// The existing /app/ header rule protects the game against framing. A previously
// installed app shell may still own every navigation under that path.
async function protectGuestNavigation(url) {
    const workers = navigator.serviceWorker;
    if (!workers) return;
    const parent = await workers.getRegistration(url);
    if (!parent || new URL(parent.scope).pathname !== '/app/') return;
    const guest = await workers.register('/app/quiz/network.js', {scope: '/app/quiz/'});
    if (guest.active?.state === 'activated') return;
    const worker = guest.installing || guest.waiting || guest.active;
    if (!worker) return;
    await new Promise(resolve => {
        const done = () => {
            if (!['activated', 'redundant'].includes(worker.state)) return;
            worker.removeEventListener('statechange', done);
            resolve();
        };
        worker.addEventListener('statechange', done);
        done();
    });
}

if (window.top === window) {
    const play = new URL('/app/quiz/', location.origin);
    const code = new URL(location.href).searchParams.get('c');
    if (new URL(location.href).searchParams.get('web') === '1') play.searchParams.set('web','1');
    if (code) play.searchParams.set('c', code);
    // A blocked registration must never strand a player on the handoff page.
    await Promise.race([protectGuestNavigation(play.href).catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 2500))]);
    location.replace(play.href);
}
