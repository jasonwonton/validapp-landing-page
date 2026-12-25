// "Ready now" (CameraFilterIdeaMatchFlow): filters already made for the typed
// idea, asked for before a words-only build. Whatever happens, the build waits
// at most WAIT_MS for the answer. Pictures never ask.

export const WAIT_MS = 800;
const MOST = 3, LONGEST_PROMPT = 500, OFF_MS = 30 * 60_000;
/** 404: the server has them switched off. Not asked again for half an hour. */
let offUntil = 0;

export const matchesSubtitle = (matches) => matches.every((match) => match.mine) ? "You made this before" : "Someone already made this";
export const wearsText = (wears) => wears === 1 ? "1 wear" : `${Number(wears).toLocaleString("en-US")} wears`;

export function createIdeaMatches({ api, now = Date.now, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
    let offered = null;
    return {
        /** The filters to offer for these words; none means build. The same words are offered once. */
        async find(prompt) {
            const idea = String(prompt || "").trim();
            if (!idea || idea.length > LONGEST_PROMPT || idea === offered || now() < offUntil) return [];
            const asked = api.matches(idea).catch((error) => {
                if (error?.status === 404) offUntil = now() + OFF_MS;
                return [];
            });
            const found = (await Promise.race([asked, wait(WAIT_MS).then(() => [])]) || []).slice(0, MOST);
            if (found.length) offered = idea;
            return found;
        },
    };
}
