// Share on a For You post, as the iPhone's ForYouShareSheet draws it
// (six7 ios Views/Feed/ForYou/ForYouShareSheet.swift, ForYouShare.swift,
// ViewModels/Feed/ForYouShareSends.swift, Six7Core ShareLinkTargets.swift):
// "Share" with search and close; the account's chats in one row (pick, then
// Send, each one Sending… then Sent, and the sheet closes once all are sent);
// Copy link and the apps (Snapchat, Instagram, TikTok, Messages, More); then
// Save video, Not interested and Report. A School Hangout with your own pic in
// it starts with that pic's Story card, which the apps then share instead of
// the link (plans/story.js). Every finished share is reported to the server
// with its coarse destination (POST /post-shares), never a recipient or text.
//
// A race sends its link on the same sheet (race/index.js, ForYouShareSubject.race):
// "Invite", the account's chats, and the apps too once any browser can open the link.
// A Smartest School score goes out on the same sheet (school-quiz.js): its own
// title and line, chats and apps, and no post to save, hide or report.
//
// Save video needs the server to put the creator's badge on the copy, so its
// row waits for /config's for_you_web_save_video_enabled (save-video.js).

import { uiIcon } from "../ui-icons-more.js";
import { alertSheet } from "../ui-dialogs.js";
import { COPY } from "./model.js";
import { ICONS, esc } from "./view.js";
import { openSheet } from "./sheets.js";
import { needsAccess, replyNow } from "./reply-access.js";

const HOST = "validapp.lol";
const TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const CHAT_PAGE = 50;
const MAX_CHATS = 500;
const CLOSE_DELAY_MS = 650;
const MAX_CONCURRENT_SENDS = 4;

// The iPhone's words (ForYouShareSheet.swift, StoryCardDestinationButtons,
// ForYouShareSends.swift).
export const SHARE_COPY = Object.freeze({
    title: "Share",
    profileTitle: "Share profile",
    raceTitle: "Invite",
    challengeTitle: "Challenge a friend",
    challengeLine: "Can you beat me?",
    close: "Close",
    searchChats: "Search chats",
    cancel: "Cancel",
    loadingChats: "Loading chats",
    chatsFailed: "Couldn't load chats. Try again",
    noChats: "Your chats will show here.",
    noMatches: "No chats found",
    sending: "Sending…",
    sent: "Sent",
    retry: "Retry",
    send: "Send",
    copyLink: "Copy link",
    copied: "Copied",
    linkFailed: "Couldn’t share the link. Try again.",
    // HangoutStoryShareSection, HangoutStoryShareFlow
    storyTitle: "Share your hangout photo",
    storyPreview: "Story card preview",
    storyMessage: "my pic from our hangout on Valid \u{1F4F8}",
    storyLoadFailed: "Couldn't load your pic. Try again.",
    storySheetFailed: "The share sheet couldn't open. Try again.",
    storyFailed: "Your pic couldn't be prepared. Try again.",
    saveVideo: "Save video",
    downloading: "Downloading…",
    saving: "Saving…",
    saved: "Saved",
    keepOpen: "Keep this screen open while the video is saved.",
    // The web's own words: a browser may need a second tap (the Vault's save, vault/index.js),
    // and never says what became of a download (share-cards.js). The iPhone has neither.
    videoReady: "Your video is ready",
    downloadStarted: "Download started.",
    saveFailedTitle: "Couldn't save video",
    downloadFailed: "The video couldn't be downloaded. Please try again.",
    ok: "OK",
});
const sendLabel = (count) => (count === 1 ? "Send" : `Send to ${count}`);
const failureMessage = (names) => (names.length === 1 && names[0] ? `Couldn't send to ${names[0]}. Tap Retry.` : `Couldn't send to ${names.length} chats. Tap Retry.`);

// ---- the link (Six7Core ShareLinkTargets) -------------------------------------

/** 12 base64url characters: an external share's token (`?s=`). */
export function newShareToken(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
    return Array.from(random(12), (byte) => TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length]).join("");
}

