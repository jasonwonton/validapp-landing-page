import { uiIcon } from "../ui-icons-more.js";
import { linkUsername, targetFromSearch } from "../add-link/model.js";
import { linkFromSearch } from "../routes/deep-links.js";

// Six7Core CompactUUID. The final base64url character carries only two
// bits, so reject aliases with nonzero padding bits before decoding.
function expandId(value) {
    if (!/^[A-Za-z0-9_-]{21}[AQgw]$/.test(value)) return value;
    const bytes = atob(value.replaceAll("-", "+").replaceAll("_", "/") + "==");
    const hex = Array.from(bytes, byte => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

// A chat tap opens only the destination in the path. Never forward arbitrary
// query parameters to the app's general route handler.
export function chatTarget(href) {
    let url;
    try { url = new URL(href); } catch { return null; }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        !["validapp.lol", "www.validapp.lol"].includes(url.host)) return null;
    // A challenge is /quiz/c/<id>, or /quiz/?c=<id> in older links.
    const quiz = url.origin === "https://validapp.lol" && /^\/quiz(?:\/c\/([^/]+))?\/?$/.exec(url.pathname);
    if (quiz) {
        const codes = quiz[1] ? [quiz[1]] : url.searchParams.getAll("c");
        if (codes.length > 1 || (codes.length && !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(codes[0]))) return null;
        return { kind: "quiz", value: codes[0] || null };
    }
    const match = /^\/(post|v|profile|u|poll|p|tbh|t|ask|a|add|race)\/([A-Za-z0-9_.-]+)\/?$/.exec(url.pathname);
    if (!match) return null;
    const [, path, value] = match;
    const s = url.searchParams.get("s") || "";
    if (path === "add") {
        const target = targetFromSearch({ add: value, s });
        return target && { kind: "add", value: target.username, qr: target.origin === "qr" };
    }
    if (path === "a" || path === "ask") {
        // Older stories combine the public token and share token with a dot.
        if (url.host !== "validapp.lol" || (!/^[A-Za-z0-9_-]{1,64}(?:\.[A-Za-z0-9_-]{1,64})?$/.test(value)
            && !linkUsername(value))) return null;
        return { kind: "ask", value, ...(/^[A-Za-z0-9_-]{6,32}$/.test(s) ? { shareToken: s } : {}) };
    }
    if (path === "race") return linkFromSearch([["race", value], ...url.searchParams.getAll("game").map(game => ["game", game])]);
    const kind = ({ v: "post", u: "profile", p: "poll", t: "tbh" })[path] || path;
    return linkFromSearch({ [kind]: kind === "post" || kind === "profile" ? expandId(value) : value, s });
}

// Chat opens above the current room. It must not put a route into the
// browser's pending sign-in queue or replay a tap on a different account.
export function createLinkHandler({ api, chatDestinations, getForYou, showToast, softHaptic, closeMessageActions, room, visit, generation, refreshCard }) {
    const { state, asks, addLinks, tbhRequestsEnabled, openTbhDetail, openFeedDetail, prepareFeedView, forYouMayShow, commitFeedItems, hidesBlockedFeedRow } = chatDestinations;
    const failure = () => showToast("Couldn't open that link");
    let lastTap, run = 0;
    async function open(target, current, owner, chat) {
        const { kind, value, shareToken } = target;
        if (kind === "quiz") {
            const dialog = await chatDestinations.showSchoolQuiz("home", value, current, value && chat);
            // The card shows the scores once this one is in.
            if (value) dialog?.addEventListener("close", () => refreshCard?.(kind, value), { once: true });
            return;
        }
        if (kind === "race") return chatDestinations.showRace(value, { game: target.game, room: chat, stillHere: current });
        if (kind === "ask" || kind === "add") {
            const module = await (kind === "ask" ? asks() : addLinks());
            if (!current()) return;
            if (kind === "ask") return module.openComposer({ publicToken: value, shareToken: shareToken || null }, current);
            if (!module.enabled()) return failure();
            return module.present({ username: value, origin: target.qr ? "qr" : "link" }, current);
        }
        if (kind === "post" || kind === "profile") {
            const view = forYouMayShow() && await getForYou();
            if (!current()) return;
            if (!view || !forYouMayShow()) return failure();
            if (kind === "post" && shareToken) void api.reportPostShareOpen(shareToken, value).catch(() => null);
            const params = new URLSearchParams(kind === "post" ? { post_id: value } : { identity_id: value });
            return view.openFromLink("for_you_" + kind, params, current);
        }
        if (kind === "poll") {
            const { question_answer_id: id } = await api.resolveSharedPoll(value);
            if (!current()) return;
            if (!id) return failure();
            const item = await api.getFeedItem(owner, id);
            if (!current()) return;
            if (String(item?.question_answer_id) !== String(id)) return failure();
            await prepareFeedView();
            if (!current()) return;
            if (hidesBlockedFeedRow(item)) return failure();
            commitFeedItems([item]);
            return openFeedDetail(id);
        }
        if (!tbhRequestsEnabled()) return failure();
        const { tbh_response_id: id } = await api.resolveSharedTbh(value);
        if (!current()) return;
        if (!id) return failure();
        const detail = await api.getSharedTbhDetail(owner, id);
        const context = detail?.viewer_context;
        const list = { received: "tbhInboxItems", sent: "tbhSentItems", school: "schoolTbhItems" }[context];
        const item = list && detail[context];
        if (!current()) return;
        if (!item || String(item.id) !== String(id) || !tbhRequestsEnabled()) return failure();
        await prepareFeedView();
        if (!current()) return;
        state[list] = [item, ...state[list].filter(row => String(row.id) !== String(id))];
        return openTbhDetail(context + ":" + id);
    }
    return (event, anchor) => {
        const target = chatTarget(anchor.href);
        if (!target) return false;
        const owner = api.user?.id, revision = api.sessionRevision;
        const startRoom = room(), startVisit = visit(), startGeneration = generation();
        const sameRoom = () => startVisit === visit() && startVisit?.isCurrent() && room() === startRoom &&
            startGeneration === generation() && api.user?.id === owner && api.sessionRevision === revision;
        if (!owner || !startRoom || !sameRoom()) return false;
        event.preventDefault();
        if (lastTap?.anchor === anchor && lastTap.current()) return true;
        const ticket = ++run;
        const tap = { anchor, current: () => ticket === run && sameRoom() };
        lastTap = tap;
        closeMessageActions();
        softHaptic();
        void open(target, tap.current, owner, startRoom).catch(() => {
            if (tap.current()) failure();
        }).finally(() => { if (lastTap === tap) lastTap = null; });
        return true;
    };
}

// The quiz itself. A challenge has a card of its own.
const QUIZ_CARD = [uiIcon("gamecontroller"), "Smartest School", "Open in Valid"];
export function renderLinkCard(href) {
    const target = chatTarget(href);
    if (!target) return "";
    // Its own card, filled by link-cards.js once the row is on screen.
    if (target.kind !== "quiz" || target.value) {
        const shape = target.kind === "post" ? "post" : ["profile", "add"].includes(target.kind) ? "person" : "link";
        return `<span class="chat-link-card ${shape}" data-link-card="${target.kind}" data-link-value="${target.value}"></span>`;
    }
    const [icon, title, action] = QUIZ_CARD;
    return `<span aria-hidden="true">${icon}</span><span><strong>${title}</strong><small>${action}</small></span>${uiIcon("next")}`;
}
