// The basket or blade sits where the hand was in the picture the reader last finished, and the
// hand has moved on by then. This draws it a little ahead, from the last two looks. It is only
// a drawing: the game is told, and scores, nothing but places that were measured.
const SHARE = .7, MOST_AHEAD_S = .1, MOST_APART_S = .13, STILL = .004, ON_HAND = .0006, NEAR = .12, SAME_MOVE = .012;

export class HandLead {
    constructor() { this.looks = []; this.placed = new Map(); this.leads = new Map(); }
    /** A look: `[x1, y1, x2, y2]` from 0 to 1, `at` seconds into the round. */
    look(hands, at) { this.looks.push({ at, spots: spotsIn(hands) }); if (this.looks.length > 12) this.looks.shift(); }
    /** The game's answer to the looks up to `time`: finds what it drew on a hand, or between two. */
    answered(sprites, time) {
        const upTo = this.looks.filter(l => l.at <= time + .001), now = upTo.at(-1), before = upTo.at(-2), placed = new Map();
        this.leads = new Map();
        if (now && before && now.at > before.at && now.at - before.at <= MOST_APART_S && now.spots.length === before.spots.length) now.spots.forEach((spot, i) => {
            const was = before.spots[i], moved = { x: spot.x - was.x, y: spot.y - was.y }, seconds = now.at - before.at;
            if (Math.hypot(moved.x, moved.y) < STILL) return;
            for (const s of sprites) {
                if (s.vx || s.vy || Math.abs(s.x - spot.x) > ON_HAND || Math.abs(s.y - spot.y) > NEAR) continue;
                // Right on the hand, or held beside it and moving as it does (a basket hangs below).
                const last = this.placed.get(s.key);
                if (Math.abs(s.y - spot.y) > ON_HAND && !(last && Math.abs(s.x - last.x - moved.x) < SAME_MOVE && Math.abs(s.y - last.y - moved.y) < SAME_MOVE)) continue;
                this.leads.set(s, { vx: moved.x / seconds, vy: moved.y / seconds, from: now.at });
            }
        });
        for (const s of sprites) placed.set(s.key, s);
        this.placed = placed;
    }
    /** Where to draw a sprite `at` seconds into the round. */
    ahead(sprite, at) {
        const lead = this.leads.get(sprite); if (!lead) return sprite;
        const t = SHARE * Math.min(MOST_AHEAD_S, Math.max(0, at - lead.from));
        return { ...sprite, x: sprite.x + lead.vx * t, y: sprite.y + lead.vy * t };
    }
}

/** Each hand, and the middle of two. */
function spotsIn(hands) {
    const spots = []; for (let i = 0; i < hands.length; i += 2) spots.push({ x: hands[i], y: hands[i + 1] });
    if (spots.length === 2) spots.push({ x: (spots[0].x + spots[1].x) / 2, y: (spots[0].y + spots[1].y) / 2 });
    return spots;
}
