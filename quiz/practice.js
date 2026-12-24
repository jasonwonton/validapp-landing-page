// One quick round in the browser for when live games are full. It answers with
// the same snapshots the server sends, so the game screens draw it unchanged.
// Nothing here is ever sent anywhere, so a published answer key is harmless.
const TIME = 10000, REVEAL = 1800, INTRO = 1000, SLOT = 'valid:quiz-decks';
const playable = deck => deck?.questions?.length === 5 && deck.rival?.length === 5 &&
    deck.questions.every(q => q.options?.length === 4 && q.correct in q.options);
const award = (right, ms) => right && ms < TIME ? 100 + Math.floor((TIME - ms + 250) / 500) : 0;
let decks, played;

export async function load() {
    if (!decks) {
        const response = await fetch('/quiz/instant.json');
        const found = response.ok ? (await response.json()).decks?.filter(playable) : [];
        if (!found?.length) throw new Error('Practice unavailable');
        decks = found;
    }
    return deal;
}

// Every other deck comes up before one repeats.
function deal() {
    if (!played) {
        try { played = JSON.parse(localStorage.getItem(SLOT)); } catch {}
        if (!Array.isArray(played)) played = [];
    }
    const recent = decks.length > 1 ? played.slice(1 - decks.length) : [];
    const fresh = decks.map((_, i) => i).filter(i => !recent.includes(i));
    const pick = fresh[Math.floor(Math.random() * fresh.length)];
    played = [...recent, pick];
    try { localStorage.setItem(SLOT, JSON.stringify(played)); } catch { /* This tab still remembers. */ }
    return round(decks[pick]);
}

function round({questions, rival}) {
    const score = [0, 0], spent = [0, 0];
    let i = 0, start = performance.now() + INTRO, picks = [null, null], points, reveal = null, correct = 0, done = false;
    return ({op, index, choice}) => {
        const now = performance.now();
        // Catch up the way the server does, even after the tab slept.
        while (!done) {
            if (reveal !== null) {
                if (now < reveal + REVEAL) break;
                if (i === 4) { done = true; break; }
                start = reveal + REVEAL;
                i++;
                reveal = null;
                picks = [null, null];
                continue;
            }
            const elapsed = Math.round(now - start);
            const ms = Math.min(rival[i][1], TIME);
            if (op === 'answer' && index === i && !picks[0] && elapsed >= 0 && elapsed < TIME) picks[0] = [choice, elapsed];
            if (elapsed >= ms) picks[1] = [rival[i][0], ms];
            if (elapsed < TIME && picks.includes(null)) break;
            picks = picks.map(pick => pick || [null, TIME]);
            points = picks.map(([pick, at]) => award(pick === questions[i].correct, at));
            points.forEach((n, side) => {
                score[side] += n;
                if (n) spent[side] += picks[side][1];
            });
            if (points[0]) correct++;
            reveal = start + Math.max(picks[0][1], picks[1][1]);
        }
        const base = {match:'practice', mode:'practice', score:score[0], rival_score:score[1]};
        if (done) {
            const tied = score[0] === score[1], margin = tied ? spent[1] - spent[0] : score[0] - score[1];
            return {...base, phase:'result', correct, tiebreak_ms:tied ? Math.abs(margin) : 0,
                result:margin > 0 ? 'win' : margin < 0 ? 'loss' : 'draw'};
        }
        if (now < start) return {...base, phase:'matched', matchup:true, remaining:start - now};
        const {category, prompt, options, correct:key} = questions[i];
        const data = {...base, phase:'question', index:i, selected:picks[0] ? picks[0][0] : null,
            remaining:Math.max(0, start + TIME - now), question:{category, prompt, options, flags:[]}};
        if (reveal !== null) return {...data, phase:'reveal', key, answer:options[key], points:points[0],
            rival_points:points[1], rival_selected:picks[1][0], remaining:reveal + REVEAL - now};
        const due = Math.max(0, start + rival[i][1] - now);
        return picks[0] ? {...data, sync_in:due} : {...data, rival_locked:!!picks[1], rival_in:due};
    };
}
