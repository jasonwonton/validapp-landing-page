// The redesigned own profile's cards (six7 ios Views/Profile/Redesign): New,
// "Finish your profile", Known for with its See all screen, and More. Loaded
// on demand by app.js, which owns the state and every screen these rows open.
import { uiIcon } from "../ui-icons.js";
import { feedVoterLine, senderEmoji, senderGradeIsSafe } from "../feed-sender.js";

const NOTE_LIMIT = 20;
const CHEVRON = '<svg class="profile-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const LOCK = uiIcon("lock-filled");
// SF Symbols questionmark.bubble.fill and questionmark.square.fill.
const BUBBLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5.2 3h13.6A3.2 3.2 0 0 1 22 6.2v8.1a3.2 3.2 0 0 1-3.2 3.2h-7.2L6 21.3v-3.8h-.8A3.2 3.2 0 0 1 2 14.3V6.2A3.2 3.2 0 0 1 5.2 3Z"/><path d="M9.3 7.6A2.8 2.8 0 0 1 12 5.8c1.7 0 2.9 1 2.9 2.4 0 1.9-2.8 2-2.8 3.9" fill="none" stroke="var(--white)" stroke-width="1.9" stroke-linecap="round"/><circle cx="12.1" cy="14.7" r="1.1" fill="var(--white)"/></svg>';
const QUESTION = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4.5" fill="currentColor"/><path d="M9.3 9.6A2.7 2.7 0 0 1 12 7.2c1.6 0 2.8 1 2.8 2.4 0 1.9-2.7 2-2.7 4" fill="none" stroke="var(--white)" stroke-width="1.9" stroke-linecap="round"/><circle cx="12.1" cy="16.7" r="1.2" fill="var(--white)"/></svg>';

// ProfileNewSummary.freshFor and retryDelays.
const FRESH_MS = 60_000;
const RETRY_MS = [3_000, 10_000, 30_000];
/** PersonalInboxFilter.polls.emptyMessage: the Inbox's own words for no polls. */
const NOTHING_YET = "Votes and nominations you receive will show up here.";

/** ProfileNewSummary.fromLine: the name once revealed; sealed, never a name or a first-letter hint. */
export function sealedFromLine(pick, classmates = []) {
    if (pick?.voter_name) return `by ${pick.voter_name}`;
    const emoji = senderEmoji(pick?.voter_gender);
    if (!emoji) return "";
    if (pick.voter_from_other_school === true) return `from a ${emoji} at another school`;
    return feedVoterLine({ voter_gender: pick.voter_gender, voter_grade: pick.voter_grade },
        { personal: true, safeGrade: senderGradeIsSafe(pick.voter_grade, classmates) });
}

/** ProfileNewSummary.seeWhoLine: "$9.99/week or invite 3 more friends". */
export function seeWhoLine(price, invites) {
    const left = invites && !invites.reached ? invites.goal - invites.progress : 0;
    if (left <= 0) return price;
    const invite = `invite ${left} ${invites.progress ? `more ${left === 1 ? "friend" : "friends"}` : "friends"}`;
    return price ? `${price} or ${invite}` : invite[0].toUpperCase() + invite.slice(1);
}

/** The strip's lines: both plans' prices, weekly first, with the invites under them; one price stays on one line. */
export function seeWhoLines(plans, price, invites) {
    if (!plans) return [seeWhoLine(price, invites)];
    const invite = seeWhoLine("", invites);
    return [plans.join(" or "), invite && invite[0].toLowerCase() + invite.slice(1)];
}

/** ProfileFinishProgress; `forYou` null leaves that step out. */
export function finishSteps({ photo, bio, askMe, forYou }) {
    return [
        { id: "photo", done: photo, label: photo ? "Photo ✓" : "Add photo" },
        { id: "bio", done: bio, label: bio ? "Bio ✓" : "Add bio" },
        { id: "askMe", done: askMe, label: askMe ? "Ask Me ✓" : "Ask Me" },
        { id: "forYou", done: forYou, label: forYou ? "For You ✓" : "For You +" },
    ].filter((step) => step.done !== null);
}

/** "from Zoe K." */
export function noteByline(note) {
    const initial = Array.from(String(note.author_last_name || "").trim())[0];
    return `from ${note.author_first_name || "a classmate"}${initial ? ` ${initial}.` : ""}`;
}