/** The id as 22 base64url characters (CompactUUID). */
export function compactId(uuid) {
    const hex = String(uuid).replace(/-/g, "");
    if (!/^[0-9a-f]{32}$/i.test(hex)) return null;
    const bytes = hex.match(/../g).map((pair) => parseInt(pair, 16));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** `https://validapp.lol/v/<id>` (or `/post/<id>`, compact id), with `?s=` for a link that leaves the app. */
export function postLink(postId, { compact = false, descriptive = false, token = null } = {}) {
    const id = (compact && compactId(postId)) || String(postId).toLowerCase();
    const url = new URL(`https://${HOST}/${descriptive ? "post" : "v"}/${id}`);
    if (token) url.searchParams.set("s", token);
    return url.href;
}

/** Share profile's link: `https://validapp.lol/u/<compact id>` (or `/profile/`), never a token. */
export function profileLink(identityId, { descriptive = false } = {}) {
    return `https://${HOST}/${descriptive ? "profile" : "u"}/${compactId(identityId) || String(identityId).toLowerCase()}`;
}

/** Messages with the link written in: `sms:?&body=…`, which iPhone and Android both read. */
export function messagesHref(url) {
    return `sms:?&body=${encodeURIComponent(url)}`;
}

/** ForYouShare.message: the line that goes with the link. */
export function shareLine(post) {
    const username = post?.owner?.username;
    return username ? `@${username} on Valid` : "On Valid";
}

/** ForYouShareSheet.sendable: chats a post can be sent to. */
export function sendableChats(chats) {
    return (chats || []).filter((chat) => chat?.status === "active" && (chat.membership_status || "accepted") === "accepted"
        && Number(chat.accepted_count || 0) >= 2 && chat.read_only !== true && chat.friendship_state !== "ended"
        && chat.people_request_messages_held !== true && chat.has_viewer_blocked_member !== true);
}

/**
 * ForYouVideoDownload.allowed: anyone's public video, and your own. A video
 * that answers a post or comment also needs that source's yes, whoever may see
 * it (the server names it on every one). An unknown audience fails closed.
 * `main` owners are matched by account id: the server marks `is_mine` on For
 * You profiles only.
 */
export function canSaveVideo(post, viewerId) {
    if (post?.kind !== "video" || (needsAccess(post) && post.reply_source_allows_export !== true)) return false;
    if (post.audience === "everyone") return true;
    const owner = post.owner || {};
    return owner.is_mine === true || (owner.identity_kind !== "alt" && Boolean(viewerId) && owner.user_id === viewerId);
}

const chatName = (chat) => String(chat.display_name || chat.name || "").trim();
export const isGroup = (chat) => chat.name != null || Number(chat.accepted_count || 0) >= 3;

/** ShareChatNames: names that fit one line, a person's first name (with a last initial when two share it), a group's whole. */
export function shortNames(chats) {
    const first = (name) => ([...(name.split(/\s+/)[0] || "")].length > 1 ? name.split(/\s+/)[0] : name);
    const seen = new Set(), shared = new Set();
    for (const chat of chats) if (!isGroup(chat)) { const name = first(chatName(chat)); if (seen.has(name)) shared.add(name); seen.add(name); }
    return (chat) => {
        const name = chatName(chat), words = name.split(/\s+/);
        if (isGroup(chat)) return name;
        return shared.has(first(name)) && words.length > 1 ? `${first(name)} ${[...words.at(-1)][0]}.` : first(name);
    };
}
const isPhone = () => /iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent || "");
const APP_ART = { snapchat: "snapchat-logo.webp", instagram: "instagram.webp", tiktok: "tiktok-icon-black-square.webp" };
const glyph = (name) => uiIcon(name, "fy-icon");
const appArt = (name) => `<img class="fy-share-app-art" src="../assets/app/${APP_ART[name]}" alt="" width="56" height="56" decoding="async">`;

