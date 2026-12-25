// The demo's answers for GET /users/{id}/link-previews (app/api/link_previews.py).
const PREVIEWS = {
    p: { kind: "poll", title: "Most likely to win a dance battle", subtitle: "Vote on Valid", action: "See poll", image_url: "../assets/app/rocket.webp", image_style: "photo", emoji: "🗳️" },
    tbh: { kind: "tbh", title: "Jules got a TBH", subtitle: "See what they said", action: "See TBH", image_style: "emoji", emoji: "💌" },
    a: { kind: "ask", title: "Ask Theo anything", subtitle: "Send an anonymous message", action: "Send a message", image_style: "avatar", initial: "T", emoji: "💬" },
    add: { kind: "add", title: "Add Lena", subtitle: "@lena.o", action: "Add on Valid", image_style: "avatar", initial: "L", emoji: "👋" },
    race: { kind: "race", title: "Race me live", action: "Race", image_url: "../assets/app/rocket.webp", image_style: "photo", emoji: "🏁" },
    quiz: { kind: "quiz", title: "Can you beat me?", action: "Play now", image_style: "tiles", emoji: "🧠", tiles: [18, 24, null, 31, 29],
        rows: [{ name: "Eli", score: 576, tiles: [25, 21, 20, 30, 24] }, { name: "Zoe", score: 459, tiles: [18, 24, null, 31, 29] }, { name: "Ava", score: 452, tiles: [30, null, 28, 33, 31] }, { score: 338, tiles: [null, 22, 41, null, 30] }] },
};
const PATHS = { poll: "p", t: "tbh", ask: "a" };

export function linkPreview(path) {
    const url = new URL(new URL(path, "https://demo.invalid").searchParams.get("url"));
    const [, route, token] = url.pathname.split("/");
    const preview = PREVIEWS[PATHS[route] || route];
    if (!preview) throw Object.assign(new Error("Not found"), { status: 404 });
    if (/gone/.test(token)) return { ...preview, available: false, title: "This link isn't available", subtitle: null, action: null, image_url: null };
    return { available: true, subtitle: null, image_url: null, initial: null, ...preview };
}