const counted = (count, noun) => `${count.toLocaleString()} new ${noun}${count === 1 ? "" : "s"}`;
const chevronRow = (attribute, title, icon = "") => `<button type="button" class="profile-link-row" ${attribute}>${icon}<span>${title}</span>${CHEVRON}</button>`;

export function createProfilePage(app) {
    const { state, $, escapeHTML, avatarMarkup, promptForKey, renderPolls } = app;
    const api = () => app.getAPI();
    const blocked = (id) => id != null && (state.playBlockedUserIds || []).includes(String(id));
    // One account's answers and choices; another account starts over.
    let mine = {};
    let visits = 0;
    let screen = null;
    let screenPolls = { weekly: [], allTime: [] };

    function account() {
        const id = api().user?.id;
        if (mine.id !== id) mine = { id };
        return mine;
    }

    // Unchanged cards keep their controls, so a refresh never swaps a button
    // between touch down and release.
    function draw(host, html, key = html) {
        host.hidden = !html;
        if (host.profileKey === key && Boolean(host.firstChild) === Boolean(html)) return false;
        host.profileKey = key;
        host.innerHTML = html;
        return true;
    }

    function element(id, place) {
        let host = $(`#${id}`);
        if (!host) {
            host = Object.assign(document.createElement("section"), { id, hidden: true });
            place(host);
        }
        return host;
    }

    // MARK: New (ProfileNewCard)

    /** The one unopened TBH to show: one written to you before one asked of you. */
    function newTbh(isNew) {
        if (!app.tbhEnabled()) return null;
        const unopened = (items, person) => items.find((item) => !item.opened_at && isNew(item) && !blocked(item[person]));
        const received = unopened(state.tbhInboxItems, "author_user_id");
        const asked = received ? null : unopened(state.tbhPendingRequests, "requester_user_id");
        const item = received || asked;
        const who = received ? "author" : "requester";
        return item && {
            id: item.id, asked: Boolean(asked), line: `${item[`${who}_first_name`]} ${asked ? "wants" : "sent you"} a TBH`,
            person: { first_name: item[`${who}_first_name`], last_name: item[`${who}_last_name`], profile_picture_url: item[`${who}_profile_picture_url`] },
        };
    }

    const playButton = '<button type="button" class="primary-button" data-profile-play>Play</button>';
    const seeWhoStrip = () => {
        const [offer, invite] = seeWhoLines(app.godModePrices(), app.godModePrice(), app.invites());
        return `<div class="profile-see-who"><p><span>God Mode shows who</span> <span class="profile-see-who-offer">${escapeHTML(offer)}</span>${invite
            ? ` <span class="profile-see-who-invite">or <span>${escapeHTML(invite)}</span></span>` : ""}</p>
        <button type="button" data-profile-see-who>See who</button></div>`;
    };

    function pickRow(pick) {
        // Not "grade hidden" for a moment while saved rows show before the first load.
        const settling = !state.personalFeedLoaded && !pick.voter_name && !pick.voter_from_other_school;
        const from = settling ? "" : sealedFromLine(pick, state.classmates);
        const face = pick.voter_name
            ? avatarMarkup({ first_name: pick.voter_name, profile_picture_url: pick.voter_profile_picture_url }, "row-avatar profile-row-avatar") : `<i>${LOCK}</i>`;
        return `<button type="button" class="profile-new-pick" data-profile-pick="${escapeHTML(pick.question_answer_id)}">${face}
            <span class="profile-new-copy"><strong>${escapeHTML(pick.question_text)}</strong>${from ? `<small>${escapeHTML(from)}</small>` : ""}</span>
            <time>${escapeHTML(app.relativeTime(pick.timestamp))}</time></button>`;
    }

    // Always in this order: the newest pick, God Mode for that pick, new Ask Me
    // questions, one TBH. Nothing yet: what will show here, and Play.
    function renderNew() {
        const host = $("#profileNew");
        const locked = app.locked();
        const picks = app.unreadCounts().polls;
        const seen = app.readThrough() || 0;
        const isNew = (item) => !seen || Date.parse(item.created_at) > seen;
        const pick = state.personalFeedItems.find((item) => item.question_answer_id && !item.current_user_voted && !app.hidesRow(item));
        const loading = !state.personalFeedLoaded && !locked && !state.personalFeedItems.length;
        const questions = (state.anonymousInbox?.questions || []).filter((item) => !item.opened_at && isNew(item)).length;
        const tbh = newTbh(isNew);
        let body;
        if (locked) {
            const { votes_cast: cast, required_votes: required } = state.classmatesStatus;
            body = `<div class="profile-new-locked"><button type="button" data-profile-inbox>${LOCK}<span>${Math.min(Number(cast) || 0, required)} / ${required} votes cast</span></button>
                ${playButton}</div>`;
        } else {
            const first = pick ? pickRow(pick)
                : loading ? '<div class="profile-new-pick is-loading" aria-hidden="true"><i></i><span class="profile-new-copy"><b></b><b></b></span></div>'
                    : questions || tbh ? "" : `<div class="profile-new-pick is-empty"><span class="profile-new-copy">${NOTHING_YET}</span>${playButton}</div>`;
            // God Mode sells who a pick is from: only with one still sealed.
            const offers = pick ? !pick.voter_name : loading && state.profile?.vote_count !== 0;
            body = first + (offers && !app.hasGodMode() ? seeWhoStrip() : "");
        }
        const before = host.offsetHeight;
        const filled = Boolean(host.firstChild);
        const drawn = draw(host, `<button type="button" class="profile-new-title" data-profile-inbox><h3>New</h3>${picks ? `<span>${counted(picks, "pick")}</span>` : ""}${CHEVRON}</button>
            ${body}
            ${questions ? chevronRow("data-profile-inbox", counted(questions, "question"), `<i>${BUBBLE}</i>`) : ""}
            ${tbh ? chevronRow(`data-profile-tbh="${escapeHTML(tbh.id)}" data-tbh-asked="${tbh.asked}"`, escapeHTML(tbh.line), avatarMarkup(tbh.person, "row-avatar profile-row-avatar")) : ""}`);
        host.classList.toggle("is-locked", locked);
        // A row that arrives while the card shows slides the page rather than jumping it.
        const after = host.offsetHeight;
        if (drawn && filled && before && after && before !== after && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
            host.animate([{ height: `${before}px`, overflow: "hidden" }, { height: `${after}px`, overflow: "hidden" }], { duration: 200, easing: "ease-out" });
        }
    }

    // Every visit to the profile, and the app coming back to it: the Inbox's own
    // reads, each only when a minute old whoever made it, and again 3, 10 and 30
    // seconds after a first load that failed, while the profile stays on screen.
    async function visit({ force = false } = {}) {
        const run = ++visits;
        const current = app.accountScope();
        for (const delay of [0, ...RETRY_MS]) {
            if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
            if (run !== visits || !current() || !app.enabled() || state.activePanel !== "profile") return;
            const due = Object.fromEntries(Object.entries(app.readAges()).map(([name, at]) => {
                const age = Date.now() - at;
                return [name, force || age < 0 || age >= FRESH_MS];
            }));
            if (Object.values(due).some(Boolean)) await app.loadInbox(due);
            if (!current()) return;
            account().tbhsAsked = true;
            render();
            if (state.personalFeedLoaded || app.locked()) return;
        }
    }

    // MARK: Finish your profile (ProfileFinishChecklist)

    function renderFinish() {
        const own = account();
        const host = element("profileFinish", (made) => $("#schoolCard").before(made));
        const picture = state.profile?.profile_picture_url;
        const photo = Boolean(state.pendingProfilePhoto || (picture && !String(picture).includes("default.png")));
        // A step's answer still loading would change "N of M" under a finger.
        const asks = state.config?.enable_ngl_link !== false && !$("#askLinkSection").classList.contains("hidden");
        const waiting = !state.profile || own.forYou === undefined || (asks && !state.askLink);
        const steps = waiting ? [] : finishSteps({
            photo, bio: Boolean(state.profile.bio?.trim()), askMe: asks ? Boolean(state.askLink.is_active) : null, forYou: own.forYou,
        });
        const done = steps.filter((step) => step.done).length;
        own.finishOpen ??= photo ? undefined : true;
        const open = own.finishOpen === true;
        const next = steps.find((step) => !step.done);
        // Under the identity while there is no photo, else below God Mode.
        const stats = $("#profileCard .profile-stats-grid");
        if (!photo && stats) { if (stats.previousElementSibling !== host) stats.before(host); }
        else if ($("#schoolCard").previousElementSibling !== host) $("#schoolCard").before(host);
        draw(host, !next ? "" : `<button type="button" class="profile-finish-pill" data-profile-finish aria-expanded="${open}">Finish your profile · ${done} of ${steps.length}${CHEVRON}</button>
            ${open ? `<div class="profile-finish-steps">${steps.map((step) => `<button type="button" data-finish-step="${step.id}" ${step === next ? 'class="is-next"' : ""} ${step.done ? "disabled" : ""}>${step.label}</button>`).join("")}</div>` : ""}`);
    }

    /** The Main · For You switch has settled: hidden (null), "For You +" (false) or a profile (true). */
    function forYouSettled(slot) {
        account().forYou = !slot || slot.hidden ? null : slot.querySelector("button").textContent !== "For You +";
        renderFinish();
    }

    // MARK: Known for (ProfileKnownForCard)

    const notes = () => state.tbhInboxItems.filter((item) => !blocked(item.author_user_id))
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, NOTE_LIMIT);

    const noteMarkup = (note) => `<article class="known-note"><small>${escapeHTML(promptForKey(note.prompt_key).title)}</small>
        <p>${escapeHTML(note.body)}</p>
        <footer>${avatarMarkup({ first_name: note.author_first_name, last_name: note.author_last_name, profile_picture_url: note.author_profile_picture_url }, "row-avatar known-note-avatar")}<span>${escapeHTML(noteByline(note))}</span></footer></article>`;

    function renderKnownFor() {
        const own = account();
        const host = $("#profileKnownFor");
        const allTime = state.topQuestionsAllTime || [];
        const tiles = (allTime.length ? allTime : state.topQuestionsWeekly || []).slice(0, 3);
        const note = notes()[0];
        const polls = tiles.length ? '<div class="known-tiles"></div>'
            : own.pollsFailed ? '<div class="known-empty" role="status"><strong>Couldn\'t load polls</strong><button type="button" data-known-retry>Try again</button></div>'
                : !state.topQuestionsAllTime ? '<div class="known-loading" role="status">Loading...</div>'
                    : '<div class="known-empty"><strong>No polls yet</strong><small>Play to get picked</small><button type="button" class="primary-button" data-profile-play>Play</button></div>';
        // A failed inbox read says nothing, never "No TBHs yet".
        const read = !app.tbhEnabled() || state.tbhLoaded > 1;
        const tbhs = note ? noteMarkup(note) : !read && own.tbhsAsked ? "" : !read ? '<div class="known-loading" role="status">Loading...</div>'
            : `<div class="known-empty"><strong>No TBHs yet</strong>${app.tbhEnabled() ? chevronRow("data-known-request-tbh", `Request a TBH · ${app.tbhCost().toLocaleString()} aura`) : ""}</div>`;
        const html = `<h3>Known for</h3>${polls}${tbhs ? `<h4>TBHs</h4>${tbhs}` : ""}${chevronRow("data-known-all", "See all")}`;
        const drawn = draw(host, html, html + JSON.stringify(tiles.map((item) => [item.question_id || item.id, item.question_text, item.image_url, item.vote_count])));
        if (drawn && tiles.length) renderPolls(host.querySelector(".known-tiles"), tiles);
    }

    async function loadPolls() {
        const own = account();
        const current = app.accountScope();
        const [weekly, allTime] = await Promise.allSettled([
            api().getTopQuestions(own.id, "weekly", 10), api().getTopQuestions(own.id, "all_time", 10),
        ]);
        if (!current()) return;
        if (Array.isArray(weekly.value)) state.topQuestionsWeekly = weekly.value;
        if (Array.isArray(allTime.value)) state.topQuestionsAllTime = allTime.value;
        own.pollsFailed = weekly.status === "rejected" || allTime.status === "rejected";
        renderKnownFor();
    }

    /** KnownForSeeAllScreen: both poll lists, and your TBHs on your own profile. */
    function openAll({ weekly, allTime, own = false }) {
        if (!screen) {
            screen = Object.assign(document.createElement("section"), { id: "knownForScreen", className: "detail-screen known-screen hidden" });
            screen.setAttribute("role", "dialog");
            screen.setAttribute("aria-modal", "true");
            screen.setAttribute("aria-label", "Known for");
            screen.addEventListener("click", (event) => {
                if (event.target.closest("[data-known-close]")) app.closeScreen(screen);
                const poll = event.target.closest("[data-top-poll]");
                if (poll) app.openPoll(poll.dataset.topPoll, poll.closest("[data-known-list=weekly]") ? screenPolls.weekly : screenPolls.allTime);
            });
        }
        screenPolls = { weekly: weekly || [], allTime: allTime || [] };
        const received = own ? notes() : [];
        screen.innerHTML = `<header class="detail-screen-header"><button type="button" class="known-close" data-known-close data-focus-on-open>Close</button><strong>Known for</strong><span></span></header>
            <div class="detail-screen-content"><h3>Top Polls This Week</h3><div class="profile-poll-list" data-known-list="weekly"></div>
            <h3>Top Polls All Time</h3><div class="profile-poll-list" data-known-list="allTime"></div>
            ${received.length ? `<h3>TBHs</h3>${received.map(noteMarkup).join("")}` : ""}</div>`;
        renderPolls(screen.querySelector('[data-known-list="weekly"]'), screenPolls.weekly, "No polls this week yet");
        renderPolls(screen.querySelector('[data-known-list="allTime"]'), screenPolls.allTime, "No polls yet");
        document.body.append(screen);
        app.openScreen(screen);
    }

    // MARK: More (OwnProfileMoreCard)

    function renderMore() {
        const host = element("profileMore", (made) => $("#purchasesSection").after(made));
        if (!host.firstChild) {
            host.innerHTML = `<h3>More</h3>${chevronRow("data-profile-questions", "My Questions", `<i>${QUESTION}</i>`)}
                ${chevronRow("data-profile-invite-friends", "Invite friends", `<i>${uiIcon("person-badge-plus")}</i>`)}`;
        }
        const memories = $("#memoriesEntry");
        if (memories && memories.parentElement !== host) host.querySelector("h3").after(memories);
        host.hidden = false;
    }

    // MARK: Page

    function render() {
        if (!app.enabled()) return hide();
        if (state.activePanel !== "profile" || !state.profile) return;
        renderNew();
        renderFinish();
        renderKnownFor();
        renderMore();
    }

    function hide() {
        for (const id of ["profileNew", "profileKnownFor", "profileFinish", "profileMore"]) {
            const host = $(`#${id}`);
            if (host) host.hidden = true;
        }
        const memories = $("#profileMore #memoriesEntry");
        if (memories) $("#schoolCard").after(memories);
    }

    /** The account left: nothing of it stays in the cards, the See all screen or memory. */
    function forget() {
        mine = {};
        visits += 1;
        screenPolls = { weekly: [], allTime: [] };
        if (screen) {
            if (!screen.classList.contains("hidden")) app.closeScreen(screen, { fromHistory: true });
            screen.remove();
            screen = null;
        }
        hide();
        for (const id of ["profileNew", "profileKnownFor", "profileFinish", "profileMore"]) $(`#${id}`)?.replaceChildren();
    }

    const steps = {
        photo: () => $("#profileCard [data-edit-photo]")?.click(),
        bio: () => app.openBio(),
        askMe: () => $("#askLinkSection").scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }),
        forYou: () => $("#profileCard [data-profile-fy]")?.click(),
    };

    $("#profilePanel").addEventListener("click", (event) => {
        const on = (name) => event.target.closest(`[data-${name}]`);
        if (on("profile-inbox")) app.openInbox();
        else if (on("profile-pick")) app.openPick(on("profile-pick").dataset.profilePick);
        else if (on("profile-tbh")) app.openTbh(on("profile-tbh").dataset.profileTbh, on("profile-tbh").dataset.tbhAsked === "true");
        else if (on("profile-see-who")) app.openGodMode();
        else if (on("profile-play")) app.play();
        else if (on("profile-finish")) {
            account().finishOpen = !account().finishOpen;
            renderFinish();
            $("#profileFinish [data-profile-finish]")?.focus({ preventScroll: true });
        } else if (on("finish-step")) steps[on("finish-step").dataset.finishStep]();
        else if (on("known-all")) openAll({ weekly: state.topQuestionsWeekly, allTime: state.topQuestionsAllTime, own: true });
        else if (on("known-retry")) {
            account().pollsFailed = false;
            renderKnownFor();
            void loadPolls();
        } else if (on("known-request-tbh")) app.requestTbh();
        else if (on("profile-questions")) app.openQuestions();
        else if (on("profile-invite-friends")) {
            const row = on("profile-invite-friends");
            row.inert = true;
            void app.invite(row.querySelector("span")).finally(() => { row.inert = false; });
        }
        else if (on("top-poll")) {
            app.openPoll(on("top-poll").dataset.topPoll, state.topQuestionsAllTime?.length ? state.topQuestionsAllTime : state.topQuestionsWeekly);
        } else if (event.target.closest("#profileNew.is-locked")) app.openInbox();
    });

    return { render, renderNew, visit, refresh: loadPolls, forYouSettled, openAll, forget };
}