/**
 * Opens the Share sheet. Resolves with "not_interested", "report" or null;
 * shares themselves happen inside (and are reported through `api`).
 * @param {object} options
 * @param {object} [options.post] a post, or
 * @param {{ identityId: string, handle: string }} [options.profile] a For You profile (Share profile)
 * @param {{ url: string, first?: string|null, web?: boolean }} [options.race] a race's link, the chat that comes
 *   first, already picked, and whether the link may go to other apps
 * @param {{ url: string, text: string, first?: string, sent?: () => void }} [options.challenge]
 *   a quiz score: its link, the words that go with it outside Valid, and the chat that comes first, already picked
 * @param {object} options.api the For You API (chats, sendToChat, reportShares, linkStyle)
 * @param {boolean} options.chatsEnabled the web has chats for this account
 * @param {boolean} options.canNotInterested
 * @param {(shares: object[]) => void} [options.onShared] a finished share (report sent through `api`)
 */
export async function shareSheet({ post = null, profile = null, race = null, challenge = null, api, chatsEnabled, canNotInterested = false, checkReply = null, onShared = () => {} }) {
    const owner = api.account();
    const sameSession = api.shareSession(owner);
    const cards = post?.hangout ? api.storyCard() : null;
    const story = cards && await import("../plans/story.js").then(({ hangoutStory }) => hangoutStory(post, cards), () => null);
    if (story && !sameSession()) return null;
    const style = api.linkStyle();
    // A profile's link carries no token and its shares are not reported (ForYouShareSheet.shared).
    const linkFor = (token) => (race ? race.url : challenge ? challenge.url : post ? postLink(post.id, { ...style, token }) : profileLink(profile.identityId, style));
    const line = race ? "" : challenge ? challenge.text : post ? shareLine(post) : `@${profile.handle} on Valid`;
    // Drawn before a tap: a browser only opens the share sheet for a fresh one.
    const picture = challenge?.picture?.().catch(() => null);
    const internalLink = linkFor(null);
    const title = race ? SHARE_COPY.raceTitle : challenge ? SHARE_COPY.challengeTitle : post ? SHARE_COPY.title : SHARE_COPY.profileTitle;
    const canSave = Boolean(post) && api.saveVideo().enabled && canSaveVideo(post, owner);
    const action = (choice, icon, label, destructive = false) => `<button class="fy-share-action${destructive ? " is-destructive" : ""}" type="button" data-fy-choice="${choice}"><span class="fy-share-circle">${icon}</span><span>${label}</span></button>`;
    const app = (name, art, label) => `<button class="fy-share-action" type="button" data-fy-app="${name}"><span class="fy-share-circle${art.startsWith("<img") ? " is-art" : ""} is-${name}">${art}</span><span data-fy-app-label>${label}</span></button>`;
    const copy = `<button class="fy-share-action" type="button" data-haptic="manual" data-fy-copy><span class="fy-share-circle">${glyph("link")}</span><span data-fy-copy-label>${SHARE_COPY.copyLink}</span></button>`;
    const apps = `${app("snapchat", appArt("snapchat"), "Snapchat")}
                ${app("instagram", appArt("instagram"), "Instagram")}
                ${app("tiktok", appArt("tiktok"), "TikTok")}
                ${app("messages", glyph("message-fill"), "Messages")}
                ${app("more", glyph("upload"), "More")}`;
    return openSheet({
        className: "fy-share-sheet",
        label: title,
        html: `<div class="fy-sheet-body">
            <header class="fy-share-header" data-fy-share-header>
                ${challenge ? `<div><h2>${title}</h2><p>${SHARE_COPY.challengeLine}</p></div>` : `<h2>${title}</h2>`}
                <span class="fy-share-header-buttons">
                    <button class="fy-share-close" type="button" data-fy-search hidden aria-label="${SHARE_COPY.searchChats}">${ICONS.search}</button>
                    <button class="fy-share-close" type="button" data-fy-choice="" aria-label="${SHARE_COPY.close}">${ICONS.close}</button>
                </span>
            </header>
            <div class="fy-share-search" data-fy-search-bar hidden>
                <label class="fy-share-search-field">${ICONS.search}<input type="search" data-fy-query placeholder="${SHARE_COPY.searchChats}" aria-label="${SHARE_COPY.searchChats}" autocomplete="off" enterkeyhint="search"></label>
                <button class="fy-sheet-text-button" type="button" data-fy-search-cancel>${SHARE_COPY.cancel}</button>
            </div>
            ${story ? `<section class="fy-share-story" data-fy-story>
                <h3>${SHARE_COPY.storyTitle}</h3>
                <div class="fy-share-story-card" data-fy-story-card><i class="fy-spinner fy-spinner-dark" aria-hidden="true"></i></div>
                <p class="fy-share-line" data-fy-story-note role="status" hidden></p>
                <div class="fy-share-row" data-fy-story-apps hidden>${apps}</div>
            </section>
            <hr class="fy-share-divider">` : ""}
            ${chatsEnabled ? `<div class="fy-share-chats" data-fy-chats></div>` : ""}
            ${story || (race && !race.web) ? "" : `<div class="fy-share-row" data-fy-apps>
                ${copy}
                ${apps}
            </div>`}
            <p class="fy-share-line" data-fy-link-failed hidden>${SHARE_COPY.linkFailed}</p>
            ${post ? `<section data-fy-post-actions ${post.owner?.is_mine && !canSave && !story ? "hidden" : ""}>
            ${story ? "" : '<hr class="fy-share-divider">'}
            <div class="fy-share-row${canNotInterested || checkReply ? " is-two-lines" : ""}">
                ${story ? copy : ""}
                ${canSave ? `<button class="fy-share-action" type="button" data-fy-save><span class="fy-share-circle">${glyph("save-down")}</span><span data-fy-save-label aria-live="polite">${SHARE_COPY.saveVideo}</span></button>` : ""}
                ${canNotInterested ? action("not_interested", ICONS.heartSlash, COPY.notInterested) : ""}
                ${post.owner?.is_mine ? "" : action("report", ICONS.flag, COPY.report, true)}
            </div>
            <p class="fy-share-line fy-share-keep-open" data-fy-save-note role="status" hidden></p></section>` : ""}
            <div class="fy-share-send" data-fy-send-bar hidden>
                <p class="fy-share-send-error" data-fy-send-error role="alert" hidden></p>
                <button class="primary-button fy-share-send-button" type="button" data-haptic="manual" data-fy-send></button>
            </div>
        </div>`,
        onReady: ({ dialog, done }) => {
            const $ = (selector) => dialog.querySelector(selector);
            const current = () => dialog.open && sameSession();
            // A stale feed card cannot authorize a camera entry. Sharing itself never waits.
            if (post && checkReply) void checkReply().then(allowed => {
                if (!allowed || !current() || closing || sends.sending.size) return;
                const actions = $("[data-fy-post-actions]");
                actions.querySelector(".fy-share-row").insertAdjacentHTML("afterbegin", action("video_reply", glyph("video-line"), "Reply with video"));
                actions.hidden = false;
                renderSendBar();
            }).catch(() => {});
            let chats = [];
            let query = "";
            let loadState = "loading";
            let busy = false;
            let closing = false;
            // ForYouShareSends: picked, sending, sent, failed, and one request id per chat across retries.
            const sends = { selected: new Set(), sending: new Set(), sent: new Set(), failed: new Set(), requestIds: new Map() };
            const save = { stage: null, done: false, note: "", file: null, until: Infinity, handOver: null, cancel: new AbortController() };
            // Close, sign-out and a profile change all end here: the save stops and its file goes.
            dialog.addEventListener("close", () => { save.cancel.abort(); save.file = null; }, { once: true });
            const statusOf = (id) => (sends.sending.has(id) ? "sending" : sends.sent.has(id) ? "sent" : sends.failed.has(id) ? "failed" : sends.selected.has(id) ? "selected" : "idle");

            function report(destination, extra = {}) {
                // A system share or clipboard prompt can outlive this session.
                if (!sameSession()) return;
                if (challenge && !["cancelled", "in_app_dm"].includes(destination)) challenge.sent?.();
                if (!post) return;
                const share = {
                    client_share_id: crypto.randomUUID(), post_id: post.id, destination,
                    ...(post.recommendation?.token ? { impression_token: post.recommendation.token } : {}), ...extra,
                };
                void api.reportShares([share]).catch(() => null);
                onShared(share);
            }

            // ---- chats -------------------------------------------------------------
            function chatMarkup(chat, short) {
                const status = statusOf(chat.id);
                const name = chatName(chat);
                const photo = api.chatPhoto(chat);
                const caption = status === "sending" ? SHARE_COPY.sending : status === "sent" ? SHARE_COPY.sent : status === "failed" ? SHARE_COPY.retry : short(chat);
                const state = { idle: "select", selected: "selected", sending: "sending", sent: "sent", failed: "not sent, selected to retry" }[status];
                const locked = sends.sending.size || status === "sent" || closing;
                return `<button class="fy-share-chat is-${status}" type="button" data-haptic="selection" data-fy-chat="${esc(chat.id)}" aria-label="${esc(`${name}, ${state}`)}"${locked ? " disabled" : ""}>
                    <span class="fy-share-chat-photo">${photo ? `<img src="${esc(photo)}" alt="" decoding="async">` : (isGroup(chat) ? glyph("person-2-fill") : glyph("person-filled"))}</span>
                    <span class="fy-share-chat-mark" aria-hidden="true">${status === "failed" ? glyph("alert-circle-filled") : status === "selected" || status === "sent" ? glyph("checkmark-circle-filled") : ""}</span>
                    <span class="fy-share-chat-name">${esc(caption)}</span>
                </button>`;
            }
            function renderChats() {
                const host = $("[data-fy-chats]");
                if (!host) return;
                const search = query.trim().toLowerCase();
                const matching = search ? chats.filter((chat) => chatName(chat).toLowerCase().includes(search)) : chats;
                $("[data-fy-search]").hidden = chats.length <= 1;
                if (loadState === "loading") host.innerHTML = `<div class="fy-share-chat-row" aria-label="${SHARE_COPY.loadingChats}" role="status">${'<span class="fy-share-chat-skeleton"><i></i><b></b></span>'.repeat(6)}</div>`;
                else if (loadState === "failed") host.innerHTML = `<button class="fy-sheet-text-button fy-share-retry" type="button" data-fy-chats-retry>${SHARE_COPY.chatsFailed}</button>`;
                else if (!chats.length) host.innerHTML = `<p class="fy-share-line">${SHARE_COPY.noChats}</p>`;
                else if (!matching.length) host.innerHTML = `<p class="fy-share-line">${SHARE_COPY.noMatches}</p>`;
                else {
                    // A pick or a send draws the row again: it stays where it was scrolled to.
                    const scrolled = host.querySelector(".fy-share-chat-row")?.scrollLeft || 0;
                    const short = shortNames(chats);
                    host.innerHTML = `<div class="fy-share-chat-row">${matching.map((chat) => chatMarkup(chat, short)).join("")}</div>`;
                    if (!search && scrolled) host.firstElementChild.scrollLeft = scrolled;
                }
                renderSendBar();
            }
            // The chat a race or a rematch came from comes first, picked once: tapping it off holds.
            const from = (race || challenge)?.first;
            let first = from;
            function arrange(found) {
                chats = sendableChats(found);
                const at = from ? chats.findIndex((chat) => chat.id === from) : -1;
                if (at < 0) return;
                chats.unshift(...chats.splice(at, 1));
                if (first) sends.selected.add(first);
                first = null;
            }
            async function loadChats() {
                loadState = "loading";
                renderChats();
                try {
                    const seen = new Set();
                    const found = [];
                    for (let offset = 0; offset < MAX_CHATS; offset += CHAT_PAGE) {
                        const page = await api.chats(offset);
                        if (!current()) return done(null);
                        const before = seen.size;
                        for (const chat of page) if (chat?.id && !seen.has(chat.id)) { seen.add(chat.id); found.push(chat); }
                        if (page.length < CHAT_PAGE || seen.size === before) break;
                        // A long list: the newest chats show while the rest load.
                        arrange(found);
                        loadState = "ready";
                        renderChats();
                    }
                    arrange(found);
                    loadState = "ready";
                } catch (error) {
                    if (error?.staleAccount || !current()) return done(null);
                    loadState = chats.length ? "ready" : "failed";
                }
                renderChats();
            }

            // ---- send ----------------------------------------------------------------
            function renderSendBar() {
                const bar = $("[data-fy-send-bar]");
                const button = $("[data-fy-send]");
                const picked = sends.selected.size;
                const sending = sends.sending.size > 0;
                bar.hidden = !(picked || closing || !$("[data-fy-send-error]").hidden);
                const retry = picked > 0 && [...sends.selected].every((id) => sends.failed.has(id));
                button.innerHTML = closing ? `${ICONS.check}<span>${SHARE_COPY.sent}</span>` : esc(sending ? SHARE_COPY.sending : retry ? SHARE_COPY.retry : sendLabel(picked));
                // Sending closes the sheet, which would cancel a save without a word.
                button.disabled = sending || closing || Boolean(save.stage);
                button.setAttribute("aria-busy", String(sending));
                button.hidden = !(picked || closing);
                for (const action of dialog.querySelectorAll("[data-fy-choice], [data-fy-app], [data-fy-copy], [data-fy-save]")) {
                    // A save holds every way out but Close, which cancels it.
                    const held = save.stage && action.dataset.fyChoice !== "";
                    action.disabled = sending || closing || Boolean(held) || (save.done && "fySave" in action.dataset);
                }
            }

            // ---- Save video (save-video.js) ------------------------------------------
            function renderSave(stage) {
                save.stage = stage;
                const button = $("[data-fy-save]");
                button.setAttribute("aria-busy", String(Boolean(stage)));
                button.querySelector(".fy-share-circle").innerHTML = stage ? '<i class="fy-spinner fy-spinner-dark" aria-hidden="true"></i>' : save.done ? ICONS.check : glyph("save-down");
                button.querySelector("[data-fy-save-label]").textContent = stage || (save.done ? SHARE_COPY.saved : SHARE_COPY.saveVideo);
                const note = $("[data-fy-save-note]");
                note.textContent = stage ? SHARE_COPY.keepOpen : save.note;
                note.hidden = !note.textContent;
                renderSendBar();
            }
            async function saveVideo() {
                if (save.stage || save.done) return;
                const { signal } = save.cancel;
                // A video reply's file waits for a second tap no longer than its minute.
                if (save.until <= replyNow()) save.file = null;
                // A file kept from an earlier tap goes over inside this one, with
                // nothing awaited first: a browser opens its sheet only for a fresh tap.
                const fresh = Boolean(save.file);
                let outcome = null;
                let problem = null;
                try {
                    if (!fresh) {
                        renderSave(SHARE_COPY.downloading);
                        const { checkReplyAgain, fetchSavedVideo, handOver } = await import("./save-video.js");
                        const file = await fetchSavedVideo({ api, postId: post.id, signal });
                        const until = needsAccess(post) ? await checkReplyAgain({ api, post, signal, allowed: (card) => canSaveVideo(card, owner) }) : Infinity;
                        if (!current()) return done(null);
                        Object.assign(save, { file, until, handOver });
                    }
                    renderSave(SHARE_COPY.saving);
                    outcome = await save.handOver(save.file, { fresh });
                } catch (error) {
                    if (signal.aborted) return;
                    problem = error?.saveProblem || SHARE_COPY.downloadFailed;
                }
                if (!current()) return done(null);
                save.done = outcome === "shared";
                save.note = { refused: SHARE_COPY.videoReady, downloaded: SHARE_COPY.downloadStarted }[outcome] || "";
                renderSave(null);
                if (save.done) {
                    save.file = null;
                    window.ValidPreferences?.haptic?.("success");
                    // Only a finished save is reported, and only once the server knows the destination.
                    if (api.saveVideo().reported) report("save_video");
                } else if (problem) {
                    await alertSheet({ title: SHARE_COPY.saveFailedTitle, message: problem, confirmLabel: SHARE_COPY.ok });
                }
            }
            async function sendToChats() {
                const round = [...sends.selected];
                if (!round.length) return;
                const error = $("[data-fy-send-error]");
                error.hidden = true;
                for (const id of round) { sends.sending.add(id); sends.failed.delete(id); if (!sends.requestIds.has(id)) sends.requestIds.set(id, crypto.randomUUID()); }
                renderChats();
                const queue = round.slice();
                // A dismissed sheet can still have sends in flight. No new
                // sends or reports belong to a later profile or sign-in.
                async function worker() {
                    while (queue.length) {
                        if (!current()) return;
                        const chatId = queue.shift();
                        let sent = false;
                        try {
                            await api.sendToChat(chatId, internalLink, sends.requestIds.get(chatId), owner);
                            sent = true;
                        } catch (_) { sent = false; }
                        if (!current()) return;
                        sends.sending.delete(chatId);
                        if (sent) {
                            sends.selected.delete(chatId);
                            sends.sent.add(chatId);
                            // The server finds this message by its request id; it never reads the text.
                            report("in_app_dm", { chat_id: chatId, client_request_id: sends.requestIds.get(chatId) });
                        } else sends.failed.add(chatId);
                        renderChats();
                    }
                }
                await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_SENDS, round.length) }, worker));
                if (!current()) return done(null);
                const failed = round.filter((id) => sends.failed.has(id));
                if (challenge && failed.length < round.length) challenge.sent?.();
                window.ValidPreferences?.haptic?.(failed.length ? "error" : "success");
                if (!failed.length) {
                    closing = true;
                    renderChats();
                    setTimeout(() => done(null), CLOSE_DELAY_MS);
                    return;
                }
                error.textContent = failureMessage(failed.map((id) => chatName(chats.find((chat) => chat.id === id) || {})));
                error.hidden = false;
                renderSendBar();
            }

            // ---- links -------------------------------------------------------------
            async function copyLink() {
                const token = post ? newShareToken() : null;
                try {
                    await navigator.clipboard.writeText(linkFor(token));
                } catch (_) {
                    $("[data-fy-link-failed]").hidden = false;
                    return;
                }
                $("[data-fy-copy-label]").textContent = SHARE_COPY.copied;
                $("[data-fy-copy] .fy-share-circle").innerHTML = ICONS.check;
                if (dialog.open) window.ValidPreferences?.haptic?.("success");
                report("copy_link", { share_token: token });
                return;
            }
            // The Story card is ready before a tap; its preview is the card itself.
            async function showStory() {
                const file = await story.card().catch(() => null);
                if (!current()) return;
                const host = $("[data-fy-story-card]");
                if (!file) {
                    host.replaceChildren();
                    return storyNote(SHARE_COPY.storyLoadFailed, true);
                }
                const url = URL.createObjectURL(file);
                dialog.addEventListener("close", () => URL.revokeObjectURL(url), { once: true });
                host.innerHTML = `<img src="${url}" alt="${SHARE_COPY.storyPreview}" decoding="async">`;
                $("[data-fy-story-apps]").hidden = false;
            }
            function storyNote(text, failed = false) {
                const note = $("[data-fy-story-note]");
                note.textContent = text;
                note.hidden = !text;
                note.classList.toggle("is-error", failed);
            }
            // HangoutStoryShareFlow.share. Messages carries the words and the link, More
            // the link; the apps take the picture alone, as they open for one.
            async function shareStory(name) {
                if (busy || closing) return;
                busy = true;
                storyNote("");
                const token = newShareToken();
                const url = postLink(story.postId, { ...style, token });
                try {
                    const text = { messages: `${SHARE_COPY.storyMessage} ${url}`, more: url }[name];
                    const result = await story.share(await story.card(), { text });
                    if (result === "shared") {
                        window.ValidPreferences?.haptic?.("success");
                        report(name === "more" ? "other_app" : name, { share_token: token });
                    } else if (result === "saved" && current()) storyNote(SHARE_COPY.downloadStarted);
                } catch (error) {
                    if (current()) storyNote(error?.name === "InvalidStateError" ? SHARE_COPY.storySheetFailed : SHARE_COPY.storyFailed, true);
                } finally {
                    busy = false;
                }
            }
            async function shareTo(name) {
                if (story) return shareStory(name);
                if (busy || closing) return;
                busy = true;
                $("[data-fy-link-failed]").hidden = true;
                const token = post ? newShareToken() : null;
                const url = linkFor(token);
                try {
                    if (name === "messages" && isPhone()) {
                        // Messages with the link written in (ForYouLinkSharing.compose).
                        location.href = messagesHref(challenge ? `${line} ${url}` : url);
                        report("messages", { share_token: token });
                    } else if (typeof navigator.share === "function") {
                        // The system sheet: the person picks the app there, as on the iPhone.
                        // A Story app gets the score's picture too, with the same link beside it.
                        const payload = { text: line, url };
                        const file = ["snapchat", "instagram", "tiktok"].includes(name) && await picture;
                        const withPicture = file && { ...payload, files: [file] };
                        await navigator.share(withPicture && navigator.canShare?.(withPicture) ? withPicture : payload);
                        report(name === "more" ? "other_app" : name, { share_token: token });
                    } else {
                        $("[data-fy-link-failed]").hidden = false;
                    }
                } catch (error) {
                    if (error?.name === "AbortError") report("cancelled", { share_token: token });
                    else $("[data-fy-link-failed]").hidden = false;
                } finally {
                    busy = false;
                }
            }

            dialog.addEventListener("click", (event) => {
                if (!current()) return done(null);
                // A fast failure stays selected until the whole round has finished.
                if ((sends.sending.size || closing) && !event.target.closest("[data-fy-search], [data-fy-search-cancel]")) return;
                if (event.target.closest("[data-fy-save]")) return void saveVideo();
                const choice = event.target.closest("[data-fy-choice]");
                if (choice) return done(choice.dataset.fyChoice || null);
                const chat = event.target.closest("[data-fy-chat]");
                if (chat) {
                    const id = chat.dataset.fyChat;
                    if (sends.sent.has(id)) return;
                    if (sends.selected.has(id)) { sends.selected.delete(id); sends.failed.delete(id); } else sends.selected.add(id);
                    $("[data-fy-send-error]").hidden = true;
                    return renderChats();
                }
                if (event.target.closest("[data-fy-send]")) return void sendToChats();
                if (event.target.closest("[data-fy-chats-retry]")) return void loadChats();
                if (event.target.closest("[data-fy-copy]")) return void copyLink();
                const appButton = event.target.closest("[data-fy-app]");
                if (appButton) return void shareTo(appButton.dataset.fyApp);
                if (event.target.closest("[data-fy-search]")) {
                    $("[data-fy-share-header]").hidden = true;
                    $("[data-fy-search-bar]").hidden = false;
                    $("[data-fy-query]").focus();
                    return;
                }
                if (event.target.closest("[data-fy-search-cancel]")) {
                    query = "";
                    $("[data-fy-query]").value = "";
                    $("[data-fy-search-bar]").hidden = true;
                    $("[data-fy-share-header]").hidden = false;
                    renderChats();
                }
            });
            dialog.addEventListener("input", (event) => {
                if (!event.target.matches("[data-fy-query]")) return;
                query = event.target.value;
                renderChats();
            });
            // Like iOS interactiveDismissDisabled, keep the round and its
            // retries together. openSheet closes directly on a backdrop tap
            // without a cancel event, so intercept that tap before it bubbles.
            const dismissLocked = () => (sends.sending.size || closing) && current();
            dialog.addEventListener("cancel", event => { if (dismissLocked()) event.preventDefault(); });
            dialog.addEventListener("click", event => {
                if (event.target === dialog && dismissLocked()) event.stopImmediatePropagation();
            }, { capture: true });
            if (story) void showStory();
            if (chatsEnabled) void loadChats();
            else renderSendBar();
        },
    });
}
