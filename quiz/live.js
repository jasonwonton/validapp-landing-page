// One open connection to a live match, for any game. The game supplies what to do with each
// view; this keeps the line up. The contract is docs/architecture/live-rooms.md in six7.
const OVER = 1000, ELSEWHERE = 4000, AGAIN = 4001, GONE = 4004, BUSY = 4009;
// DEALING: before a match the room may still be asking our server, for up to eight seconds.
const OPENING = 2500, ECHO = 2500, SILENCE = 4000, DEALING = 9000, TRIES = 6;

// `show(view, live)` draws a view; live is false when our server answered instead of a room.
// `again(match)` asks our server for a new way in and resolves to {live} or to such a view.
// `fail(code, match)` runs once, when the line cannot be kept. No match: nothing was played.
export function connect(offer, {again, show, fail}) {
    let socket, timer, match, said, tries = 0, done = false;
    const hang = () => {
        const old = socket;
        socket = null;
        clearTimeout(timer);
        old?.close();
    };
    const finish = () => { done = true; hang(); };
    const lose = code => {
        hang();
        if (code === OVER) return finish();
        // Before a match only "look again" is worth another try: the game can start without us.
        const hopeless = [ELSEWHERE, GONE, BUSY].includes(code) || (!match && code !== AGAIN);
        if (hopeless || ++tries > TRIES) { finish(); return fail(code, match); }
        timer = setTimeout(async () => {
            try {
                const answer = await again(match);
                if (done) return;
                if (answer.live) dial(answer.live);
                else { finish(); show(answer,false); }
            } catch (err) {
                if (done) return;
                if (err.status && err.status < 500 && err.status !== 429) { finish(); fail(err.status === 404 ? GONE : BUSY, match); }
                else lose(0);
            }
        },match ? 250 * tries : 0);
    };
    // A dead line can look open for minutes. The room always says how long until it speaks again.
    const expect = ms => {
        clearTimeout(timer);
        timer = setTimeout(() => lose(0),ms);
    };
    function dial({url, pass}) {
        const line = socket = new WebSocket(url,['valid-live',pass]);
        const mine = act => event => { if (line === socket && !done) act(event); };
        expect(OPENING);
        line.onopen = mine(() => {
            expect(match ? SILENCE : DEALING);
            if (said) line.send(said);
        });
        line.onmessage = mine(({data}) => {
            const view = JSON.parse(data);
            match = view.match || match;
            expect((view.remaining || 0) + (match ? SILENCE : DEALING));
            show(view,true);
        });
        line.onclose = mine(({code}) => lose(code));
        line.onerror = mine(() => lose(0));
    }
    dial(offer);
    return {
        // Said again after a drop. The room ignores anything about a round that is over.
        say(message) {
            said = JSON.stringify(message);
            if (socket?.readyState !== WebSocket.OPEN) return;
            socket.send(said);
            expect(ECHO);
        },
        close: finish
    };
}
