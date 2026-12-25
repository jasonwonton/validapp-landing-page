// The game's way to our server and a live room (LiveGameBridge). Its frame has no network: it says what it wants,
// and this asks our server, holds the one line and passes the room's messages on as they come. The pass, the address
// and the account stay here. The game does the rest: when to try again, when a line is dead, and racing the computer
// when nobody can be reached.
import { openLine } from './line.js';
import { smallPhoto } from './photo.js';

// Rooms close the line on anything longer.
const LONGEST = 2048, MOST_HEADS = 8, WAIT = 8000;
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const whole = (value) => Number.isInteger(value) ? value : undefined, uuid = (value) => UUID.test(value) ? value : undefined;
const FACE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, FACE_SIZE = 60 * 1024;

/** What a finished round wants under it (GameEnding). Null for anything that isn't whole: then the buttons stay as they were. */
export function readEnding({ text, faces, does, again }) {
    const words = (value, most) => typeof value === 'string' && value.trim() && value.trim().length <= most ? value.trim() : null;
    const big = words(text, 40), small = words(again, 24);
    if (!big || !['again', 'friends', 'tap'].includes(does) || (again != null && !small)) return null;
    return { text: big, does, again: small, faces: (Array.isArray(faces) ? faces : []).filter(face => typeof face === 'string' && face.length <= FACE_SIZE && FACE.test(face)).slice(0, 3) };
}

/**
 * @param {object} options
 * @param {object} options.api ValidAPI
 * @param {string} options.game the release's game id, checked: its live addresses are `/<game>/live` and `/<game>/heads`
 * @param {(told: object) => void} options.tell to the game (`Six7Game.hear`)
 * @param {(race: string) => void} options.invite the game wants a link sent to a chat
 * @param {(on: boolean) => void} options.racing in a race with people, which nobody can pause
 */
export function createBridge({ api, game, tell, invite, racing }) {
    let offer = null, line = null, ended = false;
    const post = async (path, body) => {
        try { return { status: 200, answer: await api.request(path, { method: 'POST', body: JSON.stringify(body), timeoutMs: WAIT }) }; }
        catch (error) { return { status: error?.status || 0 }; }
    };
    function hangUp() { line?.wire.close(); line = null; }

    /** Nothing the game adds goes any further than these (RaceAsk). */
    async function ask(id, said) {
        const body = { op: said?.op, map: whole(said?.map), invite: uuid(said?.invite), match: uuid(said?.match), face: whole(said?.face) };
        if (!['find', 'open', 'join'].includes(body.op)) return;
        const { status, answer } = await post(`/${game}/live`, body);
        if (ended) return;
        if (!answer || typeof answer !== 'object') { tell({ id, status: status === 200 ? 0 : status }); return; }
        const { live, ...ticket } = answer;
        // The game learns that there is a line, not where to.
        if (live) { offer = { id, live }; ticket.live = {}; }
        tell({ id, status, ticket });
    }
    async function photos(id, heads) {
        const { answer } = await post(`/${game}/heads`, { heads });
        const found = {};
        await Promise.all(Object.entries(answer?.heads || {}).filter(([head]) => heads.includes(head)).map(async ([head, url]) => {
            const photo = await smallPhoto(url, api);
            if (photo) found[head] = photo;
        }));
        if (!ended) tell({ id, heads: found });
    }
    function open(id) {
        hangUp();
        const known = offer?.id === id && offer.live;
        if (!known) { tell({ id, closed: 0 }); return; }
        offer = null;
        try {
            line = { id, wire: openLine(known, {
                said: text => { if (line?.id === id) tell({ id, said: text }); },
                closed: code => { if (line?.id === id) { line = null; tell({ id, closed: code }); } },
            }) };
        } catch { tell({ id, closed: 0 }); }
    }

    return {
        /** One message from the game. Anything this doesn't know is left alone. */
        hear(said) {
            if (ended) return;
            const { op, id } = said;
            if (op === 'invite') { if (uuid(said.invite)) invite(said.invite.toLowerCase()); return; }
            if (op === 'racing') { racing(said.on === true); return; }
            if (!Number.isInteger(id)) return;
            if (op === 'ask') void ask(id, said.ask);
            else if (op === 'heads') void photos(id, (Array.isArray(said.heads) ? said.heads : []).filter(head => typeof head === 'string' && head.length <= 200).slice(0, MOST_HEADS));
            else if (op === 'open') open(id);
            else if (op === 'say') { if (line?.id === id && typeof said.text === 'string' && new TextEncoder().encode(said.text).length <= LONGEST) line.wire.say(said.text); }
            else if (op === 'close' && line?.id === id) hangUp();
        },
        /** The game closed, or started over in a new frame. */
        end() { ended = true; offer = null; hangUp(); racing(false); },
    };
}
