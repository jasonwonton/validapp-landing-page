// One open connection to a live match (LiveLine). The contract is docs/architecture/live-rooms.md in the server's repo.
const OPENING = 2500;
// Before a match the room may still be asking our server, for up to eight seconds.
const DEALING = 9000;
// A waiting room speaks every 15 seconds. The game hangs up on a quiet line long before this; it's for a game that hangs.
const QUIET = 20_000;

/**
 * @param {{ url: string, pass: string }} offer
 * @param {{ said: (text: string) => void, closed: (code: number) => void }} on `closed` comes once, never after `close()`
 */
export function openLine({ url, pass }, { said, closed }) {
    let ended = false, watch;
    const socket = new WebSocket(url, ['valid-live', pass]);
    const end = (code) => { if (ended) return; close(); closed(code); };
    // A dead line can look open for minutes.
    const expect = (time) => { clearTimeout(watch); watch = setTimeout(end, time, 0); };
    function close() { ended = true; clearTimeout(watch); socket.close(1000); }
    socket.onopen = () => expect(DEALING);
    socket.onmessage = ({ data }) => { if (ended || typeof data !== 'string') return; expect(QUIET); said(data); };
    socket.onclose = ({ code }) => end(code >= 4000 ? code : 0);
    expect(OPENING);
    return { say: (text) => { if (!ended && socket.readyState === WebSocket.OPEN) socket.send(text); }, close };
}
