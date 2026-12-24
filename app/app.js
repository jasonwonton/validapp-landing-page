import { createTbhPages } from "./tbh-pages.js";
import { bindReactionLedger } from "./reaction-ledger.js";
import { optimisticReactionState } from "./reaction-state.js";
import { isPlanToken } from "./routes/plan-link.js";
import { authAttempt, endWebSession, onOtherSignOut, signOutPending, withSessionLock, withSignOutLock } from "./auth-guard.js";
import { BLOCK_CHANGE_EVENT, ValidAPI } from "./api.js";
import { deviceInstallationId } from "./installation-id.js";
import { uiIcon } from "./ui-icons.js";
import { feedVoterLine, rowTime, senderGradeIsSafe, senderStatement, tbhSenderLine } from "./feed-sender.js";
import { PASSKEY_SETUP_NOT_COMPLETED_MESSAGE, clearEarlyChallenge, createAdditionalPasskey, createSignupPasskey, passkeysSupported, prefetchSignInChallenge, signInWithPasskey } from "./passkeys.js";
import { authBrowserURL, signupInviteURL, checkPasskeyEnvironment, completeSignupSafely, enablePreviewSignup, reportAuthFailure, needsPhoneReverification } from './auth-reliability.js';
import { startPerformanceMonitoring } from "./performance.js";
import { createRealtimeList } from "./realtime-list.js";
import { activateRoute, preloadRoute } from "./routes/route-loader.js";
import { clearRuntimeStyles, setRuntimeStyles } from "./runtime-style.js";
import { configureMediaFallback, imageCandidates, installMediaImageFallback, isEligiblePublicMediaURL, mediaImageMarkup, setMediaImageSource } from "./media-url.js";
import { alertSheet, choiceSheet, confirmSheet } from "./ui-dialogs.js";
import { forgetPollParticipation, isPollsOffRefusal, pollsOff, privacyRowSubtitle, recordPollParticipation } from "./safety/privacy-model.js";
import { PERSON_SAFETY_COPY, SAFETY_FLOWS_UNAVAILABLE, confirmBlock } from "./safety/person-safety.js";
import { showToast } from "./toast.js";
import { isContentRefusal, userMessage } from "./user-message.js";
import { answerPayload, buildChoicePool, canStartPlay, contactUploadPayload, playFriendsVoteFields, selectPlayChoices } from "./play-choices.js";
import { ANONYMOUS_SUBMITTER_NAME, AUTHOR_ANONYMITY_HINT, feedQuestionAttribution, playQuestionAttribution } from "./question-attribution.js";
import { cameraTabHint, createMementoDay } from "./camera/memento-day.js";

// A private invite travels in the fragment so it never reaches the web
// server. Remove it before starting diagnostics or constructing a return URL.
// Keep it only until this page signs in, never in the shared link cache.
let pendingPlanInvite = null;
function capturePlanInvite() {
    if (!location.hash.startsWith("#hangout=")) return;
    const token = location.hash.slice("#hangout=".length);
    history.replaceState(history.state, "", location.pathname + location.search);
    pendingPlanInvite = isPlanToken(token) ? token : null;
    return pendingPlanInvite;
}
capturePlanInvite();
addEventListener("hashchange", () => {
    if (!capturePlanInvite() || !state.navigationInitialized) return;
    if (!chatsOn() || state.config?.plans_enabled !== true) {
        pendingPlanInvite = null;
        return;
    }
    switchPanel("chats", { historyMode: "replace", restoreScroll: false });
});

// The localhost-only demo fixtures load on demand so they never join the
// production module graph or the service-worker shell.
const demoMode = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
    && new URLSearchParams(location.search).get("demo") === "1";
// ?webcontacts=: every state of contacts on the web (contacts/demo.js).
const demoContacts = demoMode ? new URLSearchParams(location.search).get("webcontacts") || "" : "";
// No top-level await: production evaluates this module synchronously.
let api = demoMode ? null : new ValidAPI();
configureMediaFallback({ apiBase: api?.baseURL });
installMediaImageFallback();
let chatPresence = null;
// The votes are in (six7 docs/votes-are-in.md): the Profile entry, the recap
// screen and its one open on its own per account. Loaded on demand (with its
// stylesheet), so it stays out of the startup shell.
// Safety flows (safety/index.js): report sheets with the iOS categories,
// Privacy, locked states. Loaded on demand with their stylesheet.
let safetyPromise = null;
function safety() {
    safetyPromise ||= import("./safety/index.js").catch((error) => {
        safetyPromise = null;
        throw error;
    });
    return safetyPromise;
}
// Every report entry point: the flows, or (offline) chat's line and null, never a silent tap.
async function safetyFlows() {
    try {
        return await safety();
    } catch (_) {
        showToast(SAFETY_FLOWS_UNAVAILABLE);
        return null;
    }
}
// "Sign in as a parent" on the sign-in sheet. Turning it on is a product decision. Off (as shipped): never offered, and the
// server isn't asked. Only on localhost do the demo and ?parents=1 show it, for tests (tests/parents.spec.js).
const PARENT_SIGN_IN = false;
const parentSignInOn = PARENT_SIGN_IN || demoMode
    || (["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).get("parents") === "1");
// A parent's sign-in and read-only view (app/parents/): "offer" on the sign-in
// sheet, "resume" at a start. It borrows these startup functions from here:
// importing them itself would split them out of the first load, which is at
// its budget (scripts/check-performance-budgets.mjs).
const parents = (step) => import("./parents/index.js").then((module) => module[step](api, [endWebSession, feedVoterLine, withSignOutLock, parentCodeCheck]), () => 0);
let votesAreInPromise = null;
function votesAreIn() {
    votesAreInPromise ||= import("./votes-are-in/index.js").then(({ createVotesAreIn }) => createVotesAreIn({
        getAPI: () => api,
        getUserId: () => api?.user?.id || null,
        getConfig: () => state.config,
        getInstallId: () => deviceInstallationId(),
        openScreen: (screen) => openDetailScreen(screen),
        // Leaving for a chat: that route replaces this history entry.
        closeScreen: (screen, { leaving = false } = {}) => closeDetailScreen(screen, { fromHistory: leaving }),
        openChat: openChatFromElsewhere,
        chatsEnabled: () => state.config?.enable_chats === true && state.config?.enable_web_chats === true,
        shareCards: () => shareCards(),
    })).catch((error) => {
        votesAreInPromise = null;
        throw error;
    });
    return votesAreInPromise;
}
// For You (the Feed tab's For You page and For You profiles): loaded on
// demand, only while /config's enable_web_for_you is on (for-you/contract.js;
// a local-host ?foryou=1 for development). With it off nothing loads.
let forYouPromise = null;
let forYouSettled = false;
function forYouMayShow() {
    if (state.config?.enable_web_for_you === true && state.config?.for_you_enabled === true) return true;
    return ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) && /[?&]foryou=(?!0)/.test(location.search);
}
function syncForYou() {
    const refreshed = Boolean(api?.user?.id && profileRedesign());
    $("#bottomNav").classList.toggle("floating-tabs", refreshed);
    if (refreshed) ensureProfileStyles();
    syncAppearance(refreshed ? api.user.id : null);
    if (!forYouPromise && !(forYouMayShow() && api?.user?.id)) return;
    forYouPromise ||= import("./for-you/index.js").then(({ createForYou }) => createForYou({
        getAPI: () => api,
        getUserId: () => api?.user?.id || null,
        getConfig: () => state.config,
        getSchoolName: () => state.profile?.school_name || null,
        openFriend: (userId, friend) => classmateOnTop(() => openFeedRowProfile(userId, friend)),
        friendBlocked: id => state.blockedPeopleAccount === api?.user?.id && state.playBlockedUserIds.includes(id),
        switchHost: $("#feedPanel"),
        feedUnread: () => state.feedUnread,
        feedPageChanged: () => { renderTabBadges(); if (state.activePanel === "feed" && state.feedItems.length) renderFeed(); },
        feedTabActive: () => state.activePanel === "feed" && document.body.classList.contains("authenticated"),
        openScreen: (screen) => openDetailScreen(screen),
        closeScreen: (screen) => closeDetailScreen(screen),
        notifications: () => (demoMode && demoNotificationBridge()) || chatNotificationBridge,
    })).catch((error) => {
        forYouPromise = null;
        throw error;
    });
    void forYouPromise.then((forYou) => forYou.sync()).catch(() => null).then(() => {
        if (forYouSettled) return;
        forYouSettled = true;
        renderTabBadges();
    });
}
// Queued watch events, an unfinished For You profile (handle and bio), what was searched and
// tagged, and the contacts invited: the account's own, so none stays after a sign-out.
const LEAVES_WITH_ACCOUNT = ["valid:forYou.outbox.", "valid:forYou.pendingProfile:", "valid:forYou.postIngestCaps.",
    "valid:forYou.recentSearches.", "valid:forYou.recentTags.", "valid:play:suggested-invites:"];
function forgetForYouOutboxes() {
    try {
        for (const key of Object.keys(localStorage)) if (LEAVES_WITH_ACCOUNT.some((prefix) => key.startsWith(prefix))) localStorage.removeItem(key);
    } catch (_) { /* storage blocked: nothing was kept */ }
    // Posts to For You still waiting to go (for-you/post-queue.js) are the account's too:
    // stopped first, so none writes itself back, then deleted.
    window.dispatchEvent(new Event("valid:for-you-posts-forget"));
    return deleteLocalDatabase("valid-for-you-posts");
}
function deleteLocalDatabase(name) {
    return new Promise((resolve) => {
        try {
            const request = indexedDB.deleteDatabase(name);
            request.onsuccess = request.onerror = request.onblocked = () => resolve();
        } catch (_) { resolve(); }
        setTimeout(resolve, 1000);
    });
}

// Votes still waiting to reach the server (play-votes/): sent again when the
// app opens, comes back or reconnects. The key says some are, so a launch
// loads nothing otherwise.
const PLAY_VOTES_WAITING_KEY = "valid:playVotesWaiting";
let playVotesPromise = null;
let playVotesLoaded = null;
function playVotes() {
    playVotesPromise ||= import("./play-votes/index.js").then(({ createPlayVotes }) => (playVotesLoaded = createPlayVotes({
        getAPI: () => api, state, accountScope, expectedAura: expectedAuraPerAnswer, protectAura: protectOptimisticEarnedProfile,
        clearAura: clearOptimisticEarnedProfile, renderHeader: renderProfileHeader, animateAura: animateAuraChange, renderPlay, renderCongrats: renderPlayCongrats,
        celebrateStreak: showStreakCelebration, refreshProfile, refreshGate: refreshFeedGateStatus, offerRepeatPick,
    }))).catch((error) => {
        playVotesPromise = null;
        throw error;
    });
    return playVotesPromise;
}
function playVotesOwner() {
    try { return localStorage.getItem(PLAY_VOTES_WAITING_KEY); } catch (_) { return null; }
}
// Signed out, only votes a day old are looked for, to delete them.
function resumePlayVotes() {
    const userId = api?.user?.id;
    if (userId ? playVotesLoaded || playVotesOwner() === String(userId) : playVotesOwner()) void playVotes().then((votes) => userId ? votes.resume() : votes.prune()).catch(() => null);
}
function waitingPlayVotes(userId) {
    return playVotesLoaded || playVotesOwner() === String(userId) ? playVotes().then((votes) => votes.waiting(String(userId))).then((votes) => votes.length).catch(() => 0) : Promise.resolve(0);
}
// A session that ended by itself keeps them for the same account's next
// sign-in (PendingVoteStore.keepForSameAccount); a chosen exit deletes them.
function pausePlayVotes() { playVotesLoaded?.forget(); }
function forgetPlayVotes() {
    pausePlayVotes();
    try { localStorage.removeItem(PLAY_VOTES_WAITING_KEY); } catch (_) { /* storage blocked: nothing was kept */ }
    return deleteLocalDatabase("valid-play-votes");
}
let presenceLifecycle = null;
let callListenerStarted = false;
let quizDialog = null;
let quizSignupClaim = null;
async function showSchoolQuiz(destination = 'home', challenge = null, stillHere = () => true) {
    if (!api.user?.id) return;
    if (quizDialog?.open) {
        // A result alert may replace any screen except a match that is starting or on the clock.
        if (destination !== 'results' || quizDialog.querySelector('.sq-clock,.sq-matchup,[data-action=cancel]')) return;
        quizDialog.close();
    }
    const sameAccount = accountScope();
    const current = () => sameAccount() && stillHere();
    try {
        const { openQuiz, claimGuestElo } = await import('./school-quiz.js');
        if (quizSignupClaim) await quizSignupClaim;
        if (current()) await claimGuestElo(api);
        if (current() && !quizDialog?.open) {
            quizDialog = openQuiz({api, destination, challenge, profile:openFeedRowProfile});
        }
    } catch { if (current()) showToast('Could not open Smartest School.'); }
}
// ?quiz=rankings follows a sign-up, ?quiz=results&c=<challenge> a result alert.
function handleQuizRoute(params) {
    const destination = params.get('quiz');
    if (!['rankings', 'results'].includes(destination)) return;
    const clean = new URL(location.href);
    for (const key of ['quiz', 'signup', 'c']) clean.searchParams.delete(key);
    history.replaceState(history.state, '', clean);
    try { sessionStorage.removeItem('valid:quiz-school'); } catch {}
    void showSchoolQuiz(destination, destination === 'results' ? params.get('c') : null);
}
let weeklyGame = null;
let weeklyGameOpening = false;
let weeklyGameGeneration = 0;

// The Game of the Week in the Inbox (FeedView+PersonalInbox): the first row
// of the "All" list for a student with a school. One game is a row with its
// rank and a small × to hide it; two or three live games are a row of tiles
// (EasterEggGamesCard). Hidden, it leaves a "Show game" row to bring it back.
// The server already drops games a browser can't host from `games`.
const weeklyGameState = { featured: null, slots: [], loadedAt: 0, ranks: new Map(), entry: null, artMarkup: null };
const WEEKLY_GAME_RANK_MAX_AGE_MS = 2 * 60_000;
const weeklyGameHiddenKey = (userId) => `valid:weekly-game-hidden:${userId}`;

function weeklyGameHidden() {
    const key = weeklyGameHiddenKey(api.user?.id);
    try { return sessionStorage.getItem(key) === "1" || localStorage.getItem(key) === "1"; } catch (_) { return false; }
}

// EasterEggGameStore.hideRow: hidden for this session, and for good while
// the game still needs discovering.
function setWeeklyGameHidden(hidden) {
    const key = weeklyGameHiddenKey(api.user?.id);
    try {
        if (hidden) {
            sessionStorage.setItem(key, "1");
            if (weeklyGameState.featured?.discovery_required) localStorage.setItem(key, "1");
        } else {
            sessionStorage.removeItem(key);
            localStorage.removeItem(key);
        }
    } catch (_) { /* Without storage the row comes back on the next visit. */ }
}

function resetWeeklyGameEntry() {
    Object.assign(weeklyGameState, { featured: null, slots: [], loadedAt: 0, entry: null });
    weeklyGameState.ranks.clear();
    const root = document.querySelector("#weeklyGameRoot");
    if (root) { root.replaceChildren(); root.hidden = true; }
}

function weeklyGameArtMarkup(release, size) {
    return weeklyGameState.artMarkup?.(release, size) || "";
}

// PlayCongratsView: "Play ‹title›" below "w aura" when the game is open to
// this student (a school, and a game the server offers).
function postPlayWeeklyGame() {
    if (!state.profile?.school_id || !weeklyGameState.entry || !weeklyGameState.featured?.release) return null;
    return { release: weeklyGameState.featured.release };
}

const weeklyGameHome = (release) => (release?.home && typeof release.home === "object" ? release.home : {});
const weeklyGameShowsScore = (release) => weeklyGameHome(release).score !== false && release?.score_validator !== "unranked-v1";

// EasterEggGameSlot.daysLeft: `ends_on` is a US Pacific date.
function weeklyGameDaysLeft(endsOn, now = new Date()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endsOn || "")) return null;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    return Math.round((Date.parse(`${endsOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

function weeklyGameSlotTag(slot) {
    if (slot.label) return slot.label;
    const days = weeklyGameDaysLeft(slot.ends_on);
    if (days !== null) {
        if (days === 0) return "Ends today";
        if (days === 1) return "Ends tomorrow";
        const [year, month, day] = slot.ends_on.split("-").map(Number);
        return `Ends ${new Date(year, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
    }
    const rank = weeklyGameShowsScore(slot.release) ? weeklyGameState.ranks.get(slot.release.id)?.rank : null;
    if (slot.kind === "weekly") return rank ? `This week · #${rank}` : "This week";
    return rank ? `#${rank}` : "Play";
}

// The small line under a tile: Admin's caption, or the end date in its last week.
function weeklyGameSlotCaption(slot) {
    if (slot.label) return slot.label;
    const days = weeklyGameDaysLeft(slot.ends_on);
    return days !== null && days <= 7 ? weeklyGameSlotTag(slot) : "";
}

function weeklyGamePledge(release) {
    const home = weeklyGameHome(release);
    return home.mode === "campaign" && home.title && home.cta && Array.isArray(home.chips) ? home.chips[0] || "" : "";
}

function weeklyGameSlotLabel(slot) {
    const tag = weeklyGameSlotTag(slot);
    return [slot.release.title, weeklyGamePledge(slot.release), tag === "Play" ? "" : tag].filter(Boolean).join(", ");
}

function wireGameAdvance(row, button) {
    const atEnd = () => row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
    const update = () => {
        const back = atEnd();
        if (button.classList.contains('at-end') === back) return;
        button.classList.toggle('at-end', back);
        button.setAttribute('aria-label', back ? 'Back to first game' : 'More games');
    };
    row.addEventListener('scroll', update, {passive:true});
    update();
    button.addEventListener('click', () => {
        // Start with the partially visible tile, including after a manual swipe.
        const viewport = row.getBoundingClientRect();
        const next = Array.from(row.children).find(tile => tile.getBoundingClientRect().right > viewport.right + 1);
        const left = atEnd() || !next ? 0 : row.scrollLeft + next.getBoundingClientRect().left - viewport.left;
        row.scrollTo({left, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    });
}

function renderWeeklyGameEntry() {
    const root = document.querySelector("#weeklyGameRoot");
    if (!root) return;
    const release = weeklyGameState.featured?.release;
    const hasQuiz = weeklyGameState.slots.some(slot=>slot.quiz);
    if (!state.profile?.school_id || (!hasQuiz && (!weeklyGameState.entry || !release))) {
        root.replaceChildren();
        root.hidden = true;
        return;
    }
    root.hidden = false;
    const hideButton = (label) => `<button class="inbox-row-hide" type="button" data-weekly-game-hide aria-label="${escapeHTML(label)}">${uiIcon("close")}</button>`;
    if (weeklyGameHidden()) {
        root.innerHTML = `<button class="weekly-game-recovery" type="button" data-weekly-game-restore aria-label="Show Game of the Week">${uiIcon("gamecontroller")}<span>Game of the Week</span><strong>Show game</strong></button>`;
        return;
    }
    const slots = weeklyGameState.slots;
    if (slots.length >= 2 || hasQuiz) {
        const offset = root.querySelector('.weekly-game-tile-row')?.scrollLeft;
        root.innerHTML = `<div class="weekly-game-row weekly-game-tiles">
            <div class="weekly-game-tile-row">${slots.map((slot, index) => {
                if (slot.quiz) {
                    const icon = ['brain','trophy','bolt'].includes(slot.quiz.icon) ? slot.quiz.icon : 'brain';
                    const art = /^[a-zA-Z0-9_-]{1,90}\.(png|webp)$/.test(slot.quiz.art) ?
                        'https://validappcdn.com/games/art/' + slot.quiz.art : '/quiz/' + icon + '.svg';
                    const badge = slot.quiz.badge ? `<span class="weekly-game-pledge">${escapeHTML(slot.quiz.badge)}</span>` : '';
                    return `<button type="button" class="weekly-game-tile" data-open-quiz><span class="weekly-game-tile-icon${slot.quiz.featured ? ' quiz-featured' : ''}"><img alt="" decoding="async" width="44" height="44" src="${art}">${badge}</span><span class="weekly-game-tile-name">Smartest School</span></button>`;
                }
                const caption = weeklyGameSlotCaption(slot);
                const pledge = weeklyGamePledge(slot.release);
                const label = weeklyGameSlotLabel(slot);
                return `<button class="weekly-game-tile" type="button" data-weekly-game-tile="${index}" aria-label="${escapeHTML(label)}"><span class="weekly-game-tile-icon">${weeklyGameArtMarkup(slot.release, 44)}${pledge ? `<span class="weekly-game-pledge">${escapeHTML(pledge)}</span>` : ""}</span><span class="weekly-game-tile-name">${escapeHTML(slot.release.title || "Game")}</span>${caption ? `<small>${escapeHTML(caption)}</small>` : ""}</button>`;
            }).join("")}</div>
            ${slots.length > 3 ? `<div class="weekly-game-controls">
                ${hideButton("Hide games")}
                <button type="button" class="weekly-game-advance" aria-label="More games">${uiIcon('next')}</button>
            </div>` : hideButton("Hide games")}
        </div>`;
        const row = root.querySelector('.weekly-game-tile-row');
        if (offset) row.scrollLeft = offset;
        if (slots.length > 3) wireGameAdvance(row, root.querySelector('.weekly-game-advance'));
        return;
    }
    const home = weeklyGameHome(release);
    const rank = weeklyGameShowsScore(release) ? weeklyGameState.ranks.get(release.id)?.rank : null;
    const subtitle = home.feed_subtitle || `${release.title || "Play"}${rank ? ` · #${rank}` : ""}`;
    root.innerHTML = `<div class="weekly-game-row">
        <button class="weekly-game-row-main" type="button" data-weekly-game-open><span class="weekly-game-row-art">${weeklyGameArtMarkup(release, 48)}</span><span class="weekly-game-row-copy"><strong>${escapeHTML(home.feed_title || "Game of the Week")}</strong><small>${escapeHTML(subtitle)}</small></span>${uiIcon("next")}</button>
        ${hideButton("Hide Game of the Week")}
    </div>`;
}

// The school rank under each game (GamesModel.board.me). Reading a board
// never records discovery or starts a run.
async function refreshWeeklyGameRanks(generation, { force = false } = {}) {
    const releases = (weeklyGameState.slots.length >= 2 || weeklyGameState.slots[0]?.quiz ? weeklyGameState.slots.map((slot) => slot.release) : [weeklyGameState.featured?.release])
        .filter((release) => release?.id && weeklyGameShowsScore(release))
        // Leave offscreen leaderboards to the game home. Keep the existing Inbox request budget.
        .slice(0, 3)
        .filter((release) => force || Date.now() - (weeklyGameState.ranks.get(release.id)?.at || 0) > WEEKLY_GAME_RANK_MAX_AGE_MS);
    if (!releases.length || !api.getWeeklyGameLeaderboard) return;
    await Promise.all(releases.map(async (release) => {
        const board = await api.getWeeklyGameLeaderboard(release.id).catch(() => null);
        if (generation !== weeklyGameGeneration || !board) return;
        weeklyGameState.ranks.set(release.id, { rank: board.unlocked === false ? null : board.me?.rank || null, at: Date.now() });
    }));
    if (generation !== weeklyGameGeneration) return;
    // On a scrolling row only the accessibility labels use ranks. Updating them
    // in place keeps focus and momentum when a slow rank request completes.
    if (weeklyGameState.slots.length > 3) {
        document.querySelectorAll('#weeklyGameRoot [data-weekly-game-tile]').forEach(button => {
            const slot = weeklyGameState.slots[Number(button.dataset.weeklyGameTile)];
            if (slot?.release) button.setAttribute('aria-label', weeklyGameSlotLabel(slot));
        });
    } else {
        renderWeeklyGameEntry();
    }
}

async function refreshWeeklyGame({ forceRanks = false } = {}) {
    if (!api.user?.id || !api.getWeeklyGame) { resetWeeklyGameEntry(); return; }
    const generation = ++weeklyGameGeneration;
    try {
        const result = await api.getWeeklyGame();
        if (generation !== weeklyGameGeneration || !api.user?.id) return;
        const [{ weeklyGameEntry }, { gameArtMarkup }] = await Promise.all([import('./weekly-game/compat.js'), import('./weekly-game/home.js')]);
        if (generation !== weeklyGameGeneration) return;
        weeklyGameState.artMarkup = gameArtMarkup;
        weeklyGameState.featured = result || null;
        // Follow the selected weekly release. A game this web player can't run
        // yet still appears and its home says where to play it; only the
        // server's generic update notice (no game to name) stays hidden.
        weeklyGameState.entry = weeklyGameEntry(result?.release);
        weeklyGameState.slots = (Array.isArray(result?.games) ? result.games : [])
            .filter((slot) => slot?.release && weeklyGameEntry(slot.release))
            .slice(0, 10);
        if (result?.school_quiz) {
            if (weeklyGameState.entry && !weeklyGameState.slots.length) weeklyGameState.slots.push({ release:result.release, kind:'weekly' });
            weeklyGameState.slots = weeklyGameState.slots.filter(slot => slot.release.game_id !== "hand-ninja");
            const position = Math.max(0, (result.school_quiz.position || 1) - 1);
            weeklyGameState.slots.splice(position, 0, {quiz:result.school_quiz});
        }
        weeklyGameState.loadedAt = Date.now();
        renderWeeklyGameEntry();
        void refreshWeeklyGameRanks(generation, { force: forceRanks });
    } catch (_) { /* Feed remains usable if the optional game request fails. */ }
}

async function openWeeklyGame({ release = null, launch = false } = {}) {
    if (weeklyGameOpening || !api.user?.id) return;
    const userId = api.user.id;
    weeklyGameOpening = true;
    try {
        const { createWeeklyGame } = await import('./weekly-game/index.js');
        if (api.user?.id !== userId) return;
        // Closing a game refreshes its rank on the Inbox row.
        weeklyGame ||= createWeeklyGame({ api, getProfilePhoto: () => state.profile?.profile_picture_url, onClose: () => { void refreshWeeklyGame({ forceRanks: true }); } });
        await weeklyGame.open({ release, launch });
    } catch (error) { showToast(userMessage(error, 'Could not open the weekly game.')); }
    finally { weeklyGameOpening = false; }
}
const DEFAULT_FULL_REVEAL_AURA_COST = 1000;
const TURNSTILE_ACTION = "phone_otp_request";
const FEED_REACTIONS = [
    { type: "thumbs_down", emoji: "👎", label: "Thumbs Down" },
    { type: "surprised", emoji: "😮", label: "Surprised" },
    { type: "fire", emoji: "🔥", label: "Fire" },
    { type: "eyes", emoji: "👀", label: "Interesting" },
    { type: "funny", emoji: "😂", label: "Funny" },
    { type: "love", emoji: "❤️", label: "Love" },
];
const REACTION_BY_TYPE = new Map([
    ...FEED_REACTIONS,
    { type: "legacy_agree", emoji: "👍", label: "Agree" },
].map((reaction) => [reaction.type, reaction]));
const TBH_PROMPTS = [
    { key: "anything", title: "Anything — just be honest", starters: ["TBH, you’re…", "Something I appreciate about you is…", "You might not know this, but…"] },
    { key: "first_impression", title: "Your first impression of me", starters: ["My first impression was…", "At first I thought you were…", "You came across as…"] },
    { key: "best_quality", title: "My best quality", starters: ["Your best quality is…", "People can count on you to…", "You make people feel…"] },
    { key: "your_vibe", title: "What vibe do I give off?", starters: ["Your vibe is…", "You remind me of…", "The energy you bring is…"] },
    { key: "good_memory", title: "A good memory you have of me", starters: ["A memory I still think about is…", "I’ll always remember when…", "One good moment was…"] },
    { key: "something_to_hear", title: "Something I need to hear", starters: ["Something you should know is…", "Don’t forget that…", "I hope you realize…"] },
];
const PERSONAL_INBOX_FILTERS = {
    all: {
        title: "All",
        description: "Everything sent to you, newest first.",
        empty: "Polls, TBHs, and Ask Me messages will show up here.",
    },
    polls: {
        title: "Polls",
        description: "Votes and nominations you received.",
        empty: "Votes and nominations you receive will show up here.",
    },
    tbhs: {
        title: "TBHs",
        description: "Honest notes, requests, and TBHs you sent.",
        empty: "TBH requests and honest notes will show up here.",
    },
    ask_me: {
        title: "Ask Me",
        description: "Private questions and replies from your Ask Me link.",
        empty: "Questions and replies from your Ask Me link will show up here.",
    },
};
const state = {
    profile: null,
    activePanel: "feed",
    chatUnreadCount: 0,
    feedUnread: 0,
    feedType: "personal",
    personalInboxFilter: "all",
    myVotesOnly: false,
    schoolFeedSort: "recent",
    schoolFeedContent: "all",
    feedSearch: "",
    // The search text while it is a classmate picked from the results.
    feedPickedClassmate: "",
    feedClassmateResults: [],
    // A search of all history (search/), for one account, query and scope.
    inboxSearch: null,
    feedSearchTimer: null,
    feedSearchGeneration: 0,
    feedAppliedSearch: "",
    feedItems: [],
    feedOffset: 0,
    feedCursor: null,
    feedGeneration: 0,
    schoolPageGeneration: null,
    selectedFeedItemId: null,
    tbhPendingRequests: [],
    tbhSending: new Map(),
    tbhRemoving: new Set(),
    tbhInboxItems: [],
    tbhSentItems: [],
    schoolTbhItems: [],
    tbhGeneration: 0,
    selectedTbhRequestId: null,
    selectedTbhItem: null,
    tbhTargets: [],
    selectedTbhTargetId: null,
    selectedTbhPrompt: "anything",
    tbhRequestIdempotencyKey: null,
    tbhResponseIdempotencyKey: null,
    selectedTbhStarter: null,
    reactorTarget: null,
    reactionMutationGeneration: new Map(),
    selectedTopPoll: null,
    questions: [],
    classmates: [],
    activeClassmatesThisWeek: null,
    classmatesStatus: null,
    questionIndex: 0,
    choicesByQuestion: new Map(),
    // PlayViewModel's combined pool: uploaded contacts plus classmates.
    playContacts: [],
    // The God Mode card's invite slots: the contacts last ranked, and who was invited from the card.
    profileInvites: { contacts: null, ranked: [], invited: new Set() },
    playPool: [],
    playChoiceHistory: [],
    // Whom this account blocked: Play's pool and, until the server hides
    // them itself, the feed's rows (hidesBlockedFeedRow).
    playBlockedUserIds: [],
    // Whose list playBlockedUserIds is, and whether the server's was read.
    blockedPeopleAccount: null,
    blockedPeopleRead: null,
    playNeedsFriends: false,
    playLocked: null,
    playComplete: false,
    playAuraEarned: 0,
    skipsUsedInSet: 0,
    playTransition: null,
    playLockTimer: null,
    inviteStatus: null,
    config: null,
    pendingQuestionSubmissionKey: null,
    pendingQuestionDraft: null,
    questionSubmissions: [],
    questionSubmissionsGeneration: 0,
    questionSubmissionToRemove: null,
    highlightedQuestionSubmissionId: null,
    askLink: null,
    askAccess: null,
    askSafetyRefresh: false,
    askSafetyRefreshedAt: 0,
    askSafetyNotices: [],
    askSafetyNoticeHistory: [],
    pendingAskStoryPlatform: null,
    profilePrompt: 0,
    askLinkBusy: false,
    pendingAskActivation: false,
    askShareRevision: 0,
    pendingAskPrompt: null,
    askStoryFile: null,
    askStoryShareURL: null,
    anonymousInbox: null,
    selectedAnonymousQuestionId: null,
    anonymousInboxGeneration: 0,
    topQuestionsWeekly: null,
    topQuestionsAllTime: null,
    classmateDirectory: null,
    selectedClassmateProfile: null,
    selectedClassmateAskTarget: null,
    selectedClassmateTopQuestionsWeekly: null,
    selectedClassmateTopQuestionsAllTime: null,
    directorySelection: null,
    classmateProfileGeneration: 0,
    passkeyStatus: null,
    pendingAuraPurchase: null,
    stripeCheckout: null,
    stripeCheckoutPollTimer: null,
    godModeCancellation: null,
    godModeBilling: null,
    godModeCheckoutBusy: false,
    // The Yearly | Weekly switch's plan; yearly is pre-selected each time the
    // paywall opens. Only read while the server sells both (webPlans).
    godModePlan: "yearly",
    signupStep: 0,
    signupNearbySchools: [],
    signupSelectedSchool: null,
    signupSchoolFallback: false,
    signupSchoolLookupGeneration: 0,
    signupPhoneVerified: false,
    signupPhoneProof: null,
    signupRetryAt: 0,
    signupRetryMessage: "",
    signupVerifiedPhone: null,
    signupCompletionUncertain: false,
    turnstileWidgetId: null,
    turnstileToken: null,
    turnstileResolve: null,
    turnstileReject: null,
    questionArtworkFile: null,
    questionArtworkSourceFile: null,
    questionArtworkPreviewURL: null,
    questionArtworkProcessing: false,
    questionCrop: null,
    contactClassmateIds: new Set(),
    optimisticEarnedProfile: null,
    pendingProfileInformation: null,
    profileDraft: null,
    profileEditor: "hub",
    profileNearbySchools: [],
    profileSchoolLookupGeneration: 0,
    profileCheckedUsername: null,
    profilePanelLoadedAt: 0,
    profilePanelLoading: null,
    viewportBaselineWidth: window.innerWidth,
    viewportBaselineHeight: window.innerHeight,
    layoutBaselineWidth: window.innerWidth,
    layoutBaselineHeight: window.innerHeight,
    layoutViewportGap: 0,
    layoutViewportExpected: 0,
    installPrompt: null,
    webPushSubscription: null,
    webPushBusy: false,
    webPushRegistrationState: "off",
    webPushRegistrationError: "",
    webPushSigningOut: false,
    detailReturnFocus: null,
    detailUnderlyingScroll: null,
    feedLoadedAt: 0,
    pendingProfilePhoto: null,
    signupPhotoFile: null,
    signupPhotoURL: null,
    personalFeedItems: [],
    personalFeedHasMore: false,
    personalFeedLoaded: false,
    tbhLoaded: false,
    personalInboxVisible: false,
    personalInboxCutoff: null,
    tabScrollPositions: { feed: 0, play: 0, chats: 0, profile: 0 },
    navigationInitialized: false,
    handlingPopState: false,
    pullRefreshStartY: null,
    pullRefreshDistance: 0,
    waitingServiceWorker: null,
    appUpdateRequested: false,
};

// What one account's session put in `state`: reset to these starting values
// when that account leaves the page (forgetSignedInAccount), so the next
// account starts from nothing of it. Generation counters are bumped instead,
// so a late answer for the old account is dropped.
const ACCOUNT_STATE_KEYS = ["profile", "chatUnreadCount", "feedUnread", "feedClassmateResults", "inboxSearch", "feedOffset", "feedCursor",
    "tbhSending", "tbhRemoving", "tbhResponseIdempotencyKey", "selectedTbhStarter",
    "selectedFeedItemId", "tbhPendingRequests", "tbhInboxItems", "tbhSentItems", "schoolTbhItems", "selectedTbhRequestId",
    "selectedTbhItem", "tbhTargets", "selectedTbhTargetId", "reactorTarget", "selectedTopPoll", "questions", "classmates",
    "activeClassmatesThisWeek", "classmatesStatus", "questionIndex", "choicesByQuestion", "playContacts", "profileInvites", "playPool",
    "playChoiceHistory", "playBlockedUserIds", "playNeedsFriends", "playLocked", "playComplete", "playAuraEarned",
    "skipsUsedInSet", "inviteStatus", "questionSubmissions", "highlightedQuestionSubmissionId", "askLink", "askAccess", "askSafetyRefresh", "askSafetyRefreshedAt",
    "askSafetyNotices", "askSafetyNoticeHistory", "topQuestionsWeekly", "topQuestionsAllTime", "classmateDirectory",
    "selectedClassmateProfile", "directorySelection", "selectedClassmateAskTarget", "selectedClassmateTopQuestionsWeekly",
    "selectedClassmateTopQuestionsAllTime", "passkeyStatus", "godModeCancellation",
    "godModeBilling", "godModeCheckoutBusy", "godModePlan", "stripeCheckout", "contactClassmateIds", "optimisticEarnedProfile", "pendingProfileInformation", "profileDraft",
    "profilePanelLoadedAt", "feedLoadedAt", "personalFeedItems", "personalFeedHasMore",
    "personalFeedLoaded", "tbhLoaded", "tabScrollPositions", "feedSearch", "feedPickedClassmate", "feedType", "myVotesOnly", "feedAppliedSearch", "schoolFeedContent",
    "pendingQuestionDraft", "questionArtworkFile", "questionArtworkSourceFile", "questionArtworkPreviewURL", "questionArtworkProcessing",
    "pendingProfilePhoto", "askStoryFile", "askStoryShareURL", "profilePrompt", "pendingAskPrompt", "askLinkBusy", "pendingAskActivation", "pendingAuraPurchase", "selectedAnonymousQuestionId", "anonymousInbox",
    "blockedPeopleRead", "blockedPeopleAccount"];
const ACCOUNT_STATE_DEFAULTS = structuredClone(Object.fromEntries(ACCOUNT_STATE_KEYS.map((key) => [key, state[key]])));
const ACCOUNT_STATE_GENERATIONS = ["feedGeneration", "tbhGeneration", "questionSubmissionsGeneration", "classmateProfileGeneration",
    "anonymousInboxGeneration"];

const feedItemsStore = createRealtimeList({
    keyOf: (item) => item.question_answer_id,
});

function commitFeedItems(items, { reset = false } = {}) {
    state.feedItems = reset
        ? feedItemsStore.replace(items, { flush: "sync" })
        : feedItemsStore.upsert(items, { flush: "sync", merge: false });
    return state.feedItems;
}

// FeedViewModel.swift: a foreground refreshes a Feed older than 60 s; a tab
// return reuses anything loaded within tabReturnFreshness (120 s).
const FEED_FOREGROUND_REFRESH_MS = 60_000;
const FEED_TAB_RETURN_FRESHNESS_MS = 120_000;

function feedIsStale(maxAgeMs) {
    const loadedAt = state.feedLoadedAt;
    if (!loadedAt) return true;
    const age = Date.now() - loadedAt;
    return age < 0 || age >= maxAgeMs;
}

// /config is read at sign-in; features switched on later (or a config request
// that failed at sign-in) are picked up when the app returns to the foreground.
let configRefreshedAt = 0;
let configRefresh = null;
async function refreshConfig({ force = false } = {}) {
    if (!api.user?.id) return state.config;
    if (configRefresh) return configRefresh;
    if (!force && Date.now() - configRefreshedAt < 60_000) return state.config;
    configRefresh = (async () => {
        try {
            const fresh = await api.getConfig();
            configRefreshedAt = Date.now();
            const before = state.config || {};
            const previousLayout = profileRedesign();
            state.config = { ...before, ...fresh };
            graduation?.sync();
            if (previousLayout !== profileRedesign()) {
                if (state.activePanel === "profile") renderProfilePanel();
                if (state.askLink) renderAskLink();
            }
            const changed = ["enable_invite_friends_banner", "enable_chats", "enable_web_chats", "enable_web_comments", "enable_stories", "enable_web_stories", "enable_tbh_requests", "enable_web_media_ingest"]
                .some((key) => before[key] !== state.config[key]);
            if (previousLayout !== profileRedesign() || before.enable_web_for_you !== state.config.enable_web_for_you || before.for_you_enabled !== state.config.for_you_enabled
                || before.for_you_chat_enabled !== state.config.for_you_chat_enabled
                || before.for_you_saves_enabled !== state.config.for_you_saves_enabled) syncForYou();
            window.dispatchEvent(new Event("valid:config-refreshed"));
            if (changed && document.body.classList.contains("authenticated")) {
                if (state.activePanel === "feed") renderFeed();
                void feedView?.refreshStories?.();
            }
        } catch (_) {
            // Keep the current config; the next foreground retries.
        } finally {
            configRefresh = null;
        }
        return state.config;
    })();
    return configRefresh;
}

function refreshFeedIfStale(maxAgeMs) {
    if (state.activePanel !== "feed" || !document.body.classList.contains("authenticated")) return;
    if (isFeedVoteLocked() || !state.feedItems.length || !feedIsStale(maxAgeMs)) return;
    void loadFeed(true);
}

startPerformanceMonitoring({ disabled: demoMode, getRoute: () => state.activePanel });

const parkedUIRoots = new Map();

function queryParkedUI(selector, all = false) {
    const matches = [];
    for (const fragment of parkedUIRoots.values()) {
        if (all) matches.push(...fragment.querySelectorAll(selector));
        else {
            const match = fragment.querySelector(selector);
            if (match) return match;
        }
    }
    return all ? matches : null;
}

const $ = (selector) => document.querySelector(selector) || queryParkedUI(selector);
const $$ = (selector) => [...document.querySelectorAll(selector), ...queryParkedUI(selector, true)];

function parkUIRoot(root) {
    if (!root?.childNodes.length || parkedUIRoots.has(root)) return;
    const fragment = document.createDocumentFragment();
    fragment.append(...root.childNodes);
    parkedUIRoots.set(root, fragment);
    root.dataset.uiParked = "true";
}

function mountUIRoot(root) {
    const fragment = parkedUIRoots.get(root);
    if (!fragment) return root;
    root.append(fragment);
    parkedUIRoots.delete(root);
    delete root.dataset.uiParked;
    return root;
}

function initializeParkedUI() {
    // Detail screens mount on first open (openDetailScreen, renderFeedDetail).
    document.querySelectorAll("#feedDetailDialog").forEach(parkUIRoot);
    document.querySelectorAll("dialog:not(#deleteAccountDialog):not(#signInDialog)").forEach((dialog) => {
        dialog.addEventListener("close", () => requestAnimationFrame(() => {
            if (!dialog.open) parkUIRoot(dialog);
        }));
        // The signed-out root (the age screen) can already be open.
        if (!dialog.open) parkUIRoot(dialog);
    });
}

const nativeShow = HTMLDialogElement.prototype.show;
const nativeShowModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.show = function showMountedDialog() {
    mountUIRoot(this);
    return nativeShow.call(this);
};
HTMLDialogElement.prototype.showModal = function showMountedModal() {
    mountUIRoot(this);
    const result = nativeShowModal.call(this);
    trackSheetHistory(this);
    return result;
};

// Android Back (and browser Back) closes the top sheet instead of leaving the
// screen: each app sheet gets a history entry while it is open.
const BACK_CLOSES_SHEET = "dialog.modal, dialog.ui-sheet, dialog.feedback-sheet, dialog.profile-photo-viewer, dialog.story-viewer, dialog.story-sheet, [data-chat-settings-dialog]";
const SHEET_REQUIRES_ACTION = "#askSafetyNoticeDialog, #pendingDeletionDialog";
let sheetSerial = 0;

function historyBack(steps = 1) {
    state.historyTraversalPending = true;
    if (steps > 1) history.go(-steps);
    else history.back();
}

function trackSheetHistory(dialog) {
    if (!document.body.classList.contains("authenticated") || !dialog.matches(BACK_CLOSES_SHEET)
        || dialog.matches(SHEET_REQUIRES_ACTION)) return;
    if (!dialog.id) dialog.id = `valid-sheet-${++sheetSerial}`;
    // A pending Back (e.g. a detail screen returning to this sheet) must land
    // first, or the new entry would be the one it pops.
    if (state.historyTraversalPending) {
        (state.deferredSheets ||= new Set()).add(dialog);
        return;
    }
    if (history.state?.sheet !== dialog.id) history.pushState({ ...history.state, validApp: true, sheet: dialog.id }, "", location.href);
    state.unwoundSheets?.delete(dialog.id);
    dialog.addEventListener("close", () => {
        // A detail screen that closed together with this sheet already unwound
        // both history entries (closeDetailScreen).
        if (state.unwoundSheets?.delete(dialog.id)) return;
        if (history.state?.sheet !== dialog.id) return;
        state.ignoreSheetPopState = true;
        historyBack();
    }, { once: true });
}

function closeTopSheetFromHistory(entry) {
    const sheet = [...$$(BACK_CLOSES_SHEET)].reverse().find((dialog) => dialog.open && !dialog.matches(SHEET_REQUIRES_ACTION));
    // Returning to the sheet's own entry keeps it; going below it closes it.
    if (!sheet || entry?.sheet === sheet.id) return false;
    // Run the sheet's own cancel handling (drafts, confirmations) like Escape does.
    if (sheet.dispatchEvent(new Event("cancel", { cancelable: true }))) sheet.close();
    if (sheet.open) history.pushState({ ...history.state, validApp: true, sheet: sheet.id }, "", location.href);
    return true;
}

// Someone else's content refused (not visible to this account, or gone): the
// screen's own line, never the server's sentence. The account's own state (a
// parent's pause) keeps the server's (user-message.js isContentRefusal).
function readFailureMessage(error, fallback) {
    return isContentRefusal(error) ? fallback : userMessage(error, fallback);
}

// Kept for existing call sites; see user-message.js.
function friendlyErrorMessage(error, fallback = "Something went wrong. Please try again.") {
    return userMessage(error, fallback);
}

function appCacheKey(name) {
    return api.user?.id ? `valid:pwa:v1:${api.user.id}:${name}` : null;
}

function readAppCache(name) {
    const key = appCacheKey(name);
    if (!key) return null;
    try {
        const value = JSON.parse(localStorage.getItem(key) || "null");
        return value?.savedAt && Date.now() - value.savedAt < 7 * 86_400_000 ? value.data : null;
    } catch (_) {
        return null;
    }
}

function writeAppCache(name, data) {
    const key = appCacheKey(name);
    if (!key) return;
    try {
        localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
    } catch (_) { /* The live app remains authoritative when storage is unavailable. */ }
}

function clearCachedAppState(userId = api.user?.id) {
    // Contacts' numbers picked in this tab go with the account.
    state.mementoInviteNumbers = null;
    state.signupContactHashes = null;
    // Sign out and Use another account reload instead of running showSignedOut: forget polls-off here too.
    forgetPollParticipation();
    receipts?.close();
    receipts = null;
    for (const key of receiptKeys(userId)) {
        try { localStorage.removeItem(key); } catch { /* Storage unavailable. */ }
    }
    rememberSessionHint(null);
    resetBlockedPeople();
    if (!userId) return;
    for (const name of ["profile", "feed-personal", "classmates", "contact-classmates", "blocked-people", "chat-account"]) {
        try { localStorage.removeItem(`valid:pwa:v1:${userId}:${name}`); }
        catch (_) { /* Session logout still continues. */ }
    }
    // Contacts invited from Play, by their hash.
    try { localStorage.removeItem(playInvitedKey(userId)); } catch { /* Storage unavailable. */ }
}

// A device that was signed in at its last start shows the signed-in frame
// (an inert tab bar and feed placeholders, nothing of any account) while
// the session check runs. It holds the id of the account last signed in
// here, so that account's cache can be cleared when its session is gone.
// Set at sign-in; removed at sign-out, session expiry and when the check
// finds no session.
const SESSION_HINT_KEY = "valid:pwa:v1:session-hint";

function rememberSessionHint(userId) {
    try {
        if (userId) localStorage.setItem(SESSION_HINT_KEY, String(userId));
        else localStorage.removeItem(SESSION_HINT_KEY);
    } catch (_) { /* Without storage the start shows the launch splash. */ }
}

function sessionHintUserId() {
    try { return localStorage.getItem(SESSION_HINT_KEY) || null; } catch (_) { return null; }
}

function showPendingSessionFrame() {
    if (demoMode || !sessionHintUserId() || api.hasSession()) return;
    enterPendingFrame();
    // The splash's timer stays: a slow check still turns into the recovery card.
    $("#launchSplash").classList.add("hidden");
}

// The waiting frame: the tab bar and feed placeholders, inert, every panel
// hidden (styles.css .session-pending). Used while the session check runs and
// after an in-place account change until the next account's first render.
function enterPendingFrame() {
    state.pendingSessionFrame = true;
    document.body.classList.add("session-pending");
    for (const element of [$("#appView"), $("#bottomNav")]) {
        element.inert = true;
        element.classList.remove("hidden");
    }
    renderFeedSkeleton($("#sessionPendingFrame"));
}

function hidePendingSessionFrame({ signedIn = false } = {}) {
    if (!state.pendingSessionFrame) return;
    state.pendingSessionFrame = false;
    document.body.classList.remove("session-pending");
    for (const element of [$("#appView"), $("#bottomNav")]) {
        element.inert = false;
        if (!signedIn) element.classList.add("hidden");
    }
    $("#sessionPendingFrame").replaceChildren();
}

// Everything of the account that was on screen leaves with its session: the
// cached profile, feed and classmates and what the app drew from them.
function forgetSignedInAccount(userId = state.signedInUserId || sessionHintUserId()) {
    tbhPages.clear();
    openProfilePage?.forget();
    $("#askLinkCard").replaceChildren();
    $("#askLinkCard").inert = false;
    // The next account signing in on this page waits in the frame until its first render.
    if (state.signedInUserId) state.accountLeftThisPage = true;
    // A shared link waiting for the account that left never opens for the next one.
    if (state.signedInUserId) forgetSharedLink();
    void creatorProgramPromise?.then((program) => program.reset()).catch(() => null);
    clearCachedAppState(userId);
    // Unsent messages, drafts and a question being written go as with Sign out,
    // also when another device logged this one out (Privacy > Devices). Play's
    // unsent votes wait for the same account (iOS handleSessionInvalidation).
    if (userId) void import("./chat/outbox.js").then(({ clearChatOutboxes }) => clearChatOutboxes(userId)).catch(() => null);
    clearQuestionSubmissionState();
    inboxSearchModule?.observeSearchPager(null);
    pausePlayVotes();
    forgetForYouOutboxes();
    if (addLinksPromise || addLinkWaiting()) void addLinks().then((links) => links.forgetAccount()).catch(() => null);
    state.signedInUserId = null;
    state.firstFeedPage = null;
    commitFeedItems([], { reset: true });
    $("#feedList").replaceChildren();
    // Shared detail screens live above the tab panels, including Chats.
    for (const screen of $$("#feedDetailDialog,#tbhDetailDialog,#tbhComposerDialog")) {
        if (!screen.classList.contains("hidden")) closeDetailScreen(screen, { fromHistory: true });
    }
    for (const el of $$("#feedDetailQuestion,#feedDetailBody,#feedDetailRevealedSender,#feedDetailEngagement,#tbhDetailBody")) el.replaceChildren();
    $("#tbhResponseText").value = "";
    for (const el of $$("#tbhComposerHeading,#tbhStarterOptions,#tbhComposerHelper,#tbhComposerStatus,#tbhCharacterCount")) el.replaceChildren();
    state.profile = null;
    godModeMemify?.forgetMemifyAvailability();
    fineNotifications?.forget();
    graduation?.reset();
    graduation = null;
    profileSchoolDetails?.forgetSchoolDetails();
    profileSchoolDetailsFor = null;
    schoolEmail?.reset();
    state.classmates = [];
    rosterVisit?.abort();
    state.classmateDirectory = null;
    state.classmatesStatus = null;
    state.contactClassmateIds = new Set();
    for (const id of ["#auraCount", "#playStreakCount", "#questionIdentityName", "#questionIdentityAvatar"]) $(id).replaceChildren();
    Object.assign(state, structuredClone(ACCOUNT_STATE_DEFAULTS));
    for (const key of ACCOUNT_STATE_GENERATIONS) state[key] = Number(state[key] || 0) + 1;
    state.playLoading = null;
    state.profilePanelLoading = null;
    profileInviteRead = null;
    rewardReturn = null;
    $("#profileInviteCard").inert = false;
    feedView?.resetStories?.();
    lockedUnreadRefreshedAt = 0;
    anonymousInboxAt = 0;
    inboxReads = {};
    $("#profileStatus").textContent = "";
    // Its ring, its badge and its private media leave this device too (at once).
    // Its push subscription stays: the same account may sign back in (see showSignedIn).
    state.deviceRelease = releaseDeviceForAccount();
    // The Feed's search and segment go back to the Inbox (a search can name a classmate).
    $("#feedSearch").value = "";
    $$(".segment").forEach((segment) => segment.classList.toggle("active", segment.dataset.feed === "personal"));
    $("#schoolFeedControls").classList.add("hidden");
    $("#personalInboxControls").classList.toggle("hidden", false);
    // No tab of that account stays up, and no count of it on the tabs or the icon.
    $$("#appView > .panel").forEach((panel) => panel.classList.add("hidden"));
    state.activePanel = "feed";
    state.navigationInitialized = false;
    for (const id of ["#feedTabBadge", "#chatsTabBadge", "#profileTabBadge"]) {
        $(id).textContent = "";
        $(id).classList.add("hidden");
    }
    if ("clearAppBadge" in navigator) Promise.resolve(navigator.clearAppBadge()).catch(() => null);
    state.syncedBadgeCount = null;
}

function restoreCachedAppState() {
    const cachedProfile = readAppCache("profile");
    const cachedFeed = readAppCache("feed-personal");
    const cachedClassmates = readAppCache("classmates");
    const cachedContactClassmateIds = readAppCache("contact-classmates");
    if (cachedProfile) state.profile = cachedProfile;
    useBlockedPeopleOf();
    if (Array.isArray(cachedFeed)) {
        commitFeedItems(cachedFeed, { reset: true });
        state.personalFeedItems = state.feedItems.slice();
    }
    if (Array.isArray(cachedClassmates)) {
        state.classmates = cachedClassmates;
        state.classmateDirectory = cachedClassmates;
    }
    if (Array.isArray(cachedContactClassmateIds)) state.contactClassmateIds = new Set(cachedContactClassmateIds.map(String));
    if (state.profile) renderProfileHeader();
    if (state.feedItems.length) renderFeed();
}

function navigationURL(panel = state.activePanel, detail = null) {
    const url = new URL(location.href);
    if (panel === "feed") url.searchParams.delete("tab");
    else url.searchParams.set("tab", panel);
    if (panel !== "chats") url.searchParams.delete("chat");
    url.hash = detail ? `screen=${encodeURIComponent(detail)}` : "";
    return `${url.pathname}${url.search}${url.hash}`;
}

function writeNavigationState(mode, detail = null) {
    if (state.handlingPopState) return;
    // Tabs behave like the native app: Feed is the root, another tab sits one
    // entry above it (Back returns to Feed, then leaves), and re-taps or
    // tab-to-tab switches replace that entry instead of growing history.
    const tabOverFeed = detail ? false
        : mode === "replace" ? history.state?.tabOverFeed === true && state.activePanel !== "feed"
        : state.activePanel !== "feed";
    const payload = { validApp: true, panel: state.activePanel, detail, tabOverFeed };
    // A third screen (e.g. Profile → Manage → Find friends) must leave
    // both underlying screens mounted when Back returns to the second.
    if (detail) payload.parents = [...$$(".detail-screen:not(.hidden)")].map(el => el.id).filter(id => id && id !== detail);
    history[mode === "replace" ? "replaceState" : "pushState"](payload, "", navigationURL(state.activePanel, detail));
}

function initializeAppNavigation() {
    if (state.navigationInitialized) return;
    state.navigationInitialized = true;
    if (!chatsOn() || state.config?.plans_enabled !== true) pendingPlanInvite = null;
    const requested = pendingPlanInvite ? "chats" : new URLSearchParams(location.search).get("tab");
    // A new account or a fresh sign-in starts on Play, as on iOS.
    const resumeSignup = api.user?.id && history.state?.signupPlayFor === api.user.id;
    const panel = ["feed", "play", "chats", "profile"].includes(requested) ? requested : (resumeSignup ? "play" : state.postAuthLanding || "feed");
    switchPanel(panel, { historyMode: "replace", restoreScroll: false });
}

function closeVisibleDetailScreens({ fromHistory = false } = {}) {
    for (const screen of $$(".detail-screen:not(.hidden)")) closeDetailScreen(screen, { fromHistory });
}

function handleAppPopState(event) {
    // Plans has steps of its own: Back takes one, or asks before a plan is dropped (plans/index.js browserBack).
    if ($("#plansScreen")?.dispatchEvent(new CustomEvent("app-back", { cancelable: true, detail: { popstate: event } })) === false) return;
    state.historyTraversalPending = false;
    const deferredSheets = [...(state.deferredSheets || [])];
    state.deferredSheets = null;
    if (!document.body.classList.contains("authenticated")) return;
    // An entry for a sheet that is no longer open (e.g. Classmates, closed when a profile opened over it,
    // then that profile left for a chat) is stale: step past it, so Back and the tabs see the screen as it is.
    // The same when two sheets close together: only the top one's entry was popped by its own close.
    const sheetId = event.state?.sheet;
    if (sheetId && !document.getElementById(sheetId)?.open
        && !deferredSheets.some((dialog) => dialog.id === sheetId)) {
        state.deferredSheets = deferredSheets.length ? new Set(deferredSheets) : null;
        // Its close event may still be queued: that must not step back again, out of the app.
        (state.unwoundSheets ||= new Set()).add(sheetId);
        historyBack();
        return;
    }
    if (state.ignoreSheetPopState) {
        state.ignoreSheetPopState = false;
        const pending = state.deferredDetail;
        state.deferredDetail = null;
        if (pending?.isConnected && !pending.classList.contains("hidden")) writeNavigationState("push", pending.id);
    } else if (!closeTopSheetFromHistory(event.state)) {
        state.handlingPopState = true;
        const keepDetail = event.state?.detail ? document.getElementById(event.state.detail) : null;
        for (const screen of $$(".detail-screen:not(.hidden)")) {
            if (screen !== keepDetail && !(keepDetail && event.state?.parents?.includes(screen.id))) closeDetailScreen(screen, { fromHistory: true });
        }
        const requestedPanel = event.state?.panel || new URLSearchParams(location.search).get("tab");
        const panel = ["feed", "play", "chats", "profile"].includes(requestedPanel) ? requestedPanel : "feed";
        // Closing a detail screen or sheet returns to the same tab: keep its live
        // scroll position instead of restoring one saved at the last tab switch.
        if (panel !== state.activePanel) switchPanel(panel, { historyMode: "none", restoreScroll: true });
        // Same tab (a detail screen or chat room closed): let the route sync
        // with the URL, e.g. Chats returns to its list, without touching scroll.
        else if (!event.state?.sheet) void activatePanelRoute(panel);
        const detail = event.state?.detail ? document.getElementById(event.state.detail) : null;
        if (detail?.classList.contains("detail-screen") && detail.classList.contains("hidden")) {
            if (detail.id === "tbhRequestDialog") void openTbhRequestPurchase(null, "none");
            else if (detail.id === "tbhComposerDialog" && (!tbhRequestsEnabled() || !selectedTbhRequest())) historyBack();
            else openDetailScreen(detail, { historyMode: "none" });
        }
        state.handlingPopState = false;
    }
    deferredSheets.filter((dialog) => dialog.open).forEach(trackSheetHistory);
}

function syncVisualViewport() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const focusedControl = document.activeElement?.matches?.("input:not([type=hidden]):not([type=file]), textarea, select") === true;
    if (!focusedControl && Math.abs(viewport.width - state.viewportBaselineWidth) > 80) {
        state.viewportBaselineWidth = viewport.width;
        state.viewportBaselineHeight = viewport.height;
    } else if (!focusedControl) {
        state.viewportBaselineWidth = Math.max(state.viewportBaselineWidth, viewport.width);
        state.viewportBaselineHeight = Math.max(state.viewportBaselineHeight, viewport.height);
    }
    const bottomInset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    const keyboardOpen = focusedControl && state.viewportBaselineHeight - viewport.height > 140;
    // While WebKit leaves the layout viewport short (see checkStaleLayoutViewport),
    // the visible screen is still full height: size full-screen layouts to it.
    const height = !keyboardOpen && state.layoutViewportGap > 0
        ? Math.max(viewport.height, state.layoutViewportExpected - viewport.offsetTop)
        : viewport.height;
    setRuntimeStyles(document.documentElement, {
        "--visual-viewport-bottom": `${bottomInset}px`,
        "--visual-viewport-top": `${viewport.offsetTop}px`,
        "--visual-viewport-left": `${viewport.offsetLeft}px`,
        "--visual-viewport-center": `${viewport.offsetLeft + viewport.width / 2}px`,
        "--visual-viewport-middle": `${viewport.offsetTop + height / 2}px`,
        "--visual-viewport-width": `${viewport.width}px`,
        "--visual-viewport-height": `${height}px`,
        "--signup-visual-offset": `${viewport.offsetTop}px`,
    });
    document.documentElement.classList.toggle("keyboard-open", keyboardOpen);
    if (keyboardOpen) requestAnimationFrame(keepFocusedControlVisible);
    else if (!focusedControl) trackLayoutViewportBaseline();
}

// iOS 26 standalone WebKit sometimes leaves the layout viewport shrunk by the
// keyboard height after the keyboard closes (or after returning from another
// app): position:fixed; bottom:0 then anchors to the stale layout bottom and the
// tab bar floats mid-screen with content visible below it. WebKit bugs 297779
// and 301857; Apple Developer Forums thread 800125. Detect it by comparing a
// fixed bottom probe with the true screen bottom, nudge WebKit to re-measure,
// and otherwise translate fixed-bottom chrome onto the real bottom edge.
const TEXT_ENTRY = "input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=''], [contenteditable='true']";
let layoutViewportProbes = null;
let staleViewportTimers = [];

function staleViewportCheckApplies() {
    // Installed phone apps only: a desktop or tablet window can legitimately
    // change height without a keyboard.
    return isStandaloneApp() && Math.min(screen.width, screen.height) < 600;
}

function viewportIsMeasurable() {
    // Backgrounded or snapshotting pages can briefly report tiny sizes.
    return window.innerWidth >= 200 && window.innerHeight >= 200;
}

function trackLayoutViewportBaseline() {
    if (!viewportIsMeasurable()) return;
    const width = window.innerWidth;
    if (Math.abs(width - state.layoutBaselineWidth) > 80) {
        state.layoutBaselineWidth = width;
        state.layoutBaselineHeight = window.innerHeight;
    } else if (state.layoutViewportGap === 0) {
        // Follow small drift both ways, but never adopt a keyboard-sized drop:
        // that is exactly the stale state this baseline exists to detect.
        const height = window.innerHeight;
        if (height > state.layoutBaselineHeight || state.layoutBaselineHeight - height < 40) state.layoutBaselineHeight = height;
    }
}

function measureLayoutViewportGap() {
    if (!layoutViewportProbes) {
        layoutViewportProbes = ["bottom"].map((kind) => {
            const probe = document.createElement("div");
            probe.className = `viewport-probe viewport-probe-${kind}`;
            probe.setAttribute("aria-hidden", "true");
            document.body.append(probe);
            return probe;
        });
    }
    const [bottomProbe] = layoutViewportProbes;
    const viewport = window.visualViewport;
    const fixedBottom = Math.min(bottomProbe.getBoundingClientRect().bottom, window.innerHeight);
    // Only direct evidence counts: the visible area reaching clearly past the
    // fixed bottom (WebKit left the layout viewport short). 100lvh and a
    // remembered healthy height disagree with the page on a healthy installed
    // iPhone app (the status bar sits outside the page) and pushed the tab bar
    // off the screen, so they are not used.
    const visibleBottom = viewport ? viewport.offsetTop + viewport.height : fixedBottom;
    const expected = visibleBottom - fixedBottom >= 40 ? visibleBottom : fixedBottom;
    return { gap: Math.max(0, Math.round(expected - fixedBottom)), expected };
}

function applyLayoutViewportGap(gap, expected = 0) {
    if (gap === state.layoutViewportGap) return;
    state.layoutViewportGap = gap;
    state.layoutViewportExpected = expected;
    document.documentElement.classList.toggle("layout-viewport-stale", gap > 0);
    setRuntimeStyles(document.documentElement, { "--layout-viewport-gap": gap > 0 ? `${gap}px` : null });
    syncVisualViewport();
}

function checkStaleLayoutViewport({ nudge = true } = {}) {
    if (!viewportIsMeasurable()) return;
    if (!staleViewportCheckApplies() || document.activeElement?.matches?.(TEXT_ENTRY)
        || document.documentElement.classList.contains("keyboard-open")) {
        applyLayoutViewportGap(0);
        return;
    }
    const { gap, expected } = measureLayoutViewportGap();
    if (gap < 40) {
        applyLayoutViewportGap(0);
        return;
    }
    if (nudge) {
        // A same-position scroll plus a resize pass is often enough for WebKit to
        // restore the layout viewport; measure again once it has had a frame.
        const { scrollX, scrollY } = window;
        window.scrollTo(scrollX, scrollY + 1);
        window.scrollTo(scrollX, scrollY);
        syncVisualViewport();
        requestAnimationFrame(() => requestAnimationFrame(() => checkStaleLayoutViewport({ nudge: false })));
        return;
    }
    applyLayoutViewportGap(gap, expected);
}

function scheduleStaleViewportCheck() {
    staleViewportTimers.forEach(clearTimeout);
    // The keyboard and app-switch animations settle over ~½ s; check through them.
    staleViewportTimers = [60, 350, 900].map((delay) => setTimeout(checkStaleLayoutViewport, delay));
}

let visualViewportFrame = null;

function scheduleVisualViewportSync() {
    if (visualViewportFrame !== null) return;
    visualViewportFrame = requestAnimationFrame(() => {
        visualViewportFrame = null;
        syncVisualViewport();
    });
}

function keepFocusedControlVisible() {
    const control = document.activeElement;
    if (!control?.matches?.("input:not([type=hidden]):not([type=file]), textarea, select")) return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    const rect = control.getBoundingClientRect();
    const safeTop = viewport.offsetTop + 14;
    const safeBottom = viewport.offsetTop + viewport.height - 18;
    const delta = rect.bottom > safeBottom
        ? rect.bottom - safeBottom
        : rect.top < safeTop
            ? rect.top - safeTop
            : 0;
    if (!delta) return;
    const scroller = control.closest(".signup-step, dialog.modal, .detail-screen");
    if (scroller) scroller.scrollBy({ top: delta, behavior: "smooth" });
}

function escapeHTML(value = "") {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

// PollCommentsView.swift / ReactionViews.swift timestamp: "now", "5m", "3h", "2d", then "Sep 3".
function shortRelativeTime(value) {
    const time = new Date(value).getTime();
    if (!Number.isFinite(time)) return "";
    const elapsed = Math.max(0, (Date.now() - time) / 1000);
    if (elapsed < 60) return "now";
    if (elapsed < 3_600) return `${Math.floor(elapsed / 60)}m`;
    if (elapsed < 86_400) return `${Math.floor(elapsed / 3_600)}h`;
    if (elapsed < 604_800) return `${Math.floor(elapsed / 86_400)}d`;
    return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function setButtonLoading(button, loading, loadingLabel = "Working...") {
    if (!button.dataset.label) button.dataset.label = button.textContent.trim();
    button.disabled = loading;
    button.textContent = loading ? loadingLabel : button.dataset.label;
}

function displayName(profile) {
    return [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || profile?.username || "Valid user";
}

function initials(profile) {
    const letters = [profile?.first_name, profile?.last_name].filter(Boolean).map((part) => part[0]).join("");
    return (letters || profile?.username?.[0] || "V").toUpperCase();
}

function avatarMarkup(profile, className = "row-avatar", fallbackURL = null) {
    const originalURL = api.assetURL(profile?.profile_picture_url || fallbackURL);
    const imageURL = api.assetURL(profile?.profile_picture_url_thumb) || originalURL;
    const fallbackInitials = initials(profile);
    const image = mediaImageMarkup([imageURL, originalURL], { alt: displayName(profile), initials: fallbackInitials });
    return `<span class="${className}">${image || `<span>${escapeHTML(fallbackInitials)}</span>`}</span>`;
}

/** An avatar image (or the initials) for a profile, largest-first sources. */
function profileImageMarkup(profile, sources, { alt = displayName(profile) } = {}) {
    const urls = sources.map((source) => api.assetURL(source)).filter(Boolean);
    return mediaImageMarkup(urls, { alt, initials: initials(profile) }) || `<span>${escapeHTML(initials(profile))}</span>`;
}

/** A public artwork image; falls back across media hosts, then a neutral placeholder. */
function publicImageMarkup(url, options = {}) {
    return mediaImageMarkup(api.assetURL(url), options);
}

function hasCustomProfilePicture(profile) {
    const profilePictureURL = String(profile?.profile_picture_url || "").trim().toLowerCase();
    return Boolean(profilePictureURL) && !profilePictureURL.includes("default.png");
}

function sortClassmatesLikeIOS(classmates) {
    return (classmates || [])
        .map((classmate, index) => ({ classmate, index }))
        .sort((first, second) => {
            const firstIsContact = state.contactClassmateIds.has(String(first.classmate.user_id));
            const secondIsContact = state.contactClassmateIds.has(String(second.classmate.user_id));
            if (firstIsContact !== secondIsContact) return firstIsContact ? -1 : 1;

            const firstHasPhoto = hasCustomProfilePicture(first.classmate);
            const secondHasPhoto = hasCustomProfilePicture(second.classmate);
            if (firstHasPhoto !== secondHasPhoto) return firstHasPhoto ? -1 : 1;

            const weeklyVoteDifference = Number(second.classmate.weekly_vote_count || 0) - Number(first.classmate.weekly_vote_count || 0);
            return weeklyVoteDifference || first.index - second.index;
        })
        .map(({ classmate }) => classmate);
}

// Brand artwork from the iOS asset catalog (SocialSharingButtons.swift: SnapchatGlyph,
// InstagramIconButton, TikTokIconButton) instead of redrawn marks.
const SHARE_PLATFORM_ARTWORK = {
    snapchat: "snapchat-logo.webp",
    instagram: "instagram.webp",
    tiktok: "tiktok-icon-black-square.webp",
};

function shareIconMarkup(platform) {
    const file = SHARE_PLATFORM_ARTWORK[platform] || SHARE_PLATFORM_ARTWORK.snapchat;
    return `<img class="share-platform-art" loading="lazy" decoding="async" src="../assets/app/${file}" alt="" width="58" height="58">`;
}

function appSymbolMarkup(symbol, className = "app-symbol") {
    const icons = {
        ask: `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5.2 3h13.6A3.2 3.2 0 0 1 22 6.2v8.1a3.2 3.2 0 0 1-3.2 3.2h-7.2L6 21.3v-3.8h-.8A3.2 3.2 0 0 1 2 14.3V6.2A3.2 3.2 0 0 1 5.2 3Z"/><g transform="translate(0 -1.5)"><path d="M9.3 8.6A2.9 2.9 0 0 1 12 7.1c1.7 0 3 1 3 2.5 0 1.3-.7 2-1.8 2.6-.9.5-1.2.9-1.2 1.8" fill="none" stroke="white" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="15.8" r="1" fill="white"/></g></svg>`,
        tbh: `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5.2 3h13.6A3.2 3.2 0 0 1 22 6.2v8.1a3.2 3.2 0 0 1-3.2 3.2h-7.2L6 21.3v-3.8h-.8A3.2 3.2 0 0 1 2 14.3V6.2A3.2 3.2 0 0 1 5.2 3Z"/><g transform="translate(0 -1.5)"><path fill="white" d="M6.8 8h4.4v3.4c0 2.4-1.2 4-3.6 4.8l-.9-1.7c1.2-.4 1.8-1.1 1.9-2H6.8V8Zm6 0h4.4v3.4c0 2.4-1.2 4-3.6 4.8l-.9-1.7c1.2-.4 1.8-1.1 1.9-2h-1.8V8Z"/></g></svg>`,
        link: `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 14.5 14.5 9M8 17H6.5a4.5 4.5 0 0 1 0-9H10M16 7h1.5a4.5 4.5 0 0 1 0 9H14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        reset: `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 8.2A8 8 0 1 1 12 4M16 4h4v4" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        shield: `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 20 6v5.4c0 4.8-3.1 8.1-8 9.8-4.9-1.7-8-5-8-9.8V6l8-3.2Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.3 8.2h7.4v7.2H8.3zM8.3 11.8h7.4M12 8.2v7.2" fill="none" stroke="currentColor" stroke-width="1.25"/></svg>`,
    };
    return icons[symbol] || "";
}

function openDetailScreen(screen, { historyMode = "push" } = {}) {
    mountUIRoot(screen);
    closeDetailActionMenus();
    state.detailReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!$(".detail-screen:not(.hidden)")) state.detailUnderlyingScroll = { panel: state.activePanel, y: window.scrollY };
    // Keep the comment draft and scroll position mounted behind a profile.
    if (screen.id === "classmateProfileDialog") {
        const thread = $("#commentsDialog:not(.hidden)");
        if (thread) thread.inert = true;
    }
    screen.classList.remove("hidden");
    screen.classList.remove("detail-screen-closing");
    screen.classList.add("detail-screen-opening");
    screen.scrollTop = 0;
    document.body.classList.add("detail-screen-open");
    // The switcher's close has queued Back. A push now would be popped
    // instead of its sheet entry on browsers with a slower traversal.
    if (historyMode === "push" && state.ignoreSheetPopState && state.historyTraversalPending) state.deferredDetail = screen;
    else if (historyMode !== "none" && history.state?.detail !== screen.id) writeNavigationState(historyMode, screen.id);
    requestAnimationFrame(() => screen.classList.remove("detail-screen-opening"));
    screen.querySelector("[aria-label='Close'], [data-focus-on-open]")?.focus({ preventScroll: true, focusVisible: false });
}

function closeDetailScreen(screen, { fromHistory = false } = {}) {
    if (screen.id === "classmateProfileDialog" && $("#commentsDialog")?.inert) $("#commentsDialog").inert = false;
    if (screen.id === "tbhRequestDialog") closeTbhPicker();
    closeDetailActionMenus();
    screen.classList.add("hidden");
    if (!$(".detail-screen:not(.hidden)")) {
        document.body.classList.remove("detail-screen-open");
        // Some engines reset the page while it is scroll-locked; put it back exactly.
        const underlying = state.detailUnderlyingScroll;
        state.detailUnderlyingScroll = null;
        if (underlying?.panel === state.activePanel && Math.abs(window.scrollY - underlying.y) > 1) window.scrollTo(0, underlying.y);
    }
    state.detailReturnFocus?.focus?.({ preventScroll: true });
    state.detailReturnFocus = null;
    if (!fromHistory && history.state?.detail === screen.id) {
        // A sheet opened over this screen (e.g. a report) may still own the top
        // entry if it closed in the same task: pop both, or the landing entry
        // would be this screen's and Back handling would reopen it.
        const sheetId = history.state.sheet;
        if (sheetId && !state.ignoreSheetPopState) {
            (state.unwoundSheets ||= new Set()).add(sheetId);
            historyBack(2);
        } else {
            historyBack();
        }
    }
}

// A full-page screen covers the page behind it, so Tab stays inside, as in a dialog.
document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || event.defaultPrevented || $("dialog[open]")) return;
    const open = $$(".detail-screen:not(.hidden)");
    const screen = open.find((item) => item.id === history.state?.detail) || open.at(-1);
    if (!screen) return;
    const stops = [...screen.querySelectorAll("a[href], button, input, textarea, select, [tabindex]")]
        .filter((item) => item.tabIndex >= 0 && !item.disabled && item.getClientRects().length && !item.closest("[inert]"));
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (!stops.length || (screen.contains(document.activeElement) && document.activeElement !== edge)) return;
    event.preventDefault();
    stops.at(event.shiftKey ? -1 : 0).focus();
});

function closeDetailActionMenus() {
    $$(".detail-overflow-menu").forEach((menu) => menu.classList.add("hidden"));
    $$(".detail-overflow-button").forEach((button) => button.setAttribute("aria-expanded", "false"));
}

function toggleDetailActionMenu(button) {
    const menu = button.closest(".detail-overflow")?.querySelector(".detail-overflow-menu");
    if (!menu) return;
    const willOpen = menu.classList.contains("hidden");
    closeDetailActionMenus();
    menu.classList.toggle("hidden", !willOpen);
    button.setAttribute("aria-expanded", String(willOpen));
}

function showSignedOut(message = "") {
    if (tbhPicker) closeDetailScreen($("#tbhRequestDialog"), { fromHistory: true });
    window.dispatchEvent(new Event("valid:signed-out"));
    syncAppearance(null);
    const settings = $("#profileSettingsScreen");
    if (!settings.classList.contains("hidden")) closeDetailScreen(settings, { fromHistory: true });
    weeklyGameGeneration++;
    quizDialog?.close();
    weeklyGame?.close();
    resetWeeklyGameEntry();
    stopPlayInviteRefresh();
    document.querySelector("#playInviteDialog")?.close();
    void presenceLifecycle?.stop();
    // Native dialogs live outside #appView. Another tab can sign this one
    // out mid-edit. No old sheet may resurface when the sign-in sheet closes.
    document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
    // Polls-off memory is per device: no account ids stay behind a sign-out.
    forgetPollParticipation();
    clearInterval(state.playLockTimer);
    state.playLockTimer = state.playLockTick = null;
    stopStripeCheckoutPolling();
    document.querySelector(".app-banner")?.remove();
    resetSignupForm();
    clearEarlyChallenge();
    showAuthView();
    $("#appView").classList.add("hidden");
    $("#bottomNav").classList.add("hidden");
    $("#logoutButton").classList.add("hidden");
    document.body.classList.remove("authenticated", "play-active");
    state.navigationInitialized = false;
    state.tabScrollPositions = { feed: 0, play: 0, chats: 0, profile: 0 };
    void votesAreInPromise?.then((recap) => recap.reset()).catch(() => null);
    void friendsPromise?.then((people) => people.reset()).catch(() => null);
    void contactsPromise?.then((contacts) => contacts.reset()).catch(() => null);
    void playFriendsPromise?.then((friends) => friends.reset()).catch(() => null);
    void activityInboxPromise?.then((inbox) => inbox.reset()).catch(() => null);
    void pokesPromise?.then((module) => module.reset()).catch(() => null);
    // Someone's profile closes too, and its card empties.
    state.classmateProfileGeneration += 1;
    state.selectedClassmateProfile = null;
    if (!$("#classmateProfileDialog").classList.contains("hidden")) closeDetailScreen($("#classmateProfileDialog"), { fromHistory: true });
    $("#classmateProfileCard").innerHTML = "";
    void asksPromise?.then((module) => module.reset()).catch(() => null);
    void askMePromptPromise?.then((prompt) => prompt.reset()).catch(() => null);
    // The Ask Me settings sheet closes and Settings' card goes home.
    if (askLinkSettingsScreen && !askLinkSettingsScreen.classList.contains("hidden")) closeDetailScreen(askLinkSettingsScreen, { fromHistory: true });
    state.anonymousInbox = null; state.anonymousInboxGeneration += 1;
    void forYouPromise?.then((forYou) => forYou.reset()).catch(() => null);
    forgetForYouOutboxes();
    state.feedLoadedAt = 0;
    state.playTransition = null;
    state.personalFeedItems = [];
    state.personalFeedHasMore = false;
    state.personalFeedLoaded = false;
    state.personalInboxVisible = false;
    state.personalInboxCutoff = null;
    forgetSignedInAccount();
    void commentsViewPromise?.then((view) => view.clear()).catch(() => null);
    const text = friendlyErrorMessage(message, "");
    showSignedOutRoot({ signIn: Boolean(text), message: text });
}

const UNCONFIRMED_LOGOUT = "We couldn’t confirm sign-out. Sign in again to continue.";
async function waitForSignOut() {
    showSessionRecovery("Signing out…", {checking:true});
    $("#useAnotherAccountButton").disabled = true;
    try { await withSessionLock(() => {}); }
    finally { $("#useAnotherAccountButton").disabled = false; }
    if (!api.hasSession()) showSignedOutRoot({signIn:true, message:signOutPending() ? UNCONFIRMED_LOGOUT : ""});
}

const PRIOR_SESSION_KEY = "valid:signed-in-before";

function hideLaunchSplash() {
    clearTimeout(state.launchSplashTimer);
    $("#launchSplash").classList.add("hidden");
}

function showAuthView() {
    hidePendingSessionFrame();
    hideLaunchSplash();
    $("#authView").classList.remove("hidden");
}

async function showSignedIn() {
    sessionRestorePending = false;
    hidePendingSessionFrame({ signedIn: true });
    // A different account than the one drawn or cached last: nothing of it stays.
    const previousUserId = state.signedInUserId || sessionHintUserId();
    const accountChanged = Boolean(previousUserId) && String(previousUserId) !== String(api.user.id);
    if (accountChanged) forgetSignedInAccount(previousUserId);
    // An expired session left no other trace of its account than its votes.
    if (accountChanged || (playVotesOwner() ?? String(api.user.id)) !== String(api.user.id)) void forgetPlayVotes();
    // An account left this page in place, or this device's last account was
    // another one: this one waits in the frame (every panel is hidden) until
    // its first render, so nothing of the last one shows and nothing is blank.
    const waitForFirstRender = state.accountLeftThisPage === true || accountChanged;
    state.accountLeftThisPage = false;
    state.signedInUserId = api.user.id;
    resumePlayVotes();
    receipts?.close();
    receipts = null;
    resumeReceipts();
    rememberSessionHint(api.user.id);
    reportSignedInState(true);
    // The browser's push subscription belongs to another account: it goes before
    // this account's own push setup (which waits for state.deviceRelease). The same
    // account signing back in keeps it and only registers it again.
    const pushAccount = pushOwner() || previousUserId;
    if (pushAccount && String(pushAccount) !== String(api.user.id)) {
        const previousRelease = state.deviceRelease;
        state.deviceRelease = Promise.resolve(previousRelease).catch(() => null)
            .then(() => detachWebPushSubscription({ server: false })).catch(() => null);
    }
    hideSessionRecovery();
    $("#authView").classList.add("hidden");
    hideLaunchSplash();
    try { localStorage.setItem(PRIOR_SESSION_KEY, "1"); } catch (_) { /* First-visit detection falls back to the installation id. */ }
    // A restored session can skip signup entirely. Neither its launch URL nor
    // an unfinished signup in this tab can sponsor a later account.
    clearSignupInvite();
    const launchURL = new URL(location.href);
    const consumed = ["signin", "invite", "inviteToken"];
    if (consumed.some(key => launchURL.searchParams.has(key))) {
        for (const key of consumed) launchURL.searchParams.delete(key);
        history.replaceState(history.state, "", `${launchURL.pathname}${launchURL.search}${launchURL.hash}`);
    }
    $("#appView").classList.remove("hidden");
    $("#bottomNav").classList.remove("hidden");
    if (waitForFirstRender) enterPendingFrame();
    $("#logoutButton").classList.remove("hidden");
    document.body.classList.add("authenticated");
    document.body.classList.toggle("android-device", isAndroidDevice());
    // Choose Friends rows show only where a tap can lead to a picker (styles.css).
    document.documentElement.toggleAttribute("data-contacts-offered", contactsPickerSupported() || isAndroidDevice());
    syncVisualViewport();
    requestAnimationFrame(() => requestAnimationFrame(syncVisualViewport));
    setTimeout(syncVisualViewport, 120);
    restoreCachedAppState();
    if (!state.feedItems.length && !isFeedVoteLocked()) renderFeedSkeleton();
    // The first Feed page is read together with the profile/config group
    // (a plain read); loadFeed uses it once if nothing has changed since.
    startFirstFeedPage();
    // Their code comes down while the account's answers do, so neither holds the first Feed back.
    void preloadRoute("feed").catch(() => null);
    const presenceCode = chatPresence ? null : import("./chat/presence.js");
    presenceCode?.catch(() => null);
    const deferredAccountState = Promise.all([
        api.getAnonymousAskAccess(api.user.id).catch(() => null),
        api.getAnonymousAskSafetyNotices(api.user.id).catch(() => []),
        api.getAnonymousAskSafetyNotices(api.user.id, true).catch(() => []),
        api.getPasskeyStatus().catch(() => null),
    ]);
    const current = accountScope();
    try {
        const [profile, currentUser, classmatesStatus, config] = await Promise.all([
            api.getProfile(api.user.id),
            api.getUser(api.user.id).catch(() => api.user),
            api.getClassmatesStatus(api.user.id).catch(() => null),
            api.getConfig().catch(() => ({
                nomination_aura_cost: 100,
                tbh_request_aura_cost: 100,
                question_submission_aura_cost: 200,
                max_custom_question_length: 280,
                max_skips_per_set: 3,
                play_lock_time_seconds: 60,
                full_reveal_aura_cost: DEFAULT_FULL_REVEAL_AURA_COST,
                enable_tbh_requests: false,
                enable_web_comments: false,
            })),
        ]);
        // Another account (or none) since this start: its answers are dropped.
        if (!current()) return;
        api.user = { ...api.user, ...currentUser };
        state.profile = profile;
        state.classmatesStatus = classmatesStatus;
        state.config = config;
        if (profile.is_graduated && !profile.past_school_id) void college().then(flow => flow?.prompt());
        // The Feed may have activated before config arrived: build Stories now.
        void feedView?.refreshStories?.();
        const chatsEnabled = config.enable_chats === true && config.enable_web_chats === true;
        if (chatsEnabled && !chatPresence) {
            const { createChatPresence, bindPresenceLifecycle } = await (presenceCode || import("./chat/presence.js"));
            chatPresence = createChatPresence({ api });
            presenceLifecycle = bindPresenceLifecycle(chatPresence);
        }
        presenceLifecycle?.setUser(chatsEnabled ? api.user.id : null);
        // Incoming calls ring from any tab, not only after Chats has been opened.
        if (chatsEnabled && config.enable_calls === true && config.enable_web_calls === true) {
            callListenerStarted = true;
            void import("./calls/service.js")
                .then(({ startCallListener }) => startCallListener({ api, getUser: () => api.user, getConfig: () => state.config, showToast }))
                .catch(() => null);
        }
        // Privacy holds Activity status (with chats on) and Blocked, as on iOS.
        $("#privacyStatusText").textContent = privacyRowSubtitle({ showsActivityStatus: chatsEnabled });
        $('.nav-item[data-panel="chats"]').classList.toggle("hidden", !chatsEnabled);
        mementoDay.setUser(api.user.id);
        renderCameraTab();
        void refreshMementoDay({ force: true });
        $("#bottomNav").classList.toggle("chats-enabled", chatsEnabled);
        writeAppCache("profile", profile);
        renderProfileHeader();
        renderFeedGate();
        // A cold notification may have arrived before this account signed in.
        await checkLaunchPush();
        if (!current()) return;
        initializeAppNavigation();
        syncForYou();
        void refreshBanner({ force: true });
        refreshWebPushStatus({ sync: true });
        if (!isFeedVoteLocked()) await loadFeed(true);
        state.firstFeedPage = null;
        hidePendingSessionFrame({ signedIn: true });
        if (!current()) return;
        if (chatsEnabled || storiesOn()) warmChatsRoute();
        await handleNotificationRoute();
        await handleOpenLink();
        await handleGodModeManagementRoute();
        void openPendingSharedLink();
        offerChromeCard(current);
        handleQuizRoute(launchURL.searchParams);
        if (api.user?.deletion_requested_at) showPendingDeletion();
        // The bell's count (on the Chats header), read now and on each return to the app.
        if (chatsEnabled) void activityInbox().then((inbox) => inbox.start()).catch(() => null);
        void deferredAccountState.then(([askAccess, askSafetyNotices, askSafetyNoticeHistory, passkeyStatus]) => {
            if (!current()) return;
            // A later profile read may have completed while safety history loaded.
            if (askAccess && !state.askAccess) {
                state.askAccess = askAccess;
                if (state.askLink) renderAskLink();
            }
            state.askSafetyNotices = askSafetyNotices;
            state.askSafetyNoticeHistory = askSafetyNoticeHistory;
            state.askSafetyRefreshedAt = Date.now();
            state.passkeyStatus = passkeyStatus;
            renderPasskeyStatus();
            if (!api.user?.deletion_requested_at) showNextAskSafetyNotice();
            // Launch: a comment warning or pause, or a read-only account, shows at once (iOS RootModel).
            if (!api.user?.deletion_requested_at && new URL(location.href).searchParams.get("notification") !== "comment_moderation_notice") void showCommentModerationNotice();
            maybePromptForPasskeyEnrollment();
            offerAskMePrompt();
            checkFeedbackReplies();
        });
        // Friends' request count (the Chats header), read now and on each return to the app.
        if (chatsEnabled && friendsMayShow()) void friends().then(people => {
            if (!current()) return;
            const viewer = api.user.id;
            return people.start({
                current: () => current() && chatsOn() && state.config?.friends_enabled === true && !api.user?.deletion_requested_at,
                busy: () => votesAreInWouldCover() || state.postAuthLanding === "play" || history.state?.signupPlayFor === viewer,
                birth: () => state.profile?.user_id === viewer ? state.profile.date_of_birth : null,
                ensureBlocks: loadBlockedPeople, blocked: repeatPartnerBlocked,
            });
        }).catch(() => null);
        // Every sign-in: a waiting add link opens (or, add links off, becomes this account's to drop).
        if (addLinksPromise || addLinkWaiting()) void addLinks().then((links) => links.openPending()).catch(() => null);
        // Not yet seen on this browser: load the recap after the open settles.
        if (!api.user?.deletion_requested_at && votesAreInMayAutoOpen()) {
            void votesAreIn().then((recap) => recap.maybeAutoOpen({ isBusy: votesAreInWouldCover })).catch(() => null);
        }
    } catch (error) {
        if (!current()) return;
        state.firstFeedPage = null;
        if (api.hasSession()) {
            // A tab must come back (panels are hidden after an account change) so the error shows.
            initializeAppNavigation();
            hidePendingSessionFrame({ signedIn: true });
        }
        if (!error.confirmedSessionInvalid) $("#feedStatus").textContent = userMessage(error, "Could not load your profile.");
    }
}

function startFirstFeedPage() {
    state.firstFeedPage = null;
    if (state.feedType !== "personal" || state.feedSearch.trim()) return;
    const promise = api.getPersonalFeed(api.user.id, 0, "");
    promise.catch(() => null);
    state.firstFeedPage = { userId: api.user.id, revision: api.sessionRevision, promise };
}

function takeFirstFeedPage() {
    const page = state.firstFeedPage;
    state.firstFeedPage = null;
    return page && page.userId === api.user?.id && page.revision === api.sessionRevision ? page.promise : null;
}

// Keep the management intent in the URL through sign-in, then open the same
// account settings used by the normal unsubscribe button. A link never cancels.
async function handleGodModeManagementRoute() {
    const url = new URL(location.href);
    if (url.searchParams.get("manage") !== "god-mode") return;
    if (!api.user?.id || !document.body.classList.contains("authenticated")) return;
    url.searchParams.delete("manage");
    history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
    switchPanel("profile");
    openProfileDialog();
}

/**
 * The recap opens on its own only over a quiet app (VotesAreInLaunchHost):
 * no dialog, sheet or detail screen, banner prompt, notification route or
 * chat about to open. Otherwise it waits for the next open.
 */
function votesAreInWouldCover() {
    const params = new URLSearchParams(location.search);
    let popoverUp = false;
    try { popoverUp = Boolean(document.querySelector(":popover-open:not(#toast)")); } catch (_) { /* No popovers here. */ }
    return popoverUp || Boolean(document.querySelector("dialog[open], .detail-screen:not(.hidden), .app-banner.visible"))
        || params.has("notification") || params.has("open") || params.has("chat") || params.has("manage")
        || !document.body.classList.contains("authenticated") || document.hidden;
}

/** The once-per-account flag (votes-are-in/model.js launchGateKey), read without loading the recap. */
function votesAreInMayAutoOpen() {
    if (state.config?.votes_are_in_enabled === false || !api.user?.id) return false;
    try { return localStorage.getItem(`valid:votesAreIn.autoShown.2026.${String(api.user.id).toLowerCase()}`) !== "1"; }
    catch (_) { return false; }
}

/** A chat opened from outside the Chats tab (the recap's "chat with"). */
function openChatFromElsewhere(chatId) {
    const url = new URL(location.href);
    url.searchParams.set("tab", "chats");
    url.searchParams.set("chat", chatId);
    url.hash = "";
    history.replaceState(history.state, "", `${url.pathname}${url.search}`);
    switchPanel("chats", { historyMode: "replace", restoreScroll: false });
}

// What a tapped push's link can carry besides its tab and chat (six7 app/services/web_push.py).
const PUSH_LINK_PARAMS = ["notification", "open", "r", "bell", "notice_id", "tbh_request_id", "tbh_response_id", "question_answer_id",
    "submission_id", "streak_warning_id", "feedback_id", "activity_id", "comment_id", "root_comment_id", "boost_type", "target_user_id",
    "anonymous_question_id", "anonymous_answer_id", "identity_id", "post_id", "for_you_chat_id", "plan_id"];

// PushTapRoute.isForAnotherAccount: `r` names the account a push was for
// (push-recipient.js). Older links have none and open as before.
async function pushIsForThisAccount(params) {
    if (!params.has("r")) return true;
    const current = accountScope();
    try {
        const { linkIsForSignedInAccount } = await import("./push-recipient.js");
        return await linkIsForSignedInAccount(params, api.user?.id) && current();
    } catch { return false; }
}

// Before the first tab shows. Another account's push only opens the app.
async function checkLaunchPush() {
    const url = new URL(location.href);
    if (!url.searchParams.has("r")) return;
    const allowed = await pushIsForThisAccount(url.searchParams);
    if (url.href !== location.href) return;
    if (!allowed) for (const name of [...PUSH_LINK_PARAMS, "tab", "chat", "message", "requests", "story", "viewers"]) url.searchParams.delete(name);
    else if (!url.searchParams.has("open")) url.searchParams.delete("r");
    history.replaceState(history.state, "", url);
}

function focusProfileNotification(target) {
    target.tabIndex = -1;
    target.classList.add("profile-notification-target");
    target.focus({ preventScroll: true });
}

async function handleNotificationRoute() {
    const params = new URLSearchParams(location.search);
    const notification = params.get("notification");
    const commentId = params.get("comment_id");
    // iOS pushes name a reply's thread (PushTapRoute rootCommentId); web pushes may too.
    const rootCommentId = params.get("root_comment_id");
    if (!notification) return;
    if (notification === "streak_warning") {
        switchPanel("play");
        const warningId = params.get("streak_warning_id");
        if (warningId) await api.recordStreakWarningOpen(warningId).catch(() => null);
    } else if (notification === "feedback_response") {
        switchPanel("profile");
        await openFeedbackDialog(params.get("feedback_id"));
    } else if (notification === "targeted_by_boost") {
        await openTargetBack();
    } else if (["aura_gifted", "boost_expired", "target_voted"].includes(notification)) {
        const current = accountScope();
        await preloadRoute("profile");
        if (!current()) return;
        switchPanel("profile");
        await loadProfilePanel({ force: true });
        if (!current()) return;
        const targetUserId = params.get("target_user_id");
        const openedTarget = notification === "target_voted" && targetUserId
            && [...(state.classmateDirectory || []), ...(state.classmates || [])]
                .some((classmate) => String(classmate.user_id) === String(targetUserId));
        if (openedTarget) {
            await openClassmateProfile(targetUserId);
            if (!current()) return;
            showToast("Your boost worked — they voted for you");
        } else {
            const boostType = params.get("boost_type") === "targeted" ? "targeted" : "global";
            const message = notification === "aura_gifted"
                ? `Your aura balance is up to date: ${Number(state.profile?.aura_points || 0).toLocaleString()} aura.`
                : notification === "target_voted"
                    ? "Your targeted boost worked. Current boost status is shown below."
                    : `Your ${boostType} boost ended. Current boost status is shown below.`;
            $("#profileStatus").textContent = message;
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            if (!current()) return;
            const target = notification === "aura_gifted"
                ? $("[data-profile-stat='aura']")
                : $("#purchasesSection");
            if (target) {
                focusProfileNotification(target);
                target.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
            }
        }
    } else if (notification === "question_submission") {
        // question_approved: iOS opens the school-question history from Profile.
        switchPanel("profile");
        openQuestionDialog({ section: "history", submissionId: params.get("submission_id") });
    } else if (notification === "comment_moderation_notice") {
        switchPanel("feed");
        await showCommentModerationNotice();
    } else if (notification === "pokes") {
        // A poke push (the service worker's link): the Pokes list, over where the app is.
        if (pokesMayShow()) await pokes().then((module) => module.open()).catch(() => null);
    } else if (isFeedVoteLocked()) {
        // A locked Feed still opens: its gate is what the push leads to.
        switchPanel("feed");
    } else if (notification === "feed") {
        switchPanel("feed");
    } else if (notification === "inbox") {
        // anonymous_question_received / _answered: the Ask Me inbox, or the
        // question or answer itself when the link names one. With open=inbox
        // (a broadcast) it is the Inbox on All: handleOpenLink opens it next.
        if (params.get("open") !== "inbox") await openAskInboxFromPush(params);
        // An ask_me_prompt push (six7 web_push.py adds open=): the one-time
        // prompt over the Inbox (iOS AppDestination.askMePrompt).
        if (params.get("open") === "ask_me_prompt") await askMePrompt().then((prompt) => prompt.openPushed()).catch(() => null);
    } else if (notification === "tbh_request") {
        switchPanel("feed");
        const requestId = params.get("tbh_request_id"), current = accountScope();
        const route = location.href;
        const valid = () => current() && state.activePanel === "feed" && location.href === route
            && !document.querySelector("dialog[open], .detail-screen:not(.hidden)");
        if (!await loadTbhContent() || !valid()) return;
        const found = await tbhPages.findRequest(requestId, valid);
        if (!valid()) return;
        if (found) openTbhComposer(requestId);
    } else if (notification === "tbh_response") {
        switchPanel("feed");
        await loadTbhContent();
        const responseId = params.get("tbh_response_id");
        let kind = state.tbhInboxItems.some((item) => String(item.id) === String(responseId))
            ? "received"
            : state.tbhSentItems.some((item) => String(item.id) === String(responseId))
            ? "sent"
            : state.schoolTbhItems.some((item) => String(item.id) === String(responseId)) ? "school" : null;
        // FeedCoordinator.navigateToTbhResponse: the TBH as this viewer sees it (ids are UUIDs).
        if (!kind && responseId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(responseId)) {
            const detail = await api.getSharedTbhDetail(api.user.id, responseId).catch((error) => ({ error }));
            const list = { received: "tbhInboxItems", sent: "tbhSentItems", school: "schoolTbhItems" }[detail?.viewer_context];
            const item = list && detail[detail.viewer_context];
            if (item) {
                state[list] = [item, ...state[list].filter((existing) => String(existing.id) !== String(item.id))];
                kind = detail.viewer_context;
                if (kind === "school" && state.feedType !== "school") $('[data-feed="school"]')?.click();
                renderFeed();
            } else if (detail?.error?.status === 404) {
                void alertSheet({ title: "Error", message: "This TBH is no longer available." });
            }
        }
        if (kind) await openTbhDetail(`${kind}:${responseId}`);
        const activityId = params.get("activity_id") || [state.tbhInboxItems, state.tbhSentItems, state.schoolTbhItems]
            .flat()
            .find((item) => String(item.id) === String(responseId))?.activity_id;
        if (commentId && activityId && commentsEnabled()) {
            await openCommentsForTarget("activity", activityId, { commentId, rootCommentId });
        }
    } else if (notification === "feed_item") {
        switchPanel("feed");
        const answerId = params.get("question_answer_id");
        if (!state.feedItems.some((item) => String(item.question_answer_id) === String(answerId))) {
            const item = await api.getFeedItem(api.user.id, answerId).catch(() => null);
            if (item) state.feedItems.unshift(item);
        }
        if (state.feedItems.some((item) => String(item.question_answer_id) === String(answerId))) {
            openFeedDetail(answerId);
            if (commentId && commentsEnabled()) await openCommentsForTarget("poll", answerId, { commentId, rootCommentId });
        }
    }
    const open = params.get("open");
    for (const name of PUSH_LINK_PARAMS) params.delete(name);
    // Votes are in shows over the Feed, the Inbox on All: handleOpenLink opens it next.
    if (open && (notification === "feed" || open === "inbox")) params.set("open", open);
    history.replaceState(history.state, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
}

async function openAskInboxFromPush(params) {
    switchPanel("feed");
    if (state.feedType !== "personal") $('.segment[data-feed="personal"]')?.click();
    const askFilter = $('[data-inbox-filter="ask_me"]');
    if (askFilter && state.personalInboxFilter !== "ask_me") askFilter.click();
    const questionId = params.get("anonymous_question_id");
    const answerId = params.get("anonymous_answer_id");
    if (!questionId && !answerId) return;
    if (!state.anonymousInbox) await loadAnonymousInbox();
    if (answerId) await asks().then((module) => module.openReplyFromPush(answerId)).catch(() => null);
    else if (state.anonymousInbox?.questions?.some((question) => String(question.id) === String(questionId))) {
        asksView?.setSegment("received");
        await openAnonymousQuestionDialog(questionId);
    }
}

// The moderation notice (iOS CommentModerationNoticeView): at launch and
// from its push. A read-only account's notice comes this way too.
async function showCommentModerationNotice() {
    const userId = api.user?.id;
    if (!userId) return;
    try {
        const { showModerationNotice } = await safety();
        await showModerationNotice({ api, userId, isCurrent: () => api.user?.id === userId });
    } catch (_) { /* shown again at the next launch */ }
}

// Notification taps route inside the running app (no reload). The URL contract
// is the backend's web push `url`: ?tab=, &chat=&message=, &call=, &story=
// (&viewers=1 from the worker), or ?notification=<type>&... for detail routes.
async function routeToAppURL(href) {
    let target;
    try { target = new URL(href, location.origin); } catch (_) { return; }
    if (target.origin !== location.origin || !target.pathname.startsWith("/app/")) return;
    target.searchParams.delete("signin");
    const requested = target.searchParams.get("tab");
    // The Pokes list opens over the tab the person is on, and Back returns to it.
    const stay = target.searchParams.get("notification") === "pokes" && state.activePanel;
    let panel = ["feed", "play", "chats", "profile"].includes(requested) ? requested : stay || "feed";
    let url = `${target.pathname}${target.search}`;
    if (!api?.hasSession() || !document.body.classList.contains("authenticated")) {
        // Signed-out or still starting: sign-in picks the route up from the URL.
        history.replaceState(history.state, "", url);
        return;
    }
    if (!await pushIsForThisAccount(target.searchParams)) return;
    const open = target.searchParams.get("open");
    if (!open) target.searchParams.delete("r");
    // As on the iPhone, these cover whatever tab or chat is up, and Back returns to it.
    const covers = /^(for_you_chat|hangout|camera)/.test(open || "") && state.activePanel;
    if (covers) {
        panel = covers;
        const here = new URLSearchParams(location.search);
        for (const name of ["tab", "chat", "requests"]) {
            if (here.has(name)) target.searchParams.set(name, here.get(name));
            else target.searchParams.delete(name);
        }
    }
    url = `${target.pathname}${target.search}`;
    closeVisibleDetailScreens({ fromHistory: true });
    for (const dialog of $$("dialog.modal[open]")) {
        if (!dialog.matches("#pendingDeletionDialog, #askSafetyNoticeDialog")) dialog.close();
    }
    history.pushState({ validApp: true, panel }, "", url);
    if (target.searchParams.get("manage") === "god-mode") {
        await handleGodModeManagementRoute();
        return;
    }
    if (target.searchParams.has("notification")) {
        await handleNotificationRoute();
        await handleOpenLink();
        return;
    }
    if (covers) return handleOpenLink();
    // Switching (even to the current tab) re-activates the route, which reads
    // ?chat=/&message=/&call= itself.
    switchPanel(panel, { historyMode: "none", restoreScroll: false });
    if (panel === "feed" && target.searchParams.has("story")) await (await prepareFeedView()).refreshStories?.();
    if (open) await handleOpenLink();
    handleQuizRoute(target.searchParams);
}

// A link's `open` screen (routes/push-links.js). Its parameters leave the URL
// first. An older build ignores `open` and lands on the link's tab.
async function handleOpenLink() {
    const url = new URL(location.href);
    const params = new URLSearchParams(url.search);
    if (!params.has("open")) return;
    for (const name of PUSH_LINK_PARAMS) url.searchParams.delete(name);
    history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
    const current = accountScope();
    if (!current()) return;
    syncForYou();
    await import("./routes/push-links.js").then(({ openPushLink }) => openPushLink(params, {
        api, state, demoMode, contactsHost, current, chatsOn, showToast, switchPanel, votesAreIn, openCamera, openQuestionDialog, openChatFromElsewhere,
        openDetailScreen, closeDetailScreen, openInbox: openProfileInbox, friends: () => friendsMayShow() ? friends() : null,
        forYou: () => forYouMayShow() ? forYouPromise : null,
        // The demo's Activity switch is its own (activity/demo.js).
        activity: () => chatsOn() && (demoMode || state.config?.activity_log_enabled === true) ? activityInbox() : null,
    })).catch(() => null);
}

function handleServiceWorkerMessage(event) {
    const message = event.data || {};
    if (message.type === "VALID_NOTIFICATION_CLICK") void routeToAppURL(message.url || "./");
    else if (message.type === "VALID_CALL_DECLINE" && api?.user?.id && message.callId) {
        api.declineCall(api.user.id, message.callId).catch(() => showToast("Could not decline the call."));
    } else if (message.type === "VALID_INCOMING_CALL" && message.callId && callListenerStarted) {
        // The worker skipped the system ringer because this page is visible;
        // ring here even if the realtime stream has not delivered it yet.
        void import("./calls/service.js").then(({ callService }) => callService({ api, getUser: () => api.user, getConfig: () => state.config, showToast }).calls.open(String(message.callId), { answer: message.answer === true })).catch(() => null);
    } else if (message.type === "VALID_CALL_ENDED" && message.callId && callListenerStarted) {
        void import("./calls/service.js").then(({ callService }) => callService({ api, getUser: () => api.user, getConfig: () => state.config, showToast }).calls.handleRealtimeEvent({ type: "call_ended", call_id: String(message.callId) })).catch(() => null);
    } else if (message.type === "VALID_PUSH_IN_ACTIVE_CHAT") {
        // The open room already shows the message through realtime.
        dispatchEvent(new CustomEvent("valid:push-in-active-chat", { detail: message }));
    } else if (message.type === "VALID_PUSH_FOREGROUND") {
        void showPushForThisAccount(message.payload || {});
    }
}

// A push meant for an account that has since signed out must not show its words
// to the one here now. Links without `r` (an older server) show as before.
async function showPushForThisAccount(payload) {
    const params = new URL(payload.url || "./", location.href).searchParams;
    if (params.has("r")) {
        const userId = api?.user?.id;
        const ours = await import("./push-recipient.js").then(({ linkIsForSignedInAccount }) => linkIsForSignedInAccount(params, userId)).catch(() => false);
        if (!ours || api?.user?.id !== userId) return;
    }
    showInAppPushBanner(payload);
}

// iOS shows chat pushes as an in-app banner while the app is open; the worker
// hands them here instead of showing a second, system notification.
function showInAppPushBanner({ title = "Valid", body = "", url = "", forYouChatId } = {}) {
    if (!document.body.classList.contains("authenticated")) return;
    // Never for the For You room on screen, which already shows the message.
    if (forYouChatId && $$(".detail-screen:not(.hidden)").at(-1)?.dataset.forYouChat === forYouChatId) return;
    let banner = $("#inAppPushBanner");
    if (!banner) {
        banner = document.createElement("button");
        banner.id = "inAppPushBanner";
        banner.type = "button";
        banner.className = "in-app-push-banner";
        // In the top layer, like the toast, so it shows over an open sheet.
        if ("popover" in HTMLElement.prototype) banner.setAttribute("popover", "manual");
        banner.innerHTML = `<img src="../assets/pwa/icon-192.png" alt="" width="36" height="36" decoding="async"><span><strong></strong><small></small></span>`;
        banner.addEventListener("click", () => {
            const target = banner.dataset.url;
            hideInAppPushBanner();
            if (target) void routeToAppURL(target);
        });
        document.body.append(banner);
    }
    banner.querySelector("strong").textContent = String(title).slice(0, 120);
    banner.querySelector("small").textContent = String(body).slice(0, 240);
    banner.dataset.url = url;
    banner.setAttribute("aria-label", `${title}. ${body}`.trim());
    banner.classList.add("visible");
    try { banner.showPopover?.(); } catch (_) { /* The fixed banner still shows. */ }
    clearTimeout(state.inAppPushTimer);
    state.inAppPushTimer = setTimeout(hideInAppPushBanner, 4_000);
}

function hideInAppPushBanner() {
    clearTimeout(state.inAppPushTimer);
    const banner = $("#inAppPushBanner");
    if (!banner) return;
    banner.classList.remove("visible");
    state.inAppPushTimer = setTimeout(() => {
        try { if (!banner.classList.contains("visible") && banner.matches(":popover-open")) banner.hidePopover(); } catch (_) { /* Already hidden. */ }
    }, 220);
}

// Lets the worker skip the system notification for the chat on screen.
function reportActiveChat() {
    navigator.serviceWorker?.controller?.postMessage({
        type: "VALID_ACTIVE_CHAT",
        chatId: document.documentElement.dataset.activeChatId || null,
        visible: document.visibilityState === "visible",
    });
}

// Server announcement banners (iOS BannerNotificationView parity): at launch
// and when the app returns to the foreground, at most every 10 minutes.
let bannerCheckedAt = 0;

async function refreshBanner({ force = false } = {}) {
    if (!api?.user?.id || !api.getActiveBanner || (!force && Date.now() - bannerCheckedAt < 600_000)) return;
    bannerCheckedAt = Date.now();
    try {
        const banner = await api.getActiveBanner();
        if (!document.body.classList.contains("authenticated")) return;
        if (!banner) document.querySelector(".app-banner")?.remove();
        else (await import("./banner.js")).showBanner(banner);
    } catch (_) { /* Banners are optional; keep whatever is showing. */ }
}

function renderProfileHeader() {
    const profile = state.profile;
    if (!profile) return;
    $("#auraCount").textContent = Number(profile.aura_points || 0).toLocaleString();
    $("#playStreakCount").textContent = Math.max(0, Number(profile.current_streak || 0)).toLocaleString();
    const multiplier = Math.max(1, Number(profile.streak_multiplier || 1));
    const multiplierElement = $("#playStreakMultiplier");
    multiplierElement.textContent = `(${multiplier.toFixed(1)}x)`;
    multiplierElement.classList.toggle("hidden", multiplier <= 1);
    $("#questionIdentityName").textContent = displayName(profile);
    $("#questionIdentityAvatar").innerHTML = profileImageMarkup(profile, [profile.profile_picture_url_thumb, profile.profile_picture_url], { alt: "" });
}

function formatGrade(value = "") {
    return String(value).replace("S/O", "C/O").replace("Grade ", "");
}

function voterFirstLetterHint(item) {
    const hint = String(item?.voter_first_letter_hint || "").trim();
    return Array.from(hint)[0]?.toLocaleUpperCase() || "";
}

function formatVoterHint(item) {
    return feedVoterLine(item, { personal: state.feedType === 'personal', currentName: state.profile ? displayName(state.profile) : '',
        subscriber: api.user?.subscribed_user === true, safeGrade: senderGradeIsSafe(item.voter_grade, state.classmates) });
}

function formatVoterDemographicsStatement(item) {
    return senderStatement(item, { safeGrade: senderGradeIsSafe(item.voter_grade, state.classmates) }) || "Poll";
}

// iOS QuestionDetailView.voterInfoText: the title is always the anonymous
// descriptor ("A Junior Boy said", with its emoji), never a name, even for your own vote
// or a revealed voter (reveals show in their own "Sent by" row).
function formatVoterStatement(item) {
    return formatVoterDemographicsStatement(item);
}

function renderProfilePolls(container, questions, emptyMessage) {
    if (!questions?.length) {
        container.innerHTML = `<div class="profile-poll-empty">${escapeHTML(emptyMessage)}</div>`;
        return;
    }
    const tiles = container.classList.contains("known-tiles");
    container.innerHTML = questions.map((question, index) => {
        const pollKey = `${question.question_id || question.id || index}`;
        return `<button class="profile-poll-row" type="button" data-top-poll="${escapeHTML(pollKey)}" aria-label="Open poll: ${escapeHTML(question.question_text)}">
            <div class="profile-poll-art">${tiles ? `<b class="known-rank" aria-hidden="true">#${index + 1}</b>` : ""}${publicImageMarkup(question.image_url) || `<span>${tiles ? escapeHTML(Array.from(question.question_text?.trim() || "?")[0].toUpperCase()) : index + 1}</span>`}</div>
            <div class="profile-poll-copy"><strong>${escapeHTML(question.question_text)}</strong><span>${uiIcon("heart")} ${Number(question.vote_count || 0).toLocaleString()}${tiles ? "" : " votes"}</span></div>
            <span class="profile-poll-chevron" aria-hidden="true">›</span>
        </button>`;
    }).join("");
}

function currentProfileSchoolName() {
    const profileSchoolName = String(state.profile?.school_name || "").trim();
    const classmates = state.classmateDirectory?.length
        ? state.classmateDirectory
        : (state.classmates || []);
    const matchingClassmateSchoolName = classmates.find((classmate) => (
        String(classmate.school_id || "") === String(state.profile?.school_id || "")
        && String(classmate.school_name || "").trim()
    ))?.school_name;
    return profileSchoolName || String(matchingClassmateSchoolName || "").trim();
}

function profileInformationIcon(isAvailable) {
    return isAvailable
        ? `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2.5"></rect><circle cx="8" cy="10" r="2"></circle><path d="M5 16c.6-1.8 1.6-2.7 3-2.7s2.4.9 3 2.7M14 9h4M14 13h4"></path></svg>`
        : `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"></rect><path d="M7.5 10V7.5a4.5 4.5 0 0 1 9 0V10"></path></svg>`;
}

// Privacy → School and grade, read once per account for the own profile.
let profileSchoolDetails = null;
let profileSchoolDetailsFor = null;
function loadProfileSchoolDetails() {
    const userId = api.user?.id;
    if (userId && profileSchoolDetailsFor !== userId) {
        profileSchoolDetailsFor = userId;
        void import("./settings/school-details.js").then((module) => {
            if (!profileSchoolDetails) module.onSchoolDetailsChange(() => { if (state.profile) renderProfilePanel(); });
            profileSchoolDetails = module;
            return module.loadSchoolDetails(api, userId);
        }).catch(() => {});
    }
    return profileSchoolDetails;
}

// School email verification (settings/school-email.js): its row on the own profile and in Settings.
let schoolEmail = null;
let schoolEmailPromise = null;
function renderSchoolEmail() {
    if (schoolEmail) return schoolEmail.render();
    if (!state.profile || (state.config?.school_email_verification_enabled !== true && state.profile.school_email_verified !== true)) return;
    schoolEmailPromise ||= import("./settings/school-email.js").then(({ loadSchoolEmail }) => loadSchoolEmail({
        getAPI: () => api, demoMode, getConfig: () => state.config, getProfile: () => state.profile, accountScope, refreshProfile,
    })).then((module) => { schoolEmail = module; module.render(); }).catch(() => { schoolEmailPromise = null; });
}
window.addEventListener("valid:config-refreshed", renderSchoolEmail);

// The iPhone defaults to the new layout. Older web servers may omit the switch.
function profileRedesign() { return state.config?.profile_redesign_enabled ?? forYouMayShow(); }
function ensureProfileStyles() {
    if (!document.querySelector("link[data-profile-style]")) {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = new URL("./profile-page.css", import.meta.url).href;
        style.dataset.profileStyle = "";
        document.head.append(style);
    }
}

let appearanceOwner;
let appearanceGeneration = 0;
let appearanceModule;
function syncAppearance(owner) {
    if (owner === appearanceOwner) return;
    const generation = ++appearanceGeneration;
    appearanceOwner = owner;
    appearanceModule?.reset();
    if (!owner) return;
    import("./settings/appearance.js").then(module => {
        if (generation !== appearanceGeneration || owner !== api.user?.id) return;
        appearanceModule = module;
        module.start(api, owner);
    }).catch(() => { if (generation === appearanceGeneration) appearanceOwner = null; });
}

// Keep the original controls and their listeners, even when live config
// changes the presentation while the profile is open.
function arrangeSettings(redesigned, editable) {
    const screen = $("#profileSettingsScreen");
    const content = screen.querySelector(".detail-screen-content");
    if (redesigned && !content.children.length) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "settings-row";
        row.dataset.editProfile = "";
        row.setAttribute("aria-label", "Account");
        row.innerHTML = '<span class="settings-icon"></span><span><strong>Account</strong><small></small></span><span aria-hidden="true">›</span>';
        $("#notificationButton").before(row, $("#privacyButton"));
        content.append($("#devicePreferencesHeading").parentElement, $("#privacySettings"), $("#forYouSettings"), $("#forYouActivity"),
            $("#installAppButton"), $("#feedbackButton"), $("#addPasskeyButton"), $("#profileSignOutButton"));
    } else if (!redesigned && content.children.length) {
        if (!screen.classList.contains("hidden")) closeDetailScreen(screen);
        content.querySelector("[data-edit-profile]").remove();
        $("#privacyButton").before($("#notificationButton"));
        screen.after($("#devicePreferencesHeading").parentElement, $("#forYouSettings"), $("#forYouActivity"), $("#privacySettings"),
            $("#installAppButton"), $("#feedbackButton"), $("#addPasskeyButton"), $("#profileSignOutButton"));
        content.replaceChildren();
        content.classList.remove("settings-ios");
        $("#profileSignOutButton").textContent = "Sign out";
    }
    if (!redesigned) return;
    const account = content.querySelector("[data-edit-profile]");
    account.querySelector("small").textContent = !editable ? "Name, username, grade (locked for now)"
        : state.config?.enable_delete_account === false ? "Name, username, grade" : "Name, username, grade, delete account";
    void import("./settings/screen.js").then(({ drawSettingsScreen }) => {
        drawSettingsScreen(content, { openScreen: openDetailScreen, closeScreen: closeDetailScreen, openContacts: openContactsScreen });
    }).catch(() => null);
}

function academicLine(profile) {
    const major = profile.major !== "undeclared" && profile.major_label;
    const year = profile.grade?.match(/C\/O (\d{4})/)?.[1];
    return [major ? major + (year ? " · ’"+year.slice(-2) : "") : formatGrade(profile.grade || ""),
        profile.past_school_name && profile.past_school_name+" alum"].filter(Boolean).join(" · ");
}

// OwnProfileRedesignHeader / the visitor card: the school, then the grade with
// the streak (own profile) and the past school (visitor) on their own lines.
function schoolLinesMarkup(school, grade, streak = "") {
    return school || grade || streak ? `<div class="profile-school-meta">${school ? `<span class="profile-school-meta-item"><span aria-hidden="true">\u{1F3EB}</span><span>${escapeHTML(school)}</span></span>` : ""}${grade || streak ? `<span class="profile-school-meta-item">${grade ? `<span aria-hidden="true">\u{1F393}</span><span>${escapeHTML(grade)}</span>` : ""}${streak}</span>` : ""}</div>` : "";
}

function renderProfilePanel() {
    const profile = state.profile;
    if (!profile) return;
    const imageURL = api.assetURL(profile.profile_picture_url_medium || profile.profile_picture_url);
    // SchoolDetailsModel.showsOnProfile: "No one" hides them here too (settings/school-details.js).
    const showsSchool = loadProfileSchoolDetails()?.showsSchoolOnProfile(api.user?.id) ?? true;
    const schoolName = showsSchool ? currentProfileSchoolName() : "";
    const grade = showsSchool ? academicLine(profile).replace(/^Grade\s+/i, "") : "";
    const canChangeInformation = profile.can_change_information !== false;
    const streak = Math.max(0, Number(profile.current_streak || 0));
    const streakMarkup = streak ? `<span class="profile-streak ${profile.streak_needs_activity ? "needs-activity" : ""}" aria-label="${streak} day streak">${uiIcon("fire")} ${streak}</span>` : "";
    const pendingPhoto = state.pendingProfilePhoto;
    const hasProfilePhoto = Boolean(pendingPhoto || (imageURL && !String(profile.profile_picture_url || "").includes("default.png")));
    const redesigned = profileRedesign();
    const panel = $("#profilePanel");
    panel.classList.toggle("profile-v4", redesigned);
    arrangeSettings(redesigned, canChangeInformation);
    if (redesigned) ensureProfileStyles();
    if (redesigned && $("#godModeCard").parentElement !== panel) {
        $("#schoolCard").before($("#godModeCard"), $("#inviteFriendsSection"));
    } else if (!redesigned && $("#godModeCard").parentElement === panel) {
        $("#auraPurchases").before($("#godModeCard"));
        $("#purchasesSection").after($("#inviteFriendsSection"));
    }
    // Late privacy reads replace the stat. Restore focus only if the user
    // is still there, without restarting the scroll or pulling them back.
    const refocusAura = document.activeElement?.matches("[data-profile-stat='aura'].profile-notification-target");
    $("#profileCard").innerHTML = `<article class="full-profile-card ${hasProfilePhoto ? "has-photo" : ""}">
        <button class="profile-photo-button ${pendingPhoto ? `photo-${pendingPhoto.status}` : ""}" type="button" data-edit-photo aria-label="${pendingPhoto?.status === "failed" ? "Photo upload failed. Try again" : pendingPhoto ? "Uploading profile picture" : "Change profile picture"}" ${pendingPhoto?.status === "uploading" ? 'aria-busy="true"' : ""}>
            <span class="full-profile-avatar">${pendingPhoto ? `<img decoding="async" src="${escapeHTML(pendingPhoto.url)}" alt="">` : imageURL ? profileImageMarkup(profile, [profile.profile_picture_url_medium, profile.profile_picture_url]) : `<span>${escapeHTML(initials(profile))}</span>`}</span>
            ${pendingPhoto?.status === "uploading" ? '<span class="photo-upload-spinner" aria-hidden="true"></span>' : ""}
            <span class="photo-edit-badge" aria-hidden="true">${pendingPhoto?.status === "failed" ? "!" : uiIcon("edit")}</span>
        </button>
        ${pendingPhoto?.status === "failed" ? '<p class="profile-photo-warning" role="status">Upload failed. Tap your photo to try again.</p>' : ""}
        ${hasProfilePhoto || redesigned ? "" : '<p class="profile-photo-warning">\u26a0\ufe0f Users without profile pictures receive less votes.</p>'}
        <h3>${escapeHTML(displayName(profile))}</h3>
        <div class="profile-identity-line"><span class="profile-handle">@${escapeHTML(profile.username || "valid")}</span>${redesigned ? "" : streakMarkup}</div>
        <button class="profile-bio-button ${profile.bio ? "" : "empty"}" type="button" data-edit-bio>${profile.bio ? escapeHTML(profile.bio) : '<span>Add bio</span><span class="profile-add-bio-icon" aria-hidden="true">+</span>'}</button>
        ${redesigned ? schoolLinesMarkup(schoolName, grade, streakMarkup) : (schoolName || grade) ? `<div class="profile-school-meta">${schoolName ? `<span class="profile-school-meta-item"><img loading="lazy" decoding="async" src="../assets/app/profile-school.svg" alt=""><span>${escapeHTML(schoolName)}</span></span>` : ""}${grade ? `<span class="profile-school-meta-item"><img loading="lazy" decoding="async" src="../assets/app/profile-graduation-cap.svg" alt=""><span>${escapeHTML(grade)}</span></span>` : ""}</div>` : ""}
        ${redesigned ? `<button type="button" data-edit-profile aria-label="Profile information">${uiIcon("edit")}</button>
        <button type="button" data-profile-settings aria-label="Settings">${uiIcon("gear")}</button>
        <div class="profile-type" hidden><span>Main</span><button type="button" data-profile-fy>For You</button></div>` : `<button class="profile-information-inline" type="button" data-edit-profile>
            <span class="profile-information-icon">${profileInformationIcon(canChangeInformation)}</span>
            <span class="profile-information-copy"><strong>Profile information</strong></span>
            <span class="profile-information-chevron" aria-hidden="true">›</span>
        </button>`}
        <div class="profile-stats-grid">
            <div class="profile-stat-card" data-profile-stat="aura"><strong><img loading="lazy" decoding="async" class="profile-aura-icon" src="../assets/app/aura.webp" alt="">${Number(profile.aura_points || 0).toLocaleString()}</strong><span>Aura</span></div>
            <div class="profile-stat-card"><strong><span class="heart">${uiIcon("heart")}</span>${Number(profile.vote_count || 0).toLocaleString()}</strong><span>${redesigned ? "Picks" : "Votes Received"}</span></div>
            ${redesigned && friendsMayShow() ? `<button type="button" class="profile-stat-card" data-profile-friends><strong>${uiIcon("person-2-fill")}<span>–</span></strong><span>Friends</span></button>` : ""}
        </div>
    </article>`;
    const card = $("#profileCard .full-profile-card");
    if (refocusAura) focusProfileNotification(card.querySelector("[data-profile-stat='aura']"));
    if (redesigned && friendsMayShow() && state.activePanel === "profile") {
        void friends().then((people) => card.isConnected ? people.count() : null).then((count) => {
            if (card.isConnected && Number.isFinite(count)) card.querySelector("[data-profile-friends] strong span").textContent = count.toLocaleString();
        }).catch(() => null);
    }
    if (redesigned && forYouMayShow() && state.activePanel === "profile") {
        syncForYou();
        const slot = card.querySelector(".profile-type");
        void Promise.resolve(forYouPromise).then((fy) => fy?.mountProfileSwitch(slot)).catch(() => null)
            .then(() => slot.isConnected && profilePage((page) => page.forYouSettled(slot)));
    } else if (redesigned) profilePage((page) => page.forYouSettled(null));
    renderSchoolEmail();
    if (redesigned) profilePage((page) => page.render());
    else if (openProfilePage) openProfilePage.render();
    else $("#profileNew").hidden = $("#profileKnownFor").hidden = true;
    if (friendsMayShow() || addLinksPromise) void addLinks().then((links) => links.mountShare($("#profileCard .full-profile-card"), profile)).catch(() => null);
    renderSchoolCard();
    renderGodModeCard();
    renderAuraPurchases();
    renderProfileInviteCard();
    renderPasskeyStatus();
    renderTabBadges();
    renderMemoriesEntry();
    void loadNotificationCategories();
}

// Memories + Vault live in a lazily loaded module (app/vault/).
let vaultPromise = null;
function renderMemoriesEntry() {
    let entry = $("#memoriesEntry");
    if (state.config?.enable_vault !== true || !api.user?.id) return entry?.classList.add("hidden");
    if (!entry) {
        entry = Object.assign(document.createElement("div"), { id: "memoriesEntry", className: "hidden" });
        $("#schoolCard").after(entry);
    }
    vaultPromise ||= import("./vault/index.js").then(({ createVault }) => createVault({
        api, getUser: () => api.user, getConfig: () => state.config, openDetailScreen, closeDetailScreen, haptic, mount: $("#commentsRoot").parentElement,
    }));
    vaultPromise.then((vault) => vault.renderEntry(entry)).catch(() => { vaultPromise = null; });
}

// The redesigned profile's New, checklist, Known for and More (app/profile/page.js).
let openProfilePage = null;
let profilePagePromise = null;
function profilePage(use) {
    if (openProfilePage) return void use(openProfilePage);
    profilePagePromise ||= import("./profile/page.js").then(({ createProfilePage }) => {
        openProfilePage = createProfilePage({
            state, $, getAPI: () => api, escapeHTML, avatarMarkup, promptForKey, renderPolls: renderProfilePolls, accountScope,
            enabled: profileRedesign, relativeTime: shortRelativeTime, locked: isFeedVoteLocked, hidesRow: hidesBlockedFeedRow,
            unreadCounts: personalInboxUnreadCounts, hasGodMode: hasActiveGodMode, godModePrice: godModeCardPrice, invites: godModeInviteProgress,
            tbhEnabled: tbhRequestsEnabled, tbhCost: tbhAuraCost, openScreen: openDetailScreen, closeScreen: closeDetailScreen,
            loadInbox: loadProfileInbox, openInbox: openProfileInbox, openPoll: openTopPoll, openGodMode: openGodModePitch, openBio: openBioDialog,
            play: () => switchPanel("play"), requestTbh: openTbhRequestPurchase, invite: (row) => shareProfileInvite(row, "imessage"),
            openQuestions: () => openQuestionDialog({ section: "history" }),
            readAges: () => ({ picks: state.personalFeedLoaded, asks: anonymousInboxAt, tbhs: state.tbhLoaded }),
            readThrough: readPersonalInboxLastOpened,
            openTbh: (id, asked) => {
                openProfileInbox();
                if (isFeedVoteLocked()) return;
                if (asked) openTbhComposer(id);
                else void openTbhDetail(`received:${id}`);
            },
            openPick: (id) => {
                const pick = state.personalFeedItems.find((item) => String(item.question_answer_id) === id);
                openProfileInbox();
                if (!pick || isFeedVoteLocked()) return;
                if (!state.feedItems.some((item) => String(item.question_answer_id) === id)) state.feedItems.unshift(pick);
                void openFeedDetail(pick.question_answer_id);
            },
        });
        return openProfilePage;
    });
    profilePagePromise.then(use, () => { profilePagePromise = null; });
}

// The New card follows the Inbox's counts, the price and the invite progress.
function renderProfileNew() {
    if (state.activePanel === "profile" && profileRedesign()) openProfilePage?.renderNew();
}

function openProfileInbox() {
    void forYouPromise?.then((fy) => fy.showFeed());
    openFeedInboxFilter("all");
}

// ProfileNewSummary.refresh: the Inbox's own reads named in `due`, joining one
// already running. First page only, so an Inbox scrolled further keeps its rows.
async function loadProfileInbox(due) {
    const reads = [];
    if (due.picks && state.personalFeedItems.length <= PERSONAL_FEED_PAGE_SIZE) {
        lockedUnreadRefreshedAt = 0;
        reads.push(lockedUnreadRefresh || inboxReads.picks || refreshLockedUnreadVoteCount());
    }
    if (due.asks) reads.push(inboxReads.asks || loadAnonymousInbox({ quiet: true }));
    if (due.tbhs && tbhRequestsEnabled() && state.tbhInboxItems.length <= PERSONAL_FEED_PAGE_SIZE) reads.push(inboxReads.tbhs || loadTbhContent());
    await Promise.allSettled(reads);
}

// The Inbox's reads now running, for the profile to wait on instead of asking again.
let inboxReads = {};
function trackInboxRead(name, read) {
    const tracked = read.finally(() => { if (inboxReads[name] === tracked) delete inboxReads[name]; });
    return inboxReads[name] = tracked;
}

function renderSchoolCard() {
    const container = $("#schoolCard");
    const classmates = [...(state.classmateDirectory?.length ? state.classmateDirectory : (state.classmates || []))];
    const activeClassmates = Number(state.activeClassmatesThisWeek);
    // SettingsView+Sections.communityHeader: shown from 5 active classmates.
    const activeClassmatesLabel = Number.isFinite(activeClassmates) && activeClassmates >= 5
        ? `<small>• ${activeClassmates.toLocaleString()} classmate${activeClassmates === 1 ? "" : "s"} active this week</small>`
        : "";
    // Locked until the account votes (then until enough classmates join): the
    // strip blurs under "Vote to unlock" / "More classmates needed".
    const unlock = state.classmatesStatus;
    const locked = unlock?.is_unlocked === false;
    const voteLocked = Boolean(unlock?.lock_reasons?.includes("votes") && Number(unlock.votes_cast || 0) < Number(unlock.required_votes || 0));
    const joinLocked = Boolean(unlock?.lock_reasons?.includes("joined_users") && Number(unlock.joined_users || 0) < Number(unlock.required_joined_users || 0));
    const inviteStep = !voteLocked && joinLocked;
    const lockOverlay = locked
        ? `<button class="school-lock-button ${inviteStep ? "invite" : ""}" type="button" data-school-unlock="${inviteStep ? "invite" : "vote"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7.5 10V7.5a4.5 4.5 0 0 1 9 0V10h.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm2.2 0h4.6V7.5a2.3 2.3 0 0 0-4.6 0Z"/></svg><span>${inviteStep ? "More classmates needed" : "Vote to unlock"}</span></button>`
        : "";
    if (state.profile && !classmates.some((classmate) => String(classmate.user_id) === String(state.profile.user_id))) {
        classmates.push(state.profile);
    }
    const ranked = classmates
        .map((classmate, index) => ({ classmate, index }))
        .sort((first, second) => {
            const weeklyDifference = Number(second.classmate.weekly_vote_count || 0) - Number(first.classmate.weekly_vote_count || 0);
            if (weeklyDifference) return weeklyDifference;
            const totalDifference = Number(second.classmate.vote_count || 0) - Number(first.classmate.vote_count || 0);
            return totalDifference || first.index - second.index;
        })
        .map(({ classmate }) => classmate)
        .slice(0, 20);
    const compact = profileRedesign();
    const activity = [
        !locked && classmates.length > 1 && `${classmates.length.toLocaleString()} classmates on Valid`,
        activeClassmatesLabel && `${activeClassmates.toLocaleString()} active this week`,
    ].filter(Boolean).join(" · ");
    container.innerHTML = `<article class="school-card">
        <div class="school-card-heading"><strong>School</strong>${compact ? (activity ? `<small>${activity}</small>` : "") : activeClassmatesLabel}</div>
        ${!compact && currentProfileSchoolName() ? `<div class="school-card-name">${escapeHTML(currentProfileSchoolName())}</div>` : ""}
        ${compact ? "" : "<p>Spotlight on classmates with the most votes this week.</p>"}
        ${ranked.length ? `<div class="school-leaderboard-wrap ${locked ? "locked" : ""}"><div class="school-leaderboard" role="list" aria-label="Classmates ranked by weekly votes" ${locked ? 'inert aria-hidden="true"' : ""}>${ranked.map((classmate, index) => {
            const isCurrentUser = String(classmate.user_id) === String(state.profile?.user_id);
            return `<button class="school-rank-card" type="button" role="listitem" ${isCurrentUser ? `disabled aria-current="true"` : `data-school-classmate="${escapeHTML(classmate.user_id)}"`} aria-label="#${index + 1} ${escapeHTML(displayName(classmate))}, ${Number(classmate.weekly_vote_count || 0).toLocaleString()} votes this week">
                <span class="school-rank-number">#${index + 1}</span>
                ${avatarMarkup(classmate, "school-rank-avatar")}
                <strong>${escapeHTML(compact ? (isCurrentUser ? "You" : classmate.first_name || displayName(classmate))
                    : isCurrentUser ? `${displayName(classmate)} (You)` : displayName(classmate))}</strong>
                <small><span aria-hidden="true">${uiIcon("heart")}</span> ${Number(classmate.weekly_vote_count || 0).toLocaleString()}${compact ? "<br>" : " "}this week</small>
            </button>`;
        }).join("")}</div>${lockOverlay}</div>` : locked
            ? `<div class="school-leaderboard-wrap locked"><div class="school-placeholder-strip" aria-hidden="true">${"<span><i></i><b></b><em></em></span>".repeat(3)}</div>${lockOverlay}</div>`
            : `<p>No classmates on Valid yet. Invite a friend to unlock this feed!</p>`}
        ${compact && state.profile?.school_id && state.config?.enable_ngl_link !== false ? `<button class="primary-button" type="button" data-profile-ask>${uiIcon("paperplane")}Ask a classmate</button>` : ""}
        <div class="school-card-actions"><button id="findContactsButton" class="secondary-button" type="button">${compact ? uiIcon("person-2-fill") : ""}Contacts</button><button id="viewClassmatesButton" class="secondary-button" type="button">${compact ? '<img alt="" decoding="async" width="18" height="18" src="../assets/app/profile-graduation-cap.svg">' : ""}Classmates</button></div>
    </article>`;
}

// ProfileInviteTrackerView: counted friends, those still waiting, people you know, then open slots.
function profileInviteTracker({ goal, progress, reached }, people) {
    const left = Math.max(0, goal - progress);
    const pending = profileInvitesPending();
    const slots = Array.from({ length: Math.min(6, goal) }, (_, index) => index < progress
        ? `<span class="invite-counted"><i>${uiIcon("person-2-fill")}<b>${uiIcon("check")}</b></i>\u2713</span>`
        : index < progress + pending ? `<span class="invite-waiting"><i>${uiIcon("person-2-fill")}<b>${uiIcon("clock")}</b></i></span>`
            : people[index - progress - pending] ? inviteSlots.slotMarkup(people[index - progress - pending], escapeHTML)
                : '<button type="button" data-profile-invite-list><span aria-hidden="true">+</span>Invite</button>');
    return `<div class="invite-counts"><strong>${progress} of ${goal} friends</strong>
        ${reached ? "" : `<small>${left} more for a week of God Mode</small>`}</div>
        <div class="invite-slots" role="group" aria-label="${progress} counted, ${Math.min(pending, left)} waiting, ${Math.max(0, slots.length - progress - pending)} empty">${slots.join("")}</div>
        <small class="invite-rule">A friend counts after 3 days on Valid</small>`;
}

const profileInvitesPending = () => Number(state.inviteStatus?.god_mode_invite_pending) || 0;

// Who the card's empty slots name: the invite list's own order, ranked once per list of contacts.
function profileInvitePeople(invites) {
    const empty = invites ? Math.min(6, invites.goal) - invites.progress - profileInvitesPending() : 0;
    if (!inviteSlots || empty <= 0) return [];
    const card = state.profileInvites;
    if (card.contacts !== state.playContacts) Object.assign(card, { contacts: state.playContacts, ranked: invitablePlayContacts() });
    return inviteSlots.suggestions(card.ranked, { keyOf: playContactKey, invitedBefore: readPlayInvited(), invitedHere: card.invited, limit: empty })
        .map((contact) => ({ key: playContactKey(contact), name: cleanDisplayName(contact.name), invited: card.invited.has(playContactKey(contact)) }));
}

// ProfileGodModeModel.loadSuggestions: this account's contacts, read once (after
// a failure, again on the next visit), for someone who hasn't opened Play yet.
let inviteSlots = null; // app/profile/invite-suggestions.js
let inviteSlotsRead = null;
function loadInviteSuggestions() {
    const last = inviteSlotsRead;
    if (last?.current() && (last.done || last.visit === profileInviteVisit)) return;
    const read = inviteSlotsRead = { current: accountScope(), visit: profileInviteVisit, done: false };
    void Promise.all([
        import("./profile/invite-suggestions.js"), state.playContacts.length ? null : api.getAllContacts(api.user.id),
    ]).then(([module, rows]) => {
        if (!read.current()) return;
        read.done = true;
        inviteSlots = module;
        if (rows?.length && !state.playContacts.length) {
            state.playContacts = rows;
            rememberContactAccounts(rows);
        }
        if (state.activePanel === "profile") renderProfileInviteCard();
    }).catch(() => null);
}

function godModeInviteGoal() {
    const goal = state.inviteStatus?.god_mode_invite_goal;
    return Number.isSafeInteger(goal) && goal > 0 ? goal : null;
}

function profileEarns(invites) {
    if (invites) return !invites.reached;
    // A missing count hides the tracker but must not strip a known reward origin.
    return godModeInviteGoal() && state.inviteStatus.god_mode_invite_goal_reached !== true;
}

// A refresh can land between touch down and release. Keep the same controls
// within a Profile visit, never across a user or session change.
function profileCardKey(...fields) {
    return JSON.stringify([api.sessionRevision, api.user?.id, profileInviteVisit, ...fields]);
}

// SettingsView+InviteAndPurchases.inviteFriendsSection.
function renderProfileInviteCard() {
    renderProfileNew();
    const container = $("#profileInviteCard");
    const invites = godModeInviteProgress();
    const creator = state.config?.enable_god_mode_ugc_program === true;
    const compact = profileRedesign() && !hasActiveGodMode();
    const shareLabel = isAndroidDevice() ? "Share invite link" : "Invite via iMessage";
    if (compact && state.activePanel === "profile") loadInviteSuggestions();
    const people = compact ? profileInvitePeople(invites) : [];
    const pick = compact && inviteSlots && state.playContacts.length ? inviteSlots.pickLinkMarkup(people.length > 0) : "";
    const signature = profileCardKey(invites, state.inviteStatus?.god_mode_invite_pending, profileEarns(invites), creator, compact, shareLabel, people, pick);
    if (container.firstElementChild?.inviteSignature === signature) return;
    const reward = compact && invites ? profileInviteTracker(invites, people) : invites
        ? `<p class="profile-invite-reward">${invites.reached ? "God Mode invite goal reached " : `Get ${invites.goal} verified friends to join for `}<strong>\u{1F451} GOD MODE</strong></p>
        <div class="profile-invite-progress"><progress max="${invites.goal}" value="${invites.progress}" aria-label="${invites.progress} of ${invites.goal} qualifying invites"></progress><small>Qualifying invites: ${invites.progress} / ${invites.goal}</small></div>`
        : `<p class="profile-invite-reward">Bring your friends in to unlock more polls and see more classmates</p>`;
    container.innerHTML = `<article class="profile-invite-card">
        ${reward}
        ${compact ? `<div class="invite-share">${pick}
            <button type="button" class="messages" data-profile-invite="imessage">${uiIcon("message-fill")}${shareLabel}</button>
            <button type="button" class="snapchat" aria-label="Invite via Snapchat" data-profile-invite="snapchat">${shareIconMarkup("snapchat")}Snapchat</button>
            <button type="button" data-profile-invite="web">${appSymbolMarkup("link")}Copy link</button>
        </div>` : `<div class="profile-invite-actions"><button class="profile-share-button snapchat" type="button" data-profile-invite="snapchat"><img loading="lazy" decoding="async" src="../assets/app/snapchat-logo.webp" alt=""><span>Invite via Snapchat</span></button><button class="profile-share-button messages" type="button" data-profile-invite="imessage"><svg class="profile-imessage-icon" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#fff"/><path d="M13.25 23.1c0-6.15 4.72-10.35 10.75-10.35s10.75 4.2 10.75 10.35S30.03 33.45 24 33.45c-1.45 0-2.82-.24-4.06-.7-1.95 1.18-4.32 1.8-7.1 1.84 1.23-1.25 2.14-2.68 2.73-4.27-1.47-1.82-2.32-4.3-2.32-7.22Z" fill="#00e02d"/></svg><span>${shareLabel}</span></button></div>`}
        ${!compact && profileEarns(invites) ? `<button type="button" class="secondary-button" data-profile-invite="web">Copy link</button>` : ""}
        ${creator ? `<button class="profile-creator-link" type="button" data-open-creator-program><span>Or earn God Mode through our Creator program</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg></button>` : ""}
        <p id="profileInviteStatus" class="status-message" role="status"></p>
    </article>`;
    container.firstElementChild.inviteSignature = signature;
}

let receipts;
const receiptPrefix = user => `valid:pwa:v1:${user}:invite-sent:`;
function receiptKeys(owner) {
    try { return Object.keys(localStorage).filter(key => key.startsWith(receiptPrefix(owner))); }
    catch { return []; }
}

async function prepareReceipts(owner, current) {
    const { inviteReceipts } = await import("./invite-receipts.js");
    if (!current() || state.webPushSigningOut) return;
    return receipts ||= inviteReceipts({ api, owner, current, prefix:receiptPrefix(owner), keys:receiptKeys });
}

function resumeReceipts() {
    if (receipts) return void receipts.flush();
    const user = api.user?.id;
    if (user && receiptKeys(user).length) {
        void prepareReceipts(user, accountScope()).then(queue => queue?.flush()).catch(() => null);
    }
}

// Prepare before creating a limited link. A missing asset must not burn an
// invite and a completed share must never follow the next account.
async function createTrackedInvite(...args) {
    const owner = api.user.id, current = accountScope();
    const queue = await prepareReceipts(owner, current);
    if (!current() || !queue) throw new DOMException("Session changed", "AbortError");
    const invite = await api.createInvite(owner, ...args);
    if (!current() || state.webPushSigningOut || queue !== receipts) throw new DOMException("Session changed", "AbortError");
    return { ...invite, sent: (recipients) => queue.record(invite.id, recipients) };
}

// A sent link only becomes eligible for credit after a verified signup.
// A cancelled native share must never fall through to copying the link.
let rewardReturn;
async function shareRewardLink(channel, surface, current, visible) {
    const share = channel !== "web" && typeof navigator.share === "function";
    const source = channel === "imessage" && isAndroidDevice() ? "other" : channel;
    const invite = await createTrackedInvite(share ? source : "web", { godMode:true, surface });
    if (!current() || !visible()) return;
    if (share) {
        await navigator.share({ title:"Join me on Valid", text:"Join me on Valid — it’s more fun with classmates.", url:invite.share_url });
    } else {
        await navigator.clipboard.writeText(invite.share_url);
    }
    if (!current()) return;
    void invite.sent();
    // Copy and Android Share may finish before the inviter leaves for
    // Messages. Recheck once on return if the same tracker is still open.
    if (visible()) rewardReturn = { current, visible };
    return share ? "" : "Invite link copied.";
}

/** The same counting link, in Messages to one friend. Undefined when Messages never opened. */
async function textRewardLink(phone, surface, current, visible) {
    const { inviteByText } = await import("./contacts/invite.js");
    const shown = () => current() && visible();
    if (!shown()) return;
    const { opened } = await inviteByText(contactsHost, { phone, surface, godMode: true, current: shown });
    if (!await opened || !shown()) return;
    rewardReturn = { current, visible };
    return "";
}

// Profile, Earn, Play and Contacts share one status. Order successful reads,
// not counts: a newer result can legitimately remove an ineligible signup.
let inviteRead = 0, appliedInviteRead = 0;
async function refreshInviteStatus(visible) {
    const current = accountScope();
    if (!current()) return;
    const read = ++inviteRead;
    const revision = graduation?.revision || 0;
    const latest = await api.getInviteStatus(api.user.id).catch(() => null);
    if (!latest || read < appliedInviteRead || !current() || revision !== (graduation?.revision || 0) || (visible && !visible())) return;
    appliedInviteRead = read;
    state.inviteStatus = latest;
    if (state.activePanel === "profile") renderProfileInviteCard();
    if ($("#godModePitchDialog").open) {
        const progress = $("#godModeInviteProgress");
        if (progress) progress.textContent = godModeEarnNote();
    }
    if ($("#godModeEarnChooserDialog").open) renderGodModeEarnChooser();
    if ($("#earnGodModeDialog").open) renderEarnGodModeProgress();
    void contactsPromise?.then((contacts) => contacts.renderReward()).catch(() => null);
    return true;
}

// Share can wait for this read alone, without waiting for Profile details.
let profileInviteRead;
function refreshProfileInvites() {
    const read = refreshInviteStatus(() => profileInviteRead === read).finally(() => {
        if (profileInviteRead === read) profileInviteRead = null;
    });
    profileInviteRead = read;
    return read;
}

let profileInviteVisit = 0;
async function shareProfileInvite(button, channel) {
    const visit = profileInviteVisit;
    const visible = () => visit === profileInviteVisit && state.activePanel === "profile" && !document.querySelector("dialog[open]");
    const current = accountScope();
    const card = button.closest("#profileInviteCard");
    if (card?.inert) return;
    if (card) card.inert = true;
    else setButtonLoading(button, true, "Opening…");
    const status = $("#profileInviteStatus");
    status.textContent = "";
    try {
        // The first render can precede progress. Never issue an ordinary
        // link just because the reward status was slow or unavailable.
        if (card && !state.inviteStatus) {
            status.textContent = "Loading…";
            await (profileInviteRead || refreshProfileInvites());
            if (!current() || !visible()) return;
            if (!state.inviteStatus) return showToast("Couldn’t load invite progress. Try again.");
            if (navigator.userActivation?.isActive === false) return showToast("Tap again to share your invite.");
        }
        if (card && profileEarns(godModeInviteProgress())) {
            const receipt = await shareRewardLink(channel, "profile_invite", current, visible);
            if (receipt && visible()) showToast(receipt);
            return;
        }
        const invite = await createTrackedInvite(channel);
        if (!current()) return;
        const copy = `Join me on Valid — it’s more fun with classmates. ${invite.share_url}`;
        if (channel === "imessage" && /iPhone|iPad|iPod/i.test(navigator.userAgent)) location.href = `sms:&body=${encodeURIComponent(copy)}`;
        else if (channel !== "web" && navigator.share) {
            await navigator.share({ title: "Join me on Valid", text: "Join me on Valid — it’s more fun with classmates.", url: invite.share_url });
            if (!current()) return;
            void invite.sent();
        } else {
            await navigator.clipboard.writeText(invite.share_url);
            if (!current()) return;
            void invite.sent();
            showToast("Invite link copied.");
        }
    } catch (error) {
        if (current() && error.name !== "AbortError") showToast(friendlyErrorMessage(error, "Could not create an invite."));
    } finally {
        if (current()) {
            status.textContent = "";
            if (card) card.inert = false;
            else setButtonLoading(button, false);
            if (state.inviteStatus) void refreshProfileInvites();
        }
    }
}

// ProfileGodModeCard.invite: a suggested friend's slot, with a link that counts.
async function inviteProfileFriend(button) {
    const key = button.dataset.profileInviteContact;
    const contact = invitablePlayContacts().find((item) => playContactKey(item) === key);
    if (!contact) return;
    const visit = profileInviteVisit, current = accountScope();
    button.disabled = true;
    const invited = await sharePlayInvite({ surface: "profile_invite", contact, godMode: true, available: () => current() && visit === profileInviteVisit });
    button.disabled = false;
    if (!invited || !current()) return;
    recordPlayInvited(contact);
    state.profileInvites.invited.add(key);
    if (state.activePanel === "profile") renderProfileInviteCard();
    void refreshProfileInvites();
}

// FeedViewModel+InboxVisit.swift: "seen" is a screen-level event. Opening the
// Inbox marks everything loaded as read (a per-user last-opened time) and
// clears the badge; during the visit, polls newer than the moment it began keep
// counting on the Polls chip, and that cutoff stays put until the user leaves.
// The /feed API has no per-item unread flag, so this mirrors iOS exactly.
const PERSONAL_FEED_PAGE_SIZE = 20;

function feedItemTime(item) {
    return Date.parse(item?.timestamp) || 0;
}

function personalInboxLastOpenedKey() {
    return api.user?.id ? `valid:pwa:v1:${api.user.id}:inbox-last-opened` : null;
}

function readPersonalInboxLastOpened() {
    const key = personalInboxLastOpenedKey();
    if (!key) return null;
    try {
        const value = Number(localStorage.getItem(key));
        return value > 0 ? value : null;
    } catch (_) { return null; }
}

function personalInboxReadReference() {
    const stored = readPersonalInboxLastOpened();
    if (stored) return stored;
    // First visit on this device: the first page is new, older pages are not.
    const items = state.personalFeedItems;
    if (items.length > PERSONAL_FEED_PAGE_SIZE) return feedItemTime(items[PERSONAL_FEED_PAGE_SIZE]);
    if (state.personalFeedHasMore && items.length) return feedItemTime(items.at(-1)) - 1;
    return 0;
}

function markLoadedPersonalItemsRead() {
    const key = personalInboxLastOpenedKey();
    if (!key) return;
    const readThrough = Math.max(Date.now(), feedItemTime(state.personalFeedItems[0]));
    const previous = readPersonalInboxLastOpened();
    if (previous && readThrough - previous < 1000) return;
    try { localStorage.setItem(key, String(readThrough)); } catch (_) { /* The badge simply stays until the next visit. */ }
}

function syncPersonalInboxVisit() {
    const showing = document.body.classList.contains("authenticated")
        && state.activePanel === "feed" && state.feedType === "personal"
        // Under For You (or before it is known to show) the Inbox is not on screen.
        && state.config && (forYouSettled || !forYouMayShow()) && !document.body.classList.contains("fy-showing")
        && document.visibilityState !== "hidden" && !isFeedVoteLocked();
    if (!showing) {
        state.personalInboxVisible = false;
        return;
    }
    if (!state.personalInboxVisible) {
        state.personalInboxVisible = true;
        state.personalInboxCutoff = null;
    }
    if (state.personalInboxCutoff === null && (state.personalFeedLoaded || state.personalFeedItems.length)) {
        state.personalInboxCutoff = personalInboxReadReference();
    }
    if (state.personalInboxCutoff !== null) markLoadedPersonalItemsRead();
}

function personalInboxUnreadCounts() {
    syncPersonalInboxVisit();
    const cutoff = state.personalInboxVisible ? state.personalInboxCutoff : personalInboxReadReference();
    const polls = cutoff === null ? 0 : state.personalFeedItems.filter((item) => feedItemTime(item) > cutoff && !hidesBlockedFeedRow(item)).length;
    const tbhRequests = state.tbhPendingRequests.filter((item) => !item.opened_at).length;
    const tbhs = tbhRequests + state.tbhInboxItems.filter((item) => !item.opened_at).length;
    const askMe = (state.anonymousInbox?.questions || []).filter((item) => !item.opened_at).length;
    return { all: polls + tbhs + askMe, polls, tbhs, ask_me: askMe, tbhRequests };
}

const TAB_BADGE_CAP = 99;

function renderTabBadges() {
    const counts = personalInboxUnreadCounts();
    // While the Inbox is on screen its loaded polls count as read for the tab badge.
    const unread = counts.all - (state.personalInboxVisible ? counts.polls : 0);
    // FeedTabBadge: new polls, TBH requests, TBHs and Ask Me since the Inbox was last seen, at most 99 (TabBadgeCount).
    const seen = readPersonalInboxLastOpened() || 0;
    const others = [...state.tbhPendingRequests, ...state.tbhInboxItems, ...(state.anonymousInbox?.questions || [])]
        .filter((item) => !item.opened_at && (!seen || Date.parse(item.created_at) > seen)).length;
    const feedBadge = $("#feedTabBadge");
    const feedBadgeCount = state.personalInboxVisible ? 0 : Math.min(TAB_BADGE_CAP, counts.polls + others);
    feedBadge.textContent = String(feedBadgeCount || "");
    feedBadge.classList.toggle("hidden", feedBadgeCount < 1);
    if (state.feedUnread !== feedBadgeCount) {
        state.feedUnread = feedBadgeCount;
        void forYouPromise?.then((forYou) => forYou.unreadChanged()).catch(() => null);
    }
    if ("setAppBadge" in navigator) {
        const totalUnread = unread + Number(state.chatUnreadCount || 0);
        const badgePromise = totalUnread > 0 ? navigator.setAppBadge(totalUnread) : navigator.clearAppBadge?.();
        Promise.resolve(badgePromise).catch(() => null);
        // The worker counts pushes on top of what the page last showed, and takes
        // the chats' part off when one is read from its notification.
        const synced = `${totalUnread}:${state.chatUnreadCount}`;
        if (state.syncedBadgeCount !== synced) {
            state.syncedBadgeCount = synced;
            navigator.serviceWorker?.controller?.postMessage({ type: "VALID_BADGE_SYNC", count: totalUnread, chats: state.chatUnreadCount });
        }
    }
    // ProfileTabBadge.needsProfilePicture: "!" only while there is no photo (or the default one).
    const picture = state.profile?.profile_picture_url;
    const needsPicture = Boolean(state.profile) && (!picture || String(picture).includes("default.png"));
    $("#profileTabBadge").classList.toggle("hidden", !needsPicture);
    renderProfileNew();
}

// The bell (activity/, six7 docs/activity-inbox.md): the Chats header's bell,
// its count and the Notifications list. Loaded on demand after sign-in.
let activityInboxPromise = null;
function activityInbox() {
    activityInboxPromise ||= import("./activity/index.js").then(({ createActivityInbox }) => createActivityInbox({
        getAPI: () => api,
        demoMode, contactsHost,
        getUserId: () => api?.user?.id || null,
        getConfig: () => state.config,
        openScreen: (screen) => openDetailScreen(screen),
        // Leaving for another screen: the list's history entry stays, so Back returns to it.
        closeScreen: (screen, { leaving = false } = {}) => closeDetailScreen(screen, { fromHistory: leaving }),
        routeTo: (url) => routeToAppURL(url),
        openChat: openChatFromElsewhere,
        openInboxFilter: openFeedInboxFilter,
        openPokes: () => void pokes().then((module) => module.open()).catch(() => null),
        showChats: () => { if (state.activePanel !== "chats") switchPanel("chats"); },
        notificationReach: () => ({
            permission: notificationPermissionState() === "allowed" && Notification.permission === "granted" ? "allowed" : "off",
            categories: notificationCategoryStoreFor(api.user.id).values,
        }),
        notifications: {
            permission: () => ((demoMode && new URLSearchParams(location.search).has("reprompt") && demoNotificationBridge()) || chatNotificationBridge).permission(),
            enable: () => ((demoMode && demoNotificationBridge()) || chatNotificationBridge).enable(),
            categories: async () => { await loadNotificationCategories(); return notificationCategoryStoreFor(api.user.id).values; },
            canShow: () => state.activePanel === "feed" && !state.postAuthSheetsRunning && !$(".detail-screen:not(.hidden)"),
            openSettings: () => openNotificationSettings(),
            showToast,
        },
        bannerAllowed: destination => !state.webPushSigningOut && chatsOn() && !api.user?.deletion_requested_at
            && (!["post", "for_you_profile", "for_you_follow_requests"].includes(destination?.route) || forYouMayShow()),
        // A For You row (a like, a comment, a follow): its post or profile, as the iPhone opens them.
        getForYou: () => forYouMayShow() ? forYouPromise : null,
        openForYou: (destination, valid) => forYouPromise?.then(fy => valid() && fy.openDestination(destination, valid)).catch(() => null),
    })).catch((error) => {
        activityInboxPromise = null;
        throw error;
    });
    return activityInboxPromise;
}

// Pokes (pokes/, six7 docs/pokes.md): Poke on a profile and the Pokes list
// (the bell's poke rows and a poke push). Loaded on demand with /config
// pokes_enabled (the demo's /config has no flag).
let pokesPromise = null;
const pokesMayShow = () => Boolean(api?.user?.id) && (state.config?.pokes_enabled === true || (demoMode && state.config?.pokes_enabled !== false));
function pokes() {
    pokesPromise ||= import("./pokes/index.js").then(({ createPokes }) => createPokes({
        getAPI: () => api, demoMode, getUserId: () => api?.user?.id || null, getConfig: () => state.config,
        openScreen: (screen) => openDetailScreen(screen),
        closeScreen: (screen, { leaving = false } = {}) => closeDetailScreen(screen, { fromHistory: leaving }),
        openProfile: person => void classmateOnTop(() => openClassmateProfile(person.user_id, person)),
    })).catch((error) => {
        pokesPromise = null;
        throw error;
    });
    return pokesPromise;
}

/** The Feed's Inbox on a filter (polls, tbhs, ask_me); a locked Feed shows its gate. */
function openFeedInboxFilter(filter) {
    switchPanel("feed");
    if (isFeedVoteLocked()) return;
    if (state.feedType !== "personal") $('.segment[data-feed="personal"]')?.click();
    if (state.personalInboxFilter !== filter) $(`[data-inbox-filter="${filter}"]`)?.click();
}

function renderChatUnreadBadge(count) {
    state.chatUnreadCount = Math.max(0, Number(count || 0));
    const badge = $("#chatsTabBadge");
    badge.textContent = String(Math.min(TAB_BADGE_CAP, state.chatUnreadCount) || "");
    badge.classList.toggle("hidden", state.chatUnreadCount < 1);
    renderTabBadges();
}

// SettingsView+Presentations.swift: "Don't lose your account! Set up a
// passkey" shows only while the account has no passkey, just above Sign out.
function accountHasPasskey() {
    const count = Math.max(0, Number(state.passkeyStatus?.credentialCount || 0));
    return state.passkeyStatus?.registered === true || count > 0;
}

function accountNeedsPasskey() {
    return Boolean(state.passkeyStatus) && !accountHasPasskey();
}

function renderPasskeyStatus() {
    $("#addPasskeyButton").classList.toggle("hidden", !accountNeedsPasskey());
    $("#passkeyStatusText").textContent = "";
    renderProfileActionsVisibility();
}

// The Settings card always has Blocked Users; nothing to hide here now.
function renderProfileActionsVisibility() {}

// Settings → Notifications (NotificationSettingsSheet.swift and
// NotificationCategoriesStore.swift): four server-side switches. A flip shows
// at once and saves in the background; saves of one switch run in order and
// only the last flip is sent; a failed save puts back only its own switch and
// says so at the bottom of the sheet. Browser permission is separate: while
// push isn't on here, a banner offers to turn it on and the switches dim.
const NOTIFICATION_CATEGORIES = [
    { key: "votes", title: "Votes", subtitle: "When someone picks you or reveals you", icon: '<path fill="currentColor" d="M9.6 2.5a2 2 0 0 1 2 2v5.6l.6-.1c.4-.6 1-.9 1.7-.9.6 0 1.1.3 1.5.7.4-.4 1-.6 1.5-.6.7 0 1.3.3 1.7.9l.3-.1c1.2 0 2.1 1 2.1 2.2v3.1c0 3.6-2.4 6.3-6.2 6.3h-1.2c-2 0-3.4-.7-4.6-2.3l-3.3-4.5a1.8 1.8 0 0 1 2.7-2.3l1.2 1.2V4.5a2 2 0 0 1 2-2Z"/>' },
    { key: "chats", title: "Chats", subtitle: "Messages, Mementos and chat invites", icon: '<path fill="currentColor" d="M3.5 3.5h9.5A3.5 3.5 0 0 1 16.5 7v4.2a3.5 3.5 0 0 1-3.5 3.5H8.2L4.6 17.4v-2.8A3.4 3.4 0 0 1 0 11.2V7a3.5 3.5 0 0 1 3.5-3.5Z" transform="translate(1.5 .5)"/><path fill="currentColor" d="M19.2 9.2h.3a3 3 0 0 1 3 3v3.6a3 3 0 0 1-2.4 3v2.6l-3.3-2.6h-4.2a3 3 0 0 1-2.6-1.5h3.8a5.4 5.4 0 0 0 5.4-5.4Z"/>' },
    { key: "activity", title: "Activity", subtitle: "Reactions, comments, Story tags, TBHs and news from Valid", icon: '<path fill="currentColor" d="M10 3.5c.5 3.7 2.3 5.6 6 6-3.7.5-5.5 2.3-6 6-.5-3.7-2.3-5.5-6-6 3.7-.4 5.5-2.3 6-6ZM18 13c.3 2 1.2 3 3.2 3.3-2 .3-2.9 1.2-3.2 3.2-.3-2-1.2-2.9-3.2-3.2 2-.3 2.9-1.3 3.2-3.3ZM18.5 2c.2 1.2.8 1.8 2 2-1.2.2-1.8.8-2 2-.2-1.2-.8-1.8-2-2 1.2-.2 1.8-.8 2-2Z"/>' },
    { key: "reminders", title: "Reminders", subtitle: "Vote again, streaks and daily nudges", icon: '<path fill="currentColor" fill-rule="evenodd" d="M12 4.5a8.3 8.3 0 1 1 0 16.6 8.3 8.3 0 0 1 0-16.6Zm-.9 3.6v5.6l4 2.4.9-1.5-3.1-1.9V8.1ZM2.6 6.6 6.4 3.4l1.3 1.5-3.8 3.2ZM21.4 6.6l-3.8-3.2-1.3 1.5 3.8 3.2Z"/>' },
];
const NOTIFICATION_CATEGORY_REFRESH_MS = 5 * 60_000;
// The server's fine controls (settings/notification-controls.js, loaded on
// the first answer that has `controls`): the whole sheet while it sends them.
let fineNotifications = null;
let fineNotificationsLoading = null;
function loadFineNotifications() {
    fineNotificationsLoading ||= import("./settings/notification-controls.js").then(({ createFineNotificationControls }) => {
        fineNotifications = createFineNotificationControls({
            api: { request: (path, options) => api.request(path, options) },
            userId: () => api?.user?.id || null,
            reload: () => void loadNotificationCategories({ force: true }),
            failed: (message) => showNotificationSaveFailure("controls", message),
            changed: () => renderNotificationSettings(),
        });
        return fineNotifications;
    });
    return fineNotificationsLoading;
}
const ALL_NOTIFICATION_CATEGORIES_ON = Object.freeze({ votes: true, chats: true, activity: true, reminders: true });
const notificationCategoryStore = {
    userId: null,
    values: { ...ALL_NOTIFICATION_CATEGORIES_ON },
    confirmed: { ...ALL_NOTIFICATION_CATEGORIES_ON },
    generation: {},
    pending: new Set(),
    chains: {},
    flips: 0,
    fetchedAt: 0,
    loading: null,
    failureTimer: null,
};

function notificationCategoriesFrom(response) {
    const categories = response?.categories || {};
    return Object.fromEntries(NOTIFICATION_CATEGORIES.map(({ key }) => [key, categories[key] !== false]));
}

function notificationCategoryCacheKey(userId) {
    return `valid:notification-categories:${userId}`;
}

function notificationCategoryStoreFor(userId) {
    const store = notificationCategoryStore;
    if (store.userId === userId) return store;
    Object.assign(store, { userId, generation: {}, pending: new Set(), chains: {}, fetchedAt: 0, loading: null });
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(notificationCategoryCacheKey(userId)) || "null"); } catch { saved = null; }
    store.values = notificationCategoriesFrom({ categories: saved });
    store.confirmed = { ...store.values };
    return store;
}

function applyNotificationCategories(next) {
    const store = notificationCategoryStore;
    store.values = { ...next };
    try { localStorage.setItem(notificationCategoryCacheKey(store.userId), JSON.stringify(store.values)); } catch { /* Shown from the server next time. */ }
    renderNotificationSettings();
}

// The server's values for every switch with no save of its own waiting.
function adoptNotificationCategories(server, except = null) {
    const store = notificationCategoryStore;
    const next = { ...store.values };
    for (const { key } of NOTIFICATION_CATEGORIES) {
        if (key !== except && !store.pending.has(key)) next[key] = server[key];
    }
    applyNotificationCategories(next);
}

function notificationCategorySummary(values = notificationCategoryStore.values) {
    const on = NOTIFICATION_CATEGORIES.filter(({ key }) => values[key]);
    if (on.length === NOTIFICATION_CATEGORIES.length) return "All on";
    if (!on.length) return "All off";
    return on.map(({ title }) => title).join(", ");
}

async function loadNotificationCategories({ force = false } = {}) {
    const userId = api.user?.id;
    if (!userId || typeof api.getNotificationPreferences !== "function") return;
    const store = notificationCategoryStoreFor(userId);
    renderNotificationSettings();
    if (!force && (store.loading || Date.now() - store.fetchedAt < NOTIFICATION_CATEGORY_REFRESH_MS)) return store.loading;
    // A flip made while this read runs may reach the server after it read.
    const flipsAtStart = store.pending.size ? null : store.flips;
    const load = api.getNotificationPreferences().then(async (response) => {
        const fine = response?.controls || fineNotifications ? await loadFineNotifications().catch(() => null) : null;
        if (fine && store.userId === userId && api.user?.id === userId && !fine.saving) fine.receive(userId, response);
        if (store.userId !== userId || flipsAtStart === null || store.flips !== flipsAtStart) return;
        store.fetchedAt = Date.now();
        store.confirmed = notificationCategoriesFrom(response);
        adoptNotificationCategories(store.confirmed);
    }).catch(() => null).finally(() => {
        if (store.loading === load) store.loading = null;
    });
    store.loading = load;
    return load;
}

function setNotificationCategory(key, enabled) {
    const store = notificationCategoryStore;
    const userId = api.user?.id;
    const category = NOTIFICATION_CATEGORIES.find((item) => item.key === key);
    if (!category || !userId || store.userId !== userId || store.values[key] === enabled) return null;
    if ($("#notificationSaveFailure").dataset.category === key) hideNotificationSaveFailure();
    store.flips += 1;
    applyNotificationCategories({ ...store.values, [key]: enabled });
    const generation = (store.generation[key] || 0) + 1;
    store.generation[key] = generation;
    store.pending.add(key);
    const task = (store.chains[key] || Promise.resolve()).then(async () => {
        // A newer flip of this switch sends the final value.
        if (store.userId !== userId || store.generation[key] !== generation) return;
        try {
            const saved = notificationCategoriesFrom(await api.updateNotificationCategories({ [key]: enabled }));
            if (store.userId !== userId) return;
            store.confirmed = saved;
            if (store.generation[key] === generation) {
                store.pending.delete(key);
                adoptNotificationCategories(saved);
            } else {
                adoptNotificationCategories(saved, key);
            }
        } catch {
            if (store.userId !== userId || store.generation[key] !== generation) return;
            store.pending.delete(key);
            applyNotificationCategories({ ...store.values, [key]: store.confirmed[key] });
            showNotificationSaveFailure(key, `Couldn't save ${category.title}. Check your connection and try again.`);
        }
    });
    store.chains[key] = task;
    return task;
}

function showNotificationSaveFailure(key, message) {
    const line = $("#notificationSaveFailure");
    clearTimeout(notificationCategoryStore.failureTimer);
    line.dataset.category = key;
    line.textContent = message;
    line.classList.remove("hidden");
    haptic("error");
    notificationCategoryStore.failureTimer = setTimeout(hideNotificationSaveFailure, 3000);
}

function hideNotificationSaveFailure() {
    const line = $("#notificationSaveFailure");
    clearTimeout(notificationCategoryStore.failureTimer);
    delete line.dataset.category;
    line.textContent = "";
    line.classList.add("hidden");
}

// "allowed", "denied" (blocked in the browser) or "notAsked" (not on here yet).
function notificationPermissionState() {
    if (!webPushSupported()) return "notAsked";
    if (Notification.permission === "denied") return "denied";
    return state.webPushSubscription && state.webPushRegistrationState === "on" ? "allowed" : "notAsked";
}

function renderNotificationSettings() {
    const summary = $("#notificationStatusText");
    if (summary) summary.textContent = fineNotifications?.summary() ?? (notificationCategoryStore.userId && notificationCategoryStore.userId === api.user?.id
        ? notificationCategorySummary()
        : notificationCategorySummary(ALL_NOTIFICATION_CATEGORIES_ON));
    const dialog = $("#notificationSettingsDialog");
    if (!dialog?.open) return;
    const permission = notificationPermissionState();
    const off = permission !== "allowed";
    $("#notificationPermissionBanner").classList.toggle("hidden", !off);
    $("#notificationPermissionTitle").textContent = permission === "denied" ? "Notifications are off for Valid" : "Notifications aren't on yet";
    const bannerButton = $("#notificationPermissionButton");
    bannerButton.disabled = Boolean(state.webPushBusy);
    bannerButton.setAttribute("aria-busy", String(Boolean(state.webPushBusy)));
    bannerButton.textContent = state.webPushBusy ? "Turning on…" : "Turn on notifications";
    const card = $("#notificationCategoryCard");
    card.classList.toggle("hidden", Boolean(fineNotifications?.render(card, { dimmed: off })));
    card.classList.toggle("dimmed", off);
    if (!card.childElementCount) {
        card.innerHTML = NOTIFICATION_CATEGORIES.map(({ key, title, subtitle, icon }) => `<button class="notification-category-row" type="button" role="switch" aria-checked="true" data-notification-category="${key}" aria-label="${title}" aria-describedby="notificationCategory-${key}">
            <span class="notification-category-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${icon}</svg></span>
            <span><strong>${title}</strong><small id="notificationCategory-${key}">${subtitle}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>`).join("");
    }
    for (const row of card.querySelectorAll("[data-notification-category]")) {
        const on = notificationCategoryStore.values[row.dataset.notificationCategory] !== false;
        row.setAttribute("aria-checked", String(on));
        row.classList.toggle("on", on);
    }
}

function openNotificationSettings() {
    const dialog = $("#notificationSettingsDialog");
    hideNotificationSaveFailure();
    if (!dialog.open) dialog.showModal();
    renderNotificationSettings();
    // Opening the sheet always reads the server, and the browser permission.
    void loadNotificationCategories({ force: true });
    void refreshWebPushStatus();
}

// GodModeCard.swift: a yellow crown, the server's weekly price, the benefit
// lines (settings/god-mode-benefits.js) and "Start God Mode"; subscribers see
// "God Mode Active", "Your benefits are active" and "\u2728 Active". With no
// server price both apps show $6.99 (ServerConfig.swift:161); a server 0 also
// shows the fallback here, never a $0 price.
const GOD_MODE_CROWN_ICON = '<svg class="god-mode-crown-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.2 7.6a1.3 1.3 0 0 1 2-1.3l3.7 3 2.1-4.6a1.1 1.1 0 0 1 2 0l2.1 4.6 3.7-3a1.3 1.3 0 0 1 2 1.3l-1.7 9.2H4.9ZM5.2 18.3h13.6v1.2a1.2 1.2 0 0 1-1.2 1.2H6.4a1.2 1.2 0 0 1-1.2-1.2Z"/></svg>';

function godModeConfigPrice() {
    return Math.max(0, Number(state.config?.god_mode_price || 6.99));
}

// GodModeBenefit.offered as the profile card lists it (descriptions only;
// no Make a Filter line there): Memify's line only while the server offers
// Memify to this account (settings/god-mode-benefits.js, loaded only when
// /config names this account).
let godModeMemify = null;
// AppConfigValues.maxFullRevealsPerWeek: the server's number (a 0 reads 0), else 2.
function godModeRevealsPerWeek() {
    const configured = state.config?.max_full_reveals_per_week;
    return Number.isInteger(configured) && configured >= 0 ? configured : 2;
}

function godModeCardLines(userId) {
    const reveals = godModeRevealsPerWeek();
    return [
        `Reveal ${reveals} voters or anonymous question authors every week.`,
        "Get the first letter on every personal poll.",
        "Earn double aura on every answer you give in Play.",
        "Get boosted to the top of your classmates\u2019 polls.",
        ...(godModeMemify?.memifyOffered(userId) ? ["Memify up to 100 times a day."] : []),
    ];
}

function refreshGodModeMemify(userId) {
    if (!userId || (!godModeMemify && state.config?.ai_photo_edits_enabled_for !== userId)) return;
    void import("./settings/god-mode-benefits.js").then((module) => {
        godModeMemify = module;
        return module.refreshMemifyAvailability(api, state.config, userId);
    }).then((changed) => {
        if (changed && api.user?.id === userId) renderGodModeCard();
    }).catch(() => {});
}

function godModeCardPrice() {
    const plans = godModeWebPlans();
    return plans ? `${formatCents(plans.yearly.price_cents)}/year`
        : state.godModeBilling?.userId !== api.user?.id || checkoutBlock() ? "" : weeklyPrice();
}

function renderGodModeCard() {
    const active = api.user?.subscribed_user === true;
    const userId = api.user?.id;
    const valueProps = godModeCardLines(userId);
    const redesigned = profileRedesign();
    const compact = redesigned && !active;
    const blocked = checkoutBlock();
    const price = godModeCardPrice();
    const reveals = Number.isInteger(state.profile?.remaining_reveals) ? Math.max(0, state.profile.remaining_reveals) : null;
    // SettingsView.task: Memify's line waits for the server's yes.
    refreshGodModeMemify(userId);
    renderProfileNew();
    const container = $("#godModeCard");
    const signature = profileCardKey(active, redesigned, blocked, compact ? godModeRevealsPerWeek() : redesigned ? reveals : valueProps);
    if (container.firstElementChild?.offerSignature === signature) {
        // Price can arrive after the Start button is already under a finger.
        const label = container.querySelector(".god-mode-title small");
        if (!active && label.textContent !== price) label.textContent = price;
        return;
    }
    container.innerHTML = `<article class="god-mode-card ${active ? "active" : ""}">
        <div class="god-mode-title"><span>${GOD_MODE_CROWN_ICON}</span><div><strong>${active ? "God Mode Active" : "God Mode"}</strong><small>${active ? "Your benefits are active" : escapeHTML(price)}</small></div>${active ? `<span class="god-mode-active">\u2728 Active</span>` : ""}</div>
        ${compact ? `<div class="profile-benefits"><strong>See who picked you in polls.</strong>
            <span>${godModeRevealsPerWeek()} reveals a week · first-letter hints</span>
            <span>2x aura · boosted in polls</span></div>` : redesigned ? (reveals === null ? "" : `<p>${reveals} ${reveals === 1 ? "reveal" : "reveals"} left this week</p>`) : `<p class="god-mode-benefits-heading">${active ? "You\u2019re enjoying:" : "Go legendary with:"}</p>
        <ul>${valueProps.map((prop) => `<li>${escapeHTML(prop)}</li>`).join("")}</ul>`}
        ${active ? "" : `<button class="god-mode-start-button" type="button" data-open-god-mode><span><strong>${blocked ? "Earn God Mode" : "Start God Mode"}</strong></span></button>`}
    </article>`;
    container.firstElementChild.offerSignature = signature;
}

function hasActiveGodMode() {
    return api.user?.subscribed_user === true;
}

// Who bills this account's God Mode: "stripe" is cancelled here, "apple" on
// Apple's own page (the unsubscribe route answers 409). Granted God Mode has
// nothing to manage.
function godModeProvider() {
    const billing = state.godModeBilling;
    return hasActiveGodMode() && billing?.userId === api.user?.id ? billing.provider : null;
}

const hasStripeGodMode = () => godModeProvider() === "stripe";
const hasAppStoreGodMode = () => godModeProvider() === "apple";

// A slow Profile read must not replace a newer answer from the open paywall.
let billingRead = 0;
async function refreshGodModeBilling() {
    const userId = api.user?.id;
    const current = accountScope();
    if (!userId || typeof api.getGodModeBilling !== "function") return;
    const read = ++billingRead;
    try {
        const billing = await api.getGodModeBilling(userId);
        if (!current() || read !== billingRead) return;
        state.godModeBilling = {
            userId,
            provider: billing?.provider || null,
            blocked: billing?.subscribed === true ? "subscribed" : billing?.web_checkout?.available === false
                ? billing.web_checkout.reason || "unavailable" : null,
            stripeStatus: billing?.stripe_status || null,
            cancelAtPeriodEnd: billing?.cancel_at_period_end === true,
            expiresAt: billing?.expires_at || null,
            manage: billing?.manage || null,
            webPriceLabel: billing?.web_checkout?.price_label || null,
            webPlans: billing?.subscribed === true ? null : godModeWebPlansFrom(billing),
        };
        // Null is Stripe not answering; only a clear "no" means it renews again.
        if (billing?.cancel_at_period_end === true) state.godModeCancellation = billing;
        else if (billing?.cancel_at_period_end === false) state.godModeCancellation = null;
        // Billing can restore a missed webhook. Let an older Profile read finish
        // first, then verify the entitlement on the current account.
        if (billing?.subscribed === true && !hasActiveGodMode()) {
            await state.profilePanelLoading;
            if (!current() || read !== billingRead) return;
            if (!hasActiveGodMode()) {
                const user = await api.getUser(userId);
                if (!current() || read !== billingRead) return;
                if (user.subscribed_user === true) api.user.subscribed_user = true;
            }
            if (hasActiveGodMode()) $("#godModePitchDialog").close();
        }
    } catch {
        return;
    }
    if (state.activePanel === "profile") renderGodModeCard();
    if (state.profileEditor === "hub" && $("#profileDialog").open) renderProfileEditorHub();
}

// GodModeBillingStatus.needsPaymentUpdate: the web payment failed and Stripe
// still holds the subscription; the fix is the card.
function godModeNeedsPaymentUpdate() {
    const billing = state.godModeBilling;
    if (!billing || billing.userId !== api.user?.id) return false;
    return ["past_due", "unpaid", "incomplete"].includes(billing.stripeStatus || "");
}

// The Earn button's line (GodModePitchView.earnGodModeSubtitle), from the
// God Mode invite goal; older servers only send the aura reward fields.
function godModeInviteProgress() {
    const status = state.inviteStatus;
    if (!status) return null;
    // Aura and God Mode count different signups. Only show a complete God Mode pair.
    const goal = godModeInviteGoal();
    const progress = status.god_mode_invite_progress;
    if (!goal || !Number.isSafeInteger(progress)) return null;
    const reached = status.god_mode_invite_goal_reached === true || progress >= goal;
    return { progress: Math.max(0, Math.min(progress, goal)), goal, reached };
}

// The one-line Earn button's note (GodModePitchView.compactEarnNote): the
// invite count ("2/5"), or nothing once the goal is reached or unknown.
function godModeInviteProgressLabel() {
    const invites = godModeInviteProgress();
    if (!invites || invites.reached) return "";
    return `${invites.progress}/${invites.goal}`;
}

// The Earn button (GodModePitchView.actions): with the plan switch, the
// one-line "Invite friends to earn God Mode" and the count; without it, iOS
// keeps "Earn God Mode" over the Creator program line when that is on.
function godModeEarnNote() {
    if (state.config?.enable_god_mode_ugc_program === true && !godModeWebPlans()) return "Invite friends or join our Creator program";
    return godModeInviteProgressLabel();
}

function syncGodModeCarouselDots() {
    const carousel = $(".god-mode-benefit-carousel");
    if (!carousel) return;
    const cards = $$(".god-mode-benefit-card");
    if (!cards.length) return;
    const activeIndex = Math.max(0, Math.min(cards.length - 1, Math.round(carousel.scrollLeft / Math.max(1, carousel.clientWidth))));
    $$(".god-mode-page-dots span").forEach((dot, index) => dot.classList.toggle("active", index === activeIndex));
}

// The web price: Stripe's own label from the billing status when the server
// sends it ("$6.99/week"), else the configured display price.
function weeklyPrice() {
    const label = state.godModeBilling?.userId === api.user?.id ? state.godModeBilling?.webPriceLabel : null;
    return label || `$${godModeConfigPrice().toFixed(2)}/week`;
}

function checkoutBlock() {
    const billing = state.godModeBilling;
    return billing?.userId === api.user?.id ? billing?.blocked : null;
}

// { yearly, weekly } when the server sells both on the web
// (web_checkout.plans, sent only while GOD_MODE_YEARLY_PLAN_ENABLED is on and
// the yearly Stripe price is valid), else null: the weekly-only paywall.
function godModeWebPlansFrom(billing) {
    const checkout = billing?.web_checkout;
    if (!checkout?.available || !Array.isArray(checkout.plans)) return null;
    const find = (name, interval) => checkout.plans.find((plan) => plan?.plan === name
        && plan.price_interval === interval
        && Number.isInteger(plan.price_cents) && plan.price_cents > 0);
    const yearly = find("yearly", "year");
    const weekly = find("weekly", "week");
    return yearly && weekly ? { yearly, weekly } : null;
}

function godModeWebPlans() {
    const billing = state.godModeBilling;
    return billing?.userId === api.user?.id ? billing.webPlans || null : null;
}

function formatCents(cents) {
    return `$${(cents / 100).toFixed(2)}`;
}

function godModeYearlySavingsPercent(plans) {
    return Math.floor((1 - plans.yearly.price_cents / (plans.weekly.price_cents * 52)) * 100);
}

function godModePlanSwitchHTML(plans) {
    const yearly = state.godModePlan === "yearly";
    const savings = godModeYearlySavingsPercent(plans);
    return `<div class="god-mode-plan-switch" role="radiogroup" aria-label="God Mode plan">
            <button type="button" role="radio" aria-checked="${yearly}" class="${yearly ? "active" : ""}" data-god-mode-plan="yearly">Yearly${savings >= 5 ? `<span class="god-mode-plan-save">Save ${savings}%</span>` : ""}</button>
            <button type="button" role="radio" aria-checked="${!yearly}" class="${yearly ? "" : "active"}" data-god-mode-plan="weekly">Weekly</button>
        </div>`;
}

// As on iOS: Start God Mode, then the billed amount (bold) and, for the
// yearly, the per-week figure ("$79.99/year · $1.54/week").
function godModeCheckoutLabelHTML() {
    const plans = godModeWebPlans();
    if (!plans) return `<strong>Start God Mode</strong><small id="godModeCheckoutPrice">${escapeHTML(weeklyPrice().replace(/\/(\w+)$/, " per $1"))}</small>`;
    const plan = plans[state.godModePlan];
    const billed = `${formatCents(plan.price_cents)}/${plan.price_interval}`;
    const perWeek = state.godModePlan === "yearly" ? ` · ${formatCents(Math.round(plan.price_cents / 52))}/week` : "";
    return `<strong>Start God Mode</strong><small id="godModeCheckoutPrice" class="god-mode-checkout-price"><b>${billed}</b>${perWeek}</small>`;
}

// GodModeBillingStatus.webBillingBlocksPurchase: the web subscription still
// bills with nothing to show for it. The fix is the card, never a second purchase.
function godModeWebPaymentFailed() {
    const billing = state.godModeBilling;
    return billing?.userId === api.user?.id && billing?.manage === "stripe_portal" && billing.blocked !== "subscribed"
        && ["past_due", "unpaid", "paused", "incomplete"].includes(billing.stripeStatus);
}

function godModePaymentHTML() {
    if (godModeWebPaymentFailed()) {
        return `<button class="god-mode-checkout-button" type="button" data-manage-billing><span><strong>Fix your card</strong><small>Your web God Mode payment didn't go through. Update it in Stripe to turn God Mode back on.</small></span></button>`;
    }
    const reason = checkoutBlock();
    if (!reason) return `<button class="god-mode-checkout-button" type="button" data-plan="${godModeWebPlans() ? state.godModePlan : ""}" data-start-god-mode><span>${godModeCheckoutLabelHTML()}</span></button>`;
    if (reason === "stripe_billing" && state.godModeBilling.manage === "stripe_portal") {
        return '<button class="god-mode-checkout-button" type="button" data-manage-billing>Manage billing</button>';
    }
    const message = reason === "apple_billing" || reason === "apple_renewing"
        ? "This account’s God Mode billing is managed through Apple."
        : "Checkout is unavailable right now.";
    return `<p class="god-mode-legal" role="status">${message}</p>`;
}

function godModePitchActionsHTML(waiting) {
    const plans = godModeWebPlans();
    return `
            <button class="god-mode-earn-button" type="button" data-earn-god-mode><strong>${uiIcon("person-2-fill")}${plans ? "Invite friends to earn God Mode" : "Earn God Mode"}</strong><small id="godModeInviteProgress">${escapeHTML(godModeEarnNote())}</small></button>
            ${plans ? godModePlanSwitchHTML(plans) : ""}
            ${waiting ? "" : godModePaymentHTML()}
            <p id="godModeCheckoutStatus" class="status-message" role="status"></p>
            <button class="god-mode-maybe-button" type="button" data-close-dialog>Maybe later</button>
            <p class="god-mode-legal"><a href="/terms.html">Terms</a><span>·</span><a href="/privacy-policy.html">Privacy Policy</a></p>
        `;
}

// The renewal line names the picked plan's period (the weekly-only paywall
// keeps its weekly line).
function godModeTermsText() {
    if (checkoutBlock()) return "";
    const period = godModeWebPlans() && state.godModePlan === "yearly" ? "year" : "week";
    return `Payment is charged by Stripe at checkout and renews every ${period} until you cancel. Cancel anytime from Profile › Profile information; God Mode stays on until the end of the paid ${period}.`;
}

function renderGodModePitchActions(waiting = false) {
    const actions = $("#godModePitchBody .god-mode-pitch-actions");
    if (!actions) return;
    const status = $("#godModeCheckoutStatus")?.textContent || "";
    actions.innerHTML = godModePitchActionsHTML(waiting);
    $("#godModeCheckoutStatus").textContent = status;
    const terms = $("#godModePitchBody .god-mode-terms");
    if (terms) terms.textContent = waiting ? "" : godModeTermsText();
}

function selectGodModePlan(plan) {
    if (state.godModeCheckoutBusy || !godModeWebPlans() || (plan !== "yearly" && plan !== "weekly") || plan === state.godModePlan) return;
    state.godModePlan = plan;
    renderGodModePitchActions();
    $(`[data-god-mode-plan="${plan}"]`)?.focus({ preventScroll: true });
}

// The paywall's payment button waits for this answer, or for its failure.
async function refreshPaywallBilling() {
    const current = accountScope();
    await refreshGodModeBilling();
    if (current() && $("#godModePitchDialog").open && !state.godModeCheckoutBusy) renderGodModePitchActions();
}

// GodModeBenefitCard's heading, inside every card.
function godModeBenefitHeading(headline = "See who likes you with") {
    return `<h2><span>${headline}</span> <span class="god-mode-pitch-brand"><img decoding="async" width="40" height="40" src="../assets/app/crown.webp" alt="">God Mode</span></h2>`;
}

function renderGodModePitch() {
    const weeklyReveals = godModeRevealsPerWeek();
    // GodModeBenefit.offered: Memify's card last while the server offers it.
    const memify = Boolean(godModeMemify?.memifyOffered(api.user?.id));
    // Every open reads the server's plans: the yearly can start or stop
    // being sold between opens.
    void refreshPaywallBilling();
    const content = $("#godModePitchTemplate").content.cloneNode(true);
    for (const count of content.querySelectorAll("[data-weekly-reveals]")) count.textContent = weeklyReveals;
    if (!memify) for (const node of content.querySelectorAll("[data-needs-memify]")) node.remove();
    for (const card of content.querySelectorAll(".god-mode-benefit-card")) card.insertAdjacentHTML("afterbegin", godModeBenefitHeading(card.dataset.headline));
    $("#godModePitchBody").replaceChildren(content);
    renderGodModePitchActions(state.godModeBilling?.userId !== api.user?.id);
    $(".god-mode-benefit-carousel")?.addEventListener("scroll", syncGodModeCarouselDots, { passive: true });
}

function openGodModePitch() {
    if (hasActiveGodMode()) {
        renderGodModeCard();
        showToast("God Mode is already active");
        return;
    }
    state.godModePlan = "yearly";
    renderGodModePitch();
    const dialog = $("#godModePitchDialog");
    if (!dialog.open) dialog.showModal();
    refreshEarnStatus(dialog);
}

// Opened in the new tab at the tap (a tab opened after the request would be
// blocked as a pop-up) and replaced by Stripe's page when the server answers.
// Under /app/ so it carries the app's Cross-Origin-Opener-Policy: without it
// the app could not send the tab on (opening-payment.html).
const STRIPE_WAIT_PAGE = "./opening-payment.html";

function stopStripeCheckoutPolling() {
    clearInterval(state.stripeCheckoutPollTimer);
    state.stripeCheckoutPollTimer = null;
}

addEventListener("valid:signed-out", () => {
    for (const dialog of $$("#godModePitchDialog, #godModePlanDialog, dialog.billing-choice")) dialog.close();
    for (const row of $$("#godModeBillingRow, #godModeUnsubscribeButton")) {
        row.disabled = false;
        row.removeAttribute("aria-busy");
    }
});

async function checkStripeCheckout() {
    // Starting another checkout supersedes this poll even within one login.
    const checkout = state.stripeCheckout;
    if (!checkout || checkout.busy || !checkout.current()) return;
    const current = () => checkout === state.stripeCheckout && checkout.current();
    checkout.busy = true;
    try {
        const result = await api.confirmGodModeCheckout(api.user.id, checkout.id);
        if (!current() || !result.completed || !result.subscribed) return;
        stopStripeCheckoutPolling();
        api.user.subscribed_user = true;
        await refreshProfile();
        if (!current()) return;
        state.stripeCheckout = null;
        if ($("#godModePitchDialog").open) $("#godModePitchDialog").close();
        showToast("God Mode is active");
        feedbackCheckIn(current);
    } catch (error) {
        if (current() && error.status >= 400 && error.status < 500) stopStripeCheckoutPolling();
    } finally {
        checkout.busy = false;
    }
}

async function startGodModeCheckout(button) {
    if (state.godModeCheckoutBusy || checkoutBlock()) return;
    if (hasActiveGodMode()) {
        if ($("#godModePitchDialog").open) $("#godModePitchDialog").close();
        renderGodModeCard();
        showToast("God Mode is already active");
        return;
    }
    // A page of ours while the server makes the Stripe page, not a blank tab
    // whose address reads "about:blank".
    const checkoutWindow = window.open(STRIPE_WAIT_PAGE, "_blank");
    state.godModeCheckoutBusy = true;
    button.disabled = true;
    button.innerHTML = `<span><strong>Opening payment…</strong><small>Apple Pay, Google Pay, or card</small></span>`;
    const status = $("#godModeCheckoutStatus");
    status.textContent = "";
    // A billing refresh can finish while getUser is pending. Only send the
    // period displayed on the button that was actually tapped.
    const plan = button.dataset.plan || null;
    const current = accountScope();
    try {
        const currentUser = await api.getUser(api.user.id).catch(() => api.user);
        if (!current()) { checkoutWindow?.close(); return; }
        api.user = { ...api.user, ...currentUser };
        if (hasActiveGodMode()) {
            checkoutWindow?.close();
            $("#godModePitchDialog").close();
            renderGodModeCard();
            showToast("God Mode is already active");
            return;
        }
        if (checkoutBlock()) { checkoutWindow?.close(); return; }
        // No plan when the server offers no choice: the request older builds sent.

        const checkout = await api.createGodModeCheckout(api.user.id, plan);
        if (!current()) { checkoutWindow?.close(); return; }
        state.stripeCheckout = { id: checkout.id, current };
        if (checkoutWindow) checkoutWindow.location.replace(checkout.url);
        else window.location.href = checkout.url;
        stopStripeCheckoutPolling();
        // Poll while this tab is visible, for at most 15 minutes; returning to
        // the tab (focus) still checks once after that.
        const pollingUntil = Date.now() + 15 * 60_000;
        state.stripeCheckoutPollTimer = setInterval(() => {
            if (Date.now() > pollingUntil) return stopStripeCheckoutPolling();
            if (document.visibilityState === "visible") void checkStripeCheckout();
        }, 4000);
        status.textContent = "Finish checkout, then return here. God Mode will unlock automatically.";
    } catch (error) {
        checkoutWindow?.close();
        if (!current()) return;
        const unavailable = "Yearly isn't available right now. Try weekly.";
        if (error?.status === 409 && plan === "yearly" && state.godModeBilling
            && error.detail === unavailable) {
            // The yearly stopped being sold since the paywall opened: back to
            // the weekly-only paywall, with the server's sentence ("Yearly
            // isn't available right now. Try weekly.").
            state.godModeBilling.webPlans = null;
            renderGodModeCard();
            renderGodModePitchActions();
            $("#godModeCheckoutStatus").textContent = unavailable;
            return;
        }
        if (error?.status === 409) {
            await refreshGodModeBilling();
            if (!current() || checkoutBlock()) return;
        }
        status.textContent = userMessage(error, "Could not start Stripe checkout.");
    } finally {
        if (current()) {
            state.godModeCheckoutBusy = false;
            if ($("#godModePitchDialog").open) renderGodModePitchActions();
        }
    }
}

function renderEarnGodModeProgress() {
    const container = $("#earnGodModeProgress");
    const invites = godModeInviteProgress();
    if (!invites) {
        container.innerHTML = state.inviteStatus ? "" : `<div class="earn-invite-progress"><span><strong>Invites</strong><small>Loading…</small></span><progress max="1" value="0" aria-label="Loading invite progress"></progress></div>`;
        return;
    }
    const remaining = Math.max(0, invites.goal - invites.progress);
    container.innerHTML = `<div class="earn-invite-progress">
        <span><strong>Invites: ${invites.progress}/${invites.goal}</strong><small>${invites.reached ? "God Mode invite goal reached" : `${remaining} to go`}</small></span>
        <progress max="${invites.goal}" value="${invites.progress}" aria-label="${invites.progress} of ${invites.goal} invites"></progress>
    </div>`;
}

// GodModeEarnView.swift: "Invite N friends" or, with the Creator program on,
// "Join our Creator program".
function renderGodModeEarnChooser() {
    const creator = state.config?.enable_god_mode_ugc_program === true;
    const invites = godModeInviteProgress();
    const goal = godModeInviteGoal() || Math.max(1, Number(state.config?.god_mode_invite_friend_goal || 5));
    $("#godModeEarnChooserSubtitle").textContent = creator ? "Choose how you want to unlock reveals." : "Invite friends to unlock reveals.";
    $("#godModeEarnInviteTitle").textContent = `Invite ${goal} friends`;
    $("#godModeEarnInviteSubtitle").textContent = invites
        ? `${invites.progress}/${invites.goal}`
        : `Earn God Mode when ${goal} friends join.`;
    $("#godModeEarnCreator").classList.toggle("hidden", !creator);
}

// A delayed link or status read belongs only to the visit that started it.
let earnVisit = 0;
function refreshEarnStatus(dialog) {
    const visit = ++earnVisit;
    void refreshInviteStatus(() => visit === earnVisit && dialog.open);
}

function openEarnGodModeDialog() {
    const dialog = $("#godModeEarnChooserDialog");
    renderGodModeEarnChooser();
    if (!dialog.open) dialog.showModal();
    refreshEarnStatus(dialog);
}

// InviteFriendsView's rows on the invite page: the contacts Play's invite list
// shows, each with an Invite whose friend counts toward God Mode.
let earnInvited = new Set();
function renderEarnContacts({ loading = false } = {}) {
    const contacts = invitablePlayContacts();
    $("#earnInviteContacts").innerHTML = contacts.length ? playInviteListMarkup(contacts)
        : loading ? '<span class="play-spinner" role="status" aria-label="Loading"></span>'
            : `<div class="play-invite-empty">${playInviteEmptyMarkup()}</div>`;
    earnInvited.forEach(markEarnInvited);
}

function markEarnInvited(key) {
    earnInvited.add(key);
    $(`#earnInviteContacts [data-play-invite-contact="${CSS.escape(key)}"]`)?.replaceWith(playInvitedMark());
}

async function loadEarnContacts() {
    const current = accountScope();
    const loading = !state.playContacts?.length;
    renderEarnContacts({ loading });
    if (!loading) return;
    const contacts = await api.getAllContacts(api.user.id).catch(() => null);
    if (!current()) return;
    // Redraws this page too (valid:contacts-changed).
    if (contacts?.length) contactsHost.arrived(contacts);
    else renderEarnContacts();
}

function openInviteFriendsDialog(surface = "god_mode_earn") {
    const dialog = mountUIRoot($("#earnGodModeDialog"));
    dialog.dataset.surface = surface;
    earnInvited = new Set();
    void loadEarnContacts();
    dialog.querySelector(".earn-god-mode-actions").inert = false;
    dialog.querySelector("[data-share-god-mode-invite][aria-busy]")?.removeAttribute("aria-busy");
    $("#earnGodModeStatus").textContent = "";
    renderEarnGodModeProgress();
    if (!dialog.open) dialog.showModal();
    refreshEarnStatus(dialog);
}

// CreatorProgramView: in the app, bound to the signed-in account (creator/).
let creatorProgramPromise = null;
function openCreatorProgram() {
    creatorProgramPromise ||= import("./creator/index.js").then(({ createCreatorProgram }) => createCreatorProgram({
        getAPI: () => api, getUserId: () => api?.user?.id || null,
        serverMessage: (error, fallback) => (error?.name === "APIError" || error?.status !== undefined ? userMessage(error, fallback) : fallback),
    })).catch((error) => {
        creatorProgramPromise = null;
        throw error;
    });
    void creatorProgramPromise.then((program) => program.open()).catch(() => null);
}

async function shareGodModeInvite(button, channel, contact = null) {
    const current = accountScope();
    const dialog = $("#earnGodModeDialog");
    const visit = earnVisit;
    const visible = () => visit === earnVisit && dialog.open;
    const actions = button.closest(".earn-god-mode-actions");
    if (!current() || !dialog.open || actions.inert) return;
    const status = $("#earnGodModeStatus");
    actions.inert = true;
    button.setAttribute("aria-busy", "true");
    if (contact) setButtonLoading(button, true, "Opening…");
    status.classList.add("is-neutral");
    status.textContent = contact ? "" : "Opening…";
    try {
        const surface = dialog.dataset.surface;
        const phone = contact && invitePhone(contact);
        const receipt = await (phone ? textRewardLink(phone, surface, current, visible) : shareRewardLink(channel, surface, current, visible));
        if (current() && visible()) status.textContent = receipt || "";
        if (contact && receipt !== undefined && current()) {
            markEarnInvited(playContactKey(contact));
            if (contact.invite_suggested) recordPlayInvited(contact);
        }
    } catch (error) {
        if (current() && visible()) {
            status.classList.remove("is-neutral");
            status.textContent = error.name === "AbortError" ? "" : userMessage(error, "Could not create an invite.");
        }
    } finally {
        if (visit === earnVisit) {
            actions.inert = false;
            button.removeAttribute("aria-busy");
            if (contact && button.isConnected) setButtonLoading(button, false);
        }
        if (current() && visible()) await refreshInviteStatus(visible);
    }
}

function auraCost(kind) {
    if (kind === "global") return Math.max(0, Number(state.config?.global_visibility_boost_cost ?? 400));
    if (kind === "targeted") return Math.max(0, Number(state.config?.targeted_visibility_boost_cost ?? 200));
    if (kind === "nominate") return Math.max(0, Number(state.config?.nomination_aura_cost ?? 100));
    return questionSubmissionCost();
}

// TargetedBoostSheetView.targetedBoostDurationText.
function targetedBoostDuration() {
    const days = Number(state.config?.targeted_visibility_boost_duration_days ?? 1);
    if (days <= 0) return "until they vote";
    return days === 1 ? "for 24 hours (or until they vote)" : `for ${days} days (or until they vote)`;
}

function tbhRequestsEnabled() {
    return state.config?.enable_tbh_requests === true;
}

function tbhAuraCost() {
    return Math.max(0, Number(state.config?.tbh_request_aura_cost ?? 100));
}

function activeBoost(kind, targetId = null) {
    if (kind === "global") return state.profile?.active_global_boost || null;
    return (state.profile?.active_targeted_boosts || []).find((boost) => !targetId || String(boost.target_user_id) === String(targetId)) || null;
}

function renderAuraPurchases() {
    const container = $("#auraPurchases");
    if (!container || !state.profile) return;
    const globalCost = auraCost("global");
    const targetedCost = auraCost("targeted");
    const questionCost = auraCost("question");
    const tbhCost = tbhAuraCost();
    const globalBoost = activeBoost("global");
    const aura = Math.max(0, Number(state.profile.aura_points || 0));
    const purchaseButton = (kind, cost, label, active = false) => {
        const insufficient = !active && aura < cost;
        const ariaLabel = active
            ? label
            : insufficient
            ? `${label}. Need ${(cost - aura).toLocaleString()} more aura`
            : label;
        return `<button class="aura-price-button ${insufficient ? "insufficient" : ""}" type="button" data-buy-aura="${kind}" aria-label="${escapeHTML(ariaLabel)}" ${active || insufficient ? "disabled" : ""}>${active ? "Active" : `<span>${cost.toLocaleString()}</span><img loading="lazy" decoding="async" src="../assets/app/aura.webp" alt="aura">`}</button>`;
    };
    // SettingsView+InviteAndPurchases.perksSection's titles and subtitles.
    const boostedShort = profileRedesign() && !globalBoost && aura < globalCost;
    container.innerHTML = `<article class="purchase-row ${boostedShort ? "boost-shortfall" : ""}"><span><strong>Get boosted</strong>${boostedShort ? `<small>You need ${(globalCost - aura).toLocaleString()} more aura</small>` : ""}<small>Guaranteed to find out what your classmates think of you \u{1F4AC}</small></span>${boostedShort ? '<button type="button" class="play-to-earn" data-school-unlock="vote">Play to earn it</button>' : purchaseButton("global", globalCost, globalBoost ? "Global boost active" : `Get boosted for ${globalCost.toLocaleString()} aura`, Boolean(globalBoost))}</article>
        <article class="purchase-row"><span><strong>Target a classmate</strong><small>They won't know who targeted them \u{1F92B}</small></span>${purchaseButton("targeted", targetedCost, `Target a classmate for ${targetedCost.toLocaleString()} aura`)}</article>
        ${tbhRequestsEnabled() ? `<article class="purchase-row"><span><strong>Request a TBH</strong><small>Ask a classmate for their honest take on you.</small></span>${purchaseButton("tbh", tbhCost, `Request a TBH for ${tbhCost.toLocaleString()} aura`)}</article>` : ""}
        <article class="purchase-row"><span><strong>Submit a school question</strong><small>Anonymously create a poll that your school will answer.</small></span>${purchaseButton("question", questionCost, `Submit a school question for ${questionCost.toLocaleString()} aura`)}</article>`;
}

function newIdempotencyKey() {
    return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function classmatePickerRowMarkup(classmate, { dataAttribute, trailingMarkup = "", disabled = false, extraClass = "" } = {}) {
    const grade = formatGrade(classmate.grade || "");
    return `<button class="classmate-picker-row ${extraClass}" type="button" ${dataAttribute} ${disabled ? "disabled" : ""} aria-label="${escapeHTML([displayName(classmate), grade].filter(Boolean).join(", "))}">
        ${avatarMarkup(classmate, "row-avatar classmate-picker-avatar")}
        <span class="classmate-picker-copy"><strong>${escapeHTML(displayName(classmate))}</strong>${grade ? `<small>${escapeHTML(grade)}</small>` : ""}</span>
        <span class="classmate-picker-trailing">${trailingMarkup}</span>
    </button>`;
}

function classmateSearchMarkup(inputId) {
    return `<label class="feed-search classmate-picker-search"><span class="search-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg></span><input id="${inputId}" type="search" placeholder="Search classmates" autocomplete="off"></label>`;
}

let tbhPicker;
function closeTbhPicker() {
    tbhPicker?.lifetime.abort();
    tbhPicker = null;
    $("#tbhRequestBody").replaceChildren();
    state.tbhTargets = [];
    state.selectedTbhTargetId = null;
}

function renderTbhRequestFlow() {
    const body = $("#tbhRequestBody");
    const target = state.tbhTargets.find((item) => String(item.user_id) === String(state.selectedTbhTargetId));
    if (!target) {
        body.classList.add("classmate-picker-page");
        $("#tbhRequestTitle").textContent = "Request a TBH";
        $("#tbhRequestDialog [data-close-tbh-request] span").textContent = "Close";
        body.innerHTML = `<p class="classmate-picker-note">Who do you want an honest take from?</p>${classmateSearchMarkup("tbhTargetSearch")}<div id="tbhTargetList" class="classmate-picker-list"></div>`;
        tbhPicker?.mount?.($("#tbhTargetSearch"), $("#tbhTargetList"));
        return;
    }
    tbhPicker?.pause?.();
    body.classList.remove("classmate-picker-page");
    $("#tbhRequestTitle").textContent = "Choose an angle";
    $("#tbhRequestDialog [data-close-tbh-request] span").textContent = "Back";
    body.innerHTML = `<div class="tbh-selected-target">${avatarMarkup(target, "row-avatar")}<span><strong>Asking ${escapeHTML(target.first_name)}</strong><small>What do you want their honest take on?</small></span></div>
        <div class="tbh-prompt-list">${TBH_PROMPTS.map((prompt) => `<button class="tbh-prompt-row ${state.selectedTbhPrompt === prompt.key ? "selected" : ""}" type="button" data-tbh-prompt="${prompt.key}" aria-pressed="${state.selectedTbhPrompt === prompt.key}"><span class="tbh-prompt-check" aria-hidden="true">${state.selectedTbhPrompt === prompt.key ? "✓" : ""}</span><strong>${escapeHTML(prompt.title)}</strong></button>`).join("")}</div>
        <div class="tbh-consent-card"><span class="tbh-consent-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M16 11a4 4 0 1 0-3.6-5.7M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4 0-6 2-6 5v1h12v-1c0-3-2-5-6-5Zm8-1c3.5 0 6 1.8 6 5v2h-6"/></svg></span><span><strong>Public to your school</strong><p>If they answer, your name and their TBH will appear in School for classmates to see and react to. Their name stays private.</p></span></div>
        <button class="primary-button" type="button" data-send-tbh-request>Continue · ${tbhAuraCost().toLocaleString()} aura</button><p id="tbhRequestStatus" class="status-message" role="status"></p>`;
}

async function openTbhRequestPurchase(profile = null, historyMode = "push") {
    if (!tbhRequestsEnabled()) return;
    closeTbhPicker();
    const picker = tbhPicker = { lifetime: new AbortController() };
    const sameAccount = accountScope();
    const dialog = $("#tbhRequestDialog");
    const current = () => !picker.lifetime.signal.aborted && sameAccount() && !dialog.classList.contains("hidden") && tbhRequestsEnabled();
    state.selectedTbhPrompt = "anything";
    state.tbhRequestIdempotencyKey = newIdempotencyKey();
    $("#tbhRequestTitle").textContent = "Request a TBH";
    $("#tbhRequestDialog [data-close-tbh-request] span").textContent = "Close";
    $("#tbhRequestBody").classList.add("classmate-picker-page");
    $("#tbhRequestBody").innerHTML = '<div class="empty-card">Loading classmates…</div>';
    if (dialog.classList.contains("hidden")) openDetailScreen(dialog, { historyMode });
    try {
        const { createTargetPicker } = await import("./tbh-targets.js");
        if (!current()) return;
        Object.assign(picker, createTargetPicker({
            api, profile, current, signal: picker.lifetime.signal, classmatePickerRowMarkup, escapeHTML,
            onTargets: targets => { state.tbhTargets = targets; },
            onProfile: id => {
                state.selectedTbhTargetId = id;
                renderTbhRequestFlow();
            },
        }));
        renderTbhRequestFlow();
    } catch {
        if (!current()) return;
        $("#tbhRequestBody").innerHTML = '<div class="empty-card">Couldn\'t load classmates</div><button type="button" class="secondary-button">Try again</button>';
        $("#tbhRequestBody button").onclick = () => openTbhRequestPurchase(profile);
    }
}

async function submitTbhRequest(button) {
    const target = state.tbhTargets.find((item) => String(item.user_id) === String(state.selectedTbhTargetId));
    if (target?.state !== "eligible" || !tbhRequestsEnabled()) return;
    openAuraSpend("tbh", target);
}

function selectedTbhRequest() {
    return state.tbhPendingRequests.find((item) => String(item.id) === String(state.selectedTbhRequestId));
}

function updateTbhComposer() {
    const request = selectedTbhRequest();
    if (!request) return;
    const value = $("#tbhResponseText").value.trim();
    const starterOnly = value === state.selectedTbhStarter;
    const valid = value.length >= 10 && value.length <= 300 && !starterOnly;
    $("#tbhCharacterCount").textContent = `${value.length}/300`;
    $("#tbhComposerHelper").textContent = starterOnly ? "Add your own words before sending" : value.length < 10 ? "At least 10 characters" : `${request.requester_first_name} sees your name; School sees the TBH anonymously`;
    $("#sendTbhResponse").disabled = !valid || state.tbhSending.has(request.id);
}

function setTbhSending(sending) {
    setButtonLoading($("#sendTbhResponse"), sending, "Sending…");
    $("#tbhResponseText").readOnly = sending;
    for (const button of $$("#tbhStarterOptions button")) button.disabled = sending;
    updateTbhComposer();
}

function openTbhComposer(requestId) {
    const request = state.tbhPendingRequests.find((item) => String(item.id) === String(requestId));
    if (!request) return;
    state.selectedTbhRequestId = request.id;
    // Back and reopening the same request must not start a second reply.
    const pending = state.tbhSending.get(request.id);
    state.tbhResponseIdempotencyKey = pending?.key || newIdempotencyKey();
    state.selectedTbhStarter = null;
    $("#tbhComposerHeading").innerHTML = `<h2>TBH for ${escapeHTML(request.requester_first_name)}</h2><p>${escapeHTML(promptForKey(request.prompt_key).title)}</p>`;
    $("#tbhStarterOptions").innerHTML = promptForKey(request.prompt_key).starters.map((starter) => `<button type="button" data-tbh-starter="${escapeHTML(starter)}">${escapeHTML(starter)}</button>`).join("");
    $("#tbhResponseText").value = pending?.body || "";
    $("#tbhComposerStatus").textContent = "";
    setTbhSending(Boolean(pending));
    openDetailScreen($("#tbhComposerDialog"));
    if (!request.opened_at) {
        request.opened_at = new Date().toISOString();
        renderFeed();
        const current = accountScope();
        api.openTbhRequest(api.user.id, request.id).catch(error => {
            if (!current() || !tbhRequestsEnabled()) return;
            if (tbhUnavailable(error)) retireTbhRequest(request, error);
            else request.opened_at = null;
            renderFeed();
        });
    }
}

const tbhUnavailable = error => error?.status === 404 && error.detail?.code === "tbh_request_unavailable";

function retireTbhRequest(request, error = null) {
    const index = state.tbhPendingRequests.findIndex(item => item.id === request.id);
    if (index < 0 && error) return;
    ++state.tbhGeneration;
    const removed = index < 0 ? [] : state.tbhPendingRequests.splice(index, 1);
    if (!tbhPages.removed(removed)) void loadTbhContent();
    else if (!error && state.feedType === "school") void refreshSchoolAfterTbhReply();
    if (error && state.selectedTbhRequestId === request.id && !$("#tbhComposerDialog").classList.contains("hidden")) {
        closeDetailScreen($("#tbhComposerDialog"));
        showToast(userMessage(error, "This TBH request is no longer available."));
    }
}

// Entering School already reloads its feed. A send completing after that
// switch needs only the public rows for the current viewer and sort.
async function refreshSchoolAfterTbhReply() {
    const current = accountScope(), generation = state.tbhGeneration, sort = state.schoolFeedSort;
    const result = await api.getTbhSchoolFeed(api.user.id, sort).catch(() => null);
    if (!current() || !tbhRequestsEnabled() || generation !== state.tbhGeneration
        || state.feedType !== "school" || state.schoolFeedSort !== sort || !Array.isArray(result?.items)) return;
    state.schoolTbhItems = result.items;
    renderFeed();
}

async function submitTbhResponse(event) {
    event.preventDefault();
    const request = selectedTbhRequest();
    const body = $("#tbhResponseText").value.trim();
    if (!request || body.length < 10 || body.length > 300 || body === state.selectedTbhStarter) return;
    const dialog = $("#tbhComposerDialog");
    const current = accountScope(), sending = state.tbhSending, key = state.tbhResponseIdempotencyKey;
    const sameSession = () => current() && state.tbhSending === sending && tbhRequestsEnabled();
    const sameComposer = () => sameSession() && state.tbhResponseIdempotencyKey === key;
    if (!sameComposer() || dialog.classList.contains("hidden") || sending.has(request.id)) return;
    sending.set(request.id, { key, body });
    $("#tbhComposerStatus").textContent = "";
    setTbhSending(true);
    let response;
    try {
        response = await api.respondToTbhRequest(api.user.id, request.id, body, key);
    } catch (error) {
        if (sameSession() && tbhUnavailable(error)) {
            retireTbhRequest(request, error);
            renderFeed();
        } else if (sameComposer()) $("#tbhComposerStatus").textContent = userMessage(error, "Couldn't send TBH.");
        return;
    } finally {
        sending.delete(request.id);
        if (sameComposer()) setTbhSending(false);
    }
    if (!sameSession()) return;
    retireTbhRequest(request);
    if (!state.tbhSentItems.some(item => item.id === response.id)) {
        const sent = { ...response,
            subject_user_id: request.requester_user_id,
            subject_first_name: request.requester_first_name,
            subject_last_name: request.requester_last_name,
            subject_profile_picture_url: request.requester_profile_picture_url,
        };
        state.tbhSentItems.unshift(sent);
        if (!sent.activity_id) void loadSentTbhActivity(sent);
    }
    if (sameComposer() && !dialog.classList.contains("hidden")) {
        closeDetailScreen(dialog);
        successHaptic();
        showToast("TBH sent ✓");
    }
    renderFeed();
}

// TbhRequestInboxRow's "…": the shared person sheet about who asked, with this request's own rows on top.
async function openTbhRequestMenu(id) {
    const request = state.tbhPendingRequests.find((item) => String(item.id) === String(id));
    if (!request) return;
    const current = accountScope();
    const people = await friends().catch(() => null);
    if (!current()) return;
    if (!people) return showToast(SAFETY_FLOWS_UNAVAILABLE);
    const result = await people.flows.personMenu({
        user_id: request.requester_user_id, first_name: request.requester_first_name,
        last_name: request.requester_last_name, profile_picture_url: request.requester_profile_picture_url,
    }, { extras: [
        { value: "dismiss", label: "Dismiss request", icon: "dismiss" },
        { value: "suppress", label: `Stop requests from ${request.requester_first_name}`, icon: "mute", destructive: true },
    ] });
    if (!current()) return;
    if (!result.ok) return result.message && showToast(result.message);
    if (result.choice === "suppress") return removeTbhRequests(request.requester_user_id, true);
    // A report or block leaves their request behind too.
    if (["dismiss", "report", "block"].includes(result.choice)) return removeTbhRequests(request.id);
}

async function removeTbhRequests(id, suppress = false) {
    const current = accountScope(), removing = state.tbhRemoving;
    const removed = state.tbhPendingRequests.filter(item => String(suppress ? item.requester_user_id : item.id) === String(id));
    if (!current() || !tbhRequestsEnabled() || !removed.length) return;
    if (removed.some(request => state.tbhSending.has(request.id))) return showToast("Sending…");
    for (const request of removed) removing.add(request.id);
    ++state.tbhGeneration;
    state.tbhPendingRequests = state.tbhPendingRequests.filter(item => !removing.has(item.id));
    renderFeed();
    let reconcile = false;
    try {
        if (suppress) await api.suppressTbhRequester(api.user.id, id);
        else await api.dismissTbhRequest(api.user.id, id);
    } catch (error) {
        if (!current() || removing !== state.tbhRemoving || !tbhRequestsEnabled()) return;
        if (!tbhUnavailable(error)) {
            // A lost acknowledgement is ambiguous. Reconcile with the server.
            state.tbhPendingRequests.push(...removed);
            renderFeed();
            showToast(userMessage(error, suppress ? "Couldn't update requests." : "Couldn't dismiss request."));
            reconcile = true;
        }
    } finally {
        for (const request of removed) removing.delete(request.id);
        if (current()) tbhPages.sync();
    }
    if (!current() || removing !== state.tbhRemoving || !tbhRequestsEnabled()) return;
    if (reconcile || !tbhPages.removed(removed, suppress)) void loadTbhContent();
}

// The create response predates the activity join. Read just this sender's
// row, never the anonymous School projection or another visit's copy.
async function loadSentTbhActivity(item) {
    if (!item.id || !item.request_id || !item.subject_user_id) return;
    const current = accountScope();
    const result = await api.getSharedTbhDetail(api.user.id, item.id).catch(() => null);
    const sent = result?.sent;
    if (!current() || !tbhRequestsEnabled() || !state.tbhSentItems.includes(item) || item.activity_id
        || result?.viewer_context !== "sent" || !sent?.activity_id || sent.id !== item.id
        || sent.request_id !== item.request_id || sent.subject_user_id !== item.subject_user_id) return;
    Object.assign(item, {
        activity_id: sent.activity_id, can_react: sent.can_react === true,
        reaction_count: sent.reaction_count, reaction_summary: sent.reaction_summary,
        current_user_reaction: sent.current_user_reaction, comment_count: sent.comment_count,
    });
    const selected = state.selectedTbhItem;
    if (selected?.kind === "sent" && selected.id === item.id && !$("#tbhDetailDialog").classList.contains("hidden")) {
        $("#tbhDetailBody .detail-engagement-row").innerHTML = tbhEngagementMarkup(item);
    }
    renderFeed();
}

function tbhEngagementMarkup(item) {
    return feedView.reactionControlMarkup(item, "activity", item.activity_id)
        + commentDetailButtonMarkup(item, "activity", item.activity_id, "tbh-detail-comment-button")
        + detailSendButton("activity", item.activity_id);
}

async function openTbhDetail(value) {
    const current = accountScope();
    const [kind, id] = String(value).split(":");
    let item = (kind === "received" ? state.tbhInboxItems : kind === "sent" ? state.tbhSentItems : state.schoolTbhItems).find((candidate) => String(candidate.id) === String(id));
    if (!item) return;
    await prepareFeedView();
    if (!current()) return;
    state.selectedTbhItem = { kind, id };
    const received = kind === 'received';
    const profile = { first_name: received ? item.author_first_name : item.subject_first_name, last_name: received ? item.author_last_name : item.subject_last_name, profile_picture_url: received ? item.author_profile_picture_url : item.subject_profile_picture_url };
    const name = displayName(profile);
    const title = received ? `${name} sent you a TBH` : kind === 'sent' ? `You sent ${name} a TBH` : `${name} got a TBH`;
    const footer = kind === 'school' ? tbhAuthorLine(item) : kind === 'sent' ? `${profile.first_name} sees your name. School sees your TBH without your name.` : '';
    $("#tbhDetailBody").innerHTML = `<article class="tbh-detail-card"><div class="tbh-detail-hero">${avatarMarkup(profile, "row-avatar tbh-detail-avatar")}<div><div class="tbh-detail-title-row"><h2 id="tbhDetailTitle">${escapeHTML(title)}</h2><time>${escapeHTML(shortRelativeTime(item.created_at))}</time></div><p>${escapeHTML(promptForKey(item.prompt_key).title)}</p></div></div><blockquote>${escapeHTML(item.body)}</blockquote>${footer ? `<small>${escapeHTML(footer)}</small>` : ''}</article><div class="detail-engagement-row">${tbhEngagementMarkup(item)}</div><div class="share-platform-row detail-share-row tbh-share-row">${['snapchat','instagram','tiktok'].map(platform => `<button class="share-platform-button ${platform} ${platform === 'snapchat' ? 'expanded' : ''}" type="button" data-share-tbh="${platform}" aria-label="Share TBH to ${platform === 'tiktok' ? 'TikTok' : platform[0].toUpperCase()+platform.slice(1)}">${shareIconMarkup(platform)}${platform === 'snapchat' ? '<span>Share on Snapchat</span>' : ''}</button>`).join('')}</div><p id="tbhShareStatus" class="status-message" role="status"></p>`;
    openDetailScreen($("#tbhDetailDialog"));
    if (kind === "received" && !item.opened_at) {
        try {
            const opened = await api.getTbhResponse(api.user.id, item.id);
            if (!current()) return;
            const index = state.tbhInboxItems.findIndex((candidate) => String(candidate.id) === String(item.id));
            if (index >= 0) state.tbhInboxItems[index] = { ...state.tbhInboxItems[index], ...opened };
            renderFeed();
        } catch (_) { /* Detail remains readable from the inbox payload. */ }
    }
}

let tbhShareBusy = false;
async function shareTbhDetail(platform) {
    if (tbhShareBusy) return;
    const selected = state.selectedTbhItem;
    if (!selected) return;
    const { kind, id } = selected;
    const item = (kind === 'received' ? state.tbhInboxItems : kind === 'sent' ? state.tbhSentItems : state.schoolTbhItems).find(item => String(item.id) === String(id));
    if (!item) return;
    tbhShareBusy = true;
    const status = $('#tbhShareStatus');
    const buttons = $$('[data-share-tbh]');
    buttons.forEach(button => { button.disabled = true; });
    status.textContent = 'Preparing TBH image…';
    try {
        const { tbhShareContent, createTbhShareFile } = await import('./tbh-share.js');
        const content = tbhShareContent(kind, item, promptForKey(item.prompt_key).title, tbhAuthorLine(item));
        const { loadShareArtwork } = await shareCards();
        const file = await createTbhShareFile(content, { loadArtwork: loadShareArtwork, assetURL: url => api.assetURL(url) });
        if (navigator.share && navigator.canShare?.({ files: [file] })) {
            await navigator.share({ files: [file], title: 'A TBH on Valid' });
            status.textContent = '';
        } else {
            downloadShareFile(file);
            status.textContent = `TBH image saved. Add it to your ${platform === 'tiktok' ? 'TikTok' : platform[0].toUpperCase()+platform.slice(1)} story.`;
        }
    } catch (error) {
        status.textContent = error.name === 'AbortError' ? '' : 'Couldn’t share this TBH. Please try again.';
    } finally { tbhShareBusy = false; buttons.forEach(button => { button.disabled = false; }); }
}

function openTopPoll(pollKey, polls) {
    if (!polls) return;
    const question = polls.find((item) => String(item.question_id || item.id) === String(pollKey));
    if (!question) return;
    state.selectedTopPoll = question;
    const artwork = publicImageMarkup(question.image_url);
    $("#pollSummaryBody").innerHTML = `<article class="poll-summary-card">
        ${artwork ? `<div class="profile-poll-art">${artwork}</div>` : ""}
        <h3>${escapeHTML(question.question_text)}</h3>
        <span class="poll-summary-votes"><span aria-hidden="true">${uiIcon("heart")}</span><strong>${Number(question.vote_count || 0).toLocaleString()} votes</strong></span>
        <button class="primary-button" type="button" data-share-top-poll>Share poll</button>
    </article>`;
    $("#pollSummaryDialog").showModal();
}

function closeTopPoll() {
    state.selectedTopPoll = null;
    const dialog = $("#pollSummaryDialog");
    if (dialog.open) dialog.close();
}

async function shareTopPoll() {
    const question = state.selectedTopPoll;
    if (!question) return;
    const text = `${question.question_text}\n${Number(question.vote_count || 0).toLocaleString()} votes on Valid`;
    try {
        if (navigator.share) await navigator.share({ title: "A poll on Valid", text, url: "https://validapp.lol/app/" });
        else {
            await navigator.clipboard.writeText(`${text}\nhttps://validapp.lol/app/`);
            showToast("Poll copied to share");
        }
    } catch (error) {
        if (error.name !== "AbortError") showToast("Could not share this poll.");
    }
}

function openAuraSpend(kind, target = null) {
    const cost = kind === "tbh"
        ? tbhAuraCost()
        : kind === "reveal"
        ? Math.max(0, Number(state.config?.full_reveal_aura_cost ?? DEFAULT_FULL_REVEAL_AURA_COST))
        : auraCost(kind);
    const aura = Math.max(0, Number(state.profile?.aura_points || 0));
    if (aura < cost) return showToast(`You need ${cost.toLocaleString()} aura.`);
    const details = kind === "tbh"
        ? [`Request a TBH from ${target.first_name}?`, "They'll see that you requested it. If they answer, your name and their TBH will be public in School for classmates to see and react to. Their name stays private."]
        : kind === "global"
        ? ["Get Boosted", "Jump to the top of your classmates' polls for 5 days or until you get voted 10 times."]
        : kind === "reveal"
            ? ["Reveal who sent this?", `Spend ${cost.toLocaleString()} aura to see who voted for you.`]
            : kind === "nominate"
            ? [`Nominate ${displayName(target.candidate)}?`, "They'll see they got nominated for this poll. Your name stays private."]
            : [`Target ${target.first_name}`, `Jump to the top of ${target.first_name}'s polls ${targetedBoostDuration()}.`];
    state.pendingAuraPurchase = { kind, target };
    const spendIcon = $("#auraSpendIcon");
    const person = kind === "nominate" ? target.candidate : target;
    const targetImage = ["targeted", "tbh", "nominate"].includes(kind) ? api.assetURL(person?.profile_picture_url_medium || person?.profile_picture_url) : null;
    setMediaImageSource(spendIcon, targetImage || (kind === "reveal" ? "../assets/app/magnifying_glass.webp" : kind === "nominate" ? "../assets/app/crown.webp" : "../assets/app/rocket.webp"));
    spendIcon.alt = kind === "global" ? "Get Boosted" : kind === "reveal" ? "Reveal sender" : displayName(person);
    spendIcon.closest(".aura-spend-icon").classList.toggle("profile", Boolean(targetImage));
    $("#auraSpendTitle").textContent = details[0];
    $("#auraSpendMessage").textContent = details[1];
    $("#auraSpendCost").textContent = `${cost.toLocaleString()} aura`;
    $("#auraSpendRemaining").textContent = `${Math.max(0, aura - cost).toLocaleString()} aura`;
    const confirmButton = $("#confirmAuraSpend");
    confirmButton.dataset.label = `Spend ${cost.toLocaleString()} aura`;
    confirmButton.innerHTML = `<span>Spend ${cost.toLocaleString()} aura</span><img loading="lazy" decoding="async" src="../assets/app/aura.webp" alt="">`;
    $("#auraSpendStatus").textContent = "";
    $("#auraSpendDialog").showModal();
}

async function confirmAuraSpend() {
    const purchase = state.pendingAuraPurchase;
    if (!purchase) return;
    const button = $("#confirmAuraSpend");
    setButtonLoading(button, true, purchase.kind === "reveal" ? "Revealing..." : purchase.kind === "tbh" ? "Sending…" : purchase.kind === "nominate" ? "Nominating..." : "Purchasing...");
    $("#auraSpendStatus").textContent = "";
    try {
        let tbhResponse = null;
        if (purchase.kind === "tbh") {
            tbhResponse = await api.createTbhRequest(api.user.id, purchase.target.user_id, state.selectedTbhPrompt, state.tbhRequestIdempotencyKey);
            if (state.profile) state.profile.aura_points = tbhResponse.total_aura_points;
            renderProfileHeader();
            renderProfilePanel();
        } else if (purchase.kind === "reveal") {
            const result = await api.revealSender(api.user.id, purchase.target.question_answer_id);
            applyFeedSenderReveal(purchase.target, result);
        } else if (purchase.kind === "nominate") await submitNomination(purchase.target);
        else if (purchase.kind === "global") await api.purchaseGlobalBoost(api.user.id);
        else await api.purchaseTargetedBoost(api.user.id, purchase.target.user_id);
        if (purchase.kind !== "nominate") clearOptimisticEarnedProfile();
        $("#auraSpendDialog").close();
        successHaptic();
        state.pendingAuraPurchase = null;
        if (!["reveal", "tbh", "nominate"].includes(purchase.kind)) await refreshProfile();
        if (purchase.kind === "tbh") {
            $("#tbhRequestTitle").textContent = "Request sent";
            $("#tbhRequestBody").innerHTML = `<div class="tbh-success"><span class="tbh-detail-quote" aria-hidden="true">❞</span><h2>Request sent to ${escapeHTML(purchase.target.first_name)}</h2><p>If they answer, your name and their TBH will be posted in School for classmates to see and react to. Their name stays private.</p><button class="primary-button" type="button" data-close-tbh-request>Done</button></div>`;
        } else if (purchase.kind !== "nominate") showToast(purchase.kind === "reveal"
            ? `Revealed: ${purchase.target.voter_name}`
            : purchase.kind === "global"
                ? "You're boosted"
                : `Boosted toward ${displayName(purchase.target)}`);
        if (["global", "targeted"].includes(purchase.kind)) feedbackCheckIn();
    } catch (error) {
        if (purchase.kind === "reveal" || (purchase.kind === "targeted" && purchase.targetBack)) {
            // QuestionDetailPresentations' reveal alert; TargetBackSheet's "Couldn't send it".
            $("#auraSpendDialog").close();
            void alertSheet({ title: purchase.kind === "reveal" ? "Couldn't reveal who sent this" : "Couldn't send it", message: userMessage(error, "Please try again.") });
        } else $("#auraSpendStatus").textContent = userMessage(error, purchase.kind === "nominate" ? "Could not save your nomination." : "Could not purchase this boost.");
    } finally {
        setButtonLoading(button, false);
        if (state.pendingAuraPurchase) {
            const cost = state.pendingAuraPurchase.kind === "tbh"
                ? tbhAuraCost()
                : state.pendingAuraPurchase.kind === "reveal"
                ? Math.max(0, Number(state.config?.full_reveal_aura_cost ?? DEFAULT_FULL_REVEAL_AURA_COST))
                : auraCost(state.pendingAuraPurchase.kind);
            button.innerHTML = `<span>Spend ${cost.toLocaleString()} aura</span><img loading="lazy" decoding="async" src="../assets/app/aura.webp" alt="">`;
        }
    }
}

// TargetBackSheet (ActivityHost .targetBack): enough aura opens the targeted
// boost picker as "Target someone back 💘"; short of it, NeedsMoreAuraCard.
async function openTargetBack() {
    if (!state.profile) await refreshProfile();
    const { needsMoreAuraSheet, targetBackOffer } = await import("./target-back/index.js");
    const offer = targetBackOffer(state.profile?.aura_points, auraCost("targeted"));
    if (offer.kind === "canSend") return openTargetedBoostPicker({ targetBack: true });
    if (await needsMoreAuraSheet(offer) === "play") switchPanel("play");
}

let rosterVisit;
function openTargetedBoostPicker({ targetBack = false } = {}) {
    openSchoolRoster({ targeted: true, targetBack });
}

function openClassmateDirectory() {
    openSchoolRoster({});
}

async function openSchoolRoster({ targeted = false, targetBack = false, restore = false }) {
    rosterVisit?.abort();
    rosterVisit = new AbortController();
    const { signal } = rosterVisit;
    const account = accountScope();
    const school = state.profile?.school_id;
    const base = targeted ? "#targetedBoost" : "#classmateDirectory";
    const dialog = $(base + "Dialog"), list = $(base + "List"), search = $(base + "Search"), status = $(base + "Status");
    const current = () => !signal.aborted && dialog.open && account() && school === state.profile?.school_id;
    // The sheet contents are parked outside the dialog until it opens.
    dialog.showModal();
    const title = dialog.querySelector("h2");
    title.textContent = targeted ? (targetBack ? "Target someone back 💘" : "Target Classmates") : "Classmates";
    if (targeted) $("#targetedBoostNote").textContent = `Jump to the top of your classmate's polls ${targetedBoostDuration()}.`;
    if (!restore) search.value = "";
    search.parentElement.classList.remove("hidden");
    signal.addEventListener("abort", () => list.replaceChildren(), { once: true });
    dialog.addEventListener("close", () => { if (!dialog.open) rosterVisit.abort(); }, { signal });
    status.textContent = "Loading classmates…";
    requestAnimationFrame(() => {
        if (current() && dialog.contains(document.activeElement)) document.activeElement.blur();
    });
    try {
        const { mountRoster } = await import("./classmate-roster.js");
        if (!current()) return;
        await mountRoster({
            api, current, signal, list, title, search, status, targeted, loadBlockedPeople,
            blocked: () => state.blockedPeopleRead?.ready ? state.playBlockedUserIds : null,
            sortClassmatesLikeIOS, classmatePickerRowMarkup, displayName, escapeHTML, appSymbolMarkup, uiIcon,
            avatarMarkup, formatGrade, offerAdds, isContact: id => state.contactClassmateIds?.has(id) === true, activeBoost, cost: () => auraCost("targeted"), normalizedProfileGender, gender: state.profile?.gender,
            onAccess(access) {
                state.classmatesStatus = access;
                renderSchoolCard();
                renderFeedGate();
            },
            vote: () => { dialog.close(); switchPanel("play"); },
            invite: button => shareProfileInvite(button, "imessage"),
            select(person) {
                if (!targeted) return openClassmateProfile(person.user_id, person, { fromDirectory: true });
                dialog.close();
                openAuraSpend("targeted", person);
                if (targetBack && state.pendingAuraPurchase?.kind === "targeted") state.pendingAuraPurchase.targetBack = true;
            },
        });
    } catch {
        if (!current()) return;
        status.textContent = "Could not load classmates.";
        list.innerHTML = '<button type="button" class="secondary-button">Try again</button>';
        list.firstElementChild.addEventListener("click", () => openSchoolRoster({ targeted, targetBack, restore: true }), { signal });
    }
}

// Friends and Add (friends/): the Chats header's Add friends button and count,
// the Friends page and list, Quick Add and the profile's friend button. Loaded
// after sign-in with /config friends_enabled (the demo's /config has no flag).
let friendsPromise = null;
// Find your friends, in the Friends page's place for it: loaded with the page,
// so it is there before the page shows (contacts/row.js).
let contactsRow = null;
async function fillContactsRow(screen) {
    contactsRow ||= await import("./contacts/row.js").then(async (row) => { await row.ready(); return row; });
    contactsRow.fill(screen);
}
const friendsMayShow = () => Boolean(api?.user?.id) && (state.config?.friends_enabled === true || (demoMode && state.config?.friends_enabled !== false));
function friends() {
    if (!contactsRow && document.documentElement.hasAttribute("data-contacts-offered")) void fillContactsRow(null).catch(() => null);
    friendsPromise ||= import("./friends/index.js").then(({ createFriends }) => createFriends({
        getAPI: () => api, demoMode, getUserId: () => api?.user?.id || null, getConfig: () => state.config,
        openScreen: (screen) => { void fillContactsRow(screen).catch(() => null); openDetailScreen(screen); },
        closeScreen: (screen, { leaving = false } = {}) => closeDetailScreen(screen, { fromHistory: leaving }),
        openChat: openChatFromElsewhere, openProfile: (person) => openClassmateProfile(person.user_id, person), safety: safetyFlows,
        async reviewOutsideChats(card, current) {
            if (state.activePanel === "chats" || !chatsOn()) return false;
            const account = accountScope();
            try {
                const route = await preloadCameraRoute();
                if (!current() || !account() || !chatsOn()) return false;
                const review = await route.ensureView(chatsRouteContext()).prepareFriendReview(card);
                if (!review || !current() || !account() || !chatsOn() || state.activePanel === "chats") return false;
                // Keep the Friends entry underneath. Never deep-link to a room
                // that may already have become an accepted conversation.
                switchPanel("chats", { historyMode: "none", restoreScroll: false, requestReview: { ...review, account } });
                return true;
            } catch { return false; }
        },
        // A block or report from a Friends row's "…": off the lists a profile block clears, and out of Play.
        onBlocked: (personId) => {
            state.classmateDirectory = (state.classmateDirectory || []).filter((item) => String(item.user_id) !== String(personId));
            setPersonBlocked(personId, true);
            // Out of Play now, not at the next roster read: off the pool, and a card already dealt with them is dealt afresh.
            state.playPool = (state.playPool || []).filter((choice) => String(choice.user_id) !== String(personId));
            for (const [questionId, choices] of state.choicesByQuestion) if (choices.some((choice) => String(choice.user_id) === String(personId))) state.choicesByQuestion.delete(questionId);
        },
    })).catch((error) => {
        friendsPromise = null;
        throw error;
    });
    return friendsPromise;
}

// Add beside the people a list shows (friends/rows.js), once it is open. Null with Friends off.
async function offerAdds(options) {
    if (!friendsMayShow()) return null;
    const account = accountScope();
    const [rows, ready] = await Promise.all([import("./friends/rows.js"), friends()]);
    if (!account() || !options.current()) return null;
    return rows.offerAdds({ ...options, friends: ready, api, loadBlocks: loadBlockedPeople, blocked: (id) => repeatPartnerBlocked(api.user?.id, id) });
}

// Add me links (add-link/): ?add=<username> kept for a day and opened after sign-in; the profile's Share.
let addLinksPromise = null;
function addLinks() {
    addLinksPromise ||= import("./add-link/index.js").then(({ createAddLinks }) => createAddLinks({
        getFriends: friends, getUserId: () => api?.user?.id || null, getConfig: () => state.config, demoMode,
    })).catch((error) => {
        addLinksPromise = null;
        throw error;
    });
    return addLinksPromise;
}
if (new URLSearchParams(location.search).has("add")) void addLinks().catch(() => null);

// Shared links (routes/deep-links.js): ?poll= ?tbh= ?profile= ?post=[&s=] ?filter= are taken
// out of the URL at once, kept for a day, and opened for the account signed in now or next.
const SHARED_LINK_PARAMS = ["poll", "tbh", "profile", "post", "filter"];
let sharedLinksPromise = null;
const sharedLinks = () => (sharedLinksPromise ||= import("./routes/deep-links.js").catch((error) => {
    sharedLinksPromise = null;
    throw error;
}));
const arrivingSharedLink = (() => {
    const params = new URLSearchParams(location.search);
    if (!SHARED_LINK_PARAMS.some((name) => params.has(name))) return null;
    const search = location.search;
    for (const name of SHARED_LINK_PARAMS) params.delete(name);
    if (new URLSearchParams(search).has("post")) params.delete("s");
    history.replaceState(history.state, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
    return sharedLinks().then((links) => {
        const link = links.linkFromSearch(search);
        if (link) links.savePending(localStorage, link);
        return link;
    }).catch(() => null);
})();
function sharedLinkWaiting() {
    try { return Boolean(localStorage.getItem("valid:sharedLink.pending.v1")); } catch (_) { return false; }
}
function forgetSharedLink() {
    pendingPlanInvite = null;
    try { localStorage.removeItem("valid:sharedLink.pending.v1"); } catch (_) { /* Nothing kept. */ }
}
// RootModel.openPendingSharedContent, once the tabs are up.
async function openPendingSharedLink() {
    await arrivingSharedLink;
    if (!sharedLinkWaiting() || !api?.user?.id) return;
    const links = await sharedLinks().catch(() => null);
    const link = links?.readPending(localStorage);
    if (!link || !api?.user?.id) return;
    const userId = api.user.id;
    // RootModel keeps a shared link until it resolves: one try per sign-in (or start), kept
    // through a failed read (no connection, the server busy), dropped once it opened or is gone.
    const outcome = await links.openLink(link, {
        api,
        userId: () => api?.user?.id || null,
        storage: localStorage,
        route: routeToAppURL,
        openForYouPost: (postId) => openForYouFromLink("for_you_post", { post_id: postId }, userId),
        openForYouProfile: (identityId) => openForYouFromLink("for_you_profile", { identity_id: identityId }, userId),
    });
    if (outcome !== "retry" && api?.user?.id === userId) forgetSharedLink();
}
// For You's own opener (for-you/index.js openFromLink); nothing when For You is off for this account.
async function openForYouFromLink(open, values, userId) {
    if (api?.user?.id !== userId || !forYouMayShow()) return false;
    syncForYou();
    const forYou = await forYouPromise?.catch(() => null);
    if (api?.user?.id !== userId || !forYou) return false;
    await forYou.openFromLink(open, new URLSearchParams(values)).catch(() => null);
    return true;
}
/** A link waits (add-link/model.js PENDING_KEY), read without loading the module. */
function addLinkWaiting() {
    try { return Boolean(localStorage.getItem("valid:addLink.pending.v1")); } catch (_) { return false; }
}

function renderClassmateProfile() {
    const profile = state.selectedClassmateProfile;
    if (!profile) return;
    const redesigned = profileRedesign();
    if (redesigned) ensureProfileStyles();
    $("#classmateProfileDialog").classList.toggle("visitor-v4", redesigned);
    $("#classmateProfileDialog .classmate-profile-header > strong").textContent = "Profile";
    $("#classmateAllTimePollsHeading").textContent = redesigned ? "Known for" : "Top Polls All Time";
    const allTime = state.selectedClassmateTopQuestionsAllTime;
    // Their all-time top three, or this week's while they have none.
    const known = redesigned ? (allTime?.length ? allTime : allTime && state.selectedClassmateTopQuestionsWeekly)?.slice(0, 3) : allTime;
    $("#classmateAllTimePolls").classList.toggle("known-tiles", redesigned && !!known?.length);
    // VisitorProfileLines.offersTbhRequest: the server's own rule, the same school.
    const offerTbh = redesigned && tbhRequestsEnabled() && !profile.rowPreview && profile.user_id && profile.user_id !== api.user.id
        && state.profile?.school_id != null && String(profile.school_id) === String(state.profile.school_id);
    // Only the school the server sent, as on the iPhone: one withheld (School and grade set to No one) shows none.
    const schoolLine = profile.school_name || null;
    // A feed row's name and photo until the profile answers: no stand-in handle or counts.
    const loading = profile.rowPreview === true;
    const stat = (value) => redesigned ? (!loading && Number.isFinite(value) ? value.toLocaleString() : "–") : loading ? "" : Number(value || 0).toLocaleString();
    const streak = redesigned && Math.max(0, Number(profile.current_streak || 0));
    const token = state.selectedClassmateAskTarget?.public_token;
    const askURL = token && "../a/" + encodeURIComponent(token);
    const firstName = escapeHTML(profile.first_name || displayName(profile));
    const avatar = profileImageMarkup(profile, [profile.profile_picture_url_medium, profile.profile_picture_url]);
    $("#classmateProfileCard").innerHTML = `<article class="full-profile-card classmate-profile-card">
        ${redesigned ? `<span class="visitor-tag">Main profile</span><button type="button" class="full-profile-avatar" data-enlarge-photo aria-label="${escapeHTML(`${displayName(profile)}'s profile photo`)}">${avatar}</button>`
        : `<span class="full-profile-avatar">${avatar}</span>`}
        <h3>${escapeHTML(displayName(profile))}</h3>
        <div class="profile-handle">${profile.username ? `@${escapeHTML(profile.username)}` : loading ? "" : "Valid classmate"}${streak ? `<span class="profile-streak" aria-label="${streak} day streak">${uiIcon("fire")} ${streak}</span>` : ""}</div>
        ${redesigned ? `<div class="visitor-relation" data-friend-relation hidden></div>
        ${schoolLinesMarkup(schoolLine, profile.grade && (schoolLine ? academicLine({ ...profile, past_school_name: null }) : formatGrade(profile.grade)))}
        ${profile.past_school_name && schoolLine ? `<div class="visitor-alum">${escapeHTML(profile.past_school_name)} alum</div>` : ""}
        <div class="school-email-slot" data-school-email-badge hidden></div>` : ""}
        ${profile.bio ? `<p class="profile-bio">${escapeHTML(profile.bio)}</p>` : ""}
        ${!redesigned && (schoolLine || profile.grade) ? `<div class="profile-school-meta">${schoolLine ? `<span class="profile-school-meta-item"><img loading="lazy" decoding="async" src="../assets/app/profile-school.svg" alt=""><span>${escapeHTML(schoolLine)}</span></span>` : ""}${profile.grade ? `<span class="profile-school-meta-item"><img loading="lazy" decoding="async" src="../assets/app/profile-graduation-cap.svg" alt=""><span>${escapeHTML(schoolLine ? academicLine(profile) : formatGrade(profile.grade))}</span></span>` : ""}</div>` : ""}
        ${redesigned ? "" : `<div class="friend-profile-slot" data-friend-profile-slot hidden></div>
            ${token ? `<a class="primary-button classmate-ask-button" href="${askURL}">${appSymbolMarkup("ask", "ask-me-symbol")}<span>Ask anonymously</span></a>` : ""}
            <div class="poke-profile-slot" data-poke-profile-slot hidden></div>`}
        <div class="profile-stats-grid ${tbhRequestsEnabled() ? "" : "single"}">
            <div class="profile-stat-card"><strong><span class="heart">${uiIcon("heart")}</span>${stat(profile.vote_count)}</strong><span>${redesigned ? "Picks" : "Votes Received"}</span></div>
            ${redesigned ? `<div class="profile-stat-card"><strong><img decoding="async" class="profile-aura-icon" src="../assets/app/aura.webp" alt="">${stat(profile.aura_points)}</strong><span>Aura</span></div>` : tbhRequestsEnabled() ? `<div class="profile-stat-card"><strong>${appSymbolMarkup("tbh", "profile-stat-symbol tbh-stat-symbol")}${stat(profile.tbh_unique_requester_count)}</strong><span>TBH Requests</span></div>` : ""}
        </div>
        </article>${redesigned ? `<div class="visitor-actions">
            <div class="friend-profile-slot" data-friend-profile-slot hidden></div>
            <div class="poke-profile-slot" data-poke-profile-slot hidden></div>
            <div class="visitor-cards">
                ${token ? `<a class="classmate-ask-button" href="${askURL}"><span class="ask-question" aria-hidden="true">?</span>
                    <strong>Ask anonymously</strong><small>A question for ${firstName}</small><span>0 aura</span><small>${firstName} won’t see your name.</small></a>` : ""}
                ${offerTbh ? `<button type="button" data-classmate-tbh><img alt="" decoding="async" src="../assets/app/aura.webp">
                    <strong>Request a TBH</strong><small>An honest note about you</small><span>${tbhAuraCost().toLocaleString()} aura</span><small>${firstName} sees your name</small></button>` : ""}
            </div>
        </div>` : ""}`;
    if (state.selectedClassmateTopQuestionsWeekly === null) {
        $("#classmateWeeklyPolls").innerHTML = '<div class="profile-poll-empty">Loading...</div>';
    } else {
        renderProfilePolls($("#classmateWeeklyPolls"), state.selectedClassmateTopQuestionsWeekly, "No polls this week yet");
    }
    if (allTime === null) {
        $("#classmateAllTimePolls").innerHTML = '<div class="profile-poll-empty">Loading...</div>';
    } else {
        renderProfilePolls($("#classmateAllTimePolls"), known, "No polls yet");
    }
    $("#classmateKnownAll").hidden = !redesigned || allTime === null;
    if (redesigned && profile.school_email_verified === true && state.config?.school_email_badge_enabled === true) {
        const slot = $("#classmateProfileCard [data-school-email-badge]");
        void import("./settings/school-email-badge.js").then((badge) => badge.mountBadge(slot)).catch(() => null);
    }
    if (friendsMayShow()) void friends().then((people) => people.renderProfileAction($("#classmateProfileDialog"), profile)).catch(() => null);
    if (pokesMayShow()) void pokes().then((module) => module.renderProfile($("#classmateProfileDialog"), profile)).catch(() => null);
}

// UserProfileModel.loadBudgetSeconds: another person's profile answers a
// retryable 503 (Retry-After) while their vote counts can't be read in time.
// Read it again quietly inside the same 8 s budget before saying it failed.
const PROFILE_BUSY_RETRY_DELAYS_MS = [1000, 2000, 4000];
// app/api/errors.py: the profile-statistics 503 (Retry-After: 1). Any other
// 503 (load shedding) is not retried here.
const PROFILE_BUSY_DETAIL = "Profile statistics are temporarily unavailable";

async function getProfileRetryingBusy(userId, isCurrent) {
    for (let attempt = 0; ; attempt++) {
        try {
            return await api.getProfile(userId);
        } catch (error) {
            const delay = PROFILE_BUSY_RETRY_DELAYS_MS[attempt];
            if (error?.status !== 503 || error.detail !== PROFILE_BUSY_DETAIL || delay === undefined || !isCurrent()) throw error;
            await new Promise((resolve) => setTimeout(resolve, delay));
            if (!isCurrent()) throw error;
        }
    }
}

// Pokes and For You lists are appended after the profile. Draw it last
// while open and release the underlying screen on dismissal, not data load.
function classmateOnTop(open) {
    const dialog = $("#classmateProfileDialog");
    const [parent, next] = [dialog.parentNode, dialog.nextSibling];
    document.body.append(dialog);
    return new Promise(resolve => {
        const back = new MutationObserver(() => {
            if (!dialog.classList.contains("hidden")) return;
            back.disconnect();
            parent.insertBefore(dialog, next?.parentNode === parent ? next : null);
            resolve();
        });
        back.observe(dialog, { attributes: true, attributeFilter: ["class"] });
        void open();
    });
}

async function openClassmateProfile(userId, fallbackPreview = null, { fromDirectory = false } = {}) {
    const preview = fromDirectory ? fallbackPreview : [...(state.classmateDirectory || []), ...(state.classmates || [])]
        .find((classmate) => String(classmate.user_id) === String(userId)) || fallbackPreview;
    if (!preview) return;
    const generation = ++state.classmateProfileGeneration;
    state.directorySelection = fromDirectory ? userId : null;
    if ($("#classmateDirectoryDialog").open) $("#classmateDirectoryDialog").close();
    state.selectedClassmateProfile = preview;
    state.selectedClassmateAskTarget = null;
    state.selectedClassmateTopQuestionsWeekly = null;
    state.selectedClassmateTopQuestionsAllTime = null;
    $("#classmateProfileDialog").classList.remove("is-unavailable");
    renderClassmateProfile();
    $("#classmateProfileStatus").textContent = "Loading profile...";
    openDetailScreen($("#classmateProfileDialog"));
    const requests = await Promise.allSettled([
        getProfileRetryingBusy(userId, () => generation === state.classmateProfileGeneration
            && !$("#classmateProfileDialog").classList.contains("hidden")),
        api.getTopQuestions(userId, "weekly", 10),
        api.getTopQuestions(userId, "all_time", profileRedesign() ? 10 : 3),
        api.getProfileAskTarget(userId),
    ]);
    if (generation !== state.classmateProfileGeneration) return;
    if (requests[0].status === "rejected" && requests[0].reason?.status === 404) return renderUnavailableProfile();
    if (requests[0].status === "fulfilled") state.selectedClassmateProfile = requests[0].value;
    if (requests[1].status === "fulfilled") state.selectedClassmateTopQuestionsWeekly = requests[1].value;
    else state.selectedClassmateTopQuestionsWeekly = [];
    if (requests[2].status === "fulfilled") state.selectedClassmateTopQuestionsAllTime = requests[2].value;
    else state.selectedClassmateTopQuestionsAllTime = [];
    if (requests[3].status === "fulfilled") {
        const askTargetResponse = requests[3].value;
        const askTarget = askTargetResponse?.target || askTargetResponse;
        state.selectedClassmateAskTarget = typeof askTarget?.public_token === "string" && askTarget.public_token.trim()
            ? askTarget
            : null;
    }
    $("#classmateProfileStatus").textContent = requests[0].status === "rejected"
        ? readFailureMessage(requests[0].reason, "Could not load this profile.")
        : "";
    renderClassmateProfile();
}

// PersonProfileLayout.unavailable: the server has no profile for this account
// (gone, hidden, or they blocked it). It never says which, and nothing of
// theirs stays: no name, photo, polls, Add or menu.
function renderUnavailableProfile() {
    ensureProfileStyles();
    closeDetailActionMenus();
    state.selectedClassmateProfile = null;
    $("#classmateProfileDialog").classList.add("is-unavailable");
    $("#classmateProfileStatus").textContent = "";
    $("#classmateProfileCard").innerHTML = `<div class="profile-unavailable" role="status">${uiIcon("person-circle-x")}<h2>This account isn't available</h2><p>You can't see this profile right now.</p></div>`;
    $("#classmateWeeklyPolls").replaceChildren();
    $("#classmateAllTimePolls").replaceChildren();
}

function backToClassmates() {
    closeDetailScreen($("#classmateProfileDialog"));
    if (state.directorySelection) {
        openSchoolRoster({ restore: true });
    }
    state.directorySelection = null;
}

async function moderateSelectedClassmate(action) {
    const profile = state.selectedClassmateProfile;
    if (!profile?.user_id) return;
    if (action === "report") {
        // Report {first}: categories first; the server blocks them too, so the profile closes (iOS UserProfileView).
        const flows = await safetyFlows();
        if (!flows) return;
        const { reportPerson } = flows;
        const sent = await reportPerson({
            api, viewerId: api.user.id, reportedUserId: profile.user_id,
            firstName: profile.first_name || displayName(profile),
            photosEnabled: state.config?.enable_report_photos === true, userMessage,
        });
        if (!sent) return;
        void friendsPromise?.then((people) => people.forget(profile.user_id)).catch(() => null);
        state.classmateDirectory = (state.classmateDirectory || []).filter((item) => String(item.user_id) !== String(profile.user_id));
        // Back where the profile was opened from, as iOS (ClassmatesListView stays under the profile):
        // a profile opened from Classmates puts the sheet back, so its history entry is real again.
        backToClassmates();
        // The web's own line from before the categories: a visible sign it went (iOS gives a haptic).
        showToast("Report sent. Thank you for helping keep Valid safe.");
        return;
    }
    // Block {first}? (PersonSafetyCopy); the profile closes, as iOS.
    if (!await confirmBlock(profile.first_name || displayName(profile))) return;
    $("#classmateProfileStatus").textContent = "Blocking profile…";
    try {
        await api.blockUser(api.user.id, profile.user_id);
        void friendsPromise?.then((people) => people.forget(profile.user_id)).catch(() => null);
        state.classmateDirectory = (state.classmateDirectory || []).filter((item) => String(item.user_id) !== String(profile.user_id));
        backToClassmates();
        showToast("Profile blocked");
    } catch (error) {
        $("#classmateProfileStatus").textContent = friendlyErrorMessage(error, "Could not block this profile.");
    }
}

async function loadProfilePanel({ force = false } = {}) {
    renderProfilePanel();
    if (profileRedesign()) profilePage((page) => void page.visit({ force }));
    // Read on every visit, never waited on (the server caches the answer).
    if (state.config?.votes_are_in_enabled !== false) void votesAreIn().then((recap) => recap.refreshEntry($("#votesAreInEntry"))).catch(() => null);
    if (!force && Date.now() - state.profilePanelLoadedAt < 60_000) return;
    if (state.profilePanelLoading) return state.profilePanelLoading;
    const loading = refreshProfilePanelData();
    state.profilePanelLoading = loading;
    try {
        // A read dropped for an account that left (false) marks nothing loaded,
        // and only this load may mark its own result or clear its own marker.
        const kept = await loading;
        if (kept !== false && state.profilePanelLoading === loading) state.profilePanelLoadedAt = Date.now();
    } finally {
        if (state.profilePanelLoading === loading) state.profilePanelLoading = null;
    }
}

async function refreshProfilePanelData() {
    const previous = graduation?.revision;
    const current = accountScope();
    $("#profileStatus").textContent = "Loading your profile...";
    if (!hasActiveGodMode()) void refreshGodModeBilling();
    const requests = [
        { key: "profile", promise: api.getProfile(api.user.id) },
        { key: "currentUser", promise: api.getUser(api.user.id) },
    ];
    if (profileRedesign()) profilePage((page) => void page.refresh());
    if (!state.askLink) requests.push({ key: "askLink", promise: api.getAskLink(api.user.id) });
    if (!state.askAccess) requests.push({ key: "askAccess", promise: api.getAnonymousAskAccess(api.user.id) });
    if (!state.passkeyStatus) requests.push({ key: "passkeyStatus", promise: api.getPasskeyStatus() });
    // Share needs this result without waiting for unrelated Profile requests.
    void refreshProfileInvites();
    if (!state.classmateDirectory || state.activeClassmatesThisWeek === null) requests.push({ key: "classmates", promise: api.getClassmatesWithMetadata(api.user.id, "", 500) });
    const results = await Promise.allSettled(requests.map((request) => request.promise));
    // Another account (or none) since: nothing of these answers is kept or drawn.
    if (!current() || (previous || 0) !== (graduation?.revision || 0)) return false;
    let profileError = "";
    requests.forEach((request, index) => {
        const result = results[index];
        if (result.status === "fulfilled") {
            if (request.key === "profile") {
                state.profile = mergeOptimisticEarnedProfile({ ...result.value });
                writeAppCache("profile", result.value);
            }
            if (request.key === "currentUser") api.user = { ...api.user, ...result.value };
            if (request.key === "askLink") state.askLink = result.value;
            if (request.key === "askAccess") state.askAccess = result.value;
            if (request.key === "passkeyStatus") state.passkeyStatus = result.value;
            if (request.key === "classmates") {
                state.classmateDirectory = result.value.classmates;
                state.classmates = result.value.classmates;
                state.activeClassmatesThisWeek = result.value.activeThisWeekCount;
                writeAppCache("classmates", result.value.classmates);
            }
        } else if (request.key === "askLink" && result.reason?.status === 404) {
            $("#askLinkSection").classList.add("hidden");
        } else {
            profileError ||= userMessage(result.reason, "Could not load all profile details.");
        }
    });
    $("#profileStatus").textContent = profileError;
    $("#askStatus").textContent = "";
    renderProfilePanel();
    if (state.askLink) {
        $("#askLinkSection").classList.remove("hidden");
        renderAskLink();
    }
}

function maybePromptForPasskeyEnrollment() {
    const count = Math.max(0, Number(state.passkeyStatus?.credentialCount || 0));
    if (!state.passkeyStatus || state.passkeyStatus.registered === true || count > 0) return;
    const key = `valid:passkey-prompted:${api.user?.id || "user"}`;
    try {
        if (sessionStorage.getItem(key) === "1") return;
        sessionStorage.setItem(key, "1");
    } catch (_) { /* Prompt once in memory when session storage is unavailable. */ }
    const openWhenReady = (attempt = 0) => {
        const dialog = $("#passkeyEnrollmentDialog");
        if (!dialog.open && !$("dialog[open]")) dialog.showModal();
        else if (attempt < 10) setTimeout(() => openWhenReady(attempt + 1), 500);
    };
    setTimeout(openWhenReady, 350);
}

async function addBackupPasskey(trigger = null) {
    const button = trigger instanceof HTMLElement ? trigger : $("#addPasskeyButton");
    const profileButton = $("#addPasskeyButton");
    const promptButton = $("#enrollPasskeyButton");
    button.disabled = true;
    profileButton.disabled = true;
    promptButton.disabled = true;
    $("#passkeyStatusText").textContent = "Confirm passkey setup on your device...";
    $("#passkeyEnrollmentStatus").textContent = "Confirm with your phone's screen lock.";
    try {
        if (demoMode) await api.addDemoPasskey();
        else await createAdditionalPasskey(api, api.user.id);
        state.passkeyStatus = await api.getPasskeyStatus();
        renderPasskeyStatus();
        if ($("#passkeyEnrollmentDialog").open) $("#passkeyEnrollmentDialog").close();
        successHaptic();
        showToast("Backup passkey added");
    } catch (error) {
        const message = userMessage(error, "Could not add that passkey.");
        $("#passkeyEnrollmentStatus").textContent = message;
        showToast(message);
    } finally {
        button.disabled = false;
        profileButton.disabled = false;
        promptButton.disabled = false;
        renderPasskeyStatus();
    }
}

// LoginView.swift: the Face ID sign-in. The browser needs a tap before it shows
// the passkey prompt, so "Log in" on the age screen starts it in that tap.
async function handlePasskeySignIn() {
    const button = $("#passkeyButton");
    if (state.passkeySignInRunning) return;
    state.passkeySignInRunning = true;
    $("#authStatus").textContent = "";
    $("#authBrowserHelp").classList.add("hidden");
    button.disabled = true;
    $("#passkeyButtonLabel").textContent = "Signing in...";
    try {
        if (demoMode) api.saveSession(await api.demoLogin());
        else await signInWithPasskey(api, authAttempt(api));
        await finishSignIn();
    } catch (error) {
        if (error?.code === "auth_superseded") return;
        reportAuthFailure(error);
        showAuthBrowserHelp(error, false);
        $("#authStatus").textContent = passkeySignInErrorMessage(error);
    } finally {
        state.passkeySignInRunning = false;
        button.disabled = !passkeysSupported() && !demoMode;
        $("#passkeyButtonLabel").textContent = deviceAuthCopy()["sign-in"];
    }
}

// LoginView.swift errors point to phone sign-in when the web offers it.
function passkeySignInErrorMessage(error) {
    const fallback = "Passkey sign-in failed. Please try again.";
    if (!phoneSignInEnabled()) return friendlyErrorMessage(error, fallback);
    if (error?.code === "passkey_not_completed" || error?.name === "NotAllowedError") return "No passkey found. Please sign in with your phone number.";
    if (error?.status === 408 || error?.code === "request_timeout") return "The server took too long to respond. Try again or use your phone number.";
    if (["embedded_browser", "passkeys_unavailable", "related_origins_unavailable", "unsupported_origin", "secure_context"].includes(error?.code)) {
        return `${friendlyErrorMessage(error, fallback)} You can also sign in with your phone number.`;
    }
    if (error?.status === 429) return friendlyErrorMessage(error, fallback);
    return "Sign in failed. Please try again or use your phone number.";
}

// Face ID is what iPhone owners know the passkey by; elsewhere it is the
// phone's screen lock, so the iOS copy names that instead.
function deviceAuthCopy() {
    return isAppleTouchDevice() ? {
        "sign-in": "Sign in with Face ID",
        back: "Back to Face ID sign in",
        private: "Face ID stays on your iPhone. Valid never sees it.",
        required: "Required to finish setup · Secured by Apple",
        secured: "Secured by Apple · Valid never sees your Face ID",
        signed: "You can sign back into Valid with Face ID.",
    } : {
        "sign-in": "Sign in with a passkey",
        back: "Back to passkey sign in",
        private: "Your screen lock stays on your phone. Valid never sees it.",
        required: "Required to finish setup · Secured by your phone",
        secured: "Secured by your phone · Valid never sees your screen lock",
        signed: "You can sign back into Valid with your passkey.",
    };
}

function applyDeviceAuthCopy() {
    const copy = deviceAuthCopy();
    $$("[data-device-copy]").forEach((element) => {
        const text = copy[element.dataset.deviceCopy];
        if (text) element.textContent = text;
    });
}

// Signed out, the age screen is the root for everyone (GettingStartedView).
// Sign-in is a sheet over it; session trouble gets its own recovery card.
function showSignedOutRoot({ signIn = false, message = "" } = {}) {
    // Signed-out screens only: the sign-in and sign-up text codes need it.
    loadTurnstileScript();
    showAuthView();
    hideSessionRecovery();
    if (!$("#signupDialog").open) openSignupDialog();
    offerChromeCard();
    if (signIn) openSignInSheet({ message });
}

function closeSignedOutRoot() {
    for (const id of ["#signInDialog", "#addSchoolDialog", "#signupDialog"]) {
        if ($(id).open) $(id).close();
    }
    // Signed in: an unfinished sign-up in this tab (saved draft included) is
    // not left for whoever uses it next.
    resetSignupForm();
    clearEarlyChallenge();
    clearInterval(state.signInResendTimer);
    clearInterval(state.signupResendTimer);
}

// SessionRecoveryView (RootScreens.swift).
function showSessionRecovery(message, { checking = false } = {}) {
    showAuthView();
    for (const id of ["#signInDialog", "#addSchoolDialog", "#signupDialog"]) {
        if ($(id).open) $(id).close();
    }
    $("#sessionRecoveryCard").classList.remove("hidden");
    $("#sessionRecoveryStatus").textContent = message;
    $("#retrySessionButton").disabled = checking;
    $("#retrySessionButton").textContent = checking ? "Loading account…" : "Try again";
}

function hideSessionRecovery() {
    $("#sessionRecoveryCard").classList.add("hidden");
}

async function useAnotherAccount() {
    const button = $("#useAnotherAccountButton");
    const owner = playVotesOwner();
    if (owner) {
        button.disabled = true;
        const leave = await waitingPlayVotes(owner).then(confirmDiscardUnsent).finally(() => { button.disabled = false; });
        if (!leave) return;
    }
    return withSignOutLock(switchAccount);
}
async function switchAccount() {
    const button = $("#useAnotherAccountButton");
    button.disabled = true;
    try {
        await endWebSession(api);
        api.clearSession();
    } finally {
        button.disabled = false;
    }
    forgetSignedInAccount();
    void forgetPlayVotes();
    forgetSharedLink();
    // Another account is coming: this browser's subscription is not kept for it.
    const previousRelease = state.deviceRelease;
    state.deviceRelease = Promise.resolve(previousRelease).catch(() => null)
        .then(() => detachWebPushSubscription({ server: false })).catch(() => null);
    resetSignupForm();
    clearEarlyChallenge();
    sessionRestorePending = false;
    showSignedOutRoot();
}

function openSignInSheet({ startPasskey = false, message = "" } = {}) {
    const dialog = $("#signInDialog");
    // The challenge before the tap, so "Sign in" opens the passkey sheet at once.
    if (!demoMode && passkeysSupported()) prefetchSignInChallenge(api);
    showSignInSection("passkey");
    $("#authStatus").textContent = message;
    if (!passkeysSupported() && !demoMode) {
        $("#passkeyButton").disabled = true;
        $("#authStatus").textContent ||= "This browser does not support passkeys. Try current Chrome, Safari, or Edge.";
        showAuthBrowserHelp({ code: "passkeys_unavailable" }, false);
    }
    if (!dialog.open) {
        dialog.showModal();
        // Not the Cancel button: the sheet opens without a focus ring, as on iOS.
        if (document.activeElement?.matches?.("[data-sign-in-cancel]")) document.activeElement.blur();
    }
    renderSignInPhoneOption();
    void loadSignedOutConfig().then(renderSignInPhoneOption);
    if (parentSignInOn) void parents("offer");
    if (startPasskey && !$("#passkeyButton").disabled) void handlePasskeySignIn();
    else if (message) requestAnimationFrame(() => $("#passkeyButton").focus());
}

function closeSignInSheet() {
    clearInterval(state.signInResendTimer);
    if ($("#signInDialog").open) $("#signInDialog").close();
}

// The config read is public; signed out it tells the sign-up and sign-in
// screens which optional steps the server has turned on.
async function loadSignedOutConfig() {
    if (state.config) return state.config;
    state.signedOutConfigLoad ||= api.getConfig().then((config) => {
        if (!state.config && config) state.config = config;
        return state.config;
    }).catch(() => null).finally(() => { state.signedOutConfigLoad = null; });
    return state.signedOutConfigLoad;
}

// Text-code sign-in needs browser-safe login routes (Turnstile on the send,
// an HttpOnly cookie on the confirm). The server turns it on in config.
function phoneSignInEnabled() {
    return state.config?.enable_web_phone_login === true && typeof api?.requestLoginVerification === "function";
}

function renderSignInPhoneOption() {
    $("#signInPhoneOption").classList.toggle("hidden", !phoneSignInEnabled());
}

function showSignInSection(section) {
    $("#signInPasskeySection").classList.toggle("hidden", section !== "passkey");
    $("#signInPhoneSection").classList.toggle("hidden", section !== "phone");
    $("#signInCodeSection").classList.toggle("hidden", section !== "code");
    if (section === "phone") {
        $("#signInPhoneStatus").textContent = "";
        $("#signInSendCode").disabled = signInPhoneDigits($("#signInPhone").value).length !== 10;
        setTimeout(() => $("#signInPhone").focus({ preventScroll: true }), 400);
    }
    if (section === "code") {
        $("#signInCodeStatus").textContent = "";
        $("#signInCode").value = "";
        $("#signInVerify").disabled = true;
        setTimeout(() => $("#signInCode").focus({ preventScroll: true }), 300);
    }
}

// LoginViewModel.countryCodeEntry: the ten digits older fields kept of a
// "+1 …" entry, which an account made from it then is stored under.
let signInCountryCodeEntry = null;
function signInPhoneEdited(input) {
    const digits = signInPhoneDigits(input.value);
    const truncated = input.value.replace(/\D/g, "").slice(0, 10);
    if (truncated !== digits) signInCountryCodeEntry = { number: digits, truncated };
    else if (signInCountryCodeEntry?.number !== digits) signInCountryCodeEntry = null;
    input.value = formatSignupPhone("", digits);
    $("#signInSendCode").disabled = digits.length !== 10;
}

async function sendSignInCode(button = $("#signInSendCode")) {
    let phoneNumber = signInPhoneDigits($("#signInPhone").value);
    const status = state.signInPhone && !$("#signInCodeSection").classList.contains("hidden") ? $("#signInCodeStatus") : $("#signInPhoneStatus");
    if (phoneNumber.length !== 10) {
        status.textContent = "Enter a valid 10-digit phone number.";
        return;
    }
    if (state.signInSending) return;
    state.signInSending = true;
    setButtonLoading(button, true, "Sending…");
    status.textContent = "";
    try {
        const request = async (number) => {
            const session = await api.requestLoginVerification(number, await getSignupTurnstileToken("#signInTurnstile"));
            resetSignupTurnstile();
            return session;
        };
        const session = await request(phoneNumber).catch(async (notFound) => {
            const truncated = signInCountryCodeEntry?.number === phoneNumber && signInCountryCodeEntry.truncated;
            if (notFound.status !== 404 || !truncated) throw notFound;
            const found = await request(truncated).catch((error) => { throw error.status === 404 ? notFound : error; });
            phoneNumber = truncated;
            $("#signInPhone").value = formatSignupPhone("", truncated);
            return found;
        });
        state.signInPhone = phoneNumber;
        if ($("#signInCodeSection").classList.contains("hidden")) showSignInSection("code");
        else $("#signInCodeStatus").textContent = "A verification code was sent. Enter the newest code below.";
        startResendCountdown($("#signInResend"), session?.resend_available_at, "signInResendTimer");
    } catch (error) {
        if (error.status === 404) {
            await showNumberNotSignedUp(phoneNumber);
            return;
        }
        status.textContent = userMessage(error, "Unable to send a verification code. Please try again.");
    } finally {
        state.signInSending = false;
        setButtonLoading(button, false);
        if (button === $("#signInSendCode")) button.disabled = signInPhoneDigits($("#signInPhone").value).length !== 10;
    }
}

async function verifySignInCode() {
    const button = $("#signInVerify");
    const code = $("#signInCode").value.replace(/\D/g, "");
    if (code.length !== 6 || !state.signInPhone) return;
    setButtonLoading(button, true, "Signing in...");
    $("#signInCodeStatus").textContent = "";
    try {
        const phone = state.signInPhone;
        await authAttempt(api)(() => api.confirmLoginVerification(phone, code));
        state.signInPhone = null;
        await finishSignIn();
    } catch (error) {
        if (error?.code === "auth_superseded") return;
        if (error.status === 404) {
            await showNumberNotSignedUp(state.signInPhone);
            return;
        }
        $("#signInCodeStatus").textContent = userMessage(error, "Unable to verify the code. Please try again.");
    } finally {
        setButtonLoading(button, false);
        button.disabled = $("#signInCode").value.replace(/\D/g, "").length !== 6;
    }
}

// LoginView.swift "Number Not Signed Up": the number goes to sign-up instead.
async function showNumberNotSignedUp(phoneNumber) {
    const proceed = await confirmSheet({
        title: "Number Not Signed Up",
        message: "This phone number isn't signed up yet. We'll help you create a new account.",
        confirmLabel: "Continue",
        cancelLabel: "Cancel",
    });
    if (!proceed) return;
    closeSignInSheet();
    if (!$("#signupDialog").open) openSignupDialog();
    if (phoneNumber) $("#signupPhone").value = formatSignupPhone(phoneNumber);
    setSignupStep(SIGNUP_STEP.age);
}

// Resend Code / Resend in Ns, from the server's resend time (30 s by default).
function startResendCountdown(button, availableAt, timerKey) {
    clearInterval(state[timerKey]);
    const parsed = Date.parse(availableAt || "");
    const readyAt = Number.isFinite(parsed) ? parsed : Date.now() + 30_000;
    const tick = () => {
        const seconds = Math.max(0, Math.ceil((readyAt - Date.now()) / 1000));
        button.disabled = seconds > 0;
        button.textContent = seconds > 0 ? `Resend in ${seconds}s` : "Resend Code";
        if (!seconds) clearInterval(state[timerKey]);
    };
    tick();
    state[timerKey] = setInterval(tick, 1000);
}

// Sign-in (passkey or text code) from the age screen lands on Play after the
// same sheets as a new account. A link keeps its own destination: a push tap
// or chat link, and ?signin=1 links (which keep the Feed landing they always
// had). ?postauth=1 asks for the iOS landing explicitly (also in the demo).
async function finishSignIn() {
    const params = new URLSearchParams(location.search);
    const routed = ["tab", "notification", "chat", "manage", "story", "call"].some((key) => params.has(key));
    const explicit = params.get("postauth") === "1";
    const landsOnPlay = !routed && (explicit || (!demoMode && params.get("signin") !== "1"));
    closeSignedOutRoot();
    state.postAuthLanding = landsOnPlay ? "play" : null;
    await showSignedIn();
    if (state.postAuthLanding !== "play") return;
    if (state.activePanel !== "play") switchPanel("play", { historyMode: "replace", restoreScroll: false });
    void runPostAuthSheets({ reason: "signin" });
}

// January 1 of (this year − age), as iOS sends it; "55+" is 55 (app/signup/model.js).
// The grade step loads app/signup/, so it is always here by account creation.
function dateOfBirthFromAge(value) {
    return signupParity ? signupParity.dateOfBirth(value, { underThirteenApproved: Boolean(parentApprovalFor(value)) }) : null;
}

// PhoneNumberEntry.nationalDigits: no North American area code starts with 1,
// so every leading 1 is the country code; the ten digits after it are kept.
function signupPhoneDigits(value) {
    return String(value || "").replace(/\D/g, "").replace(/^1+/, "").slice(0, 10);
}

// PhoneNumberEntry.loginDigits: ten typed digits stay as they are (accounts are
// stored under numbers that start with 1); only an eleventh makes the 1 a country code.
function signInPhoneDigits(value) {
    const digits = String(value || "").replace(/\D/g, "");
    return (digits.length > 10 && digits.startsWith("1") ? digits.slice(1) : digits).slice(0, 10);
}

function formatSignupPhone(value, digits = signupPhoneDigits(value)) {
    if (digits.length < 4) return digits;
    if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

const signupGradeCatalog = [
    { name: "6th Grade", gradeNumber: 6 },
    { name: "7th Grade", gradeNumber: 7 },
    { name: "8th Grade", gradeNumber: 8 },
    { name: "Freshman", gradeNumber: 9 },
    { name: "Sophomore", gradeNumber: 10 },
    { name: "Junior", gradeNumber: 11 },
    { name: "Senior", gradeNumber: 12 },
];

// AgeWheelPicker.ages: 0 ("Select your age"), 13...55 ("55+").
const SIGNUP_MIN_AGE = 13;
const SIGNUP_MAX_AGE = 55;
// OnboardingFlowView order.
const SIGNUP_STEP = Object.freeze({
    age: 0, contacts: 1, school: 2, grade: 3, phone: 4, code: 5, firstName: 6,
    lastName: 7, username: 8, gender: 9, photo: 10, passkey: 11, welcome: 12,
});

// GettingStartedView: "How old are you?" until a row is picked, then its
// label; Get Started stays off on "Select your age" (0).
function selectSignupAge(value, { scroll = true, smooth = false } = {}) {
    const rows = $$('[data-signup-age]');
    const wanted = Number(value) || 0;
    let index = rows.findIndex((option) => Number(option.dataset.signupAge) === wanted);
    if (index < 0) index = wanted > SIGNUP_MAX_AGE ? rows.length - 1 : 0;
    const age = Number(rows[index].dataset.signupAge);
    $("#signupAge").value = String(age);
    $("#signupAgeValue").textContent = age ? rows[index].textContent : "How old are you?";
    $("#signupAgeValue").classList.toggle("is-question", !age);
    rows.forEach((option, rowIndex) => option.setAttribute("aria-selected", String(rowIndex === index)));
    $('[data-signup-step="0"] [data-signup-next]').disabled = age === 0;
    if (scroll) {
        $("#signupAgeWheel").scrollTo({ top: index * 40, behavior: smooth ? "smooth" : "auto" });
    }
}

// Sign-up at parity with iOS (app/signup/): the grade step's school-kind
// check, graduation years for a college and the optional major. Loaded on
// demand once a school is picked; until then nothing of it runs.
let signupParity = null;
let signupParityPromise = null;
function loadSignupParity() {
    signupParityPromise ||= import("./signup/index.js").then(({ loadSignupParity: load }) => load({
        getAPI: () => api,
        demoMode,
        getSchool: () => state.signupSelectedSchool,
        getGrade: () => $("#signupGrade").value,
        setGrade: selectSignupGrade,
        isGradeStepShowing: () => state.signupStep === SIGNUP_STEP.grade,
        goToSchool: () => setSignupStep(SIGNUP_STEP.school),
        finishGradeStep: () => setSignupStep(SIGNUP_STEP.phone),
        setStatus: (text) => { $("#signupStatus").textContent = text; },
    })).then((module) => (signupParity = module), (error) => {
        signupParityPromise = null;
        throw error;
    });
    return signupParityPromise;
}

// UNDER-13 WEB SIGN-UP SWITCH. Read this before touching it.
// What it gates: the "< 13" row on the age wheel and the whole parent-approval
// flow (app/signup/parent-approval/, iOS ParentApprovalView parity), and the
// `parental_approval_token` sign-up sends. Off (as shipped): no "< 13" row, the
// approval code is never loaded, no /parent-approvals request is ever made.
// Only the localhost demo turns it on (?demo=1&under13=1), for tests and
// screenshots (tests/signup-under13.spec.js proves off = unreachable).
// The server refuses under-13 web sign-up today. Before this can work, six7 must:
//   1. app/models/user_profile_schemas.py:175-190 — WebUserProfileCreate has no
//      parental_approval_token (dropped silently; SignupUserProfileCreate has it
//      at :172), and validate_web_signup_age (:180-187) refuses every age under
//      13 with 422; it must accept a token-backed under-13 sign-up (a model
//      validator or a route check: a field validator can't see the token).
//   2. app/api/passkey.py:208-300 (POST /auth/passkey/signup/complete) — a new
//      server-side switch, default off; PARENT_APPROVAL_ENABLED is shared with
//      iOS and already on, and a client-only switch stops nothing.
// Turning it on is a child-safety and legal decision that belongs to Jason
// (consent method, public 13+ Terms/Privacy, COPPA). Do not turn on without
// his written go.
const UNDER_13_WEB_SIGNUP = false;
const under13SignupOn = UNDER_13_WEB_SIGNUP || (demoMode && new URLSearchParams(location.search).get("under13") === "1");
// { token, age, parentDigits } once a parent approved; memory only.
let parentApproval = null;
let parentApprovalFlowPromise = null;
function parentApprovalFor(age) {
    return under13SignupOn && parentApproval && Number(age) === parentApproval.age ? parentApproval : null;
}
function openParentApproval() {
    if (!under13SignupOn) return;
    parentApprovalFlowPromise ||= import("./signup/parent-approval/index.js").then(({ loadParentApproval }) => loadParentApproval({
        getAPI: () => api,
        demoMode,
        getInstallId: deviceInstallationId,
        botCheck: parentCodeCheck,
        onApproved: (approval) => {
            parentApproval = approval;
            renderSignupPhoneWords();
            setSignupStep(SIGNUP_STEP.contacts);
        },
        onBackToAge: () => {
            selectSignupAge(0);
            setSignupStep(SIGNUP_STEP.age);
        },
    })).catch((error) => {
        parentApprovalFlowPromise = null;
        throw error;
    });
    void parentApprovalFlowPromise.then((flow) => flow.open()).catch((error) => {
        $("#signupStatus").textContent = userMessage(error, "Couldn’t complete this request. Try again.");
    });
}
// PhoneNumberEntryView: an approved child's words, else the usual ones.
function renderSignupPhoneWords() {
    const child = Boolean(parentApprovalFor($("#signupAge").value));
    $('[data-signup-step="4"] h2').textContent = child ? "Your phone number" : "What's your phone number?";
    $(".signup-phone-hint").textContent = child ? "Use your own number, not your parent's" : "This will be used to identify your account";
}
function resetParentApproval() {
    parentApproval = null;
    void parentApprovalFlowPromise?.then((flow) => flow.reset()).catch(() => null);
    renderSignupPhoneWords();
}

function signupGraduationYear(gradeNumber, date = new Date()) {
    const academicYearEnd = date.getFullYear() + (date.getMonth() >= 6 ? 1 : 0);
    return academicYearEnd + (12 - gradeNumber);
}

function selectSignupGrade(value) {
    $("#signupGrade").value = value || "";
    $$('[data-signup-grade]').forEach((option) => {
        const selected = option.dataset.signupGrade === value;
        option.classList.toggle("selected", selected);
        option.setAttribute("aria-checked", String(selected));
    });
    $("#signupGradeContinue").disabled = !value;
    $("#signupStatus").textContent = "";
}

// GradeSelectionView: drawn by app/signup/ from the school's kind (it never
// guesses); a picked school starts that lookup before the step shows.
function renderSignupGradeOptions() {
    if (signupParity) return void signupParity.renderGrade();
    if (!state.signupSelectedSchool) return;
    $("#signupGradeContinue").disabled = true;
    void loadSignupParity().then((module) => module.renderGrade()).catch(() => {
        if (state.signupStep === SIGNUP_STEP.grade) $("#signupStatus").textContent = "Couldn't check your school";
    });
}

function selectSignupGender(value) {
    $("#signupGender").value = value || "";
    $$('[data-signup-gender]').forEach((option) => {
        const selected = option.dataset.signupGender === value;
        option.classList.toggle("selected", selected);
        option.setAttribute("aria-checked", String(selected));
    });
    $("#signupGenderContinue").disabled = !value;
    $("#signupStatus").textContent = "";
}

function showAuthBrowserHelp(error, signup) {
    const link = $(signup ? '#signupBrowserHelp' : '#authBrowserHelp');
    // Another browser on the same blocked network would fail the same way.
    const recoverable = ['embedded_browser', 'passkeys_unavailable', 'related_origins_unavailable', 'unsupported_origin', 'secure_context', 'passkey_security'].includes(error?.code)
        && error?.passkeyContext !== 'webauthn.related_origin_unreachable';
    if (signup) {
        // Chrome cannot read another browser's tab storage. Keep the
        // invitation in an explicit copy, never in the Android intent.
        const carry = recoverable && isAndroidDevice() && Boolean(signupInviteURL(state.inviteToken));
        $("#signupCopyInvite").classList.toggle("hidden", !carry);
        if (carry) {
            link.classList.add("hidden");
            $("#signupStatus").textContent = "To keep your friend’s invite, copy the link and paste it in Chrome.";
            return;
        }
    }
    link.classList.toggle('hidden', !recoverable);
    if (recoverable) {
        link.href = authBrowserURL({ signup });
        link.textContent = /Android/i.test(navigator.userAgent) ? 'Open in Chrome' : 'Open Valid in your browser';
    }
}

// Opens the age screen, the signed-out root. The passkey environment is checked
// when "Get Started!" is tapped, so the root always shows.
function openSignupDialog() {
    // Read before anything below resets the steps (and with them the draft).
    const draft = takeSignupDraft();
    // Browsers can restore fields from a rejected draft independently of tab storage.
    if (!draft && !demoMode) $("#signupForm").reset();
    // "Log in" here opens the passkey sheet in its tap: its challenge comes first.
    if (!demoMode && passkeysSupported()) prefetchSignInChallenge(api);
    state.signupCompletionUncertain = false;
    state.signupAccountCreated = false;
    state.signupPickedContacts = [];
    state.signupContactPickerFailed = false;
    $("#signupContactsSkip").classList.add("hidden");
    state.signupVoteCount = 0;
    state.signupUsernameChecked = null;
    state.signupCodeSentTo = null;
    state.signupResendAvailableAt = null;
    state.signupResumeStep = null;
    state.signupVerifiedUntil = 0;
    state.signupHeldCredential = null;
    state.signupRetryAt = 0;
    readInviteToken();
    void loadSignedOutConfig().then(renderSignupConfigOptions);
    $('#signupForm').querySelectorAll('button[type="submit"]').forEach(button => { button.disabled = false; });
    $('#signupRecoverAccount').classList.add('hidden');
    $('#signupBrowserHelp').classList.add('hidden');
    $('#signupCopyInvite').classList.add('hidden');
    setRuntimeStyles($("#signupDialog"), { "--signup-layout-height": `${window.innerHeight}px` });
    $("#signupStatus").textContent = "";
    resetSignupPhotoPreview();
    resetSignupSchoolPicker();
    if (new URL(location.href).searchParams.get('quiz') === 'rankings') {
        // Fetch the directory record again. The guest choice is a suggestion only.
        const generation = state.signupSchoolLookupGeneration;
        try {
            const hint = JSON.parse(sessionStorage.getItem('valid:quiz-school'));
            if (hint?.id && hint.name) {
                void api.request('/highschools/search?q='+encodeURIComponent(hint.name),{auth:false}).then(result=>{
                    if (generation !== state.signupSchoolLookupGeneration || state.signupSelectedSchool) return;
                    const match = result.schools?.find(s=>s.id===hint.id);
                    if (!match) return;
                    state.signupNearbySchools = [match];
                    renderSignupSchoolStep();
                }).catch(()=>{});
            }
        } catch {}
    }
    state.signupPhoneVerified = false;
    state.signupPhoneProof = null;
    state.signupVerifiedPhone = null;
    resetSignupTurnstile({ remove: true });
    $("#signupPhoneCode").value = "";
    $("#signupSmsOptInBox").checked = false;
    $("#signupUsernameStatus").replaceChildren();
    $("#signupPasskeyExplainer").classList.remove("hidden");
    $("#signupPasskeyDone").classList.add("hidden");
    if (under13SignupOn && !$('[data-signup-age="12"]')) $('[data-signup-age="0"]').insertAdjacentHTML("afterend", '<button type="button" role="option" aria-selected="false" data-signup-age="12">&lt; 13</button>');
    selectSignupAge($("#signupAge").value || 0, { scroll: false });
    signupParity?.reset();
    resetParentApproval();
    renderSignupGradeOptions();
    setSignupStep(SIGNUP_STEP.age);
    $("#signupDialog").showModal();
    // The dialog focuses its first link (Terms); iOS shows no focus here.
    if ($("#signupDialog").contains(document.activeElement) && document.activeElement.matches("a")) document.activeElement.blur();
    if (draft) resumeSignupDraft(draft);
    requestAnimationFrame(() => selectSignupAge($("#signupAge").value));
}

// PhoneNumberEntryView shows the SMS opt-in only when the server turns it on;
// ContactsPermissionView's note comes from contacts_upload_disclosure_text.
function renderSignupConfigOptions() {
    $("#signupSmsOptIn").classList.toggle("hidden", state.config?.enable_sms_opt_in_prompt !== true);
    const note = String(state.config?.contacts_upload_disclosure_text || "").trim();
    // index.html has the note without one.
    if (note) $("#signupContactsPrivacy").firstChild.textContent = `${note} `;
}

// Invite credit: a link that reaches the web app with ?invite=<token> keeps
// the token for this tab and sends it with signup (backend inviteToken).
const INVITE_TOKEN_KEY = "valid:invite-token";

function clearSignupInvite() {
    state.inviteToken = null;
    try { sessionStorage.removeItem(INVITE_TOKEN_KEY); } catch (_) { /* Nothing stored. */ }
}

function readInviteToken() {
    const url = new URL(location.href);
    const token = url.searchParams.get("invite") ?? url.searchParams.get("inviteToken");
    if (token !== null) {
        url.searchParams.delete("invite");
        url.searchParams.delete("inviteToken");
        history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
        // An explicit invalid link must not copy or credit a previous invite.
        state.inviteToken = signupInviteURL(token) ? token : null;
        try {
            if (state.inviteToken) sessionStorage.setItem(INVITE_TOKEN_KEY, token);
            else sessionStorage.removeItem(INVITE_TOKEN_KEY);
        } catch (_) { /* Kept in memory for this page. */ }
    } else if (!state.inviteToken) {
        try {
            const stored = sessionStorage.getItem(INVITE_TOKEN_KEY);
            state.inviteToken = signupInviteURL(stored) ? stored : null;
        } catch (_) { /* No stored invite. */ }
    }
    return state.inviteToken;
}

async function turnstileSiteKey() {
    if (!state.config) state.config = await api.getConfig();
    return window.VALID_TURNSTILE_SITE_KEY || state.config?.turnstile_site_key || "";
}

// Turnstile loads with the signed-out screens (and again from the security
// check if it is still missing), never on a signed-in start. A failed load is forgotten, so the
// next security check asks for the script again.
const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let turnstileScript = null;
function loadTurnstileScript() {
    if (demoMode || window.turnstile || turnstileScript) return;
    const script = Object.assign(document.createElement("script"), { src: TURNSTILE_SCRIPT_URL, async: true });
    script.addEventListener("error", () => {
        script.remove();
        if (turnstileScript === script) turnstileScript = null;
    }, { once: true });
    turnstileScript = script;
    document.head.append(script);
}

async function waitForTurnstileAPI() {
    loadTurnstileScript();
    const startedAt = Date.now();
    while (!window.turnstile) {
        if (Date.now() - startedAt > 10_000) throw turnstileError("turnstile_unavailable", "Security check could not load. Please try again.");
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return window.turnstile;
}

// A security-check failure never reaches api.request, so it was never
// reported: the code lets the sign-up steps send it to auth diagnostics.
function turnstileError(code, message) {
    return Object.assign(new Error(message), { code, stage: "turnstile" });
}

function reportTurnstileFailure(error) {
    if (error?.stage === "turnstile" && error.code !== "turnstile_reset") reportAuthFailure(error);
}

function settleTurnstileWaiter(kind, value) {
    const callback = kind === "resolve" ? state.turnstileResolve : state.turnstileReject;
    state.turnstileResolve = null;
    state.turnstileReject = null;
    callback?.(value);
}

function resetSignupTurnstile({ remove = false } = {}) {
    state.turnstileToken = null;
    settleTurnstileWaiter("reject", turnstileError("turnstile_reset", "Security check was reset."));
    if (state.turnstileWidgetId === null || !window.turnstile) return;
    if (remove) {
        window.turnstile.remove(state.turnstileWidgetId);
        state.turnstileWidgetId = null;
        return;
    }
    window.turnstile.reset(state.turnstileWidgetId);
}

async function getSignupTurnstileToken(container = "#signupTurnstile") {
    if (demoMode) return "demo";
    const [sitekey, turnstile] = await Promise.all([turnstileSiteKey(), waitForTurnstileAPI()]);
    if (!sitekey) throw new Error("Security verification is not configured yet.");
    // One widget at a time: sign-up and the sign-in sheet each have a slot.
    if (state.turnstileWidgetId !== null && state.turnstileContainer !== container) resetSignupTurnstile({ remove: true });
    state.turnstileContainer = container;

    state.turnstileToken = null;
    const tokenPromise = new Promise((resolve, reject) => {
        let rejectWaiter;
        const timer = setTimeout(() => {
            if (state.turnstileReject !== rejectWaiter) return;
            state.turnstileResolve = null;
            state.turnstileReject = null;
            reject(turnstileError("turnstile_timeout", "Security check took too long. Please try again."));
        }, 30_000);
        state.turnstileResolve = (token) => {
            clearTimeout(timer);
            resolve(token);
        };
        rejectWaiter = (error) => {
            clearTimeout(timer);
            reject(error);
        };
        state.turnstileReject = rejectWaiter;
    });

    if (state.turnstileWidgetId === null) {
        state.turnstileWidgetId = turnstile.render(container, {
            sitekey,
            action: TURNSTILE_ACTION,
            appearance: "interaction-only",
            size: "flexible",
            callback: (token) => {
                state.turnstileToken = token;
                settleTurnstileWaiter("resolve", token);
            },
            "expired-callback": () => {
                state.turnstileToken = null;
            },
            "error-callback": () => {
                state.turnstileToken = null;
                settleTurnstileWaiter("reject", turnstileError("turnstile_error", "Security check failed to load. Please try again."));
            },
        });
    } else {
        turnstile.reset(state.turnstileWidgetId);
    }

    const immediateToken = turnstile.getResponse(state.turnstileWidgetId);
    if (immediateToken) settleTurnstileWaiter("resolve", immediateToken);
    return tokenPromise;
}

// The same check before a parent's code is texted (six7 parent_code_guard.py).
// `slot` is an empty element on that screen. A check that can't finish sends
// none: a server that needs one refuses in its own words, others go on.
async function parentCodeCheck(slot) {
    if (demoMode || !await turnstileSiteKey().catch(() => "")) return null;
    try { return await getSignupTurnstileToken(slot); } catch { return null; }
    finally { resetSignupTurnstile({ remove: true }); }
}

function resetSignupSchoolPicker() {
    state.signupNearbySchools = [];
    state.signupSelectedSchool = null;
    state.signupSchoolLoading = false;
    state.signupZipLookups = 0;
    state.signupZipMode = null;
    state.signupLastZip = "";
    state.signupAddedSchool = null;
    state.signupSchoolLookupGeneration += 1;
    $("#signupSchoolResults").replaceChildren();
    $("#signupSchoolFooter").replaceChildren();
    $("#signupSchoolSearch").value = "";
    $("#signupZip").value = "";
    renderSignupSchoolStep();
}

function schoolLocationLabel(school) {
    return [school.city, school.state].filter(Boolean).join(", ");
}

// SchoolSelectionView: search first ("School, city, or ZIP"). The web has no
// bundled school list, so the ZIP card fills the list, and typing a ZIP in
// the search box does the same.
function renderSignupSchoolStep() {
    const hasList = state.signupNearbySchools.length > 0;
    const beforeAdding = state.signupZipMode === "before-adding";
    const showZipCard = !hasList || beforeAdding;
    $("#signupZipCard").classList.toggle("hidden", !showZipCard);
    $("#signupSchoolPicker").classList.toggle("hidden", showZipCard);
    $("#signupZipTitle").textContent = beforeAdding ? "One more way to find it" : "Find schools nearby";
    $("#signupZipCopy").textContent = beforeAdding
        ? "Your school may be listed under a different name. Enter your ZIP code to check nearby schools before adding a new one."
        : "Enter your ZIP code so we can show schools around you.";
    $("#signupZipAlt").classList.toggle("hidden", !beforeAdding);
    const findButton = $("#signupFindSchools");
    findButton.disabled = state.signupSchoolLoading || $("#signupZip").value.length !== 5;
    findButton.textContent = state.signupSchoolLoading ? "Finding..." : "Find schools";
    $("#signupZipAlt").disabled = state.signupSchoolLoading;
    $("#signupSchoolContinue").classList.toggle("hidden", !state.signupSelectedSchool);
    $("#signupSchoolContinue").disabled = !state.signupSelectedSchool;
    if (!showZipCard) renderSignupSchoolResults();
}

function renderSignupSchoolResults() {
    const rawQuery = $("#signupSchoolSearch").value.trim();
    const query = rawQuery.toLowerCase();
    const zipQuery = /^\d{5}$/.test(query);
    const schools = state.signupNearbySchools.filter((school) => {
        if (!query || zipQuery) return true;
        return `${school.name} ${school.city || ""} ${school.state || ""}`.toLowerCase().includes(query);
    });
    const container = $("#signupSchoolResults");
    const footer = $("#signupSchoolFooter");
    // After a second ZIP the next step is adding the school (iOS: "Add a school").
    const canAddSchool = state.signupZipLookups >= 2;
    footer.innerHTML = canAddSchool
        ? `<button class="signup-school-more" type="button" data-signup-add-school><span class="signup-school-more-icon" aria-hidden="true">+</span><span><strong>Add a school</strong><small>Can't find your school? Add it here.</small></span><span aria-hidden="true">›</span></button>`
        : `<button class="signup-school-more" type="button" data-signup-zip-again><span class="signup-school-more-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 18s-5.5-4.6-5.5-9a5.5 5.5 0 0 1 11 0c0 4.4-5.5 9-5.5 9Z"/><circle cx="12" cy="9" r="2"/></svg></span><span><strong>Can't find your school?</strong><small>Search by ZIP before adding a new school.</small></span><span aria-hidden="true">›</span></button>`;
    if (!schools.length) {
        container.innerHTML = `<div class="signup-school-empty">
            <span class="signup-school-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg></span>
            <strong>No results for "${escapeHTML(rawQuery)}"</strong>
            <p>${canAddSchool ? "Still can't find your school? You can add it below." : "Your school may be listed under a different name. Try your ZIP code before adding a new school."}</p>
            <button class="primary-button" type="button" ${canAddSchool ? "data-signup-add-school" : "data-signup-zip-again"}>${canAddSchool ? "Add a school" : "Search by ZIP code"}</button>
        </div>`;
        return;
    }
    container.innerHTML = schools.map((school) => {
        const selected = String(state.signupSelectedSchool?.id) === String(school.id);
        const logoURL = school.logo_url ? api.assetURL(school.logo_url) : "";
        const initials = String(school.name || "S").split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
        const members = Math.max(0, Number(school.member_count || 0));
        const trailing = selected
            ? `<span class="signup-school-check" aria-hidden="true">✓</span>`
            : members ? `<span class="signup-school-members"><strong>${members.toLocaleString()}</strong><small>on Valid</small></span>` : `<span class="signup-school-check" aria-hidden="true">›</span>`;
        return `<button class="signup-school-result ${selected ? "selected" : ""}" type="button" role="option" aria-selected="${selected}" data-signup-school="${escapeHTML(school.id)}">
            <span class="signup-school-logo">${logoURL ? mediaImageMarkup(logoURL, { initials }) : escapeHTML(initials)}</span>
            <span><strong>${escapeHTML(school.name)}</strong><small>${escapeHTML(schoolLocationLabel(school))}${Number.isFinite(Number(school.distance_miles)) && school.distance_miles !== null ? ` · ${Number(school.distance_miles).toFixed(1)} mi` : ""}</small></span>
            ${trailing}
        </button>`;
    }).join("");
}

async function lookupSignupSchools(zipValue = $("#signupZip").value) {
    const zipCode = String(zipValue || "").replace(/\D/g, "").slice(0, 5);
    if (!/^\d{5}$/.test(zipCode)) {
        $("#signupStatus").textContent = "Enter a 5-digit ZIP code.";
        return;
    }
    $("#signupZip").value = zipCode;
    const generation = ++state.signupSchoolLookupGeneration;
    state.signupSchoolLoading = true;
    $("#signupStatus").textContent = "";
    renderSignupSchoolStep();
    try {
        const response = await api.getNearbySchools(zipCode, 50);
        if (generation !== state.signupSchoolLookupGeneration) return;
        const schools = response.schools || [];
        state.signupLastZip = zipCode;
        state.signupZipLookups += 1;
        if (!schools.length) {
            $("#signupStatus").textContent = "No schools were found near that ZIP code.";
            return;
        }
        const added = state.signupAddedSchool;
        state.signupNearbySchools = added ? [added, ...schools.filter((school) => String(school.id) !== String(added.id))] : schools;
        if (state.signupSelectedSchool && !state.signupNearbySchools.some((school) => String(school.id) === String(state.signupSelectedSchool.id))) {
            state.signupSelectedSchool = null;
        }
        state.signupZipMode = null;
        if (!/^\d{5}$/.test($("#signupSchoolSearch").value.trim())) $("#signupSchoolSearch").value = "";
        $("#signupSchoolResults").scrollTop = 0;
    } catch (error) {
        if (generation !== state.signupSchoolLookupGeneration) return;
        $("#signupStatus").textContent = userMessage(error, "Couldn't load nearby schools. Try again.");
    } finally {
        if (generation === state.signupSchoolLookupGeneration) {
            state.signupSchoolLoading = false;
            renderSignupSchoolStep();
        }
    }
}

function selectSignupSchool(schoolId) {
    const school = state.signupNearbySchools.find((candidate) => String(candidate.id) === String(schoolId));
    if (!school) return;
    state.signupSelectedSchool = school;
    $("#signupStatus").textContent = "";
    renderSignupGradeOptions();
    renderSignupSchoolStep();
}

function showSignupZipCard(mode = "before-adding") {
    state.signupZipMode = mode;
    $("#signupZip").value = "";
    $("#signupStatus").textContent = "";
    renderSignupSchoolStep();
    requestAnimationFrame(() => $("#signupZip").focus({ preventScroll: true }));
}

// SchoolRequestView: name, city, state, the school's ZIP and its grade range.
// The school is resolved (found or created) here, before sign-up continues.
function openAddSchoolSheet() {
    const query = $("#signupSchoolSearch").value.trim();
    $("#addSchoolForm").reset();
    $("#addSchoolName").value = /^\d{5}$/.test(query) ? "" : query;
    $("#addSchoolZip").value = state.signupLastZip || "";
    $("#addSchoolMinGrade").value = "9";
    $("#addSchoolMaxGrade").value = "12";
    $("#addSchoolStatus").textContent = "";
    $("#addSchoolFields").classList.remove("hidden");
    $("#addSchoolDone").classList.add("hidden");
    state.signupAddedSchool = null;
    $("#addSchoolDialog").showModal();
    requestAnimationFrame(() => $(query && !/^\d{5}$/.test(query) ? "#addSchoolCity" : "#addSchoolName").focus({ preventScroll: true }));
}

function syncAddSchoolGrades(changed) {
    const min = $("#addSchoolMinGrade");
    const max = $("#addSchoolMaxGrade");
    if (Number(max.value) >= Number(min.value)) return;
    if (changed === min) max.value = min.value;
    else min.value = max.value;
}

async function submitAddSchool(event) {
    event.preventDefault();
    const name = $("#addSchoolName").value.trim();
    const city = $("#addSchoolCity").value.trim();
    const stateCode = $("#addSchoolState").value.trim().toUpperCase();
    const zip = $("#addSchoolZip").value.replace(/\D/g, "").slice(0, 5);
    const minGrade = Number($("#addSchoolMinGrade").value);
    const maxGrade = Number($("#addSchoolMaxGrade").value);
    const status = $("#addSchoolStatus");
    if (!name) {
        status.textContent = "Enter your school's name.";
        $("#addSchoolName").focus();
        return;
    }
    if (zip.length !== 5) {
        status.textContent = "Enter the school's 5-digit ZIP code.";
        $("#addSchoolZip").focus();
        return;
    }
    if (stateCode && !/^[A-Z]{2}$/.test(stateCode)) {
        status.textContent = "Use the two-letter state code, like CA.";
        $("#addSchoolState").focus();
        return;
    }
    const button = $("#addSchoolSubmit");
    setButtonLoading(button, true, "Adding...");
    status.textContent = "";
    try {
        const result = await api.resolveSchool({
            school_name: name,
            ...(city ? { city } : {}),
            ...(stateCode ? { state: stateCode } : {}),
            zip,
            grades: `${minGrade}-${maxGrade}`,
            min_grade: minGrade,
            max_grade: maxGrade,
        });
        const school = result?.school;
        if (!school?.id) throw new Error("We couldn't set up that school. Check its name and location.");
        const found = result.status === "duplicate";
        state.signupAddedSchool = {
            ...school,
            min_grade: school.min_grade ?? minGrade,
            max_grade: school.max_grade ?? maxGrade,
        };
        $("#addSchoolDoneTitle").textContent = found ? "School Found!" : "School Added!";
        $("#addSchoolDoneCopy").textContent = found
            ? `We found ${school.name} nearby. It's ready for you to select.`
            : `${school.name} has been added and is ready for you to select.`;
        $("#addSchoolSelect").textContent = `Select ${school.name}`;
        $("#addSchoolFields").classList.add("hidden");
        $("#addSchoolDone").classList.remove("hidden");
        successHaptic();
    } catch (error) {
        status.textContent = userMessage(error, "Could not add that school. Please try again.");
    } finally {
        setButtonLoading(button, false);
    }
}

function selectAddedSchool() {
    const school = state.signupAddedSchool;
    if (!school) return;
    state.signupNearbySchools = [school, ...state.signupNearbySchools.filter((candidate) => String(candidate.id) !== String(school.id))];
    state.signupZipMode = null;
    $("#signupSchoolSearch").value = "";
    $("#addSchoolDialog").close();
    selectSignupSchool(school.id);
}

// ContactsPermissionView: picked before school. The Contact Picker exists only
// in Chrome on Android; elsewhere (or when it fails to open) the same card
// offers the invite share. Once someone is chosen the step goes on by itself,
// whatever the filters keep. Closing the picker says nothing: Choose Friends
// stays, with a way past it.
function renderSignupContactsStep() {
    const supported = contactsPickerSupported() && !state.signupContactPickerFailed;
    $("#signupContactsChoose").classList.toggle("hidden", !supported);
    $("#signupContactsInvite").classList.toggle("hidden", supported);
}

async function chooseSignupContacts() {
    $("#signupStatus").textContent = "";
    const { contacts, error } = await pickContacts();
    if (error && error.name !== "AbortError" && error.name !== "InvalidStateError") {
        // The picker can't open here: the invite card (which says so) and its Continue.
        state.signupContactPickerFailed = true;
    } else if (contacts?.length) {
        // Whatever the filters keep (family names, non-US numbers and unnamed
        // contacts are dropped) is uploaded after sign-up; none is fine too.
        state.signupPickedContacts = contactUploadPayload(contacts, state.config?.contact_filter_rules).contacts;
        successHaptic();
        $("#signupContactsSkip").classList.remove("hidden");
        // Never moves another step: Back may have been tapped meanwhile.
        if ($("#signupDialog").open && state.signupStep === SIGNUP_STEP.contacts) return setSignupStep(SIGNUP_STEP.school);
    } else $("#signupContactsSkip").classList.remove("hidden");
    renderSignupContactsStep();
}

async function shareSignupInvite(button) {
    const url = "https://validapp.lol/";
    try {
        if (navigator.share) await navigator.share({ title: "Join me on Valid", text: "Join my school on Valid so we can play", url });
        else {
            await navigator.clipboard.writeText(url);
            showToast("Invite link copied");
        }
        button.textContent = "Invite more friends";
    } catch (error) {
        if (error.name !== "AbortError") $("#signupStatus").textContent = userMessage(error, "Could not share the invite.");
    }
}

// Uploads the friends picked before the account existed; their matches fill
// the Friends & Classmates sheet.
function startSignupContactUpload() {
    const contacts = state.signupPickedContacts;
    const userId = api.user?.id;
    if (!contacts.length || !userId) return Promise.resolve(null);
    // The step they were picked on carries the same note.
    contactsExplained("1");
    const current = accountScope();
    return import("./contacts/upload.js").then(({ uploadContacts }) => uploadContacts(api, userId, contacts, { current, wait: demoMode ? 0 : 1000 })).then(({ hashes, error }) => {
        if (!current()) return null;
        state.signupContactHashes = new Map(hashes);
        rememberContactNumbers(hashes.map(([phone, hash]) => [hash, phone]));
        return { failed: Boolean(error) };
    }).catch(() => ({ failed: true }));
}

function setSignupStep(index) {
    state.signupStep = Math.max(SIGNUP_STEP.age, Math.min(SIGNUP_STEP.welcome, index));
    $$('[data-signup-step]').forEach((step) => step.classList.toggle("hidden", Number(step.dataset.signupStep) !== state.signupStep));
    $("#signupStatus").textContent = "";
    $("#signupBrowserHelp").classList.add("hidden");
    $("#signupCopyInvite").classList.add("hidden");
    const autofocusByStep = {
        [SIGNUP_STEP.phone]: "#signupPhone",
        [SIGNUP_STEP.code]: "#signupPhoneCode",
        [SIGNUP_STEP.firstName]: "#signupFirstName",
        [SIGNUP_STEP.lastName]: "#signupLastName",
        [SIGNUP_STEP.username]: "#signupUsername",
    };
    if (state.signupStep === SIGNUP_STEP.username) prefillSignupUsername();
    const autofocusInput = $(autofocusByStep[state.signupStep]);
    const focused = document.activeElement;
    // Straight from field to field: a blur between them puts the keyboard away,
    // and iPhone Safari brings it back only for a tap.
    if (!autofocusInput && $("#signupDialog").contains(focused) && focused.matches("input, select, textarea")) focused.blur();
    if (autofocusInput) {
        autofocusInput.focus({ preventScroll: true });
        const end = autofocusInput.value.length;
        autofocusInput.setSelectionRange?.(end, end);
    }
    requestAnimationFrame(() => {
        $("#signupDialog").scrollTop = 0;
        $(`[data-signup-step="${state.signupStep}"]`).scrollTop = 0;
        if (autofocusInput) keepFocusedControlVisible();
    });
    // iOS has no Back on the school step, after the account exists, or on welcome.
    const noBack = [SIGNUP_STEP.age, SIGNUP_STEP.school, SIGNUP_STEP.welcome].includes(state.signupStep)
        || (state.signupStep === SIGNUP_STEP.passkey && state.signupAccountCreated);
    $(".signup-back-button").classList.toggle("hidden", noBack);
    if (state.signupStep === SIGNUP_STEP.contacts) renderSignupContactsStep();
    if (state.signupStep === SIGNUP_STEP.school) renderSignupSchoolStep();
    if (state.signupStep === SIGNUP_STEP.grade) renderSignupGradeOptions();
    if (state.signupStep === SIGNUP_STEP.firstName) renderSignupVoteBanner();
    if (state.signupStep === SIGNUP_STEP.welcome) void preloadNotificationSoftPrompt();
    saveSignupDraft();
}

function signupStepBack() {
    if (state.signupStep === SIGNUP_STEP.grade && signupParity?.backFromMajor()) return;
    let previous = state.signupStep - 1;
    // A verified number skips its code step on the way back.
    if (previous === SIGNUP_STEP.code && (state.signupPhoneVerified || demoMode)) previous = SIGNUP_STEP.phone;
    if (state.signupStep === SIGNUP_STEP.code) clearInterval(state.signupResendTimer);
    setSignupStep(previous);
}

// FirstNameEntryView: "You've been voted for N times already!" (and a party emoji) from the
// phone check's vote_count.
function renderSignupVoteBanner() {
    const count = Math.max(0, Number(state.signupVoteCount || 0));
    const banner = $("#signupVoteBanner");
    banner.classList.toggle("hidden", count < 1);
    banner.innerHTML = count > 0
        ? `You've been voted for <strong>${count.toLocaleString()}</strong> ${count === 1 ? "time" : "times"} already! \u{1F389}`
        : "";
}

function renderSignupCodeSession(verification, phoneNumber) {
    state.signupCodeSentTo = phoneNumber;
    state.signupResendAvailableAt = verification?.resend_available_at || null;
    saveSignupDraft();
    $("#signupCodeHint").textContent = `Sent to ${formatSignupPhone(phoneNumber)}`;
    const attempts = Number(verification?.attempts_remaining);
    $("#signupCodeAttempts").classList.toggle("hidden", !Number.isFinite(attempts));
    $("#signupCodeAttempts").textContent = Number.isFinite(attempts) ? `Attempts remaining: ${attempts}` : "";
    startResendCountdown($("[data-signup-resend-code]"), verification?.resend_available_at, "signupResendTimer");
}

const ACCOUNT_EXISTS_MESSAGE = "An account already exists for this phone number. Please log in.";

// UsernameEntryView: pre-filled from first + last name, checked as you type,
// and a taken name offers "Try this instead: @name1" with "Use".
function prefillSignupUsername() {
    const input = $("#signupUsername");
    if (input.value) return;
    const suggestion = `${$("#signupFirstName").value}${$("#signupLastName").value}`.toLowerCase().replace(/[^a-z]/g, "").slice(0, 15);
    input.value = suggestion;
    if (suggestion) scheduleSignupUsernameCheck(0);
}

function scheduleSignupUsernameCheck(delay = 450) {
    clearTimeout(state.signupUsernameTimer);
    const username = $("#signupUsername").value;
    state.signupUsernameGeneration = (state.signupUsernameGeneration || 0) + 1;
    if (!username) {
        renderSignupUsernameStatus(null);
        return;
    }
    if (username.length < 3) {
        renderSignupUsernameStatus({ kind: "short" });
        return;
    }
    state.signupUsernameTimer = setTimeout(() => void checkSignupUsername(username), delay);
}

function renderSignupUsernameStatus(status) {
    const container = $("#signupUsernameStatus");
    state.signupUsernameState = status;
    // UsernameEntryView: Continue is off while the name is empty, too short or taken.
    $("#signupUsernameContinue").disabled = ["short", "taken"].includes(status?.kind) || !$("#signupUsername").value;
    if (!status) {
        container.replaceChildren();
        return;
    }
    if (status.kind === "checking") container.innerHTML = `<p class="signup-username-checking">Checking availability...</p>`;
    else if (status.kind === "short") container.innerHTML = `<p class="signup-username-warning">Username must be at least 3 characters</p>`;
    else if (status.kind === "taken") {
        container.innerHTML = status.suggestion
            ? `<div class="signup-username-suggestion"><p>Username '${escapeHTML(status.username)}' is already taken</p><small>Try this instead:</small><div><strong>@${escapeHTML(status.suggestion)}</strong><button type="button" data-signup-use-username="${escapeHTML(status.suggestion)}">Use</button></div></div>`
            : `<p class="signup-username-warning">Username '${escapeHTML(status.username)}' is already taken</p>`;
    } else container.replaceChildren();
}

// Resolves true when `username` is free. A taken name looks for a numbered
// variant (OnboardingFlowModel.suggestAvailableUsername, bounded on the web).
async function checkSignupUsername(username) {
    const generation = state.signupUsernameGeneration;
    renderSignupUsernameStatus({ kind: "checking" });
    try {
        const result = await api.checkUsernameAvailability(username);
        if (generation !== state.signupUsernameGeneration) return null;
        if (result.available) {
            state.signupUsernameChecked = username;
            renderSignupUsernameStatus({ kind: "available" });
            return true;
        }
        let suggestion = null;
        for (let attempt = 1; attempt <= 9 && !suggestion; attempt += 1) {
            const candidate = `${username}${attempt}`;
            if (candidate.length > 30) break;
            const variant = await api.checkUsernameAvailability(candidate).catch(() => null);
            if (generation !== state.signupUsernameGeneration) return null;
            if (variant?.available) suggestion = candidate;
        }
        renderSignupUsernameStatus({ kind: "taken", username, suggestion });
        return false;
    } catch (error) {
        if (generation !== state.signupUsernameGeneration) return null;
        renderSignupUsernameStatus(null);
        $("#signupStatus").textContent = userMessage(error, "Could not check that username.");
        return false;
    }
}

async function advanceSignup(button) {
    const stepIndex = state.signupStep;
    const step = $(`[data-signup-step="${stepIndex}"]`);
    if (stepIndex !== SIGNUP_STEP.school) {
        const fields = [...step.querySelectorAll("input, select")];
        const invalid = fields.find((field) => !field.checkValidity());
        if (invalid) return invalid.reportValidity();
    }
    if (stepIndex === SIGNUP_STEP.age) {
        if (!demoMode) {
            try {
                await checkPasskeyEnvironment();
                if (!await enablePreviewSignup()) return;
            } catch (error) {
                $("#signupStatus").textContent = userMessage(error, "Passkeys aren’t available in this browser right now.");
                showAuthBrowserHelp(error, true);
                reportAuthFailure(error);
                return;
            }
        }
        // "< 13": a parent's approval first (iOS's full-screen cover), then on.
        if (under13SignupOn && Number($("#signupAge").value) === 12 && !parentApproval) return openParentApproval();
        renderSignupPhoneWords();
        setSignupStep(SIGNUP_STEP.contacts);
        return;
    }
    if (stepIndex === SIGNUP_STEP.school && !state.signupSelectedSchool) {
        $("#signupStatus").textContent = "Choose your school before continuing.";
        return;
    }
    if (stepIndex === SIGNUP_STEP.grade && !$("#signupGrade").value) {
        $("#signupStatus").textContent = "Choose your grade before continuing.";
        return;
    }
    // A college goes on to the optional major; an unknown kind goes nowhere.
    if (stepIndex === SIGNUP_STEP.grade && (!signupParity || signupParity.interceptGradeContinue())) return;
    if (stepIndex === SIGNUP_STEP.phone) {
        const phoneNumber = signupPhoneDigits($("#signupPhone").value);
        if (phoneNumber.length !== 10) {
            $("#signupStatus").textContent = "Enter a valid 10-digit phone number.";
            return;
        }
        if (parentApprovalFor($("#signupAge").value)?.parentDigits === phoneNumber) {
            $("#signupStatus").textContent = "Use your own phone number, not your parent's.";
            return;
        }
        $("#signupPhone").value = formatSignupPhone(phoneNumber);
        state.signupPhoneVerified = false;
        state.signupPhoneProof = null;
        state.signupVerifiedPhone = null;
        $("#signupPhoneCode").value = "";
        // Keep this transition inside the tap gesture so mobile Safari and
        // Chrome can open the numeric code keyboard without requiring a second tap.
        setSignupStep(demoMode ? SIGNUP_STEP.firstName : SIGNUP_STEP.code);
        // "Sent to" only once the text is really sent (renderSignupCodeSession).
        $("#signupCodeHint").textContent = "Sending…";
        setButtonLoading(button, true, "Checking...");
        try {
            const result = await api.checkPhoneRegistration(phoneNumber, deviceInstallationId());
            if (result.exists) {
                setSignupStep(SIGNUP_STEP.phone);
                openSignInSheet({ message: ACCOUNT_EXISTS_MESSAGE });
                return;
            }
            state.signupVoteCount = Math.max(0, Number(result.vote_count || 0));
            if (state.signupStep === SIGNUP_STEP.firstName) renderSignupVoteBanner();
            if (!demoMode) {
                $("#signupStatus").textContent = "Completing a quick security check…";
                const turnstileToken = await getSignupTurnstileToken();
                const verification = await api.requestPhoneVerification(phoneNumber, turnstileToken);
                resetSignupTurnstile();
                renderSignupCodeSession(verification, phoneNumber);
                $("#signupStatus").textContent = "";
            }
        } catch (error) {
            if (error.status === 409) {
                setSignupStep(SIGNUP_STEP.phone);
                openSignInSheet({ message: ACCOUNT_EXISTS_MESSAGE });
                return;
            }
            reportTurnstileFailure(error);
            setSignupStep(SIGNUP_STEP.phone);
            $("#signupStatus").textContent = userMessage(error, "Could not check that phone number.");
            return;
        } finally { setButtonLoading(button, false); }
        return;
    }
    if (stepIndex === SIGNUP_STEP.code) {
        const phoneNumber = signupPhoneDigits($("#signupPhone").value);
        const code = $("#signupPhoneCode").value.replace(/\D/g, "");
        if (!/^\d{4,10}$/.test(code)) {
            $("#signupStatus").textContent = "Enter the verification code from your text message.";
            return;
        }
        // Inside the tap: the keyboard waits here for the name step.
        $("#signupPhoneCode").focus({ preventScroll: true });
        setButtonLoading(button, true, "Verifying...");
        try {
            const verification = await api.confirmPhoneVerification(phoneNumber, code);
            if (!verification.is_approved) {
                const attempts = Number(verification.attempts_remaining);
                if (Number.isFinite(attempts)) $("#signupCodeAttempts").textContent = `Attempts remaining: ${attempts}`;
                $("#signupStatus").textContent = "That code was not approved. Try again.";
                return;
            }
            state.signupPhoneVerified = true;
            state.signupVerifiedPhone = phoneNumber;
            state.signupVerifiedUntil = signupApprovedUntil(verification);
            // Ties this approval to this browser (sent back at completion).
            // A server without it answers none: sign-up goes on as before.
            state.signupPhoneProof = signupPhoneProofFrom(verification);
            clearInterval(state.signupResendTimer);
            // A new code after the approval ran out: back to where the person
            // was (the passkey, or the photo after a reload); the rest is here.
            const resumeStep = state.signupResumeStep;
            state.signupResumeStep = null;
            setSignupStep(resumeStep > SIGNUP_STEP.code ? resumeStep : SIGNUP_STEP.firstName);
        } catch (error) {
            $("#signupStatus").textContent = userMessage(error, "Could not verify that code.");
        } finally { setButtonLoading(button, false); }
        return;
    }
    if (stepIndex === SIGNUP_STEP.username) {
        const username = $("#signupUsername").value.trim().toLowerCase();
        if (username.length < 3) {
            renderSignupUsernameStatus({ kind: "short" });
            return;
        }
        if (state.signupUsernameChecked !== username) {
            clearTimeout(state.signupUsernameTimer);
            state.signupUsernameGeneration = (state.signupUsernameGeneration || 0) + 1;
            setButtonLoading(button, true, "Continue");
            const available = await checkSignupUsername(username).finally(() => setButtonLoading(button, false));
            if (!available || $("#signupUsername").value.trim().toLowerCase() !== username) return;
        }
    }
    if (stepIndex === SIGNUP_STEP.gender && !$("#signupGender").value) {
        $("#signupStatus").textContent = "Choose a gender before continuing.";
        return;
    }
    if (stepIndex === SIGNUP_STEP.passkey && !state.signupAccountCreated) return;
    setSignupStep(stepIndex + 1);
}

async function resendSignupPhoneCode(button) {
    const phoneNumber = signupPhoneDigits($("#signupPhone").value);
    if (phoneNumber.length !== 10) {
        setSignupStep(SIGNUP_STEP.phone);
        $("#signupStatus").textContent = "Enter a valid 10-digit phone number.";
        return;
    }
    setButtonLoading(button, true, "Sending…");
    $("#signupStatus").textContent = "";
    let verification = null;
    try {
        $("#signupStatus").textContent = "Completing a quick security check…";
        const turnstileToken = await getSignupTurnstileToken();
        verification = await api.requestPhoneVerification(phoneNumber, turnstileToken);
        resetSignupTurnstile();
        $("#signupStatus").textContent = "A verification code was sent. Enter the newest code below.";
        $("#signupPhoneCode").value = "";
        $("#signupPhoneCode").focus({ preventScroll: true });
    } catch (error) {
        if (error.status === 409) {
            setSignupStep(SIGNUP_STEP.phone);
            openSignInSheet({ message: ACCOUNT_EXISTS_MESSAGE });
            return;
        }
        reportTurnstileFailure(error);
        $("#signupStatus").textContent = userMessage(error, "Could not send another code.");
    } finally {
        setButtonLoading(button, false);
        if (verification) renderSignupCodeSession(verification, phoneNumber);
        else startResendCountdown(button, null, "signupResendTimer");
    }
}

// Sign-up comes back after a reload. Android often discards a background tab
// while the person reads the text, and Back leaves the page; both used to
// start again at the age screen. Kept in this tab's sessionStorage (Chrome can
// bring it back with a reopened tab) from the phone step on: the step's name,
// the typed fields, the school's id and name, and until when the number stays
// approved, with its phone proof (only usable for that number, inside that
// approval, and already as sensitive as the "verified" mark; without it a
// reload would need a new text). Never the code, the photo, contacts or a
// passkey. Under 13 (a parent's approval) and a chosen college major start
// over, as before. Every
// sign-in and sign-out clears it, so the next person in this tab starts empty.
const SIGNUP_DRAFT_KEY = "valid:signup-draft:v2";
const SIGNUP_DRAFT_MAX_AGE_MS = 30 * 60 * 1000;
const SIGNUP_DRAFT_FIELDS = ["signupAge", "signupGrade", "signupPhone", "signupFirstName", "signupLastName", "signupUsername", "signupGender"];
// The server keeps a passkey challenge 5 minutes from when it was issued.
const SIGNUP_HELD_CREDENTIAL_MS = 3 * 60 * 1000;
// How long an approved number stays approved when the server's answer does
// not say: the shortest production has used (120 s, until 2026-12-16).
const SIGNUP_APPROVAL_FALLBACK_MS = 120 * 1000;

function signupStepName(index) {
    return Object.keys(SIGNUP_STEP).find((name) => SIGNUP_STEP[name] === index) || null;
}

function signupDraftVersion() {
    return document.querySelector('meta[name="valid-app-version"]')?.content || "";
}

// Until when (this device's clock) the number stays approved: the server's
// own lifetime (expires_at − last_check_at, one clock), never past its
// expires_at as this clock reads it.
function signupApprovedUntil(verification) {
    const expires = Date.parse(verification?.expires_at || "");
    const lifetime = expires - Date.parse(verification?.last_check_at || "");
    const left = expires - Date.now();
    const known = [lifetime, left].filter((ms) => Number.isFinite(ms) && ms > 0);
    return Date.now() + (known.length ? Math.min(...known) : SIGNUP_APPROVAL_FALLBACK_MS);
}

// The phone proof the code confirm answered (signup_proof), or null when the
// server gave none (one from before phone proofs): then sign-up completes
// without it, as before.
function signupPhoneProofFrom(verification) {
    const proof = verification?.signup_proof;
    return typeof proof === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(proof) ? proof : null;
}

function clearSignupDraft() {
    try { sessionStorage.removeItem(SIGNUP_DRAFT_KEY); } catch (_) { /* Nothing stored. */ }
}

function saveSignupDraft() {
    if (demoMode) return;
    const step = state.signupStep;
    const phone = signupPhoneDigits($("#signupPhone").value);
    if (step < SIGNUP_STEP.phone || step > SIGNUP_STEP.passkey || state.signupAccountCreated
        || !state.signupSelectedSchool?.id || !(Number($("#signupAge").value) >= 13)
        || Object.keys(signupParity?.profileExtras() || {}).length) {
        clearSignupDraft();
        return;
    }
    const verified = state.signupPhoneVerified && state.signupVerifiedPhone === phone;
    const draft = {
        version: signupDraftVersion(),
        savedAt: Date.now(),
        // The code step only once its text was really sent.
        step: signupStepName(step === SIGNUP_STEP.code && state.signupCodeSentTo !== phone ? SIGNUP_STEP.phone : step),
        fields: Object.fromEntries(SIGNUP_DRAFT_FIELDS.map((id) => [id, $(`#${id}`).value])),
        school: { id: state.signupSelectedSchool.id, name: String(state.signupSelectedSchool.name || "") },
        verifiedPhone: verified ? phone : null,
        verifiedUntil: verified ? state.signupVerifiedUntil || 0 : 0,
        phoneProof: verified ? state.signupPhoneProof || null : null,
        resendAvailableAt: state.signupResendAvailableAt || null,
        resumeStep: signupStepName(state.signupResumeStep),
    };
    try { sessionStorage.setItem(SIGNUP_DRAFT_KEY, JSON.stringify(draft)); } catch (_) { /* This page keeps it in memory. */ }
}

function takeSignupDraft() {
    if (demoMode) return null;
    let draft = null;
    try { draft = JSON.parse(sessionStorage.getItem(SIGNUP_DRAFT_KEY) || "null"); } catch (_) { /* Start over. */ }
    const age = Date.now() - Number(draft?.savedAt);
    const step = SIGNUP_STEP[draft?.step];
    const usable = draft && typeof draft === "object"
        && draft.version === signupDraftVersion()
        && age >= 0 && age < SIGNUP_DRAFT_MAX_AGE_MS
        && step >= SIGNUP_STEP.phone && step <= SIGNUP_STEP.passkey
        && draft.school?.id && draft.fields && typeof draft.fields === "object"
        && Number(draft.fields.signupAge) >= 13;
    if (!usable) {
        clearSignupDraft();
        return null;
    }
    return draft;
}

function resumeSignupDraft(draft) {
    for (const id of SIGNUP_DRAFT_FIELDS) {
        if (typeof draft.fields[id] === "string") $(`#${id}`).value = draft.fields[id];
    }
    selectSignupAge($("#signupAge").value, { scroll: false });
    selectSignupGrade($("#signupGrade").value);
    selectSignupGender($("#signupGender").value);
    state.signupSelectedSchool = { id: draft.school.id, name: String(draft.school.name || "") };
    // The age's date of birth and the school-kind check live there (normally
    // loaded when the school is picked); the kind is looked up again.
    void loadSignupParity().then((module) => module.checkSchoolKind()).catch(() => null);
    const phone = signupPhoneDigits($("#signupPhone").value);
    if (draft.verifiedPhone && draft.verifiedPhone === phone && Date.now() < Number(draft.verifiedUntil)) {
        state.signupPhoneVerified = true;
        state.signupVerifiedPhone = phone;
        state.signupVerifiedUntil = Number(draft.verifiedUntil);
        state.signupPhoneProof = signupPhoneProofFrom({ signup_proof: draft.phoneProof });
    }
    // The photo is never kept: a passkey step comes back at the photo step,
    // so the person picks it again or skips it knowingly.
    const reached = (index) => (index === SIGNUP_STEP.passkey ? SIGNUP_STEP.photo : index);
    let step = reached(SIGNUP_STEP[draft.step]);
    let resumeStep = SIGNUP_STEP[draft.resumeStep] > SIGNUP_STEP.code ? reached(SIGNUP_STEP[draft.resumeStep]) : null;
    let approvalRanOut = false;
    if (step > SIGNUP_STEP.code && !state.signupPhoneVerified) {
        // The approval ran out while away: a new code, then back here.
        resumeStep ??= step;
        step = SIGNUP_STEP.phone;
        approvalRanOut = true;
    }
    state.signupResumeStep = resumeStep;
    if (step === SIGNUP_STEP.code) {
        state.signupCodeSentTo = phone;
        state.signupResendAvailableAt = draft.resendAvailableAt || null;
    }
    setSignupStep(step);
    if (approvalRanOut || (step === SIGNUP_STEP.phone && resumeStep)) {
        $("#signupStatus").textContent = "Your phone verification expired. Request a new code to finish signup. Your other details are still here.";
    }
    if (step === SIGNUP_STEP.code) {
        $("#signupCodeHint").textContent = `Sent to ${formatSignupPhone(phone)}`;
        startResendCountdown($("[data-signup-resend-code]"), state.signupResendAvailableAt, "signupResendTimer");
    }
}

function takeHeldSignupCredential(username) {
    const held = state.signupHeldCredential;
    state.signupHeldCredential = null;
    if (!held || held.username !== username || !(Date.now() - held.madeAt <= SIGNUP_HELD_CREDENTIAL_MS)) return null;
    return held;
}

function changeSignupPhone() {
    clearInterval(state.signupResendTimer);
    $("#signupPhoneCode").value = "";
    resetSignupTurnstile();
    setSignupStep(SIGNUP_STEP.phone);
}

// PasskeySetupView: "Create passkey" makes the passkey and the account in one
// step (the web account is created with its passkey), then "Your account is
// secured" moves on by itself after 1.5 s.
async function createAccount(event) {
    event.preventDefault();
    if (state.signupStep !== SIGNUP_STEP.passkey) {
        // Enter in a field submits the form: treat it as that step's Continue.
        const next = $(`[data-signup-step="${state.signupStep}"] [data-signup-next]:not(.hidden)`);
        if (next && !next.disabled) advanceSignup(next);
        return;
    }
    if (state.signupCompletionUncertain || state.signupAccountCreated) return;
    // Too many tries (429 with Retry-After): wait it out without sending.
    if (state.signupRetryAt > Date.now()) {
        $("#signupStatus").textContent = state.signupRetryMessage;
        return;
    }
    const form = event.currentTarget;
    const button = $("#signupCreatePasskey");
    // Resumed after a reload: the module the draft started loading.
    if (!signupParity) await loadSignupParity().catch(() => null);
    const dateOfBirth = dateOfBirthFromAge($("#signupAge").value);
    if (!dateOfBirth) {
        $("#signupStatus").textContent = "Choose your age and complete parent approval if required.";
        return;
    }
    const username = $("#signupUsername").value.trim().toLowerCase();
    const signupPhone = signupPhoneDigits($("#signupPhone").value);
    if (!demoMode && (!state.signupPhoneVerified || state.signupVerifiedPhone !== signupPhone)) {
        setSignupStep(SIGNUP_STEP.phone);
        $("#signupStatus").textContent = "Verify your phone number before creating your account.";
        return;
    }
    const school = state.signupSelectedSchool;
    if (!school?.id) {
        setSignupStep(SIGNUP_STEP.school);
        $("#signupStatus").textContent = "Choose your school before continuing.";
        return;
    }
    const gradeProblem = signupParity?.gradeProblem();
    if (gradeProblem) {
        setSignupStep(SIGNUP_STEP.grade);
        $("#signupStatus").textContent = gradeProblem;
        return;
    }
    const profilePicture = state.signupPhotoFile;
    let credential = null;
    let credentialMadeAt = 0;
    const submitButtons = [...form.querySelectorAll("button[type=submit]")];
    submitButtons.forEach((candidate) => { candidate.disabled = true; });
    setButtonLoading(button, true, "Creating passkey...");
    $("#signupStatus").textContent = "";
    try {
        const profile = {
            first_name: $("#signupFirstName").value.trim(),
            last_name: $("#signupLastName").value.trim(),
            date_of_birth: dateOfBirth,
            gender: $("#signupGender").value,
            school_id: school.id,
            grade: $("#signupGrade").value,
            username,
            profile_picture_filename: null,
            ...signupParity?.profileExtras(),
            ...(parentApprovalFor($("#signupAge").value) ? { parental_approval_token: parentApproval.token } : {}),
        };
        if (demoMode) {
            api.saveSession(await api.demoSignup({ profile, school_name: school.name }));
        } else {
            const authorize = authAttempt(api);
            const smsOptIn = state.config?.enable_sms_opt_in_prompt === true
                ? { smsOptedIn: $("#signupSmsOptInBox").checked, smsOptInRespondedAt: new Date().toISOString() }
                : {};
            const complete = (made) => completeSignupSafely(api, {
                ...made,
                phoneNumber: signupPhone,
                ...(state.signupPhoneProof ? { phoneProof: state.signupPhoneProof } : {}),
                deviceInstallationId: deviceInstallationId(),
                idempotencyKey: crypto.randomUUID(),
                profile,
                ...(state.inviteToken ? { inviteToken: state.inviteToken } : {}),
                ...smsOptIn,
            });
            // The passkey saved before the approval ran out is sent again: no
            // second passkey prompt, and no unused passkey left on the phone.
            const held = takeHeldSignupCredential(username);
            credential = held?.credential || await createSignupPasskey(api, username);
            credentialMadeAt = held?.madeAt || Date.now();
            try {
                await authorize(() => complete(credential));
            } catch (error) {
                if (!held || error.code !== "passkey_challenge_invalid") throw error;
                // Its challenge ran out (5 minutes): the next tap makes a new passkey.
                $("#signupStatus").textContent = PASSKEY_SETUP_NOT_COMPLETED_MESSAGE;
                return;
            }
        }
        state.signupAccountCreated = true;
        // A phone can discard this tab between passkey success and Let's Go.
        // Only this entry resumes Play. Navigation replaces it and no signup draft survives.
        try { history.replaceState({ ...history.state, signupPlayFor: api.user.id }, ""); }
        catch { /* The welcome button still opens Play without history access. */ }
        clearSignupDraft();
        if (new URL(location.href).searchParams.get('quiz') === 'rankings') {
            // Keep the signup confirmation immediate. Only the quiz waits for its rating.
            const current = accountScope();
            const claim = import('./school-quiz.js')
                .then(({claimGuestElo}) => current() && claimGuestElo(api, true))
                .catch(() => {})
                .finally(() => { if (quizSignupClaim === claim) quizSignupClaim = null; });
            quizSignupClaim = claim;
        }
        clearSignupInvite();
        state.signupPhotoUpload = profilePicture
            ? api.uploadProfilePicture(api.user.id, profilePicture).then(() => true, () => false)
            : Promise.resolve(true);
        state.signupContactUpload = startSignupContactUpload();
        $("#signupPasskeyExplainer").classList.add("hidden");
        $("#signupPasskeyDone").classList.remove("hidden");
        $(".signup-back-button").classList.add("hidden");
        successHaptic();
        setTimeout(() => {
            if (state.signupAccountCreated && state.signupStep === SIGNUP_STEP.passkey) setSignupStep(SIGNUP_STEP.welcome);
        }, 1500);
    } catch (error) {
        if (error?.code === "auth_superseded") return;
        reportAuthFailure(error);
        if (needsPhoneReverification(error)) {
            state.signupPhoneVerified = false;
            state.signupPhoneProof = null;
            state.signupVerifiedPhone = null;
            state.signupResumeStep = SIGNUP_STEP.passkey;
            // Only "expired" gives the passkey's challenge back; after "not
            // verified" it is spent, so the next tap makes a new passkey.
            if (credential && error.code === "phone_verification_expired") {
                state.signupHeldCredential = { credential, username, madeAt: credentialMadeAt };
            }
            $("#signupPhoneCode").value = "";
            setSignupStep(SIGNUP_STEP.phone);
            $("#signupStatus").textContent = "Your phone verification expired. Request a new code to finish signup. Your other details are still here.";
            return;
        }
        if (/not your parent/.test(String(error?.detail || error?.message || ""))) {
            setSignupStep(SIGNUP_STEP.phone);
            $("#signupStatus").textContent = "Use your own phone number, not your parent's.";
            return;
        }
        const gradeRefusal = signupParity?.gradeRefusal(error);
        if (gradeRefusal) {
            setSignupStep(SIGNUP_STEP.grade);
            $("#signupStatus").textContent = gradeRefusal;
            return;
        }
        if (error.status === 429 && error.retryAfterSeconds) {
            // The completion limits refuse before the challenge is spent: the
            // same passkey is sent again once the wait is over.
            if (credential) state.signupHeldCredential = { credential, username, madeAt: credentialMadeAt };
            state.signupRetryAt = Date.now() + error.retryAfterSeconds * 1000;
            state.signupRetryMessage = userMessage(error, "Could not create your account.");
        }
        state.signupCompletionUncertain = error.code === 'signup_result_unknown';
        $('#signupRecoverAccount').classList.toggle('hidden', !state.signupCompletionUncertain);
        $("#signupStatus").textContent = userMessage(error, "Could not create your account.");
        showAuthBrowserHelp(error, true);
    } finally {
        setButtonLoading(button, false);
        submitButtons.forEach((candidate) => { candidate.disabled = state.signupCompletionUncertain; });
    }
}

// OnboardingCompletionView "Let's Go!": into the app on Play, then the
// notifications ask, Friends & Classmates and Invite.
async function finishSignupOnboarding(button) {
    if (!state.signupAccountCreated || state.signupFinishing) return;
    state.signupFinishing = true;
    button.disabled = true;
    void preloadNotificationSoftPrompt();
    const photoSaved = await (state.signupPhotoUpload || Promise.resolve(true));
    resetSignupForm();
    closeSignedOutRoot();
    state.postAuthLanding = "play";
    try {
        await showSignedIn();
    } finally {
        state.signupFinishing = false;
        button.disabled = false;
    }
    if (!api.user?.id) return;
    if (state.activePanel !== "play") switchPanel("play", { historyMode: "replace", restoreScroll: false });
    if (!photoSaved) showToast("Welcome! Add your photo from Profile when you're ready.");
    void runPostAuthSheets({ reason: "signup" });
}

function resetSignupForm() {
    clearSignupDraft();
    clearEarlyChallenge();
    state.signupHeldCredential = null;
    state.signupRetryAt = 0;
    state.signupResumeStep = null;
    state.signupVerifiedUntil = 0;
    state.signupCodeSentTo = null;
    state.signupResendAvailableAt = null;
    $("#signupForm").reset();
    selectSignupAge(0, { scroll: false });
    signupParity?.reset();
    resetParentApproval();
    selectSignupGrade("");
    selectSignupGender("");
    state.signupPhoneVerified = false;
    state.signupPhoneProof = null;
    state.signupVerifiedPhone = null;
    state.signupAccountCreated = false;
    state.signupUsernameChecked = null;
    clearInterval(state.signupResendTimer);
    resetSignupSchoolPicker();
    resetSignupPhotoPreview();
}

// Warm the optional notification sheet on eligible surfaces. Its Allow
// button still calls the browser synchronously inside the user's tap.
let notificationSoftPrompt = null;
let notificationSoftPromptLoad = null;

function preloadNotificationSoftPrompt() {
    if (notificationSoftPrompt !== null) return Promise.resolve(notificationSoftPrompt);
    notificationSoftPromptLoad ||= import("./notification-soft-prompt.js")
        .then(module => {
            module.configureNotificationSoftPrompt((demoMode && demoNotificationBridge()) || chatNotificationBridge);
            notificationSoftPrompt = module;
        })
        // A failed import is forgotten: this ask goes straight to the browser,
        // and the next one fetches the module again.
        .catch(() => { notificationSoftPromptLoad = null; })
        .then(() => notificationSoftPrompt || false);
    return notificationSoftPromptLoad;
}

async function askForNotificationsAfterAuth(reason) {
    // iPhone Safari has no Web Push outside the Home Screen app: show the
    // install steps once, after sign-up.
    if (!webPushSupported() && iosInstallAvailable()) {
        if (reason === "signup") await openIOSInstallAfterSignup();
        return;
    }
    await refreshWebPushStatus().catch(() => null);
    if (state.webPushSubscription && state.webPushRegistrationState === "on") return;
    const softPrompt = await preloadNotificationSoftPrompt();
    if (softPrompt) {
        try {
            await softPrompt.askForNotifications({ reason });
            return;
        } catch (_) { /* Fall back to the browser prompt below. */ }
    }
    if (webPushSupported() && Notification.permission === "default") await enableWebPushFromPrompt();
}

const IOS_INSTALL_AFTER_SIGNUP_KEY = "valid:ios-install-after-signup";

async function openIOSInstallAfterSignup() {
    try {
        if (localStorage.getItem(IOS_INSTALL_AFTER_SIGNUP_KEY) === "1") return;
        localStorage.setItem(IOS_INSTALL_AFTER_SIGNUP_KEY, "1");
    } catch (_) { /* Shown once in this page. */ }
    try {
        const { openIOSInstallSheet } = await import("./ios-install.js");
        await new Promise((resolve) => openIOSInstallSheet({ onClose: () => {
            try { localStorage.setItem(IOS_INSTALL_SHOWN_KEY, String(Date.now())); } catch (_) { /* Shown again next time. */ }
            renderFeedNotificationPrompt();
            resolve();
        } }));
    } catch (_) { /* The Feed card still offers the steps. */ }
}

// Waits for other sheets (passkey offer, deletion notice) before the next.
async function waitForNoOpenDialog(timeoutMs = 20_000) {
    const startedAt = Date.now();
    while ($("dialog[open]") && Date.now() - startedAt < timeoutMs) {
        await new Promise((resolve) => setTimeout(resolve, 300));
    }
}

// After sign-up and sign-in, as on iOS: notifications ask, then Friends &
// Classmates, then Invite Friends when contacts were picked.
async function runPostAuthSheets({ reason }) {
    if (state.postAuthSheetsRunning) return;
    state.postAuthSheetsRunning = true;
    const current = accountScope();
    const userId = api.user?.id;
    try {
        await waitForNoOpenDialog();
        await askForNotificationsAfterAuth(reason);
        if (!userId || api.user?.id !== userId) return;
        await waitForNoOpenDialog();
        if (api.user?.id !== userId) return;
        // Day1MementoEntry: after the invite sheet when contacts were given, else after Friends.
        const entry = state.signupContactUpload || state.signupPickedContacts?.length ? "after_invite" : "after_friends";
        const { openFriendsClassmatesSheet } = await import("./signup/post-auth.js");
        if (!current()) return;
        await waitForNoOpenDialog();
        const roster = await openFriendsClassmatesSheet({
            api, state, current, $, demoMode, rememberContactAccounts, escapeHTML, initials, avatarMarkup, displayName,
            formatSignupPhone, createTrackedInvite, setButtonLoading, showToast, userMessage,
            apple:isAppleTouchDevice(), android:isAndroidDevice(), contactsHost, retryUpload: startSignupContactUpload,
        });
        if (!current()) return;
        if (roster) void resumeFirstPlay(roster, current);
        // Day1MementoFlow: once per account, right after sign-up's sheets.
        if (reason !== "signup" || !mementosOn() || state.config?.day1_memento_step_enabled !== true) return;
        await waitForNoOpenDialog();
        if (api.user?.id !== userId) return;
        const { offerDayOne } = await import("./memento/day-one.js");
        await offerDayOne({
            api, userId, entry, getInstallId: deviceInstallationId,
            isCurrent: () => api.user?.id === userId,
            openCamera: (day1) => openCamera({ day1 }),
        });
    } catch (error) {
        if (reason === "signup") console.warn("Day-one Memento step unavailable", error);
    } finally {
        state.postAuthSheetsRunning = false;
        state.signupPickedContacts = [];
    }
}

function promptForKey(key) {
    return TBH_PROMPTS.find((prompt) => prompt.key === key) || TBH_PROMPTS[0];
}

function normalizeReactionState(item) {
    if (!item) return;
    if (!Number.isFinite(Number(item.reaction_count))) item.reaction_count = Number(item.upvote_count || 0);
    if (!item.reaction_summary || typeof item.reaction_summary !== "object") item.reaction_summary = {};
    if (!("current_user_reaction" in item)) item.current_user_reaction = item.user_has_upvoted ? "legacy_agree" : null;
    if (!("can_react" in item)) item.can_react = true;
}

function dominantReaction(item) {
    normalizeReactionState(item);
    if (item.current_user_reaction) return REACTION_BY_TYPE.get(item.current_user_reaction);
    return Object.entries(item.reaction_summary)
        .filter(([type, count]) => REACTION_BY_TYPE.has(type) && Number(count) > 0)
        .sort(([leftType, leftCount], [rightType, rightCount]) => Number(rightCount) - Number(leftCount) || leftType.localeCompare(rightType))
        .map(([type]) => REACTION_BY_TYPE.get(type))[0] || null;
}

function tbhAuthorLine(item) {
    return tbhSenderLine(item, { safeGrade: senderGradeIsSafe(item.author_grade, state.classmates) });
}

function commentsEnabled() {
    return state.config?.enable_web_comments === true;
}

function commentBubbleMarkup() {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h12a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H9l-4.5 3 .8-3.7A3 3 0 0 1 4 13.5v-8Z"/></svg>`;
}

function commentControlMarkup(item, targetType, targetId) {
    if (!commentsEnabled() || !targetId) return "";
    const count = Math.max(0, Number(item.comment_count || 0));
    return `<button class="comment-count-button" type="button" data-comments-target="${escapeHTML(`${targetType}:${targetId}`)}" aria-label="Open ${count} comment${count === 1 ? "" : "s"}">${commentBubbleMarkup()}<span data-comment-count>${count}</span></button>`;
}

function commentDetailButtonMarkup(item, targetType, targetId, className) {
    if (!commentsEnabled() || !targetId) return "";
    const count = Math.max(0, Number(item.comment_count || 0));
    // FeedEngagementCountControl: 44pt icon, hairline divider, 40pt count in one capsule.
    return `<button class="engagement-count-button ${className}" type="button" data-comments-target="${escapeHTML(`${targetType}:${targetId}`)}" aria-label="Open ${count} comments">${commentBubbleMarkup()}<span class="reaction-divider" aria-hidden="true"></span><strong data-comment-count>${count}</strong></button>`;
}

let feedView = null;
let feedViewPromise = null;
let pendingFeedRender = false;

function prepareFeedView() {
    if (!feedViewPromise) {
        feedViewPromise = preloadRoute("feed").then((route) => {
            feedView = route.createFeedView({
                $, $$, state, api,
                searchModel: () => inboxSearchModule?.model || null,
                observeSearchPager: el => inboxSearchModule?.observeSearchPager(el),
                personalInboxFilters: PERSONAL_INBOX_FILTERS,
                reactionByType: REACTION_BY_TYPE,
                avatarMarkup, displayName, escapeHTML, formatGrade, relativeTime: rowTime,
                normalizeReactionState, dominantReaction, promptForKey, tbhAuthorLine, renderFeedFilters,
                tbhRequestsEnabled, renderTabBadges, formatVoterHint, personLink, showToast,
                commentControlMarkup, personalInboxUnreadCounts,
                askInbox: () => asksView,
                openStoryCamera: () => openCamera({ startsWithStory: true }),
                openPersonProfile: (person) => openClassmateProfile(person.user_id, person), offerAdds,
                isBlocked: repeatPartnerBlocked, isLocked: isFeedVoteLocked, schoolInvite, contactsHost,
                deliverWave: async entry => {
                    const route = await preloadCameraRoute();
                    return entry.current() && route.ensureView(chatsRouteContext()).deliverWave(entry);
                },
                hidesBlockedFeedRow, softHaptic, demoMode, reloadSchool: () => loadFeed(true), getForYou: () => forYouPromise,
                openChat: openChatFromElsewhere, openScreen: openDetailScreen, closeScreen: closeDetailScreen,
            });
            return feedView;
        }).catch((error) => {
            feedViewPromise = null;
            throw error;
        });
    }
    return feedViewPromise;
}

let commentsViewPromise = null;

function allCommentTargetItems(type, targetId) {
    const id = String(targetId);
    if (type === "poll") {
        return state.feedItems.filter((item) => String(item.question_answer_id) === id);
    }
    return [state.tbhInboxItems, state.tbhSentItems, state.schoolTbhItems]
        .flat()
        .filter((item) => String(item.activity_id) === id);
}

function updateCommentCount(type, targetId, delta) {
    const items = allCommentTargetItems(type, targetId);
    const current = Number(items[0]?.comment_count || 0);
    const next = Math.max(0, current + Number(delta || 0));
    items.forEach((item) => { item.comment_count = next; });
    const selector = `[data-comments-target="${CSS.escape(`${type}:${targetId}`)}"]`;
    $$(selector).forEach((button) => {
        const count = button.querySelector("[data-comment-count]");
        if (count) count.textContent = String(next);
        button.setAttribute("aria-label", `Open ${next} comment${next === 1 ? "" : "s"}`);
    });
    renderFeed();
}

function prepareCommentsView() {
    if (!commentsViewPromise) {
        commentsViewPromise = import("./comments/index.js").then(({ createCommentsView }) => createCommentsView({
            root: $("#commentsRoot"), api, openReactorList, getUser: () => api.user, getProfile: () => state.profile || api.user,
            escapeHTML, avatarMarkup, relativeTime: shortRelativeTime, openDetailScreen, closeDetailScreen, showToast,
        })).catch((error) => {
            commentsViewPromise = null;
            throw error;
        });
    }
    return commentsViewPromise;
}

async function openCommentsForTarget(type, targetId, { commentId = null, rootCommentId = null } = {}) {
    if (!targetId) return;
    if (!commentsEnabled()) await refreshConfig({ force: true });
    if (!commentsEnabled()) return void showToast("Comments aren't available right now. Try again soon.");
    const item = allCommentTargetItems(type, targetId)[0];
    const subject = type === "poll"
        ? item?.question_text || "Poll discussion"
        : item?.body || "TBH discussion";
    const view = await prepareCommentsView();
    await view.open({
        type,
        id: targetId,
        subject,
        onCountChange: (delta) => updateCommentCount(type, targetId, delta),
    }, { commentId, rootCommentId });
}

function openCommentsFromValue(value, options = {}) {
    const separator = String(value).indexOf(":");
    if (separator < 1) return;
    return openCommentsForTarget(String(value).slice(0, separator), String(value).slice(separator + 1), options);
}

function renderFeed() {
    if (feedView) {
        feedView.renderFeed();
        return tbhPages.sync();
    }
    if (pendingFeedRender) return;
    pendingFeedRender = true;
    void prepareFeedView().then((view) => {
        pendingFeedRender = false;
        view.renderFeed();
        tbhPages.sync();
    }, () => {
        // The route failed to load; the next render (a retry) tries again.
        pendingFeedRender = false;
    });
}

function renderFeedClassmateResults() {
    if (feedView) return feedView.renderFeedClassmateResults();
    void prepareFeedView().then((view) => view.renderFeedClassmateResults());
}

function renderFeedSkeleton(list = $("#feedList")) {
    list.innerHTML = Array.from({ length: 4 }, (_, index) => `<article class="feed-card feed-skeleton" aria-hidden="true">
        <span class="skeleton-block skeleton-avatar"></span>
        <span class="skeleton-copy"><i></i><i></i><i></i></span>
        <span class="skeleton-block skeleton-reaction"></span>
    </article>`).join("");
}

// FeedView+Header.searchBar: each side's filters leave while you search. A
// classmate picked from the results filters School, so its chips come back.
function renderFeedFilters() {
    const searching = Boolean(state.feedSearch.trim());
    $("#personalInboxControls").classList.toggle("hidden", state.feedType !== "personal" || searching);
    $("#schoolFeedControls").classList.toggle("hidden", state.feedType !== "school" || (searching && state.feedSearch !== state.feedPickedClassmate));
}

function selectFeedClassmate(classmateId) {
    const classmate = state.feedClassmateResults.find((item) => String(item.user_id) === String(classmateId));
    if (!classmate) return;
    const name = displayName(classmate);
    state.feedSearch = state.feedPickedClassmate = name;
    $("#feedSearch").value = name;
    state.feedType = "school";
    state.myVotesOnly = false;
    state.schoolFeedContent = "all";
    $$("[data-feed]").forEach((button) => button.classList.toggle("active", button.dataset.feed === "school"));
    renderFeedFilters();
    loadFeed(true);
}

function scheduleFeedSearch() {
    clearTimeout(state.feedSearchTimer);
    const query = state.feedSearch.trim();
    const generation = ++state.feedSearchGeneration;
    if (query.length < 2) {
        state.feedClassmateResults = [];
        renderFeed();
        if (state.feedAppliedSearch) loadFeed(true);
        return;
    }
    state.feedSearchTimer = setTimeout(async () => {
        const classmates = (await api.getClassmates(api.user.id, query, 10).catch(() => []))
            .filter((classmate) => displayName(classmate).toLowerCase().includes(query.toLowerCase()))
            .sort((first, second) => {
                const firstName = displayName(first).toLowerCase();
                const secondName = displayName(second).toLowerCase();
                return Number(secondName.startsWith(query.toLowerCase())) - Number(firstName.startsWith(query.toLowerCase())) || firstName.localeCompare(secondName);
            })
            .slice(0, 10);
        if (generation !== state.feedSearchGeneration || query !== state.feedSearch.trim()) return;
        state.feedClassmateResults = classmates;
        renderFeedClassmateResults();
        loadFeed(true);
    }, 280);
}

function selectedFeedItem() {
    return state.feedItems.find((item) => String(item.question_answer_id) === String(state.selectedFeedItemId));
}

function reactionItems(targetType, targetId) {
    if (targetType === "poll") {
        return state.feedItems.filter((item) => String(item.question_answer_id) === String(targetId));
    }
    return [state.tbhInboxItems, state.tbhSentItems, state.schoolTbhItems]
        .flat()
        .filter((item) => String(item.activity_id) === String(targetId));
}

function reactionSnapshot(item) {
    normalizeReactionState(item);
    return {
        reaction_count: Number(item.reaction_count || 0),
        reaction_summary: { ...item.reaction_summary },
        current_user_reaction: item.current_user_reaction || null,
    };
}

function patchReactionControls(targetType, targetId, item) {
    const target = `${targetType}:${targetId}`;
    const displayed = dominantReaction(item);
    const selected = REACTION_BY_TYPE.get(item.current_user_reaction);
    const count = Math.max(0, Number(item.reaction_count || 0));
    $$(`[data-reaction-control="${CSS.escape(target)}"]`).forEach((control) => {
        control.classList.toggle("selected", Boolean(selected));
        const picker = control.querySelector("[data-reaction-picker]");
        const emoji = picker?.querySelector("[aria-hidden='true']");
        if (emoji) {
            if (displayed) emoji.textContent = displayed.emoji;
            else emoji.innerHTML = uiIcon("smile");
        }
        if (picker) picker.setAttribute("aria-label", selected ? `Your reaction is ${selected.label}. Change reaction` : "React");
        const countButton = control.querySelector("[data-reactors]");
        if (countButton) {
            countButton.textContent = String(count);
            countButton.setAttribute("aria-label", `View ${count} reactions`);
        }
    });
}

function applyReactionState(targetType, targetId, next) {
    const items = reactionItems(targetType, targetId);
    items.forEach((item) => {
        item.reaction_count = Math.max(0, Number(next.reaction_count || 0));
        item.reaction_summary = { ...(next.reaction_summary || {}) };
        item.current_user_reaction = next.current_user_reaction ?? next.reaction_type ?? null;
        item.upvote_count = item.reaction_count;
        item.user_has_upvoted = Boolean(item.current_user_reaction);
    });
    if (items[0]) patchReactionControls(targetType, targetId, items[0]);
}

async function setReactionForTarget(target, reactionType) {
    const [targetType, targetId] = String(target).split(":");
    const item = reactionItems(targetType, targetId)[0];
    if (!item || item.can_react === false) return;
    const original = reactionSnapshot(item);
    const generation = Number(state.reactionMutationGeneration.get(target) || 0) + 1;
    state.reactionMutationGeneration.set(target, generation);
    applyReactionState(targetType, targetId, optimisticReactionState(original, reactionType));
    softHaptic();
    try {
        const response = targetType === "poll"
            ? reactionType
                ? await api.setFeedReaction(api.user.id, targetId, reactionType)
                : await api.removeFeedReaction(api.user.id, targetId)
            : reactionType
                ? await api.setFeedActivityReaction(api.user.id, targetId, reactionType)
                : await api.removeFeedActivityReaction(api.user.id, targetId);
        if (state.reactionMutationGeneration.get(target) !== generation) return;
        applyReactionState(targetType, targetId, {
            reaction_count: response.reaction_count,
            reaction_summary: response.reaction_summary,
            current_user_reaction: response.reaction_type,
        });
    } catch (_) {
        if (state.reactionMutationGeneration.get(target) !== generation) return;
        applyReactionState(targetType, targetId, original);
        showToast("Couldn't save reaction. Try again.");
    }
}

function openReactionPicker(target, anchor) {
    const [targetType, targetId] = String(target).split(":");
    const item = reactionItems(targetType, targetId)[0];
    if (!item || item.can_react === false) return;
    normalizeReactionState(item);
    state.reactorTarget = target;
    $("#reactionPickerOptions").innerHTML = FEED_REACTIONS.map((reaction) => `<button class="${item.current_user_reaction === reaction.type ? "selected" : ""}" type="button" data-select-reaction="${reaction.type}" aria-label="${reaction.label}" aria-pressed="${item.current_user_reaction === reaction.type}"><span aria-hidden="true">${reaction.emoji}</span><small class="visually-hidden">${reaction.label}</small></button>`).join("");
    const dialog = $("#reactionPickerDialog");
    if (dialog.open) dialog.close();
    dialog.show();
    const anchorRect = anchor?.getBoundingClientRect();
    if (anchorRect) {
        const pickerRect = dialog.getBoundingClientRect();
        const left = Math.max(8, Math.min(window.innerWidth - pickerRect.width - 8, anchorRect.right - pickerRect.width));
        const preferredTop = anchorRect.top - pickerRect.height - 8;
        const top = preferredTop >= 8 ? preferredTop : Math.min(window.innerHeight - pickerRect.height - 8, anchorRect.bottom + 8);
        setRuntimeStyles(dialog, { left: `${left}px`, top: `${Math.max(8, top)}px` });
    }
    softHaptic();
}

let showReactions;
function openReactorList(target, comment = null) {
    const [type, id] = String(target).split(":");
    const viewer = api.user?.id, current = accountScope();
    const valid = () => {
        if (!current() || (comment && !comment.current())) return false;
        const items = reactionItems(type, id);
        return !items.length || !items.every(hidesBlockedFeedRow);
    };
    showReactions ||= bindReactionLedger({
        dialog: $("#reactorListDialog"), list: $("#reactorList"), ensureBlocks: loadBlockedPeople, blocked: repeatPartnerBlocked,
        openProfile: openFeedRowProfile, reactions: REACTION_BY_TYPE, avatar: avatarMarkup, time: shortRelativeTime, esc: escapeHTML, offerAdds,
    });
    showReactions({ viewer, valid, read: comment?.read || ((offset, limit, cursor) => type === "poll"
        ? api.getFeedReactors(viewer, id, "", offset, limit, cursor)
        : api.getFeedActivityReactors(viewer, id, "", offset, limit, cursor)) });
}

function detailSendButton(type, id) {
    return `<button class="detail-send-button" type="button" data-send-content="${escapeHTML(`${type}:${id}`)}" aria-label="Send ${type === 'poll' ? 'poll' : 'TBH'}" ${id == null ? 'disabled' : ''}>${uiIcon('paperplane')}<span>Send</span></button>`;
}

async function sendContentLink(button) {
    const content = button.dataset.sendContent, [type, id] = content.split(':');
    // A poll's Messages button does what Send does, one link at a time between them.
    const buttons = $$('[data-send-content]').filter(item => item.dataset.sendContent === content);
    for (const item of buttons) item.disabled = true;
    try {
        const result = await api.createFeedShareLink(api.user.id, type, id);
        if (navigator.share) await navigator.share({ url: result.share_url });
        else { await navigator.clipboard.writeText(result.share_url); showToast('Link copied'); }
    } catch (error) {
        if (error.name !== 'AbortError') showToast(userMessage(error, 'Could not share. Please try again.'));
    } finally { for (const item of buttons) item.disabled = false; }
}

// "Question submitted by" avatar and lines. An anonymous question reads the
// same to its author, who also sees a private hint (question-attribution.js).
// A named author opens their profile; an anonymous one only once revealed.
function submitterAttributionContent(attribution, avatarURL, authorId) {
    const anonymous = attribution.kind === "anonymous";
    const name = anonymous ? ANONYMOUS_SUBMITTER_NAME : attribution.name;
    const hint = anonymous && attribution.viewerIsAuthor ? `<small class="submitter-author-hint" data-submitter-author-hint>${uiIcon("lock")}${AUTHOR_ANONYMITY_HINT}</small>` : "";
    const content = `${avatarMarkup({ first_name: anonymous ? "Anonymous" : name, profile_picture_url: anonymous ? "../assets/app/anonymous.webp" : avatarURL }, "attribution-avatar")}<span><small>Question submitted by</small><strong>${escapeHTML(name)}</strong>${hint}</span>`;
    return anonymous ? content : personLink({ id: authorId, name, picture: avatarURL }, content);
}

function questionSubmitterMarkup(item) {
    const attribution = feedQuestionAttribution(item, api.user?.id);
    if (attribution.kind === "none") return '';
    const content = submitterAttributionContent(attribution, item.question_submitted_by_profile_picture_url, item.question_submitted_by_user_id);
    return attribution.kind === "anonymous" && item.can_reveal_question_submitter ? `<button class="poll-submitter-row" data-reveal-question-submitter type="button">${content}<span class="submitter-reveal-label">Reveal</span></button>` : `<div class="poll-submitter-row">${content}</div>`;
}

async function revealQuestionSubmitter(button) {
    const item = selectedFeedItem();
    if (!item?.can_reveal_question_submitter || item.question_submitter_revealed) return;
    if (api.user?.subscribed_user !== true) return openGodModePitch();
    const remaining = Number(state.profile?.remaining_reveals || 0);
    const cost = Number(state.config?.full_reveal_aura_cost ?? DEFAULT_FULL_REVEAL_AURA_COST);
    if (remaining <= 0 && Number(state.profile?.aura_points || 0) < cost) return void alertSheet({ title: "Couldn't reveal this question", message: "You need another reveal or more aura to do that." });
    if (!await confirmSheet({
        title: "Reveal who made this question?",
        message: remaining > 0 ? freeRevealConfirmationMessage(remaining) : `Spend ${cost.toLocaleString()} aura to reveal the classmate who submitted it.`,
        confirmLabel: remaining > 0 ? "Use 1 Reveal" : `Spend ${cost.toLocaleString()} aura`,
    })) return;
    button.disabled = true;
    try {
        const result = await api.revealQuestionSubmitter(api.user.id, item.question_id);
        for (const match of state.feedItems.filter(candidate => String(candidate.question_id) === String(item.question_id))) Object.assign(match, {
            question_submitter_revealed: true, question_submitted_by_user_id: result.submitted_by_user_id,
            question_submitted_by_display_name: result.full_name, question_submitted_by_profile_picture_url: result.profile_picture_url,
        });
        clearOptimisticEarnedProfile();
        state.profile.remaining_reveals = Number(result.remaining_reveals || 0);
        state.profile.aura_points = Number(result.total_aura_points ?? state.profile.aura_points);
        renderProfileHeader(); renderProfilePanel(); renderFeed(); renderFeedDetail();
    } catch (error) { void alertSheet({ title: "Couldn't reveal this question", message: userMessage(error, "Please try again.") }); button.disabled = false; }
}

function renderFeedDetail() {
    const item = selectedFeedItem();
    if (!item) return;
    // Parked at startup: its rows are queried through the screen's own id below.
    mountUIRoot(document.querySelector("#feedDetailDialog"));
    const selectedName = item.selected_contact_name
        || item.voted_for_name
        || item.contact_name
        || (item.item_type === "received_vote" ? displayName(state.profile) : "Someone");
    const options = Array.isArray(item.presented_options) ? item.presented_options : [];
    const artworkURL = api.assetURL(item.image_url);
    // QuestionDetailToolbar: the voter line is the title, and there is none without a gender.
    $("#feedDetailDialog .detail-screen-header > strong").textContent = item.voter_gender ? formatVoterStatement(item) : "";
    // pollPage: the question and who asked it stay above the scroll, so a screenshot always has them. A nomination's is part of its card.
    const prompt = `<div class="feed-detail-prompt"><h3>${escapeHTML(item.question_text)}</h3>${item.is_nomination ? "" : questionSubmitterMarkup(item)}</div>`;
    $("#feedDetailQuestion").innerHTML = item.is_nomination ? "" : prompt;
    $("#feedDetailBody").innerHTML = `<article class="feed-detail-card">
        ${item.is_nomination ? prompt : ""}
        <div class="feed-detail-art-frame"><div class="feed-detail-art">${artworkURL ? mediaImageMarkup(artworkURL) : `<div class="artwork-placeholder"><img loading="lazy" decoding="async" src="../assets/app/pencil-clipboard.webp" alt=""><span>Image unavailable</span></div>`}</div></div>
        ${item.is_nomination ? `<div class="feed-nomination-card"><strong>${escapeHTML(selectedName)}</strong><p>got nominated${item.voter_gender ? ` by ${escapeHTML(formatVoterHint(item).replace(/^(from|by) /, ""))}` : item.voter_name ? ` by ${escapeHTML(item.voter_name)}` : ""}</p><span aria-hidden="true">🎉</span></div>` : options.length ? `<div class="feed-detail-options">${options.map((option, index) => {
            const name = option.name || option.contact_name || "Someone";
            const explicit = options.findIndex(candidate => candidate.is_selected === true);
            const selected = index === (explicit >= 0 ? explicit : options.findIndex(candidate => (candidate.name || candidate.contact_name) === selectedName));
            return `<div class="feed-detail-option ${selected ? "selected" : ""}">${pollChoiceAvatar(option, name, selected ? item.voted_for_profile_picture_url : null)}<strong>${escapeHTML(name)}</strong>${selected ? `<span class="feed-detail-selection-indicator" aria-label="Picked">👆</span>` : ""}</div>`;
        }).join("")}</div>` : `<div class="feed-detail-legacy-selection"><strong>Selected: ${escapeHTML(selectedName)}</strong><small>Options not available for this older vote</small></div>`}
    </article>`;
    $("#feedDetailEngagement").innerHTML = `<div class="detail-engagement-row">${feedView?.reactionControlMarkup(item, "poll", item.question_answer_id) || ""}${commentDetailButtonMarkup(item, "poll", item.question_answer_id, "feed-detail-comment-button")}${detailSendButton("poll", item.question_answer_id)}</div>`;
    renderFeedDetailShareRow(item);
    // QuestionDetailView: "Block the sender" whenever there is a sender who isn't you, named or not.
    $("#blockFeedSubmitterButton").classList.toggle("hidden", !item.question_submitted_by_user_id || String(item.question_submitted_by_user_id) === String(api.user?.id));
    // QuestionDetailRevealSenderButton: "Sent by …" takes the button's place once revealed.
    const revealButton = $("#revealFeedSenderButton");
    const personalVote = item.item_type === "received_vote";
    const canRevealThisVote = personalVote && !item.voter_name;
    revealButton.classList.toggle("hidden", !canRevealThisVote);
    const revealedSender = $("#feedDetailRevealedSender");
    revealedSender.classList.toggle("hidden", !(personalVote && item.voter_name));
    revealedSender.innerHTML = personalVote && item.voter_name ? personLink({ id: item.voter_id, name: item.voter_name, picture: item.voter_profile_picture_url },
        `${avatarMarkup({ first_name: item.voter_name, profile_picture_url: item.voter_profile_picture_url }, "row-avatar")}<strong>Sent by ${escapeHTML(item.voter_name)}</strong>`) : "";
    if (canRevealThisVote) {
        const remaining = Math.max(0, Number(state.profile?.remaining_reveals || 0));
        const auraCost = Math.max(0, Number(state.config?.full_reveal_aura_cost ?? DEFAULT_FULL_REVEAL_AURA_COST));
        const subscribed = api.user?.subscribed_user === true;
        const action = item.is_nomination ? "who nominated you" : "who sent this";
        const label = subscribed
            ? (remaining > 0 ? `Reveal ${action} (${remaining} remaining)` : `Reveal ${action} (${auraCost} aura)`)
            : `Get God Mode to Reveal ${action}`;
        revealButton.innerHTML = `<span>${escapeHTML(label)}</span>`;
        revealButton.disabled = subscribed && remaining === 0 && Number(state.profile?.aura_points || 0) < auraCost;
    }
    $("#feedDetailStatus").textContent = "";
}

const shareButtonLabel = (label) => `<span><b>Share on </b>${escapeHTML(label)}</span>`;

// SocialShareRowLayout: a wide "Share on Snapchat", then Instagram, TikTok and
// Messages as icons. Without Snapchat, Instagram is the wide one, and TikTok
// too when Messages is off.
function renderFeedDetailShareRow(item) {
    const showsSnapchat = state.config?.enable_share_on_snapchat !== false;
    const showsTikTok = state.config?.enable_share_on_tiktok === true;
    const showsMessages = state.config?.enable_share_on_imessage === true && (isAppleTouchDevice() || isAndroidDevice());
    const labels = { snapchat: "Snapchat", instagram: "Instagram", tiktok: "TikTok" };
    $$("#feedDetailDialog [data-share-feed-platform]").forEach((button) => {
        const platform = button.dataset.shareFeedPlatform;
        const visible = platform === "snapchat" ? showsSnapchat : platform === "tiktok" ? showsTikTok : true;
        const expanded = platform === "snapchat" || (!showsSnapchat && (platform === "instagram" || !showsMessages));
        button.classList.toggle("hidden", !visible);
        if (button.classList.contains("expanded") === expanded && button.childElementCount) return;
        button.classList.toggle("expanded", expanded);
        button.innerHTML = `${shareIconMarkup(platform)}${expanded ? shareButtonLabel(labels[platform]) : ""}`;
    });
    // QuestionDetailModel.shareViaMessages: what Send does, the poll's link alone in the share sheet.
    const messages = $("#feedDetailMessages");
    messages.classList.toggle("hidden", !showsMessages);
    messages.parentElement.classList.toggle("with-messages", showsMessages);
    messages.dataset.sendContent = `poll:${item.question_answer_id}`;
    messages.disabled = item.question_answer_id == null;
    messages.innerHTML ||= uiIcon("message-fill");
}

async function openFeedDetail(answerId) {
    const current = accountScope();
    await prepareFeedView();
    if (!current()) return;
    state.selectedFeedItemId = answerId;
    renderFeedDetail();
    openDetailScreen($("#feedDetailDialog"));
    $("#feedDetailDialog .feed-detail-content").scrollTop = 0;
}

function canvasBlob(canvas, type = "image/png", quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not render image.")), type, quality);
    });
}

let shareCardsPromise = null;

function shareCards() {
    shareCardsPromise ||= import("./share-cards.js").then((module) => {
        module.configureShareCards({ api, state, displayName, formatVoterDemographicsStatement });
        return module;
    }).catch((error) => {
        shareCardsPromise = null;
        throw error;
    });
    return shareCardsPromise;
}

// PollShareBranding.contentURL on iOS.
const POLL_SHARE_URL = "https://validapp.lol";
const POLL_SHARE_COPIES_LINK = new Set(["instagram", "tiktok"]);

async function copyShareLink(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (_) {
        const field = document.createElement("textarea");
        field.value = text;
        field.setAttribute("readonly", "");
        setRuntimeStyles(field, { position: "fixed", opacity: "0" });
        document.body.append(field);
        try {
            field.select();
            field.setSelectionRange(0, field.value.length);
            return document.execCommand("copy");
        } catch (_) {
            return false;
        } finally {
            field.remove();
        }
    }
}

function downloadShareFile(file) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function shareFeedItem(platform = "other") {
    const item = selectedFeedItem();
    if (item) return shareDetailImage(platform, item);
}

// Instagram and TikTok accept the PNG alone. A slow artwork fetch can outlive
// Safari's user activation, so a retry must hand off the same File on the tap.
// `reply`: an Ask Me message's share (shareAnonymousAnswer), else a poll's.
async function shareDetailImage(platform, item, reply = null) {
    const label = { snapchat: "Snapchat", instagram: "Instagram", tiktok: "TikTok" }[platform] || "your app";
    const imageOnly = POLL_SHARE_COPIES_LINK.has(platform);
    const button = $(reply ? `[data-share-anonymous="${platform}"]` : `[data-share-feed-platform="${platform}"]`);
    // One Ask Me share at a time, as on iPhone.
    const buttons = reply ? $$("[data-share-anonymous]") : [button];
    const status = $(reply ? "#anonymousAnswerStatus" : "#feedDetailStatus");
    const screen = status.closest(".detail-screen");
    const account = accountScope();
    const profileId = state.profile?.user_id;
    const answer = item.answer_text;
    const message = document.createElement("span");
    message.className = "ui-sheet-message";
    // A new share or a detail re-render replaces the marker. An old image
    // must never leave the page after a close, profile change or reply edit.
    const current = () => account() && profileId === state.profile?.user_id && status.contains(message)
        && !screen.classList.contains("hidden")
        && (reply ? selectedAnonymousQuestion() === item && item.answer_text === answer : selectedFeedItem() === item);
    const busy = (on) => {
        if (!button) return;
        buttons.forEach((each) => { each.disabled = on; });
        if (on) button.setAttribute("aria-busy", "true");
        else button.removeAttribute("aria-busy");
    };
    const finish = (text = "") => {
        status.classList.remove("share-progress");
        status.textContent = text;
    };
    status.classList.toggle("share-progress", Boolean(reply));
    status.replaceChildren(message);
    message.textContent = !reply ? `Creating poll photo for ${label}…` : reply.answer ? `Creating your reply image for ${label}…` : "Creating story…";
    busy(true);
    // Clipboard access must start within the original tap.
    const linkCopy = reply ? reply.linkCopy : imageOnly ? copyShareLink(POLL_SHARE_URL) : null;
    try {
        const cards = await shareCards();
        if (!current()) return;
        await cards.shareDetailImage(
            { item, reply, platform, label, imageOnly, linkCopy, pollURL: POLL_SHARE_URL },
            { current, busy, finish, status, message },
            { copyShareLink, downloadShareFile },
        );
    } catch (error) {
        if (current()) finish(error.name === "AbortError" ? "" : !reply
            ? "Could not create the poll photo. Please try again."
            : reply.answer ? "Could not create the reply image. Please try again." : "Could not create the story image.");
    } finally {
        busy(false);
    }
}

function freeRevealConfirmationMessage(remaining) {
    const left = Math.max(0, Number(remaining || 0) - 1);
    return `This uses 1 of your weekly reveals. You will have ${left} ${left === 1 ? "reveal" : "reveals"} left.`;
}

async function revealFeedSender() {
    const item = selectedFeedItem();
    if (!item || item.voter_name) return;
    if (api.user?.subscribed_user !== true) {
        openGodModePitch();
        return;
    }
    const button = $("#revealFeedSenderButton");
    const remaining = Math.max(0, Number(state.profile?.remaining_reveals || 0));
    const auraCost = Math.max(0, Number(state.config?.full_reveal_aura_cost ?? DEFAULT_FULL_REVEAL_AURA_COST));
    if (remaining === 0) {
        if (Number(state.profile?.aura_points || 0) < auraCost) {
            $("#feedDetailStatus").textContent = `You need ${auraCost.toLocaleString()} aura for another reveal.`;
            return;
        }
        openAuraSpend("reveal", item);
        return;
    }
    // QuestionDetailRevealConfirmations: a free reveal is spent only after "Use 1 Reveal".
    if (!await confirmSheet({
        title: "Reveal who sent this?",
        message: freeRevealConfirmationMessage(remaining),
        confirmLabel: "Use 1 Reveal",
    })) return;
    if (selectedFeedItem() !== item || item.voter_name) return;
    setButtonLoading(button, true, "Revealing...");
    $("#feedDetailStatus").textContent = "";
    try {
        const result = await api.revealSender(api.user.id, item.question_answer_id);
        applyFeedSenderReveal(item, result);
        showToast(`Revealed: ${result.full_name}`);
    } catch (error) {
        void alertSheet({ title: "Couldn't reveal who sent this", message: userMessage(error, "Please try again.") });
        setButtonLoading(button, false);
    }
}

function applyFeedSenderReveal(item, result) {
    item.voter_name = result.full_name;
    item.voter_id = result.voter_user_id ?? item.voter_id;
    item.voter_profile_picture_url = result.profile_picture_url;
    clearOptimisticEarnedProfile();
    if (state.profile) {
        state.profile.remaining_reveals = Number(result.remaining_reveals || 0);
        state.profile.aura_points = Number(result.total_aura_points ?? state.profile.aura_points ?? 0);
    }
    renderProfileHeader();
    renderProfilePanel();
    renderFeed();
    renderFeedDetail();
}

async function moderateFeedItem(action) {
    const item = selectedFeedItem();
    if (!item) return;
    // QuestionDetailModerationConfirmations.
    const sheets = {
        block: { title: PERSON_SAFETY_COPY.blockHiddenTitle, message: PERSON_SAFETY_COPY.blockHiddenSenderMessage, confirmLabel: PERSON_SAFETY_COPY.block, destructive: true },
        dismiss: { title: "Delete This Question?", message: "This question and its votes will be deleted from your Inbox and School Feed. It won't be reported or affect anyone else.", confirmLabel: "Delete" },
        report: {},
    };
    const sheet = sheets[action];
    if (!sheet) return;
    if (action === "report") {
        // Report this question: categories, then details; sent from the sheet.
        const flows = await safetyFlows();
        if (!flows) return;
        const { reportQuestion } = flows;
        if (!await reportQuestion({ api, viewerId: api.user.id, questionId: item.question_id, surface: "feed", userMessage })) return;
    } else if (!await confirmSheet(sheet)) return;
    try {
        if (action === "block") await api.blockQuestionSubmitter(api.user.id, item.question_id);
        else if (action === "dismiss") await api.dismissFeedQuestion(api.user.id, item.question_id);
        state.feedItems = state.feedItems.filter((candidate) => candidate.question_id !== item.question_id);
        state.selectedFeedItemId = null;
        closeDetailScreen($("#feedDetailDialog"));
        renderFeed();
        const successMessages = {
            block: "Submitter blocked",
            dismiss: "Question deleted",
            report: "Question reported",
        };
        showToast(successMessages[action]);
    } catch (error) {
        const fallbackMessages = {
            block: "Could not block this submitter.",
            dismiss: "Could not delete this question.",
            report: "Could not report this question.",
        };
        $("#feedDetailStatus").textContent = userMessage(error, fallbackMessages[action]);
    }
}

function isFeedVoteLocked() {
    const progress = state.classmatesStatus;
    return Boolean(progress?.lock_reasons?.includes("votes") && Number(progress.votes_cast || 0) < Number(progress.required_votes || 0));
}

// FeedVoteLockedView.swift: the unread count (not lifetime votes) picks the
// title, and the vote-alerts card offers notifications only here.
function renderFeedGate() {
    const locked = isFeedVoteLocked();
    $("#feedGateLock").classList.toggle("hidden", !locked);
    $("#feedUnlockedContent").classList.toggle("hidden", locked);
    if (!locked) {
        renderFeedNotificationPrompt();
        return;
    }
    const cast = Math.max(0, Number(state.classmatesStatus?.votes_cast || 0));
    const required = Math.max(0, Number(state.classmatesStatus?.required_votes || 0));
    const unread = personalInboxUnreadCounts().polls;
    const hasUnread = unread > 0;
    const votesText = required > 0 ? `${Math.min(cast, required)} / ${required} votes cast` : "";
    $("#feedGateLock").innerHTML = `<div class="feed-gate-screen">
        <article class="feed-gate-card">
            <span class="feed-gate-lock-symbol" aria-hidden="true">${uiIcon("lock-filled")}</span>
            ${hasUnread ? `<strong class="feed-gate-new-votes">${unread === 1 ? "1 NEW VOTE" : `${unread} NEW VOTES`}</strong>` : ""}
            <div class="feed-gate-copy">
                <h3>${hasUnread ? "You got voted for" : "Feed is locked"}</h3>
                <p>${hasUnread ? "See what people are saying." : "Answer a few polls to see what everyone is saying."}</p>
            </div>
            ${votesText ? `<span class="feed-gate-votes-cast"><i aria-hidden="true"></i>${votesText}</span>` : ""}
            <button class="primary-button feed-gate-vote-button" type="button" data-vote-to-unlock>Vote now to unlock Feed</button>
        </article>
        <button class="feed-gate-notification feed-lock-alerts" type="button" data-enable-feed-notifications aria-label="Vote alerts">
            <span class="feed-lock-alerts-icon" aria-hidden="true">${uiIcon("bell-badge")}</span>
            <span class="feed-lock-alerts-copy"><strong>Vote alerts</strong><small>Know right away when someone picks you.</small></span>
            <span class="feed-lock-alerts-chevron" aria-hidden="true">${uiIcon("next")}</span>
        </button>
    </div>`;
    renderFeedNotificationPrompt();
    void refreshLockedUnreadVoteCount();
}

// FeedViewModel.refreshLockedUnreadVoteCount: the lock and the tab badge read
// the unread count, so load the first Inbox page without showing its rows.
let lockedUnreadRefresh = null;
let lockedUnreadRefreshedAt = 0;
async function refreshLockedUnreadVoteCount() {
    if (lockedUnreadRefresh || !api.user?.id || Date.now() - lockedUnreadRefreshedAt < 60_000) return;
    lockedUnreadRefreshedAt = Date.now();
    const userId = api.user.id;
    lockedUnreadRefresh = (async () => {
        try {
            const items = await api.getPersonalFeed(userId, 0, "");
            if (api.user?.id !== userId) return;
            state.personalFeedItems = Array.isArray(items) ? items.slice() : [];
            state.personalFeedHasMore = state.personalFeedItems.length >= PERSONAL_FEED_PAGE_SIZE;
            state.personalFeedLoaded = Date.now();
            renderTabBadges();
            if (isFeedVoteLocked()) renderFeedGate();
        } catch (_) { /* The lock keeps its last count. */ }
    })();
    try { await lockedUnreadRefresh; } finally { lockedUnreadRefresh = null; }
}

// FeedVoteLockedView "Vote alerts" and the unlocked Feed card. A
// browser that blocked notifications keeps a card with the "How to turn on"
// steps; iPhone Safari gets the Home Screen steps.
function feedNotificationCardState() {
    const supported = webPushSupported();
    if (!supported) return iosInstallAvailable() && !iosInstallRecentlyShown() ? "install" : null;
    if (Notification.permission === "denied") return "blocked";
    if (state.webPushSubscription && state.webPushRegistrationState === "on") return null;
    if (state.webPushRegistrationState === "syncing") return "syncing";
    if (state.webPushRegistrationState === "error") return "error";
    return "ask";
}

function renderFeedNotificationPrompt() {
    const cardState = feedNotificationCardState();
    const copy = {
        install: ["Vote alerts", "Add Valid to your Home Screen to know when someone picks you.", "Add to Home Screen"],
        blocked: ["Notifications are blocked", "Allow notifications for Valid in your browser settings to know when someone picks you.", "How to turn on"],
        error: ["Vote alerts", "Know right away when someone picks you.", "Retry notifications"],
        syncing: ["Vote alerts", "Know right away when someone picks you.", "Finishing setup…"],
        ask: ["Vote alerts", "Know right away when someone picks you.", "Turn on"],
    }[cardState] || null;
    if (cardState === "ask") void preloadNotificationSoftPrompt();
    // iOS has no card on the unlocked Feed; only the vote lock carries one.
    const banner = $("#feedNotificationPrompt");
    if (banner) banner.classList.toggle("hidden", !copy);
    if (banner) banner.dataset.state = cardState || "";
    if (copy && banner) {
        banner.querySelector("strong").textContent = copy[0];
        banner.querySelector("small").textContent = copy[1];
        const button = banner.querySelector("button");
        button.textContent = copy[2];
        button.disabled = state.webPushBusy || cardState === "syncing";
    }
    for (const card of $$(".feed-gate-notification")) {
        card.classList.toggle("hidden", !copy);
        card.dataset.state = cardState || "";
        card.disabled = Boolean(copy) && (state.webPushBusy || cardState === "syncing");
        if (!copy) continue;
        card.querySelector("strong").textContent = copy[0];
        card.querySelector("small").textContent = copy[1];
        card.setAttribute("aria-label", cardState === "ask" || cardState === "error" ? "Vote alerts" : `${copy[0]}. ${copy[2]}`);
    }
}

// The card is a tap: the soft prompt (or the browser, as a fallback) is
// asked from inside it.
function handleFeedNotificationCard() {
    const cardState = feedNotificationCardState();
    if (cardState === "install") return openIOSInstall();
    if (cardState === "blocked") {
        void import("./chat/notification-nudge.js")
            .then(({ openNotificationHelpSheet }) => openNotificationHelpSheet())
            .catch(() => showToast("Allow notifications for Valid in your browser settings."));
        return;
    }
    if (cardState === "error" || state.webPushBusy) return toggleWebPush();
    if (notificationSoftPrompt) {
        void Promise.resolve(notificationSoftPrompt.askForNotifications({ reason: "feed" }))
            .catch(() => enableWebPushFromPrompt())
            .finally(renderWebPushStatus);
        return;
    }
    void enableWebPushFromPrompt().then((result) => {
        if (result?.subscribed) showToast("Notifications are on");
        else if (result?.permission === "denied") showToast("Notifications were not enabled.");
    });
}

const IOS_INSTALL_SHOWN_KEY = "valid:ios-install-shown-at";

function iosInstallAvailable() {
    return isAppleTouchDevice() && !isStandaloneApp();
}

function iosInstallRecentlyShown() {
    try { return Date.now() - Number(localStorage.getItem(IOS_INSTALL_SHOWN_KEY) || 0) < 7 * 86_400_000; }
    catch (_) { return false; }
}

async function openIOSInstall() {
    try {
        const { openIOSInstallSheet } = await import("./ios-install.js");
        openIOSInstallSheet({ onClose: () => {
            try { localStorage.setItem(IOS_INSTALL_SHOWN_KEY, String(Date.now())); } catch (_) { /* Shown again next time. */ }
            renderFeedNotificationPrompt();
        } });
    } catch (error) {
        showToast(userMessage(error, "In Safari, tap Share, then Add to Home Screen."));
    }
}

function renderIOSInstallRow() {
    if (!iosInstallAvailable()) return;
    const row = $("#installAppButton");
    row.querySelector("strong").textContent = "Add to Home Screen";
    row.querySelector("small").textContent = "Get notifications and open Valid like an app";
    row.classList.remove("hidden");
    renderProfileActionsVisibility();
}

async function refreshFeedGateStatus() {
    const current = accountScope();
    try {
        const status = await api.getClassmatesStatus(api.user.id);
        if (!current()) return;
        state.classmatesStatus = status;
        renderFeedGate();
    } catch (_) { /* Keep the last authoritative gate state. */ }
}

// Ask Me Received / Sent, its paging and Sent details, and Settings > Blocked's
// Hidden askers (app/asks/). Loaded with the inbox; `asksView` is the loaded
// module for the Feed's synchronous render.
let asksPromise = null;
let asksView = null;
function asks() {
    asksPromise ||= import("./asks/index.js").then(({ createAsks }) => (asksView = createAsks({
        getAPI: () => api,
        demoMode,
        getUserId: () => api?.user?.id || null,
        getInbox: () => state.anonymousInbox,
        getInboxView: () => ({
            personal: state.feedType === "personal", filter: state.personalInboxFilter, searching: Boolean(state.feedSearch.trim()),
            loaded: Boolean(state.personalFeedLoaded && state.anonymousInbox && state.tbhLoaded),
            // Ask a classmate's School row (FeedView+SchoolFeed.swift).
            schoolAll: state.feedType === "school" && state.schoolFeedContent === "all" && !state.myVotesOnly && !state.feedSearch.trim(),
            askMeOn: state.config?.enable_ngl_link !== false, hasSchool: Boolean(state.profile?.school_id),
        }),
        renderFeed, escapeHTML, avatarMarkup, relativeTime: rowTime,
        openScreen: (screen) => openDetailScreen(screen),
        closeScreen: (screen) => closeDetailScreen(screen),
        openProfile: (userId, preview) => openFeedRowProfile(userId, preview),
        getProfile: () => state.profile,
        openPlay: () => switchPanel("play"),
        onAuraEarned: (amount, source) => {
            if (!state.profile) return;
            state.profile.aura_points = Number(state.profile.aura_points || 0) + amount;
            protectOptimisticEarnedProfile(state.profile.aura_points, state.profile.current_streak, state.profile.streak_multiplier);
            renderProfileHeader();
            animateAuraChange(amount, source);
        },
        onAskSent: () => { if (state.feedType === "personal") void loadAnonymousInbox(); },
        // The Inbox's Ask Me card (asks/inbox-card.js).
        getConfig: () => state.config,
        shareStory: startAskStoryShare,
        drawStory: async (prompt, scale) => (await shareCards()).askStoryCanvas("instagram", prompt, scale),
        copyText: copyShareLink,
        onLinkChange: (link) => { state.askLink = link; renderAskLink(); },
        getLink: () => state.askLink, haptic: softHaptic,
        openLinkSettings: openAskLinkSettings,
        shareIconMarkup,
    }))).catch((error) => {
        asksPromise = null;
        throw error;
    });
    return asksPromise;
}

// The one-time Ask Me prompt (app/asks/prompt.js): loaded only when the
// cheap checks (prompt-model.js mayBeDue) pass, or for its push.
let askMePromptPromise = null;
function askMePrompt() {
    askMePromptPromise ||= import("./asks/prompt.js").then(({ createAskMePrompt }) => createAskMePrompt({
        getAPI: () => api, demoMode, getUserId: () => api?.user?.id || null, getUser: () => api?.user || null,
        getUsername: () => state.profile?.username || api?.user?.username || "", getConfig: () => state.config,
        isBusy: votesAreInWouldCover,
        openScreen: (screen) => openDetailScreen(screen), closeScreen: (screen) => closeDetailScreen(screen),
        shareStory: startAskStoryShare,
        onLinkChange: (link) => {
            state.askLink = link;
            if (!$("#askLinkSection").classList.contains("hidden")) renderAskLink();
            asksView?.syncAskLink(link);
        },
        shareIconMarkup, escapeHTML,
    })).catch((error) => {
        askMePromptPromise = null;
        throw error;
    });
    return askMePromptPromise;
}

function offerAskMePrompt() {
    if (!api?.user?.id || api.user.deletion_requested_at || !state.config) return;
    void import("./asks/prompt-model.js").then(({ mayBeDue }) => {
        let storage = null;
        try { storage = localStorage; } catch (_) { /* Not remembered: the check below still runs. */ }
        // The demo account signs up today; ?askprompt= makes it yesterday (asks/prompt-demo.js).
        const createdAt = demoMode && new URLSearchParams(location.search).has("askprompt") ? new Date(Date.now() - 86_400_000).toISOString() : api.user?.created_at;
        if (!mayBeDue({ userId: api.user?.id, createdAt, config: state.config, storage })) return;
        return askMePrompt().then((prompt) => prompt.maybeOffer());
    }).catch(() => null);
}

function renderAnonymousInbox() {
    renderFeed();
}

let anonymousInboxAt = 0;
function loadAnonymousInbox(options) {
    return trackInboxRead("asks", readAnonymousInbox(options));
}

/** `quiet`: for the profile's New card, whichever feed is picked; a failure says nothing. */
async function readAnonymousInbox({ quiet = false } = {}) {
    const generation = ++state.anonymousInboxGeneration;
    const fresh = () => generation === state.anonymousInboxGeneration && (quiet || state.feedType === "personal");
    try {
        const view = await asks();
        if (!fresh()) return;
        const inbox = await view.load();
        if (!fresh()) return;
        state.anonymousInbox = inbox;
        anonymousInboxAt = Date.now();
        renderAnonymousInbox();
    } catch (error) {
        if (!fresh()) return;
        if (error.status === 404) {
            state.anonymousInbox = null;
            anonymousInboxAt = Date.now();
            renderFeed();
        } else if (!quiet) {
            $("#feedStatus").textContent = userMessage(error, "Could not load anonymous messages.");
        }
    }
}

const tbhPages = createTbhPages({
    $, state, api: () => api, enabled: tbhRequestsEnabled, locked: isFeedVoteLocked,
    render: renderFeed, renderGive: renderGiveTbhList,
});

function loadTbhContent() {
    return trackInboxRead("tbhs", readTbhContent());
}

async function readTbhContent() {
    if (!tbhRequestsEnabled() || !api.user?.id) {
        tbhPages.clear();
        state.tbhPendingRequests = [];
        state.tbhInboxItems = [];
        state.tbhSentItems = [];
        state.schoolTbhItems = [];
        state.tbhLoaded = true;
        renderFeed();
        return;
    }
    tbhPages.reset();
    const generation = ++state.tbhGeneration, current = accountScope();
    const fresh = () => current() && generation === state.tbhGeneration && tbhRequestsEnabled();
    const removing = new Set(state.tbhRemoving);
    // FeedCoordinator.loadTbhResponses: one /tbh-overview read; the four surfaces
    // one by one only when it fails (an older server, a rolling deploy).
    const overview = await api.getTbhOverview(api.user.id, state.schoolFeedSort).catch(() => null);
    if (!fresh()) return;
    const results = overview
        ? [overview.pending, overview.inbox, overview.sent, overview.school_feed].map((value) => (value ? { status: "fulfilled", value } : { status: "rejected" }))
        : await Promise.allSettled([
            api.getPendingTbhRequests(api.user.id),
            api.getTbhInbox(api.user.id),
            api.getSentTbhs(api.user.id),
            api.getTbhSchoolFeed(api.user.id, state.schoolFeedSort),
        ]);
    if (!fresh()) return;
    const [pending, inbox, sent, school] = results;
    if (school.status === "fulfilled") state.schoolTbhItems = school.value.items || [];
    const publicById = new Map(state.schoolTbhItems.map((item) => [String(item.id), item]));
    const mergePublicReaction = (item) => {
        const publicItem = publicById.get(String(item.id));
        if (!publicItem || item.activity_id) return item;
        return { ...item,
            activity_id: publicItem.activity_id,
            reaction_count: publicItem.reaction_count,
            reaction_summary: publicItem.reaction_summary,
            current_user_reaction: publicItem.current_user_reaction,
            can_react: publicItem.can_react,
        };
    };
    if (pending.status === "fulfilled") {
        const now = Date.now();
        state.tbhPendingRequests = (pending.value.items || []).filter((item) => !removing.has(item.id)
            && (!item.snoozed_until || Date.parse(item.snoozed_until) <= now));
    }
    if (inbox.status === "fulfilled") state.tbhInboxItems = (inbox.value.items || []).map(mergePublicReaction);
    if (sent.status === "fulfilled") state.tbhSentItems = (sent.value.items || []).map(mergePublicReaction);
    // When it was read; a failed read is asked again on the next profile visit.
    state.tbhLoaded = inbox.status === "fulfilled" ? Date.now() : true;
    tbhPages.start({ pending: pending.value, inbox: inbox.value, sent: sent.value }, mergePublicReaction, current);
    renderFeed();
    return inbox;
}

function selectedAnonymousQuestion() {
    return state.anonymousInbox?.questions?.find((question) => String(question.id) === String(state.selectedAnonymousQuestionId));
}

function renderAnonymousQuestionDialog() {
    const question = selectedAnonymousQuestion();
    if (!question) return;
    $("#anonymousQuestionBody").innerHTML = `<blockquote>${escapeHTML(question.body)}</blockquote><div>${uiIcon(question.sender_type === "valid_member" ? "shield-check" : question.sender_type === "snap_viewer" ? "camera-filled" : "person-question")}<strong>${escapeHTML(question.provenance_label)}</strong></div>`;
    const answered = question.status === "answered";
    const restricted = Boolean(state.askAccess && state.askAccess.status !== "allowed");
    $("#anonymousBlockButton").classList.toggle("hidden", question.sender_type !== "valid_member");
    $("#anonymousAnswerRestriction").classList.toggle("hidden", !restricted);
    // AnonymousQuestionDetailView: "Ask Me access removed" (banned) or "Ask Me access paused".
    $("#anonymousAnswerRestriction").innerHTML = restricted
        ? `<strong>${state.askAccess.status === "banned" ? "Ask Me access removed" : "Ask Me access paused"}</strong><span>${escapeHTML(state.askAccess.message || "You cannot reply through Ask Me right now.")}</span>`
        : "";
    $("#anonymousAnswerText").value = question.answer_text || "";
    $("#anonymousAnswerText").readOnly = false;
    $("#anonymousAnswerText").classList.toggle("hidden", restricted);
    $("#anonymousAnswerLabel").textContent = "Your reply";
    $("#anonymousAnswerLabel").classList.toggle("hidden", restricted);
    $("#anonymousAnswerButton").classList.toggle("hidden", restricted);
    $("#anonymousAnswerButton").dataset.label = answered ? "Update reply" : "Send reply";
    $("#anonymousAnswerButton").textContent = $("#anonymousAnswerButton").dataset.label;
    updateAnonymousAnswerButton();
    $("#copyAnonymousAskLink").classList.toggle("hidden", restricted);
    $("#anonymousAnswerShare").classList.toggle("hidden", restricted);
    $("#anonymousAnswerStatus").textContent = "";
    $("#anonymousAnswerStatus").classList.remove("share-progress");
}

function updateAnonymousAnswerButton() {
    const button = $("#anonymousAnswerButton");
    if (!button || button.getAttribute("aria-busy") === "true") return;
    button.disabled = !$("#anonymousAnswerText").value.trim();
}

function anonymousDraft() {
    return $("#anonymousAnswerText").value.trim().split(/\s+/).join(" ");
}

// AskInboxModel.shareStory: words not saved yet are saved first, and an empty
// box shares the question alone, to answer on the Story.
async function shareAnonymousAnswer(platform) {
    const question = selectedAnonymousQuestion();
    const share = asksView?.messageShare;
    if (!question || !share || askAccessRestricted()) return;
    const draft = anonymousDraft();
    const saving = Promise.resolve(!draft || draft === question.answer_text || saveAnonymousAnswer());
    const linkCopy = share.copyForShare(platform, saving);
    if (!await saving || selectedAnonymousQuestion() !== question) return;
    const handedOff = share.record(question, platform);
    return shareDetailImage(platform, question, {
        answer: draft && question.answer_text,
        linkCopy,
        linkCopied: () => share.linkCopied(platform),
        handedOff: (copied, file) => {
            handedOff();
            if (platform !== "snapchat") return;
            // Then the posting steps, over the picture just saved.
            Object.assign(state, { pendingAskStoryPlatform: platform, askStoryFile: file, askStoryShareURL: share.url() });
            openAskStoryInstructions(platform, copied, true);
        },
    });
}

async function openAnonymousQuestionDialog(questionId) {
    state.selectedAnonymousQuestionId = questionId;
    renderAnonymousQuestionDialog();
    openDetailScreen($("#anonymousQuestionDialog"));
    asksView?.messageShare.open();
    const question = selectedAnonymousQuestion();
    if (!question || question.opened_at) return;
    try {
        const updated = await api.openAnonymousQuestion(api.user.id, question.id);
        Object.assign(question, updated);
        renderAnonymousInbox();
        renderAnonymousQuestionDialog();
    } catch (error) {
        $("#anonymousAnswerStatus").textContent = userMessage(error, "Could not open this question.");
    }
}

/** Saves the reply in the box; true once the server has it. */
async function saveAnonymousAnswer() {
    const question = selectedAnonymousQuestion();
    const answerText = anonymousDraft();
    const button = $("#anonymousAnswerButton");
    const shares = $$("[data-share-anonymous]");
    if (!question || !answerText || shares.some((share) => share.disabled)) return false;
    setButtonLoading(button, true, "Sending reply…");
    shares.forEach((share) => { share.disabled = true; });
    $("#anonymousAnswerStatus").textContent = "";
    try {
        const updated = await api.answerAnonymousQuestion(api.user.id, question.id, answerText);
        Object.assign(question, updated);
        if (state.profile && updated.aura_points_earned) {
            state.profile.aura_points = Number(state.profile.aura_points || 0) + Number(updated.aura_points_earned);
            protectOptimisticEarnedProfile(
                state.profile.aura_points,
                state.profile.current_streak,
                state.profile.streak_multiplier
            );
            renderProfileHeader();
            animateAuraChange(Number(updated.aura_points_earned), button);
        }
        renderAnonymousInbox();
        renderAnonymousQuestionDialog();
        const confirmationButton = $("#anonymousAnswerButton");
        confirmationButton.textContent = "✓ Reply sent";
        clearTimeout(saveAnonymousAnswer.confirmationTimer);
        saveAnonymousAnswer.confirmationTimer = setTimeout(() => {
            if (String(state.selectedAnonymousQuestionId) !== String(question.id)) return;
            confirmationButton.textContent = "Update reply";
        }, 1200);
        refreshProfile();
        return true;
    } catch (error) {
        setButtonLoading(button, false);
        $("#anonymousAnswerStatus").textContent = userMessage(error, "Could not answer this question.");
        return false;
    } finally {
        shares.forEach((share) => { share.disabled = false; });
        updateAnonymousAnswerButton();
    }
}

async function handleAnonymousSafetyAction(action) {
    const question = selectedAnonymousQuestion();
    if (!question || !["report", "delete", "block"].includes(action)) return;
    // AnonymousQuestionDetailView: Remove from inbox (at once), Stop questions from this asker (a member only; no report), Report a safety issue.
    if (action === "report") {
        const flows = await safetyFlows();
        if (!flows) return;
        const { pickAskReportReason } = flows;
        const choice = await pickAskReportReason({ canBlockAccount: question.sender_type === "valid_member" });
        if (!choice) return;
        if (choice.reason) return void submitAnonymousReport(question, choice.reason);
    } else if (action === "block") {
        if (question.sender_type !== "valid_member" || !await confirmSheet({
            title: PERSON_SAFETY_COPY.stopAskerTitle, message: PERSON_SAFETY_COPY.stopAskerMessage,
            confirmLabel: PERSON_SAFETY_COPY.stopAskerConfirm, destructive: true,
        })) return;
    }
    try {
        if (action === "block") await api.blockAnonymousQuestion(api.user.id, question.id);
        else await api.deleteAnonymousQuestion(api.user.id, question.id);
        state.anonymousInbox.questions = state.anonymousInbox.questions.filter((item) => String(item.id) !== String(question.id));
        state.selectedAnonymousQuestionId = null;
        closeDetailScreen($("#anonymousQuestionDialog"));
        // iOS says nothing more: the question leaves and the screen closes.
        renderAnonymousInbox();
    } catch (error) {
        $("#anonymousAnswerStatus").textContent = userMessage(error, `Could not ${action} this question.`);
    }
}

// AnonymousQuestionDetailView.remove(.report(reason)): removed, sent for review, and a member asker blocked.
async function submitAnonymousReport(question, reason) {
    $("#anonymousAnswerStatus").textContent = "";
    try {
        await api.reportAnonymousQuestion(api.user.id, question.id, String(reason));
        state.anonymousInbox.questions = state.anonymousInbox.questions.filter(
            (item) => String(item.id) !== String(question.id)
        );
        state.selectedAnonymousQuestionId = null;
        closeDetailScreen($("#anonymousQuestionDialog"));
        renderAnonymousInbox();
        showToast(question.sender_type === "valid_member"
            ? "Reported and sender blocked"
            : "Reported and removed");
    } catch (error) {
        $("#anonymousAnswerStatus").textContent = userMessage(error, "Could not report this question.");
    }
}

function loadFeed(reset = false) {
    const read = readFeed(reset);
    return reset && state.feedType === "personal" && !state.feedSearch.trim() ? trackInboxRead("picks", read) : read;
}

async function readFeed(reset) {
    if (isFeedVoteLocked()) {
        renderFeedGate();
        return;
    }
    const generation = reset ? ++state.feedGeneration : state.feedGeneration;
    const feedType = state.feedType;
    const myVotesOnly = state.myVotesOnly;
    const schoolSort = state.schoolFeedSort;
    const schoolContent = state.schoolFeedContent;
    const rawSearch = state.feedSearch.trim();
    const search = rawSearch.length >= 2 ? rawSearch : "";
    const hadVisibleFeed = state.feedItems.length > 0;
    if (reset) {
        state.feedOffset = 0;
        void refreshWeeklyGame();
        state.feedCursor = null;
        if (!hadVisibleFeed) renderFeedSkeleton();
        useBlockedPeopleOf();
        void loadBlockedPeople({ feed: true });
        loadTbhContent();
        if (feedType === "personal") loadAnonymousInbox();
        else {
            state.anonymousInboxGeneration += 1;
            renderAnonymousInbox();
            // School can finish rendering before the Inbox's lazy Ask Me
            // module arrives. Its row must not depend on another feed redraw.
            if (!asksView && schoolContent === "all" && !myVotesOnly && !rawSearch &&
                state.profile?.school_id && state.config?.enable_ngl_link !== false) {
                void asks().then(view => {
                    if (generation === state.feedGeneration && state.feedType === "school" && !isFeedVoteLocked()) view.renderChrome();
                }).catch(() => null);
            }
        }
    }
    const status = $("#feedStatus");
    const loadMore = $("#loadMoreFeed");
    if (reset) {
        // FeedView+PersonalInbox / +SchoolFeed: a line only while nothing is shown yet.
        status.textContent = hadVisibleFeed ? "" : feedType === "personal" ? "Loading your inbox…" : "Loading school feed…";
        state.feedPageFailed = false;
        loadMore.classList.add("hidden");
    }
    loadMore.classList.toggle("loading", !reset);
    try {
        let items;
        const firstPage = reset && feedType === "personal" && !search ? takeFirstFeedPage() : (state.firstFeedPage = null);
        if (feedType === "personal") items = await (firstPage || api.getPersonalFeed(api.user.id, state.feedOffset, search));
        else if (myVotesOnly) items = await api.getUserVotes(api.user.id, state.feedCursor);
        else items = await (await prepareFeedView()).schoolPage({ reset, generation, search, schoolSort });
        const currentRawSearch = state.feedSearch.trim();
        const currentSearch = currentRawSearch.length >= 2 ? currentRawSearch : "";
        if (generation !== state.feedGeneration || feedType !== state.feedType || myVotesOnly !== state.myVotesOnly || schoolSort !== state.schoolFeedSort || schoolContent !== state.schoolFeedContent || search !== currentSearch) return;
        commitFeedItems(items, { reset });
        if (feedType === "school") state.schoolPageGeneration = generation;
        if (reset) state.feedLoadedAt = Date.now();
        if (feedType === "personal") state.feedOffset += items.length;
        else if (items.length) {
            const last = items.at(-1);
            state.feedCursor = { timestamp: last.timestamp, id: last.question_answer_id };
        }
        status.textContent = "";
        state.feedAppliedSearch = search;
        if (feedType === "personal" && !search) {
            state.personalFeedItems = state.feedItems.slice();
            state.personalFeedHasMore = items.length >= PERSONAL_FEED_PAGE_SIZE;
            state.personalFeedLoaded = Date.now();
            writeAppCache("feed-personal", state.feedItems.slice(0, 60));
        }
        renderFeed();
        loadMore.classList.remove("loading");
        loadMore.classList.toggle("hidden", schoolSort === "hottest" || schoolContent === "tbhs" || items.length < 20);
        // Still in reach after this page (a short list or a tall screen): ask for the next one.
        requestAnimationFrame(maybeLoadMoreFeed);
    } catch (error) {
        if (generation !== state.feedGeneration) return;
        loadMore.classList.remove("loading");
        status.textContent = "";
        // Reloaded when the connection returns ("Connecting…" over the Feed says it is down).
        if (navigator.onLine === false) state.feedFailedOffline = true;
        if (!state.feedItems.length) $("#feedList").replaceChildren();
        // FeedViewModel's errorAlert ("Error" / OK). A refresh over rows already
        // shown and My Votes fail quietly, as on the iPhone.
        let fallback = null;
        if (!reset) {
            state.feedPageFailed = true;
            fallback = "Couldn't load more. Please try again.";
        } else if (feedType === "personal") {
            if (!hadVisibleFeed) fallback = "Couldn't load your feed. Please try again.";
        } else if (!myVotesOnly) {
            fallback = schoolSort === "hottest" ? "Couldn't load the hottest school posts." : "Couldn't load the school feed. Please try again.";
        }
        if (!fallback) return;
        const hottest = reset && feedType !== "personal" && schoolSort === "hottest";
        const shown = showFeedErrorAlert(hottest ? fallback : userMessage(error, fallback));
        // The next page is tried again once the alert is gone, at the next scroll.
        if (!reset) void shown.then(() => { state.feedPageFailed = false; });
    }
}

// FeedViewModel.errorAlert is one value: one "Error" alert at a time; a failure while one is open adds none.
let feedErrorAlert = null;
function showFeedErrorAlert(message) {
    feedErrorAlert ||= alertSheet({ title: "Error", message }).finally(() => { feedErrorAlert = null; });
    return feedErrorAlert;
}

// Inbox search over all history (search/): loaded on the first Enter.
let inboxSearchPromise = null;
let inboxSearchModule = null;
function inboxSearch() {
    inboxSearchPromise ||= import("./search/index.js").then(({ createInboxSearch }) => (inboxSearchModule = createInboxSearch({
        api, state, render: () => renderFeed(), route: routeToAppURL, alert: alertSheet, loadAnonymousInbox,
    }))).catch((error) => {
        inboxSearchPromise = null;
        throw error;
    });
    return inboxSearchPromise;
}

function maybeLoadMoreFeed() {
    const sentinel = $("#loadMoreFeed");
    if (!sentinel || sentinel.classList.contains("hidden") || sentinel.classList.contains("loading")) return;
    if (state.activePanel !== "feed" || isFeedVoteLocked() || state.feedPageFailed || $("#feedStatus").textContent) return;
    if (sentinel.getBoundingClientRect().top > window.innerHeight + 600) return;
    void loadFeed(false);
}

// TbhGiveInboxCard → TbhGiveInboxSheet.
function renderGiveTbhList() {
    $("#giveTbhList").innerHTML = state.tbhPendingRequests.map((request) => `<button class="give-tbh-row" type="button" data-give-tbh-request="${escapeHTML(request.id)}">${avatarMarkup({ first_name: request.requester_first_name, last_name: request.requester_last_name, profile_picture_url: request.requester_profile_picture_url }, "row-avatar")}<span><strong>TBH for ${escapeHTML(request.requester_first_name)}</strong><small>${escapeHTML(promptForKey(request.prompt_key).title)}</small></span><span class="give-tbh-write">Write</span></button>`).join("");
    tbhPages.addGiveButton($("#giveTbhList"));
}

function openGiveTbhSheet() {
    renderGiveTbhList();
    $("#giveTbhDialog").showModal();
}

// FeedItemRow.openSchoolProfile: a classmate's avatar or name opens their profile.
// Opened by id at once, as iOS, with the row's name and photo until it loads:
// the server decides, never whether they happen to be in a loaded classmate
// list (only a large school's first 500). `rowPreview`: a row's own name and
// photo when it isn't a feed row (Ask Me's sent rows).
async function openFeedRowProfile(userId, rowPreview = null) {
    const row = state.feedItems.find((item) => String(item.contact_user_id) === String(userId));
    const preview = { user_id: userId, first_name: row?.voted_for_name || row?.contact_name || "", last_name: "", profile_picture_url: row?.voted_for_profile_picture_url || null, ...(rowPreview || {}), rowPreview: true };
    await openClassmateProfile(userId, preview);
}

// OpensPersonProfile: a name or photo that opens the person's profile. Callers
// pass only someone already shown by name; yourself, or a name the server sent
// without an account, stays as it was.
function personLink({ id, name, picture }, content) {
    if (!id || String(id) === String(api.user?.id)) return content;
    return `<button class="person-link" type="button" data-opens-person="${escapeHTML(id)}" data-person-name="${escapeHTML(name)}" data-person-picture="${escapeHTML(picture || "")}" aria-description="Opens their profile">${content}</button>`;
}

function openPersonLink({ opensPerson, personName, personPicture }) {
    softHaptic();
    void openFeedRowProfile(opensPerson, { first_name: personName, profile_picture_url: personPicture || null });
}

// The blocked list is one account's: kept with that account's cached rows
// (drawn with them, so a blocked row never flashes) and never another's.
function useBlockedPeopleOf(userId = api?.user?.id) {
    if (!userId || state.blockedPeopleAccount === userId) return;
    const cached = readAppCache("blocked-people");
    state.playBlockedUserIds = Array.isArray(cached) ? cached.map(String) : [];
    state.blockedPeopleAccount = userId;
    state.blockedPeopleRead = null;
}

function setBlockedPeople(ids) {
    state.playBlockedUserIds = ids;
    state.blockedPeopleAccount = api?.user?.id || null;
    writeAppCache("blocked-people", ids);
    window.dispatchEvent(new Event("valid:blocked-people-updated"));
}

function resetBlockedPeople() {
    state.playBlockedUserIds = [];
    state.blockedPeopleAccount = null;
    state.blockedPeopleRead = null;
}

// Until the server hides them (six7 feed block peers), a feed row naming
// someone this account blocked: the person voted for, or a voter it is
// shown (the server never sends an anonymous voter's id). Only the server
// can hide people who blocked this account.
function hidesBlockedFeedRow(item) {
    if (state.blockedPeopleAccount !== api?.user?.id) useBlockedPeopleOf();
    const blocked = state.playBlockedUserIds;
    if (!blocked?.length || !item) return false;
    return [item.contact_user_id, item.voter_id].some((id) => id != null && blocked.includes(String(id)));
}

function setPersonBlocked(personId, blocked) {
    if (personId == null) return;
    useBlockedPeopleOf();
    const id = String(personId), ids = new Set(state.playBlockedUserIds || []);
    // A successful mutation wins over a snapshot already in flight,
    // including when this device's cached value happens to agree.
    state.blockedPeopleRead?.changes?.set(id, blocked);
    if (ids.has(id) === blocked) return;
    if (blocked) ids.add(id); else ids.delete(id);
    setBlockedPeople([...ids]);
    afterBlockedPeopleChanged();
}

// Rows only (a Story viewer that blocked its author is closing), and the
// poll detail screen goes back to the feed when its row is now hidden.
function afterBlockedPeopleChanged() {
    feedView?.renderFeed({ stories: false });
    const detail = selectedFeedItem();
    if (detail && hidesBlockedFeedRow(detail) && !$("#feedDetailDialog").classList.contains("hidden")) {
        state.selectedFeedItemId = null;
        closeDetailScreen($("#feedDetailDialog"));
    }
}

// Feed, Play and a named match share one in-flight read. Only a hidden
// sender report needs to supersede it. A failed lookup retains cached blocks
// for the feed but cannot authorize revealing a repeat pick.
function loadBlockedPeople({ force = false, roster = false, feed = false } = {}) {
    const userId = api?.user?.id;
    if (!userId || typeof api.getBlockedUsers !== "function") return false;
    useBlockedPeopleOf(userId);
    const prior = state.blockedPeopleRead;
    // Only an ordinary Feed or Play reload retries a failed read. A match
    // arriving just after the failure cannot trigger a second request.
    const refresh = roster || (feed && !prior?.ready);
    if (!force && prior?.current() && (prior.changes || !refresh)) return prior.promise;
    const read = state.blockedPeopleRead = { current: accountScope(), changes: new Map() };
    read.promise = api.getBlockedUsers(userId).catch(() => null).then(blocked => {
        if (!read.current() || state.blockedPeopleRead !== read) return false;
        if (!Array.isArray(blocked) || blocked.some(person => !person?.user_id)) {
            read.changes = null;
            window.dispatchEvent(new Event("valid:blocked-people-updated"));
            return false;
        }
        const ids = new Set(blocked.map(person => String(person.user_id)));
        for (const [id, add] of read.changes) add ? ids.add(id) : ids.delete(id);
        read.changes = null;
        read.ready = true;
        setBlockedPeople([...ids]);
        afterBlockedPeopleChanged();
        return true;
    });
    if (force) window.dispatchEvent(new Event("valid:blocked-people-updated"));
    return read.promise;
}

function repeatPartnerBlocked(viewer, person) {
    const read = state.blockedPeopleRead;
    return state.blockedPeopleAccount !== viewer || !read?.ready || !read.current() || state.playBlockedUserIds.includes(person);
}

// api.js announces every block, report and unblock that succeeds, wherever it
// started (a profile, a comment, a chat, Stories, Privacy > Blocked).
function followBlockChanges() {
    window.addEventListener(BLOCK_CHANGE_EVENT, (event) => {
        const { viewerId = null, personId = null, blocked = true } = event.detail || {};
        // Only the signed-in account's own blocks (not one that finished after a sign-out).
        if (!api?.user?.id || String(viewerId) !== String(api.user.id)) return;
        // A poll's hidden sender: who isn't known here, so read the list again.
        if (personId == null) void loadBlockedPeople({ force: true });
        else setPersonBlocked(personId, blocked);
    });
}

// Kinds: selection | light | medium | heavy | success | warning | error (preferences.js).
function haptic(kind = "light") {
    return window.ValidPreferences?.haptic(kind) ?? false;
}

function softHaptic(kind = "light") {
    return haptic(typeof kind === "string" ? kind : "light");
}

function successHaptic() {
    return haptic("success");
}

function expectedAuraPerAnswer() {
    const baseAura = Math.max(0, Number(state.profile?.aura_points_per_answer ?? state.config?.aura_points_per_answer ?? 5));
    const godModeMultiplier = api.user?.subscribed_user === true
        ? Math.max(1, Number(state.profile?.god_mode_aura_multiplier || 2))
        : 1;
    const streakMultiplier = Number(state.profile?.current_streak || 0) > 0
        ? Math.max(1, Number(state.profile?.streak_multiplier || 1))
        : 1;
    return Math.floor(baseAura * godModeMultiplier * streakMultiplier);
}

function protectOptimisticEarnedProfile(auraPoints, currentStreak, streakMultiplier) {
    state.optimisticEarnedProfile = {
        auraPoints: Math.max(0, Number(auraPoints || 0)),
        currentStreak: Math.max(0, Number(currentStreak || 0)),
        streakMultiplier: Math.max(1, Number(streakMultiplier || 1)),
        expiresAt: Date.now() + 120_000,
    };
}

function clearOptimisticEarnedProfile() {
    state.optimisticEarnedProfile = null;
}

function mergeOptimisticEarnedProfile(profile) {
    const optimistic = state.optimisticEarnedProfile;
    if (!optimistic || Date.now() >= optimistic.expiresAt) {
        clearOptimisticEarnedProfile();
        return profile;
    }
    const serverAura = Math.max(0, Number(profile?.aura_points || 0));
    const serverStreak = Math.max(0, Number(profile?.current_streak || 0));
    const auraCaughtUp = serverAura >= optimistic.auraPoints;
    const streakCaughtUp = serverStreak >= optimistic.currentStreak;
    if (!auraCaughtUp) profile.aura_points = optimistic.auraPoints;
    if (!streakCaughtUp) {
        profile.current_streak = optimistic.currentStreak;
        profile.streak_multiplier = optimistic.streakMultiplier;
    }
    if (auraCaughtUp && streakCaughtUp) clearOptimisticEarnedProfile();
    return profile;
}

function animateAuraChange(amount, sourceElement = null) {
    const chip = $("#auraCount")?.closest(".play-aura-chip");
    if (!chip || !Number.isFinite(Number(amount)) || Number(amount) === 0) return;
    if (Number(amount) > 0 && sourceElement) {
        const source = sourceElement.getBoundingClientRect();
        const target = chip.getBoundingClientRect();
        const flight = document.createElement("span");
        flight.className = "aura-flight";
        if (sourceElement.closest("#playCard")) flight.dataset.auraSource = "play";
        flight.innerHTML = `<img loading="lazy" decoding="async" src="../assets/app/aura.webp" alt=""><strong>+${Number(amount).toLocaleString()}</strong>`;
        setRuntimeStyles(flight, {
            left: `${source.left + source.width / 2}px`,
            top: `${source.top + source.height / 2}px`,
            "--aura-flight-x": `${target.left + target.width / 2 - source.left - source.width / 2}px`,
            "--aura-flight-y": `${target.top + target.height / 2 - source.top - source.height / 2}px`,
        });
        document.body.append(flight);
        requestAnimationFrame(() => flight.classList.add("flying"));
        flight.addEventListener("animationend", () => flight.remove(), { once: true });
        setTimeout(() => chip.classList.add("aura-arrived"), 900);
        setTimeout(() => chip.classList.remove("aura-arrived"), 1400);
        return;
    }
    restartChipAnimation(chip, Number(amount) > 0 ? "aura-gain" : "aura-spend");
}

function prefersReducedMotion() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

// Class-driven so the keyframes follow the theme and the reduced-motion rule.
function restartChipAnimation(chip, className) {
    if (!chip || prefersReducedMotion()) return;
    chip.classList.remove(className);
    void chip.offsetWidth;
    chip.classList.add(className);
    chip.addEventListener("animationend", () => chip.classList.remove(className), { once: true });
}

function showStreakCelebration(streak, multiplier) {
    const overlay = $("#streakCelebration");
    if (!overlay || Number(streak) < 1) return;
    const milestone = [7, 14, 30, 50, 100].includes(Number(streak));
    $("#streakCelebrationFire").innerHTML = uiIcon("fire").repeat(milestone ? 3 : 1);
    $("#streakCelebrationFire").classList.toggle("milestone", milestone);
    $("#streakCelebrationTitle").textContent = `${Number(streak).toLocaleString()} Day Streak!`;
    const multiplierLabel = $("#streakCelebrationMultiplier");
    multiplierLabel.textContent = Number(multiplier) > 1 ? `${Number(multiplier).toFixed(1)}x Aura Bonus!` : "";
    multiplierLabel.classList.toggle("hidden", Number(multiplier) <= 1);
    overlay.classList.remove("hidden");
    overlay.setAttribute("aria-hidden", "false");
    clearTimeout(showStreakCelebration.timeout);
    showStreakCelebration.timeout = setTimeout(hideStreakCelebration, 2000);
}

function hideStreakCelebration() {
    const overlay = $("#streakCelebration");
    if (!overlay) return;
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
}

async function toggleUpvote(button) {
    const item = state.feedItems.find((candidate) => String(candidate.question_answer_id) === button.dataset.upvote);
    if (!item) return;
    button.disabled = true;
    try {
        const result = await api.toggleUpvote(api.user.id, item.question_answer_id);
        item.user_has_upvoted = Boolean(result.was_added);
        item.upvote_count = Math.max(0, Number(item.upvote_count || 0) + (result.was_added ? 1 : -1));
        renderFeed();
    } catch (error) {
        showToast(userMessage(error, "Could not update that vote."));
    }
}

// Friends in Play (play-friends/, iOS PlayViewModel+Friends): loaded when a
// round loads while /config's switch is on (always on the localhost demo).
// The round waits for the list as the iPhone does: the read's own 30 s budget
// (play-friends/api.js); this bound only backstops a module import that hangs.
// A failed read or import plays on: same picks as the control arm.
const PLAY_FRIENDS_WAIT_MS = 30_000;
let playFriendsPromise = null;
let playFriendsLoaded = null;
function playFriends() {
    playFriendsPromise ||= import("./play-friends/index.js").then(({ createPlayFriends }) => (playFriendsLoaded = createPlayFriends({
        getAPI: () => api, demoMode, getUserId: () => api?.user?.id || null, getConfig: () => state.config,
    }))).catch((error) => {
        playFriendsPromise = null;
        throw error;
    });
    return playFriendsPromise;
}
function refreshPlayFriends(userId) {
    if (!demoMode && !playFriendsLoaded && state.config?.play_friends_weighting_enabled !== true) return Promise.resolve();
    const read = playFriends().then((friends) => friends.refresh(userId)).catch(() => null);
    return Promise.race([read, new Promise((resolve) => setTimeout(resolve, PLAY_FRIENDS_WAIT_MS))]);
}

// PlayViewModel.selectWeightedRandomChoices over the contacts + classmates pool.
function choicesForQuestion(question) {
    if (!state.choicesByQuestion.has(question.id)) {
        const options = {
            viewer: state.profile,
            viewerUserId: api.user?.id,
            tuning: state.config,
            history: state.playChoiceHistory,
        };
        state.choicesByQuestion.set(question.id, playFriendsLoaded ? playFriendsLoaded.pickCard(question.id, state.playPool, options) : selectPlayChoices(state.playPool, options));
    }
    return state.choicesByQuestion.get(question.id);
}

// PollChoiceAvatar uses only the current option. Never resolve a name against
// the viewer's contacts or carry a voter's picture onto a poll option.
function pollChoiceAvatar(choice, name, selectedPhoto = null) {
    const sources = [choice.profile_picture_url_thumb, choice.profile_picture_url, selectedPhoto].flatMap(path => {
        if (!path || /profile-pictures\/default(?:_thumb|_medium)?\.png/i.test(path)) return [];
        try {
            const url = new URL(api.assetURL(path));
            if (demoMode && url.origin === location.origin && url.pathname.startsWith("/assets/")) return [url.href];
            if (!url.pathname.startsWith("/profile-pictures/")) return [];
            return isEligiblePublicMediaURL(url.href) || url.origin === new URL(api.baseURL).origin ? [url.href] : [];
        } catch { return []; }
    });
    const letters = /^\p{L}/u.test(name) ? name.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase() : "";
    const image = mediaImageMarkup(sources);
    return `<span class="choice-avatar" aria-hidden="true" data-initials="${escapeHTML(letters)}">${letters ? "" : uiIcon("person")}${image}</span>`;
}

function choiceMarkup(choice) {
    const name = cleanDisplayName(choice.name) || choice.name;
    return `<button class="choice-button" type="button" data-choice="${escapeHTML(choice.id)}">${pollChoiceAvatar(choice, name)}<span>${escapeHTML(name)}</span></button>`;
}

// Contacts the server matched to accounts sort first in the classmate directory.
function rememberContactAccounts(contacts) {
    const ids = (contacts || []).filter((contact) => contact?.is_six7_user && contact.user_id).map((contact) => String(contact.user_id));
    if (!ids.length) return;
    for (const id of ids) state.contactClassmateIds.add(id);
    writeAppCache("contact-classmates", [...state.contactClassmateIds]);
}

function rebuildPlayPool({ contacts = state.playContacts, classmates = state.classmates } = {}) {
    state.playPool = buildChoicePool({
        contacts, classmates,
        selfUserId: api.user?.id,
        blockedUserIds: state.playBlockedUserIds || [],
        filterRules: state.config?.contact_filter_rules,
    });
    if (playFriendsLoaded) state.playPool = playFriendsLoaded.applyToPool(state.playPool, { selfUserId: api.user?.id, blockedUserIds: state.playBlockedUserIds || [] });
    return state.playPool;
}

// Uploaded contacts (GET /contacts, as iOS loads them), classmates and blocks.
// A user without a school still plays with contacts, like iOS.
async function loadPlayRoster(roster) {
    const userId = api.user.id;
    const current = accountScope();
    const friendsReady = refreshPlayFriends(userId);
    const [contacts, classmates] = await Promise.all([
        roster?.contacts ?? api.getAllContacts(userId).catch(() => state.playContacts || []),
        roster?.classmates ?? api.getClassmates(userId).catch((error) => {
            if (error?.status === 400) return [];
            throw error;
        }),
        loadBlockedPeople({ roster: true }),
    ]);
    await friendsReady;
    if (!current()) return state.playPool;
    state.playContacts = Array.isArray(contacts) ? contacts : [];
    state.classmates = Array.isArray(classmates) ? classmates : [];
    rememberContactAccounts(state.playContacts);
    return rebuildPlayPool();
}

// Play shows its streak / "Question X of Y" / aura row only while answering
// (PlayGameView.counterHeader); loading, congrats and lock screens have none.
function setPlayHeaderVisible(visible) {
    $("#playPanel").classList.toggle("play-header-hidden", !visible);
    if (!visible) $("#playProgress").textContent = "";
}

// PlayView.LoadingView: a 96 pt spinning gear, title and subtitle, centred.
function renderPlayLoading() {
    setPlayHeaderVisible(false);
    const card = $("#playCard");
    card.replaceChildren();
    delete card.dataset.questionId;
    $("#playStatus").innerHTML = `<span class="play-loading-state"><img class="play-loading-gear" src="../assets/app/setting-gear.webp" width="96" height="96" decoding="async" alt=""><strong>Loading polls...</strong><span>Spinning up your classmates’ questions.</span></span>`;
}

function renderNotEnoughFriends() {
    setPlayHeaderVisible(false);
    const choose = contactsPickerSupported() || isAndroidDevice();
    $("#playCard").innerHTML = `<div class="play-needs-friends"><img decoding="async" src="../assets/app/lock.webp" width="220" height="220" alt=""><strong>Add more classmates to play Valid.</strong>${choose ? '<span>Pick at least 4 classmates to play Valid</span><button class="primary-button" type="button" data-choose-friends>Choose Friends</button>' : "<span>You need at least four classmates or contacts.</span>"}<button class="${choose ? "secondary" : "primary"}-button" type="button" data-invite-unlock>Share an invite</button></div>`;
}

// String.cleanedForDisplay: names without emoji or doubled spaces.
function cleanDisplayName(value) {
    return String(value || "")
        .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}

// PlayLockedView.firstName: "Maya" from "Maya Lopez", the whole name when it has no space.
function playContactFirstName(contact) {
    const cleaned = cleanDisplayName(contact?.name);
    return cleaned.split(" ")[0] || "your friend";
}

const playContactKey = (contact) => String(contact?.hashed_phone_number || contact?.phone_number || contact?.name || "");

// SuggestedInviteHistory: friends this account already invited, so the next
// lock names someone new. Per account, the most recent 50.
const playInvitedKey = (userId) => `valid:play:suggested-invites:${userId}`;

function readPlayInvited() {
    try { return new Set(JSON.parse(localStorage.getItem(playInvitedKey(api.user?.id)) || "[]")); }
    catch (_) { return new Set(); }
}

function recordPlayInvited(contact) {
    const key = playContactKey(contact);
    if (!api.user?.id || !key) return;
    try {
        const keys = [...readPlayInvited()].filter((item) => item !== key);
        keys.push(key);
        localStorage.setItem(playInvitedKey(api.user.id), JSON.stringify(keys.slice(-50)));
    } catch (_) { /* Without storage the same friend may be suggested again. */ }
}

// InviteFriendsViewModel.prepareContacts: uploaded contacts not on Valid,
// suggested friends first (most votes first), then mutuals, votes and name.
function invitablePlayContacts() {
    const suggestionsFirst = state.config?.enable_invite_suggestions !== false;
    const seen = new Set();
    return (state.playContacts || [])
        .filter((contact) => {
            const key = playContactKey(contact);
            if (contact?.is_six7_user || contact?.user_id || !cleanDisplayName(contact?.name) || !key || seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .sort((first, second) => {
            const firstSuggested = first.invite_suggested === true;
            const secondSuggested = second.invite_suggested === true;
            const votes = (contact) => Math.max(0, Number(contact.vote_count || 0));
            if (suggestionsFirst && firstSuggested !== secondSuggested) return firstSuggested ? -1 : 1;
            if (suggestionsFirst && firstSuggested && votes(first) !== votes(second)) return votes(second) - votes(first);
            const mutuals = (contact) => Math.max(0, Number(contact.recommendation_strength || 0));
            if (mutuals(first) !== mutuals(second)) return mutuals(second) - mutuals(first);
            if (votes(first) !== votes(second)) return votes(second) - votes(first);
            return cleanDisplayName(first.name).localeCompare(cleanDisplayName(second.name), undefined, { sensitivity: "base" });
        });
}

// PlayLockedView.loadSuggestedFriend: the invite sheet's first suggested
// friend who hasn't been invited from here yet.
function suggestedPlayFriend() {
    if (state.config?.enable_invite_suggestions === false) return null;
    const invited = readPlayInvited();
    return invitablePlayContacts().find((contact) => contact.invite_suggested === true && !invited.has(playContactKey(contact))) || null;
}

function inviteResetDescription(status) {
    const reset = Date.parse(status?.next_reset_at || "");
    if (!Number.isFinite(reset)) return "";
    const time = new Date(reset).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const seconds = Math.round((reset - Date.now()) / 1000);
    const [value, unit] = Math.abs(seconds) >= 86_400 ? [Math.round(seconds / 86_400), "day"]
        : Math.abs(seconds) >= 3_600 ? [Math.round(seconds / 3_600), "hour"]
            : Math.abs(seconds) >= 60 ? [Math.round(seconds / 60), "minute"] : [seconds, "second"];
    let relative = "";
    try { relative = new Intl.RelativeTimeFormat(undefined, { style: "short", numeric: "always" }).format(value, unit); } catch (_) { relative = ""; }
    return relative ? `${time} (${relative})` : time;
}

function inviteLimitMessage(status) {
    if (!status) return "Daily invite unlocks are unavailable right now.";
    const reset = inviteResetDescription(status);
    return reset
        ? `You've used today's invite unlocks. More are available at ${reset}.`
        : "You've used today's invite unlocks. More are available soon.";
}

// PlayLockedActionButton: a full-width 52 pt peach card with a 32 pt icon.
function playLockedButton({ label, icon, attributes = "", disabled = false }) {
    return `<button class="play-locked-action" type="button" ${attributes} ${disabled ? "disabled" : ""}><span class="play-locked-action-icon" aria-hidden="true">${icon}</span><span class="play-locked-action-label">${escapeHTML(label)}</span></button>`;
}

const playInviteIcon = () => `<span class="play-invite-glyph">${uiIcon("message-fill")}</span>`;

// PlayLockedView.inviteUnlockSection: loading, the named suggestion, the
// generic ask, or the used-up message.
function renderInviteUnlock() {
    const status = state.inviteStatus;
    const divider = '<span class="play-locked-divider" aria-hidden="true"></span>';
    if (!status && !state.playInviteStatusLoaded) {
        return `${divider}<p class="play-invite-checking"><span class="play-spinner" aria-hidden="true"></span>Checking invite unlocks…</p>`;
    }
    const remaining = Math.max(0, Number(status?.remaining || 0));
    if (!status || remaining < 1) return `${divider}<p class="play-invite-limit">${escapeHTML(inviteLimitMessage(status))}</p>`;
    const friend = suggestedPlayFriend();
    if (friend) {
        const name = playContactFirstName(friend);
        return `${divider}<p class="play-invite-headline">${escapeHTML(name)} has ${Math.max(0, Number(friend.vote_count || 0)).toLocaleString()} votes waiting</p>
            ${playLockedButton({ label: `Invite ${name} to unlock`, icon: playInviteIcon(), attributes: `data-invite-suggested="${escapeHTML(playContactKey(friend))}"` })}
            <p class="play-invite-meta"><button class="play-invite-other" type="button" data-invite-unlock>Choose someone else</button><span>· ${remaining} left today</span></p>`;
    }
    return `${divider}<p class="play-invite-headline">Invite 1 friend to unlock now</p>
        ${playLockedButton({ label: "Invite & unlock polls", icon: playInviteIcon(), attributes: "data-invite-unlock" })}
        <p class="play-invite-meta">${remaining} invite ${remaining === 1 ? "unlock" : "unlocks"} left today</p>`;
}

function renderPlayInviteBlock() {
    const block = $("#playInviteBlock");
    if (block) block.innerHTML = renderInviteUnlock();
}

// PlayLockedView refreshes the invite status when it appears and every 60 s.
const PLAY_INVITE_REFRESH_MS = 60_000;

async function refreshPlayInviteStatus({ maxAgeMs = 0 } = {}) {
    const userId = api.user?.id;
    if (!userId) return;
    if (maxAgeMs && state.inviteStatus && Date.now() - (state.playInviteStatusAt || 0) < maxAgeMs) {
        state.playInviteStatusLoaded = true;
        renderPlayInviteBlock();
        return;
    }
    const current = accountScope();
    const updated = await refreshInviteStatus();
    if (!current()) return;
    if (updated) state.playInviteStatusAt = Date.now();
    state.playInviteStatusLoaded = true;
    renderPlayInviteBlock();
}

function stopPlayInviteRefresh() {
    clearInterval(state.playInviteTimer);
    state.playInviteTimer = null;
}

function startPlayInviteRefresh() {
    stopPlayInviteRefresh();
    void refreshPlayInviteStatus({ maxAgeMs: 10_000 });
    state.playInviteTimer = setInterval(() => {
        if (!$("#playInviteBlock")) return stopPlayInviteRefresh();
        if (!document.hidden) void refreshPlayInviteStatus();
    }, PLAY_INVITE_REFRESH_MS);
}

// PlayLockedView.swift formatTime: "1h 5m", "1h", "4m 30s", "4m", "12s".
function formatLockRemaining(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const rest = seconds % 60;
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    if (minutes > 0) return rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`;
    return `${rest}s`;
}

function playChatsEnabled() {
    return state.config?.enable_chats === true && state.config?.enable_web_chats === true;
}

// PlayLockedView (1.6034), top to bottom: headline, lock art, countdown, the
// invite block, "Send a memento", then "Submit a school question" with its cost.
function renderLockedPlay() {
    setPlayHeaderVisible(false);
    const until = state.playLocked?.locked_until;
    clearInterval(state.playLockTimer);
    state.playLockTimer = state.playLockTick = null;
    const cost = Math.max(0, Number(state.config?.question_submission_aura_cost ?? 200));
    const aura = Math.max(0, Number(state.profile?.aura_points || 0));
    const canSubmit = aura >= cost;
    $("#playCard").innerHTML = `<article class="locked-play-card">
        <h3>Next Poll Set Locked</h3>
        <div id="playLockArt"><img decoding="async" class="lock-art" src="../assets/app/lock.webp" width="200" height="200" alt=""></div>
        <p id="playLockMessage" class="play-lock-message">${until ? "Checking unlock time..." : "New polls drop soon."}</p>
        <div id="playInviteBlock" class="play-invite-block">${renderInviteUnlock()}</div>
        ${playChatsEnabled() ? playLockedButton({ label: "Send a memento", icon: '<img src="../assets/app/memento-camera.webp" width="32" height="32" decoding="async" alt="">', attributes: "data-play-memento" }) : ""}
        <div class="play-submit-question">
            ${playLockedButton({ label: "Submit a school question", icon: '<img src="../assets/app/pencil-clipboard.webp" width="32" height="32" decoding="async" alt="">', attributes: "data-open-question", disabled: !canSubmit })}
            <p class="play-invite-meta">${canSubmit ? `Create a poll for your school for ${cost.toLocaleString()} aura.` : `Costs ${cost.toLocaleString()} aura · you need ${(cost - aura).toLocaleString()} more`}</p>
        </div>
    </article>`;
    playEndCard?.mount($("#playLockArt"));
    startPlayInviteRefresh();
    if (until) {
        const tick = () => {
            const remaining = Math.max(0, Math.ceil((new Date(until).getTime() - Date.now()) / 1000));
            const message = $("#playLockMessage");
            if (message) message.textContent = remaining
                ? `Unlocks in ${formatLockRemaining(remaining)}`
                : "Unlocking your next polls...";
            if (remaining > 0) return;
            if (playEndCard?.ready()) renderNextRound();
            else unlockPlay();
        };
        tick();
        // Ticks only while the page is visible (see the visibilitychange listener).
        if (state.playLocked?.locked_until === until) {
            state.playLockTick = tick;
            if (!document.hidden) state.playLockTimer = setInterval(tick, 1000);
        }
    }
}

// PlayEndCard: posts from For You in place of the lock after a round. A page
// asked for here would count as opening For You, so only what this tab has
// already loaded is shown (for-you/index.js playCard).
let playEndCard;
function preparePlayEndCard() {
    if (!forYouPromise || !forYouMayShow()) return;
    const current = accountScope(), questions = state.questions;
    void import("./play-extras/end-card.js").then(({ createEndCard }) => {
        playEndCard ||= createEndCard({
            getUserId: () => api?.user?.id || null,
            forYou: async () => forYouMayShow() ? forYouPromise : null,
            watch: (id) => void forYouPromise?.then((forYou) => { forYou.watchFromPlay(id); switchPanel("feed"); }).catch(() => null),
            redraw: () => { if (state.playLocked) renderLockedPlay(); },
        });
        if (current() && state.questions === questions) return playEndCard.prepare(questions);
    }).catch(() => null);
}

// The polls unlocked while the card was up: it stays until it is answered.
function renderNextRound() {
    clearInterval(state.playLockTimer);
    state.playLockTimer = state.playLockTick = null;
    stopPlayInviteRefresh();
    $("#playCard").innerHTML = `<article class="play-end-round"><div></div><button class="secondary-button" type="button" data-play-next-round>Next round</button></article>`;
    playEndCard.mount($("#playCard .play-end-round > div"));
}

// PlayViewModel.unlockGame: stop the timer, show "Loading polls..." and ask
// for the next set. A server that is still locked answers 423, which redraws
// the lock with its own unlock time.
function unlockPlay() {
    clearInterval(state.playLockTimer);
    state.playLockTimer = state.playLockTick = null;
    stopPlayInviteRefresh();
    state.playLocked = null;
    state.questions = [];
    state.questionIndex = 0;
    state.choicesByQuestion.clear();
    state.skipsUsedInSet = 0;
    return loadPlay();
}

// PlayViewModel.handleInviteSuccess: a sent invite re-checks the invite
// status and tries the next set at once.
async function handlePlayInviteSuccess() {
    const current = accountScope();
    state.playInviteCheckPending = Date.now();
    const updated = await refreshInviteStatus();
    if (!current()) return;
    if (updated) state.playInviteStatusAt = Date.now();
    await unlockPlay();
}

// An invite opened later (after the person came back to the app) can unlock
// too: re-check whenever the lock screen becomes visible again, for 30 minutes
// after a share.
function recheckPlayInviteOnReturn() {
    if (document.visibilityState !== "visible" || state.activePanel !== "play" || !$("#playInviteBlock")) return;
    void refreshPlayInviteStatus();
    if (state.playInviteCheckPending && Date.now() - state.playInviteCheckPending < 30 * 60_000) void unlockPlay();
    else state.playInviteCheckPending = 0;
}

// InviteFriendsBanner. The browser grants one contact selection at a time.
// Use only this account's already-loaded contacts, otherwise share directly.
let schoolInviteTap;
function schoolInvite(active) {
    const owner = api.user?.id;
    const due = () => {
        const tap = schoolInviteTap?.owner === owner ? schoolInviteTap.at : 0;
        const last = Math.max(tap, Number(readAppCache("school-invite-tap")) || 0);
        return !last || Date.now() - last > 86_400_000;
    };
    const current = accountScope();
    const available = () => current() && active() && state.config?.enable_invite_friends_banner === true;
    if (!available() || !due()) return null;
    return () => {
        if (!available() || !due()) return;
        schoolInviteTap = { owner, at: Date.now() };
        writeAppCache("school-invite-tap", schoolInviteTap.at);
        if (invitablePlayContacts().length) void openPlayInviteDialog({ mode: "feed", available });
        else void sharePlayInvite({ surface: null, available });
    };
}

/** The number of someone picked in this tab, for Messages: kept in memory only. */
function invitePhone(contact) {
    return ((isAppleTouchDevice() || isAndroidDevice()) && contactNumbers()?.get(playContactKey(contact).toLowerCase())) || null;
}

// One invite, shared the web way: the system share sheet, or a copied link
// (iOS SnapchatInviteModal's fallback copies the link, then opens Snapchat).
async function sharePlayInvite({ channel = "web", surface = "play_lock", button = null, available = () => true, contact = null, godMode = false } = {}) {
    if (!available()) return false;
    if (button) setButtonLoading(button, true, "Opening…");
    try {
        // Picked in this tab: Messages to that person, with the link filled in.
        const phone = contact && invitePhone(contact);
        if (phone) {
            const { inviteByText } = await import("./contacts/invite.js");
            if (!available()) return false;
            return await (await inviteByText(contactsHost, { phone, surface, godMode, current: available })).opened;
        }
        // The God Mode card's link carries the origin that counts toward its goal.
        const invite = await createTrackedInvite(channel, godMode ? { godMode, surface } : { surface });
        if (!available()) return false;
        if (navigator.share) {
            const text = godMode ? "Join me on Valid — it’s more fun with classmates."
                : surface === "feed" || surface === "contact_row" || surface === null || surface.startsWith("play_midround") ? "Join my school on Valid so we can play" : "Join Valid and unlock my next polls";
            await navigator.share({ title: "Join me on Valid", text, url: invite.share_url });
            void invite.sent();
            return true;
        }
        await navigator.clipboard.writeText(invite.share_url);
        void invite.sent();
        if (!available()) return false;
        if (channel === "snapchat" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
            showToast("Invite link copied. Paste it in Snapchat.");
            setTimeout(() => { if (available()) location.href = "snapchat://"; }, 220);
        } else showToast("Invite link copied");
        return true;
    } catch (error) {
        if (available() && error?.name !== "AbortError") showToast(userMessage(error, "Couldn't create your invite link. Please try again."));
        return false;
    } finally {
        if (button?.isConnected) setButtonLoading(button, false);
    }
}

function playInviteRowMarkup(contact) {
    const name = cleanDisplayName(contact.name) || "Unknown";
    const letters = name.split(" ").map((part) => part[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "S";
    const mutuals = Math.max(0, Number(contact.recommendation_strength || 0));
    const votes = Math.max(0, Number(contact.vote_count || 0));
    return `<li class="play-invite-row" data-play-invite-row="${escapeHTML(playContactKey(contact))}">
        <span class="play-invite-avatar" aria-hidden="true">${escapeHTML(letters)}</span>
        <span class="play-invite-copy"><strong>${escapeHTML(name)}</strong>${contact.votes_label ? `<span class="play-invite-waiting">${escapeHTML(contact.votes_label)}</span>` : ""}<small>${mutuals ? `<span class="play-invite-mutuals">${uiIcon("person-2-fill")}${mutuals} mutual${mutuals === 1 ? "" : "s"}</span>` : ""}${contact.votes_label ? "" : `<span class="play-invite-votes ${votes ? "has-votes" : ""}">${uiIcon("heart")}${votes} vote${votes === 1 ? "" : "s"}</span>`}</small></span>
        <button class="play-invite-row-button" type="button" data-play-invite-contact="${escapeHTML(playContactKey(contact))}" aria-label="Invite ${escapeHTML(name)}">Invite</button>
    </li>`;
}

const playInviteListMarkup = (contacts, more = true) => `<ul class="play-invite-list" aria-label="Contacts to invite">${contacts.map(playInviteRowMarkup).join("")}</ul>${more ? playChooseMarkup("secondary-button play-invite-choose", "Choose More Friends") : ""}`;
const playChooseMarkup = (className, label) => `<button class="${className}" type="button" data-choose-friends>${label}</button>`;
const playInviteEmptyMarkup = () => `<span class="play-invite-empty-icon" aria-hidden="true">${uiIcon("person-2-fill")}</span><strong>No contacts to invite</strong><p>Invite your friends to join Valid!</p>${playChooseMarkup("primary-button", "Choose Friends")}`;
const playInvitedMark = () => Object.assign(document.createElement("span"), { className: "play-invite-row-done", textContent: "Invited" });

// InviteFriendsView: "Unlock More Polls" from the lock screen, "Invite
// Friends" after a set or part way through one. Resolves when the sheet closes.
function openPlayInviteDialog({ mode = "unlock", available = () => true, contacts = invitablePlayContacts() } = {}) {
    document.querySelector("#playInviteDialog")?.close();
    const unlock = mode === "unlock";
    const surface = unlock ? "play_lock" : { feed: "feed", midround: "play_midround" }[mode] || "play_congrats";
    const dialog = document.createElement("dialog");
    const share = (channel, button, from = surface, contact = null) => sharePlayInvite({ channel, surface: from, button, contact,
        available: mode === "feed" ? () => dialog.open && available() : available });
    dialog.id = "playInviteDialog";
    dialog.className = "ui-sheet play-invite-dialog";
    dialog.setAttribute("aria-labelledby", "playInviteTitle");
    const snapchat = `<div class="play-invite-snapchat"><img src="../assets/app/snapchat-logo.webp" width="40" height="40" decoding="async" alt=""><span><strong>Share on Snapchat</strong><small>Invite your friends to join</small></span><button type="button" data-play-invite-snapchat>Share</button></div>`;
    const sent = new Set();
    const draw = () => { dialog.innerHTML = `<div class="play-invite-sheet">
        <div class="play-invite-toolbar"><span class="ui-sheet-grabber" aria-hidden="true"></span><button class="play-invite-done" type="button" data-play-invite-done>${mode === "midround" ? "Not now" : "Done"}</button></div>
        <header class="play-invite-header"><div><img src="../assets/app/letter_aligned.webp" width="96" height="96" decoding="async" alt=""><h2 id="playInviteTitle">${unlock ? "Unlock More Polls" : "Invite Friends"}</h2></div><p>${unlock ? "Invite one friend to earn an unlock for your next poll set." : "Valid is more fun when there are more classmates"}</p></header>
        ${contacts.length
            ? `<div class="play-invite-scroll">${snapchat}${playInviteListMarkup(contacts, mode !== "midround")}</div>`
            : `<div class="play-invite-empty">${playInviteEmptyMarkup()}<button class="play-invite-snapchat-button" type="button" data-play-invite-snapchat><img src="../assets/app/snapchat-logo.webp" width="28" height="28" decoding="async" alt="">Share on Snapchat</button><button class="play-invite-messages-button" type="button" data-play-invite-messages>${uiIcon("message-fill")}Invite via Messages</button></div>`}
    </div>`;
        for (const key of sent) dialog.querySelector(`[data-play-invite-contact="${CSS.escape(key)}"]`)?.replaceWith(playInvitedMark());
    };
    draw();
    // Friends picked over this sheet join it.
    const redraw = () => { contacts = invitablePlayContacts(); draw(); };
    if (mode !== "midround") window.addEventListener("valid:contacts-changed", redraw);
    return new Promise((resolve) => {
        let succeeded = false;
        const success = (contact = null) => {
            if (!available()) return;
            if (contact?.invite_suggested) recordPlayInvited(contact);
            if (!unlock) return;
            succeeded = true;
            dialog.close();
        };
        dialog.addEventListener("click", async (event) => {
            if (event.target === dialog) {
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
                return;
            }
            if (event.target.closest("[data-play-invite-done]")) return dialog.close();
            const snap = event.target.closest("[data-play-invite-snapchat]");
            if (snap && await share("snapchat", snap)) return success();
            const messages = event.target.closest("[data-play-invite-messages]");
            if (messages && await share("imessage", messages)) return success();
            const invite = event.target.closest("[data-play-invite-contact]");
            if (!invite) return;
            const contact = contacts.find((item) => playContactKey(item) === invite.dataset.playInviteContact);
            if (!await share("web", invite, contact?.votes_label ? `${surface}_votes` : surface, contact)) return;
            sent.add(invite.dataset.playInviteContact);
            dialog.querySelector(`[data-play-invite-contact="${CSS.escape(invite.dataset.playInviteContact)}"]`)?.replaceWith(playInvitedMark());
            success(contact);
        });
        dialog.addEventListener("close", () => {
            window.removeEventListener("valid:contacts-changed", redraw);
            dialog.remove();
            resolve(succeeded);
            if (succeeded) void handlePlayInviteSuccess();
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-play-invite-done]").focus({ preventScroll: true });
    });
}

// The lock screen's invite: the sheet with contacts and Snapchat when there
// are contacts to invite, else straight to the share sheet (iOS: Messages).
async function inviteAndUnlock(button) {
    const locked = Boolean($("#playInviteBlock"));
    if (locked && invitablePlayContacts().length) {
        await openPlayInviteDialog({ mode: "unlock" });
        return;
    }
    const shared = await sharePlayInvite({ channel: "web", surface: locked ? "play_lock" : "play_not_enough_friends", button });
    if (shared && locked) await handlePlayInviteSuccess();
}

// PlayLockedView.inviteSuggestedFriend: one tap invites the named friend.
async function inviteSuggestedPlayFriend(button) {
    const friend = invitablePlayContacts().find((contact) => playContactKey(contact) === button.dataset.inviteSuggested);
    if (!friend) return;
    if (!await sharePlayInvite({ channel: "web", surface: "play_lock_suggestion", button, contact: friend })) return;
    recordPlayInvited(friend);
    await handlePlayInviteSuccess();
}

// MainTabView: "Send a memento" opens the Chats tab's new-chat flow.
async function openMementoFromPlay() {
    switchPanel("chats");
    for (let attempt = 0; attempt < 40 && state.activePanel === "chats"; attempt += 1) {
        const compose = document.querySelector("#chatsPanel [data-new-chat]");
        if (compose && compose.offsetParent) {
            compose.click();
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 75));
    }
}

// PlayCongratsView: "Congrats", the aura (with the crown and 2× for God
// Mode), "you just earned N aura", "w aura", then "Play ‹game›".
function renderPlayCongrats() {
    void preloadNotificationSoftPrompt();
    preparePlayEndCard();
    setPlayHeaderVisible(false);
    const godMode = api.user?.subscribed_user === true;
    const game = postPlayWeeklyGame();
    $("#playCard").innerHTML = `<article class="play-congrats">
        <h3>Congrats</h3>
        <div class="play-congrats-art">
            <img class="play-congrats-aura" decoding="async" src="../assets/app/aura.webp" width="150" height="150" alt="">
            ${godMode ? '<img class="play-congrats-crown" decoding="async" src="../assets/app/crown.webp" width="60" height="60" alt=""><img class="play-congrats-two-x" decoding="async" src="../assets/app/two-x.webp" width="80" height="80" alt="2x">' : ""}
        </div>
        <p>you just earned ${Number(state.playAuraEarned).toLocaleString()} aura</p>
        <div class="play-congrats-actions">
            <button class="primary-button" type="button" data-finish-play>w aura</button>
            ${game ? `<button class="play-congrats-game" type="button" data-play-congrats-game>${weeklyGameArtMarkup(game.release, 32)}<span>Play ${escapeHTML(game.release.title || "Game of the Week")}</span>${uiIcon("arrow-right")}</button>` : ""}
        </div>
    </article>`;
    if (!game && !weeklyGameState.loadedAt) void refreshWeeklyGame().then(() => {
        if (state.playComplete && postPlayWeeklyGame() && $("#playCard .play-congrats")) renderPlayCongrats();
    });
}

function renderPlay() {
    const card = $("#playCard");
    // Appear in polls is off: "Polls are off" instead of cards (iOS PlayPollsOffView).
    if (pollsOff(api.user?.id)) return renderPollsOff();
    delete card.dataset.pollsOff;
    if (state.playNeedsFriends) return renderNotEnoughFriends();
    if (state.playLocked) return renderLockedPlay();
    if (state.playComplete) return renderPlayCongrats();
    const question = state.questions[state.questionIndex];
    $("#playProgress").textContent = state.questions.length ? `Question ${Math.min(state.questionIndex + 1, state.questions.length)} of ${state.questions.length}` : "";
    if (!question) {
        if (state.questions.length && state.questionIndex >= state.questions.length) {
            state.playComplete = true;
            renderPlayCongrats();
        } else {
            state.playLocked = {};
            renderLockedPlay();
        }
        return;
    }
    const choices = choicesForQuestion(question);
    if (choices.length < 4) return renderNotEnoughFriends();
    setPlayHeaderVisible(true);
    $("#playProgress").textContent = `Question ${Math.min(state.questionIndex + 1, state.questions.length)} of ${state.questions.length}`;
    const artworkURL = api.assetURL(question.image_url);
    const submitter = playQuestionAttribution(question, api.user?.id);
    const reveal = canRevealPlaySubmitter(question, submitter)
        ? `<button class="play-reveal-submitter" type="button" data-play-reveal-submitter aria-label="Reveal who submitted this question"><img src="../assets/app/crown.webp" width="22" height="22" alt="" decoding="async"><span>Reveal</span></button>` : "";
    // Preserve reporting for a global submission without suggesting a local author.
    const named = submitter.kind === "named" && !question.is_anonymous;
    const actions = submitter.kind !== "none" || question.is_user_submitted === true
        ? `<div class="detail-overflow play-overflow"><button class="detail-overflow-button play-overflow-button" type="button" data-toggle-play-menu aria-label="More question actions" aria-expanded="false">•••</button>
            <div class="detail-overflow-menu hidden" role="menu" aria-label="Question actions"><button type="button" role="menuitem" data-play-question-action="report">${!named ? "Report a Safety Issue" : PERSON_SAFETY_COPY.report}</button>${!named ? "" : `<button type="button" role="menuitem" data-play-question-action="block">${PERSON_SAFETY_COPY.block}</button>`}</div></div>` : "";
    const attribution = submitter.kind === "none" ? actions
        : `<div class="question-attribution">${submitterAttributionContent(submitter, question.submitted_by_avatar_url, question.submitted_by_user_id)}${reveal}${actions}</div>`;
    const remainingSkips = Math.max(0, Number(state.config?.max_skips_per_set ?? 3) - state.skipsUsedInSet);
    const previousCard = card.dataset.questionId && card.dataset.questionId !== String(question.id) ? card.querySelector(":scope > .play-card") : null;
    card.innerHTML = `<article class="play-card">
        <div class="play-question-copy">${playFriendsLoaded?.tagMarkup(question.id) || ""}<h3>${escapeHTML(question.question_text)}</h3>${attribution}</div>
        <div class="question-artwork">${artworkURL ? mediaImageMarkup(artworkURL, { loading: "eager", attributes: 'fetchpriority="high"' }) : `<div class="artwork-placeholder"><img decoding="async" src="../assets/app/pencil-clipboard.webp" alt=""><span>Question artwork</span></div>`}</div>
        <div class="choice-grid">${choices.map(choiceMarkup).join("")}</div>
        <div class="play-actions">
            <button class="play-action-button" data-shuffle type="button">${uiIcon("shuffle-circle")} Shuffle</button>
            <button class="play-action-button nominate" data-nominate type="button"><img loading="lazy" decoding="async" src="../assets/app/crown.webp" alt="">Nominate</button>
            <button class="play-action-button" data-skip="${question.id}" type="button" ${remainingSkips < 1 ? "disabled" : ""}>${uiIcon("forward")} Skip (${remainingSkips})</button>
        </div>
    </article>`;
    // Short screens scroll the full poll; each new question starts at its prompt.
    if (card.dataset.questionId !== String(question.id)) {
        card.scrollTop = 0;
        card.dataset.questionId = String(question.id);
        crossFadePlayCard(card, previousCard);
        preloadPlayArtwork(state.questions[state.questionIndex + 1]);
    }
}

// PlayGameView.swift cross-fades the artwork and answer grid over 0.35 s when
// the question changes. The outgoing card stays inert underneath while it fades.
function crossFadePlayCard(card, previousCard) {
    card.querySelectorAll(":scope > .play-card-leaving").forEach((node) => node.remove());
    if (!previousCard || prefersReducedMotion()) return;
    previousCard.classList.add("play-card-leaving");
    previousCard.setAttribute("aria-hidden", "true");
    previousCard.inert = true;
    card.querySelector(":scope > .play-card")?.classList.add("play-card-entering");
    card.append(previousCard);
    setTimeout(() => previousCard.remove(), 400);
}

// PlayViewModel prefetches upcoming artwork so the next question never opens on an empty tile.
function preloadPlayArtwork(question) {
    const url = question?.image_url ? api.assetURL(question.image_url) : "";
    const source = url ? imageCandidates(url)[0] : "";
    if (!source || preloadPlayArtwork.loaded.has(source)) return;
    preloadPlayArtwork.loaded.add(source);
    const image = new Image();
    image.decoding = "async";
    image.src = source;
}
preloadPlayArtwork.loaded = new Set();

const PLAY_CONFIG_FALLBACK = {
    nomination_aura_cost: 100,
    question_submission_aura_cost: 200,
    max_custom_question_length: 280,
    max_skips_per_set: 3,
    play_lock_time_seconds: 60,
};

// PlayViewModel+QuestionLoading: count the pool first. GET /questions/unanswered
// starts the server's play lock, so it is only requested once four people exist.
function renderPollsOff() {
    const card = $("#playCard");
    setPlayHeaderVisible(false);
    $("#playProgress").textContent = "";
    if (card.dataset.pollsOff === "1") return;
    card.dataset.pollsOff = "1";
    // The refused vote's aura was taken back: Play's own "+N" may not keep flying over this screen.
    document.querySelectorAll('.aura-flight[data-aura-source="play"]').forEach((flight) => flight.remove());
    delete card.dataset.questionId;
    const userId = api.user?.id;
    // Precached, so it draws offline; the card stays as it is until it does.
    void import("./safety/polls-off.js").then(({ mountPollsOff }) => mountPollsOff(card, {
        api, userId,
        onTurnedOn: () => {
            if (api.user?.id !== userId) return;
            delete card.dataset.pollsOff;
            card.innerHTML = "";
            state.questions = [];
            state.questionIndex = 0;
            state.playLocked = null;
            void loadPlay();
        },
    })).catch(() => { delete card.dataset.pollsOff; });
}

// The initial read may finish after the welcome sheet. Only reconsider a
// short roster. Never replace the choices or spend a second round on return.
async function resumeFirstPlay(roster, current) {
    await state.playLoading;
    if (!current() || state.activePanel !== "play" || !state.playNeedsFriends || state.playLocked || state.questions.length) return;
    // Use the same filters, blocks and friend weighting as an ordinary round.
    if (roster.contacts && roster.classmates && !canStartPlay(rebuildPlayPool(roster))) return;
    await loadPlay(roster);
}

async function loadPlay(roster) {
    if (pollsOff(api.user?.id)) return renderPollsOff();
    if (state.questions.length || state.playLocked) return renderPlay();
    // One request chain at a time: a timer, an invite and a return to the
    // page can all ask for the next set at once.
    if (!state.playLoading) {
        // Only this load clears its own marker: a late one for an account that
        // left must not clear the next account's load in flight.
        const loading = loadPlaySet(roster).finally(() => { if (state.playLoading === loading) state.playLoading = null; });
        state.playLoading = loading;
    }
    return state.playLoading;
}

// SnapAuraRewardLayer: a snap that paid aura (api.js tells), shown over every tab.
addEventListener("valid:snap-aura-awarded", (event) => {
    void import("./snap-aura.js").then(({ handleAward }) => handleAward(event.detail, {
        getUserId: () => api?.user?.id || null,
        applyTotal: (total, amount) => {
            if (!state.profile) return;
            state.profile.aura_points = Number.isFinite(total) ? total : Number(state.profile.aura_points || 0) + amount;
            renderProfileHeader();
        },
    })).catch(() => null);
});

// The account and session a read started under: its answer is dropped when
// either has changed since (a sign-out in place, another account signing in).
function accountScope() {
    const userId = api.user?.id;
    const revision = api.sessionRevision;
    return () => Boolean(userId) && api.user?.id === userId && api.sessionRevision === revision;
}

async function loadPlaySet(roster) {
    const current = accountScope();
    renderPlayLoading();
    playVotes().catch(() => null);
    try {
        const [config, updated] = await Promise.all([
            state.config ? Promise.resolve(state.config) : api.getConfig().catch(() => ({ ...PLAY_CONFIG_FALLBACK })),
            refreshInviteStatus(),
        ]);
        if (!current()) return;
        state.config = config;
        if (updated) state.playInviteStatusAt = Date.now();
        state.playInviteStatusLoaded = true;
        await loadPlayRoster(roster);
        if (!current()) return;
        state.choicesByQuestion.clear();
        if (!canStartPlay(state.playPool)) {
            state.playNeedsFriends = true;
            $("#playStatus").textContent = "";
            renderPlay();
            return;
        }
        state.playNeedsFriends = false;
        const votes = await playVotes();
        // A card whose vote is still waiting was answered: it isn't dealt again.
        const waiting = new Set((await votes.waiting()).map((vote) => String(vote.questionId)));
        if (!current()) return;
        votes.resume();
        const questionBatch = await api.getPlayQuestions(api.user.id);
        if (!current()) return;
        state.questions = (questionBatch.questions || []).filter((question) => !waiting.has(String(question.id)));
        state.playChoiceHistory = [];
        $("#playStatus").textContent = "";
        renderPlay();
    } catch (error) {
        if (!current()) return;
        if (error.status === 423) {
            state.playLocked = error.detail || {};
            const updated = await refreshInviteStatus();
            if (!current()) return;
            if (updated) state.playInviteStatusAt = Date.now();
            state.playInviteStatusLoaded = true;
            $("#playStatus").textContent = "";
            renderLockedPlay();
        } else renderPlayLoadFailure(userMessage(error, "Please try again."));
    }
}

// PlayView.errorView: "Unable to Load Questions", the reason, "Try Again".
function renderPlayLoadFailure(message) {
    setPlayHeaderVisible(false);
    $("#playStatus").textContent = "";
    $("#playCard").innerHTML = `<div class="play-load-failure" role="alert"><span class="play-load-failure-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.9 18.2A2 2 0 0 0 3.6 21h16.8a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path class="play-load-failure-mark" d="M12 9v4.5M12 17h.01"/></svg></span><h2>Unable to Load Questions</h2><p>${escapeHTML(message)}</p><button class="primary-button" type="button" data-retry-play-load>Try Again</button></div>`;
}

function shufflePlayChoices() {
    const question = state.questions[state.questionIndex];
    if (!question) return;
    playFriendsLoaded?.markShuffled(question.id);
    state.choicesByQuestion.delete(question.id);
    renderPlay();
}

function nominationCandidates() {
    const question = state.questions[state.questionIndex];
    if (!question) return [];
    const shown = new Set(choicesForQuestion(question).map((choice) => choice.id));
    return state.playPool.filter((choice) => choice.user_id !== String(api.user.id) && !shown.has(choice.id) && !choice.added_from_friends);
}

// NominationSearchView: "Classmates (N)" / "Not on Valid (N)" tabs. Classmates
// rank by votes, contacts by mutual connections, then by name; without a
// search each tab shows its first 50.
function nominationTabLists() {
    const byName = (first, second) => cleanDisplayName(first.name).toLowerCase().localeCompare(cleanDisplayName(second.name).toLowerCase());
    const candidates = nominationCandidates();
    const classmates = candidates.filter((candidate) => candidate.is_classmate)
        .sort((first, second) => Number(second.vote_count || 0) - Number(first.vote_count || 0) || byName(first, second));
    const contacts = candidates.filter((candidate) => !candidate.is_six7_user && cleanDisplayName(candidate.name))
        .sort((first, second) => Number(second.mutual_strength || 0) - Number(first.mutual_strength || 0) || byName(first, second));
    return { classmates, contacts };
}

function nominationRowMarkup(candidate, cost) {
    const name = cleanDisplayName(candidate.name) || candidate.name;
    const mutuals = Math.max(0, Number(candidate.mutual_strength || 0));
    const detail = candidate.is_classmate
        ? (candidate.grade ? formatGrade(candidate.grade) : "")
        : mutuals ? `${mutuals} mutual connection${mutuals === 1 ? "" : "s"}` : "";
    return `<button class="nomination-row" type="button" data-nomination="${escapeHTML(candidate.id)}">
        ${avatarMarkup({ ...candidate, first_name: name, last_name: "" }, "choice-avatar")}<span class="nomination-row-copy"><strong>${escapeHTML(name)}</strong>${detail ? `<small>${escapeHTML(detail)}</small>` : ""}</span>
        <span class="nomination-cost"><img loading="lazy" decoding="async" src="../assets/app/aura.webp" alt="">${cost}</span>
    </button>`;
}

function renderNominationList() {
    const query = $("#nominationSearch").value.trim().toLowerCase();
    const lists = nominationTabLists();
    const tab = state.nominationTab === "contacts" ? "contacts" : "classmates";
    const tabs = $("#nominationTabs");
    tabs.hidden = !lists.classmates.length && !lists.contacts.length;
    tabs.querySelector('[data-nomination-tab="classmates"]').textContent = `Classmates (${lists.classmates.length})`;
    tabs.querySelector('[data-nomination-tab="contacts"]').textContent = `Not on Valid (${lists.contacts.length})`;
    tabs.querySelectorAll("[data-nomination-tab]").forEach((button) => {
        const selected = button.dataset.nominationTab === tab;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-selected", String(selected));
    });
    $("#nominationSearch").placeholder = tab === "classmates" ? "Search classmates" : "Search contacts";
    const base = lists[tab];
    const results = query ? base.filter((candidate) => cleanDisplayName(candidate.name).toLowerCase().includes(query)) : base.slice(0, 50);
    const cost = Number(state.config?.nomination_aura_cost ?? 100);
    $("#nominationList").innerHTML = results.length
        ? results.map((candidate) => nominationRowMarkup(candidate, cost)).join("")
        : query
            ? `<div class="nomination-empty">${uiIcon("person-slash")}<strong>No results found</strong><span>Try a different search term</span></div>`
            : `<div class="nomination-empty">${uiIcon("person-badge-plus")}<strong>No one available to nominate</strong></div>`;
}

function openNominationDialog() {
    $("#nominationSearch").value = "";
    $("#nominationStatus").textContent = "";
    state.nominationTab = "classmates";
    renderNominationList();
    $("#nominationDialog").showModal();
    $("#nominationSearch").focus();
}

function nominateClassmate(candidateId) {
    const question = state.questions[state.questionIndex];
    const candidate = nominationCandidates().find((item) => item.id === candidateId);
    if (!question || !candidate) return;
    const cost = auraCost("nominate");
    if (Number(state.profile?.aura_points || 0) < cost) {
        $("#nominationStatus").textContent = `You need ${cost} aura to nominate someone. You have ${Number(state.profile?.aura_points || 0)} aura.`;
        return;
    }
    $("#nominationStatus").textContent = "";
    // Same confirm-and-spend sheet as boosts and reveals; it calls submitNomination.
    openAuraSpend("nominate", { candidate, question });
    // PlayGameView+Overlays: "This will cost N aura points." and a "Nominate" button.
    if ($("#auraSpendDialog").open && state.pendingAuraPurchase?.kind === "nominate") {
        $("#auraSpendMessage").textContent = `This will cost ${cost.toLocaleString()} aura points.`;
        const confirm = $("#confirmAuraSpend");
        confirm.dataset.label = "Nominate";
        confirm.innerHTML = "<span>Nominate</span>";
    }
}

async function submitNomination({ candidate, question }) {
    const current = accountScope();
    const cost = auraCost("nominate");
    const votes = await playVotes();
    const vote = await votes.save(question, answerPayload({
        questionId: question.id,
        selected: candidate,
        choices: choicesForQuestion(question),
        isNomination: true,
        clientRequestId: crypto.randomUUID?.(),
    }), { cost });
    if (!current()) return;
    // On the device: the card is answered now and the request follows, as on the
    // iPhone. Otherwise the sheet waits for the server.
    if (!vote.saved) await votes.sendNow(vote);
    if (!current()) return;
    $("#nominationDialog").close();
    if (state.questions[state.questionIndex] === question && beginPlayTransition(question, { voted: true })) schedulePlayAdvance(question, PLAY_ANSWER_HOLD_MS);
    if (vote.saved) votes.send(vote);
}

// iOS PlayViewModel.selectAnswer: medium haptic, instant selection, every choice
// locked, and a fixed hold before advancing whatever the network does
// (PlayAdvanceTiming). The server response only reconciles aura and streak.
const PLAY_ANSWER_HOLD_MS = 600;
const PLAY_SKIP_HOLD_MS = 350;

function beginPlayTransition(question, { voted = false } = {}) {
    if (state.playTransition || !question) return false;
    state.playTransition = { questionId: question.id };
    // PlayGameView: Shuffle, Nominate and Skip leave while the answer shows.
    if (voted) $("#playCard .play-actions")?.classList.add("answered");
    $$("#playCard .choice-button, #playCard .play-action-button, #playCard .play-overflow-button").forEach((button) => { button.disabled = true; });
    return true;
}

function schedulePlayAdvance(question, delay) {
    setTimeout(() => {
        if (state.playTransition?.questionId !== question.id) return;
        state.playTransition = null;
        if (state.questions[state.questionIndex] !== question) return;
        state.questionIndex += 1;
        renderPlay();
        offerMidRoundInvite();
    }, delay);
}

// PlayMidRoundInvite.offerIfDue: once a round, after this many polls voted,
// nominated or skipped, and only with someone to invite.
function offerMidRoundInvite() {
    const after = Number(state.config?.play_midround_invite_after ?? 5);
    const question = state.questions[state.questionIndex];
    if (!(after > 0) || state.questionIndex < after || !question) return;
    const contacts = invitablePlayContacts();
    if (!contacts.length) return;
    const account = accountScope();
    void import("./play-extras/midround-invite.js").then(({ offer }) => offer({
        getAPI: () => api, demoMode, userId: api.user.id, questions: state.questions, contacts, firstName: playContactFirstName,
        current: () => account() && state.activePanel === "play" && state.questions[state.questionIndex] === question && !state.playTransition && !document.querySelector("dialog[open]"),
        open: (ordered) => openPlayInviteDialog({ mode: "midround", available: account, contacts: ordered }),
    })).catch(() => null);
}

async function answerPlayQuestion(choiceId) {
    const question = state.questions[state.questionIndex];
    if (!question || state.playTransition) return;
    const choices = choicesForQuestion(question);
    const selected = choices.find((choice) => choice.id === choiceId);
    if (!selected || !beginPlayTransition(question)) return;
    const current = accountScope();
    const votes = playVotesLoaded;
    $$(".choice-button").forEach((button) => button.classList.toggle("selected", button.dataset.choice === choiceId));
    haptic("medium");
    // On the device before the card shows as answered (recordDurableVote).
    const vote = await votes.save(question, answerPayload({
        questionId: question.id,
        selected,
        choices,
        clientRequestId: crypto.randomUUID?.(),
        ...(playFriendsLoaded ? playFriendsLoaded.voteFields(selected, question.id) : playFriendsVoteFields(state.config, selected, { viewerId: api.user?.id })),
    }));
    if (!current()) return;
    $("#playCard .play-actions")?.classList.add("answered");
    const selectedButton = $(`[data-choice="${CSS.escape(choiceId)}"]`);
    const previousAura = Math.max(0, Number(state.profile?.aura_points || 0));
    const previousStreak = Math.max(0, Number(state.profile?.current_streak || 0));
    const previousMultiplier = Math.max(1, Number(state.profile?.streak_multiplier || 1));
    const expectedAura = vote.aura;
    if (state.profile && expectedAura > 0) {
        state.profile.aura_points = previousAura + expectedAura;
        state.playAuraEarned += expectedAura;
        protectOptimisticEarnedProfile(state.profile.aura_points, previousStreak, previousMultiplier);
        renderProfileHeader();
        animateAuraChange(expectedAura, selectedButton);
    }
    // PlayViewModel+Answering: a vote for a contact who isn't on Valid asks to
    // invite them, and the next question waits for that answer.
    const invitePrompt = votePromptInvite(selected);
    if (invitePrompt) void promptVoteInvite(question, invitePrompt);
    else schedulePlayAdvance(question, PLAY_ANSWER_HOLD_MS);
    votes.send(vote);
}

function offerRepeatPick(prompt) {
    const current = accountScope();
    const canOffer = () => current() && playChatsEnabled() && state.config.repeat_pick_connect_enabled === true &&
        !repeatPartnerBlocked(api.user.id, prompt.target_user_id);
    // A missed optional prompt must never retry an accepted vote.
    if (canOffer()) void import("./repeat-picks/play.js")
        .then(({ offer }) => offer(api, prompt, canOffer, openChatFromElsewhere))
        .catch(() => {});
}

// enable_invite_after_vote; with enable_invite_suggestions on, only once the
// friend has 3 votes (InvitePromptInfo.suggestionMinVotes), counting this one.
function votePromptInvite(choice) {
    if (state.config?.enable_invite_after_vote !== true || !choice || choice.user_id || choice.is_six7_user) return null;
    const suggestionsOn = state.config?.enable_invite_suggestions !== false;
    const votes = Math.max(0, Number(choice.vote_count || 0)) + 1;
    if (suggestionsOn && votes < 3) return null;
    return { name: cleanDisplayName(choice.name) || "your friend", votes: suggestionsOn ? votes : null };
}

// PlayGameView+Overlays' ConfirmationModal, then the invite, then the toast.
async function promptVoteInvite(question, { name, votes }) {
    const accepted = await confirmSheet({
        title: `Invite ${name}?`,
        message: votes ? `They have ${votes.toLocaleString()} votes waiting on Valid.` : "Valid is more fun with more people! :)",
        confirmLabel: "Invite",
        cancelLabel: "Cancel",
    });
    if (accepted && await sharePlayInvite({ channel: "web", surface: "vote_prompt" })) {
        showToast(`\u{1F525} nice - ${name} can vote on you when they join`);
    }
    schedulePlayAdvance(question, 0);
}

// PlayCongratsView.handleContinue: "w aura" asks for notifications first,
// then shows the invite sheet (when there are contacts to invite), and the
// lock starts once that closes.
async function finishPlaySet(button = null) {
    if (state.playFinishing) return;
    state.playFinishing = true;
    if (button) button.disabled = true;
    try {
        const current = accountScope();
        const prompt = await preloadNotificationSoftPrompt();
        if (!current() || !state.playComplete) return;
        if (prompt) await prompt.askForNotifications({ reason: "play_congrats" });
        if (!current()) return;
        if (!api.user?.id || !state.playComplete) return;
        // With no contacts yet, the same moment asks for some: once per account.
        if (!state.playContacts?.length && contactsPickerSupported() && !contactsExplained()) {
            contactsExplained("asked");
            await chooseFriends();
        } else if (invitablePlayContacts().length) await openPlayInviteDialog({ mode: "congrats" });
    } catch (_) { /* The lock still starts. */ }
    finally { state.playFinishing = false; }
    if (!state.playComplete) return;
    beginPlayCooldown();
}

function beginPlayCooldown() {
    state.playComplete = false;
    state.playAuraEarned = 0;
    state.skipsUsedInSet = 0;
    state.questions = [];
    state.questionIndex = 0;
    state.choicesByQuestion.clear();
    const lockSeconds = Math.max(1, Number(state.config?.play_lock_time_seconds ?? 60));
    state.playLocked = { locked_until: new Date(Date.now() + lockSeconds * 1000).toISOString() };
    playEndCard?.finish();
    renderLockedPlay();
}

// PlayViewModel.skipQuestion: shake the aura counter, record the skip in the
// background, and advance after 0.35 s. Failed skips retry until they land.
function skipPlayQuestion(questionId) {
    const question = state.questions[state.questionIndex];
    if (!question || String(question.id) !== String(questionId) || state.playTransition) return;
    const remaining = Math.max(0, Number(state.config?.max_skips_per_set ?? 3) - state.skipsUsedInSet);
    if (remaining < 1) return showToast("You've used all skips for this poll set.");
    if (!beginPlayTransition(question)) return;
    state.skipsUsedInSet += 1;
    restartChipAnimation($("#auraCount")?.closest(".play-aura-chip"), "aura-shake");
    schedulePlayAdvance(question, PLAY_SKIP_HOLD_MS);
    void recordPlaySkip(question.id);
}

const pendingPlaySkips = new Map();

async function recordPlaySkip(questionId, attempt = 0) {
    const userId = api.user?.id;
    if (!userId) return;
    try {
        await api.skipQuestion(userId, questionId);
        pendingPlaySkips.delete(questionId);
    } catch (error) {
        if (error?.status && error.status < 500 && error.status !== 408 && error.status !== 429) {
            pendingPlaySkips.delete(questionId);
            return;
        }
        if (!pendingPlaySkips.has(questionId) && attempt === 0) showToast("Skipped. We'll save it when your connection is back.");
        pendingPlaySkips.set(questionId, { userId, attempt: attempt + 1 });
        if (attempt < 4 && navigator.onLine !== false) {
            setTimeout(() => {
                const pending = pendingPlaySkips.get(questionId);
                if (pending && api.user?.id === pending.userId) void recordPlaySkip(questionId, pending.attempt);
            }, 2000 * 2 ** attempt);
        }
    }
}

function retryPendingPlaySkips() {
    for (const [questionId, pending] of pendingPlaySkips) {
        if (api.user?.id === pending.userId) void recordPlaySkip(questionId, pending.attempt);
    }
}

async function moderatePlayQuestion(action) {
    const question = state.questions[state.questionIndex];
    if (!question) return;
    const submitter = playQuestionAttribution(question, api.user?.id);
    if (submitter.kind === "none" && question.is_user_submitted !== true) return;
    if (action === "block" && (submitter.kind !== "named" || question.is_anonymous)) return;
    if (action !== "block") {
        // PlayGameView.reportConfiguration: categories, then details; sent from the sheet.
        const flows = await safetyFlows();
        if (!flows) return;
        const { reportQuestion } = flows;
        if (!await reportQuestion({ api, viewerId: api.user.id, questionId: question.id, surface: "play", userMessage })) return;
        state.questionIndex += 1;
        renderPlay();
        showToast("Reported to Valid");
        return;
    }
    // PlayGameView: a named sender's Block is the standard "Block {first}?".
    if (!await confirmBlock(String(question.submitted_by_name || "").trim().split(/\s+/)[0])) return;
    try {
        await api.blockQuestionSubmitter(api.user.id, question.id);
        state.questionIndex += 1;
        renderPlay();
        showToast(action === "block" ? "Submitter blocked" : "Reported to Valid");
    } catch (error) {
        showToast(userMessage(error, `Could not ${action} this question.`));
    }
}

function canRevealPlaySubmitter(question, submitter) {
    return submitter.kind === "anonymous" && !submitter.viewerIsAuthor
        && question.can_reveal_submitter === true && !question.question_submitter_revealed;
}

// PlayGameView.anonymousSubmitterRow: God Mode's crown "Reveal" on an
// anonymous question, with the reveal or aura confirm first.
async function revealPlayQuestionSubmitter(button) {
    const question = state.questions[state.questionIndex];
    if (!question || !canRevealPlaySubmitter(question, playQuestionAttribution(question, api.user?.id))) return;
    if (api.user?.subscribed_user !== true) return openGodModePitch();
    const remaining = Math.max(0, Number(state.profile?.remaining_reveals || 0));
    const cost = Math.max(0, Number(state.config?.full_reveal_aura_cost ?? DEFAULT_FULL_REVEAL_AURA_COST));
    if (remaining <= 0 && Number(state.profile?.aura_points || 0) < cost) return void alertSheet({ title: "Couldn't reveal this question", message: "You need another reveal or more aura to do that." });
    const left = Math.max(0, remaining - 1);
    if (!await confirmSheet(remaining > 0
        ? { title: "Reveal who made this question?", message: `This uses 1 of your weekly reveals. You will have ${left} ${left === 1 ? "reveal" : "reveals"} left.`, confirmLabel: "Use 1 Reveal" }
        : { title: "Reveal who made this question?", message: `Spend ${cost.toLocaleString()} aura to reveal the classmate who submitted it.`, confirmLabel: `Spend ${cost.toLocaleString()} aura` })) return;
    button.disabled = true;
    try {
        const result = await api.revealQuestionSubmitter(api.user.id, question.id);
        Object.assign(question, { question_submitter_revealed: true, submitted_by_name: result.full_name, submitted_by_user_id: result.submitted_by_user_id, submitted_by_avatar_url: result.profile_picture_url });
        clearOptimisticEarnedProfile();
        if (state.profile) {
            state.profile.remaining_reveals = Math.max(0, Number(result.remaining_reveals || 0));
            if (Number.isFinite(Number(result.total_aura_points))) state.profile.aura_points = Number(result.total_aura_points);
            renderProfileHeader();
        }
        if (state.questions[state.questionIndex] === question && !state.playTransition) renderPlay();
    } catch (error) {
        void alertSheet({ title: "Couldn't reveal this question", message: userMessage(error, "Please try again.") });
        if (button.isConnected) button.disabled = false;
    }
}

async function refreshProfile() {
    const previous = graduation?.revision || 0;
    const current = accountScope();
    try {
        const [profile, currentUser] = await Promise.all([
            api.getProfile(api.user.id),
            api.getUser(api.user.id).catch(() => api.user),
        ]);
        if (!current() || previous !== (graduation?.revision || 0)) return;
        state.profile = mergeOptimisticEarnedProfile(profile);
        api.user = { ...api.user, ...currentUser };
        renderProfileHeader();
        renderProfilePanel();
    } catch (_) { /* The action succeeded; totals can catch up later. */ }
}

function askAccessRestricted() {
    return Boolean(state.askAccess && state.askAccess.status !== "allowed");
}

function formatSafetyNoticeDate(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, {
        month: "long",
        day: "numeric",
        year: "numeric",
    });
}

function showNextAskSafetyNotice() {
    const dialog = $("#askSafetyNoticeDialog");
    const notice = state.askSafetyNotices[0];
    if (!notice) {
        if (dialog.open) dialog.close();
        return;
    }
    $("#askSafetyNoticeTitle").textContent = notice.title;
    $("#askSafetyNoticeMessage").textContent = notice.message;
    $("#askSafetyNoticeDate").textContent = formatSafetyNoticeDate(notice.created_at);
    $("#askSafetyNoticeStatus").textContent = "";
    const button = $("#acknowledgeAskSafetyNotice");
    button.dataset.label = "I understand";
    button.textContent = "I understand";
    button.disabled = false;
    if (!dialog.open) dialog.showModal();
}

async function refreshAskSafetyState({ force = false } = {}) {
    // Three requests: refresh on foreground at most every 5 minutes.
    if (!api.user?.id || state.askSafetyRefresh || (!force && Date.now() - (state.askSafetyRefreshedAt || 0) < 300_000)) return;
    const current = accountScope();
    state.askSafetyRefresh = true;
    state.askSafetyRefreshedAt = Date.now();
    try {
        const [access, notices, history] = await Promise.all([
            api.getAnonymousAskAccess(api.user.id),
            api.getAnonymousAskSafetyNotices(api.user.id),
            api.getAnonymousAskSafetyNotices(api.user.id, true),
        ]);
        if (!current()) return;
        state.askAccess = access;
        state.askSafetyNotices = notices;
        state.askSafetyNoticeHistory = history;
        if (state.askLink) renderAskLink();
        showNextAskSafetyNotice();
    } catch (_) {
        // Keep the last authoritative safety state until the next refresh.
        if (current()) state.askSafetyRefreshedAt = 0;
    } finally {
        if (current()) state.askSafetyRefresh = false;
    }
}

async function acknowledgeAskSafetyNotice() {
    const notice = state.askSafetyNotices[0];
    if (!notice) return;
    const button = $("#acknowledgeAskSafetyNotice");
    setButtonLoading(button, true, "Saving…");
    try {
        await api.acknowledgeAnonymousAskSafetyNotice(api.user.id, notice.id);
        state.askSafetyNotices.shift();
        showNextAskSafetyNotice();
    } catch (error) {
        $("#askSafetyNoticeStatus").textContent = userMessage(error, "Could not save your acknowledgement.");
        setButtonLoading(button, false);
    }
}

function renderAskSafetyHistory() {
    const list = $("#askSafetyHistoryList");
    if (!state.askSafetyNoticeHistory.length) {
        list.innerHTML = `<div class="empty-card"><strong>No safety notices</strong><p>You do not have any Ask Me warnings or restrictions.</p></div>`;
        return;
    }
    list.innerHTML = state.askSafetyNoticeHistory.map((notice) => `<article class="ask-safety-history-card">
        <div><strong>${escapeHTML(notice.title)}</strong><time>${escapeHTML(formatSafetyNoticeDate(notice.created_at))}</time></div>
        <p>${escapeHTML(notice.message)}</p>
    </article>`).join("");
}

async function openAskSafetyHistory() {
    const dialog = $("#askSafetyHistoryDialog");
    $("#askSafetyHistoryStatus").textContent = "Loading notices…";
    renderAskSafetyHistory();
    dialog.showModal();
    try {
        state.askSafetyNoticeHistory = await api.getAnonymousAskSafetyNotices(api.user.id, true);
        $("#askSafetyHistoryStatus").textContent = "";
        renderAskSafetyHistory();
    } catch (error) {
        $("#askSafetyHistoryStatus").textContent = userMessage(error, "Could not load safety notices.");
    }
}

async function retryAskAccess(button) {
    if (button.disabled || state.askAccess) return;
    const current = accountScope();
    button.disabled = true;
    try {
        const access = await api.getAnonymousAskAccess(api.user.id);
        if (!current() || state.askAccess) return;
        state.askAccess = access;
        renderAskLink();
    } catch (_) {
        if (current()) showToast("We couldn’t check your Ask Me access.");
    } finally {
        if (current()) button.disabled = false;
    }
}

function renderAskLink() {
    const link = state.askLink;
    if (!link) return;
    const restricted = askAccessRestricted();
    const host = $("#askLinkCard");
    if (profileRedesign() && state.askAccess && !restricted && !askLinkSectionHome.parentNode && state.config?.enable_ngl_link !== false) {
        const draw = (module) => module.mountProfileAsk(host, {
            active: Boolean(link.is_active), busy: state.askLinkBusy, theme: state.profilePrompt,
            onTheme: (theme) => { state.profilePrompt = theme; }, shareIconMarkup,
        });
        if (asksView) return draw(asksView);
        const current = accountScope();
        const placeholder = document.createElement("article");
        placeholder.className = "profile-ask";
        placeholder.setAttribute("aria-busy", "true");
        host.replaceChildren(placeholder);
        void asks().then((module) => {
            if (current() && placeholder.isConnected) draw(module);
        }).catch(() => {
            if (current() && placeholder.isConnected) renderAskSettings(link, restricted);
        });
        return;
    }
    renderAskSettings(link, restricted);
}

function renderAskSettings(link, restricted) {
    // Access and link are independent requests. On a partial response, let
    // someone turn their link off, but never offer sharing or activation.
    const unknown = !state.askAccess;
    const inactiveCopy = restricted
        ? "Your link is off while your Ask Me access is restricted."
        : "Turn this on when you are ready. You can switch it off again anytime.";
    const activeDescription = link.is_active && !restricted
        ? (unknown ? "You can still turn off your link." : "People can ask from your profile or shared link.")
        : "Your profile and shared links will not accept messages.";
    $("#askLinkCard").innerHTML = `<article class="ask-link-card">
        <div class="ask-link-heading"><div><strong>Ask Me</strong><span>Allow people with your Ask Me link to send you private questions. You'll see their grade and gender, but not their name. Nothing is posted to your school.</span></div></div>
        ${unknown ? `<p role="status">We couldn’t check your Ask Me access.</p><button type="button" class="secondary-button" data-retry-ask-access>Try again</button>` : ""}
        ${restricted ? `<div class="ask-safety-restriction"><span>${escapeHTML(state.askAccess.message || "Your Ask Me access is currently unavailable.")}</span></div>` : ""}
        <button class="ask-link-toggle-row" type="button" role="switch" aria-label="Allow private questions" aria-checked="${link.is_active && !restricted}" data-toggle-link ${restricted || (unknown && !link.is_active) ? "disabled" : ""}>
            <span><strong>${link.is_active && !restricted ? "Ask Me is on" : "Ask Me is off"}</strong><small>${escapeHTML(activeDescription)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        ${link.is_active && !restricted && !unknown ? `<button class="ask-url" type="button" data-copy-link aria-label="Copy ask link"><span class="ask-url-icon">${appSymbolMarkup("link")}</span><span>${escapeHTML(link.share_url.replace(/^https:\/\//, ""))}</span><strong>Copy</strong></button>` : ""}
        ${link.is_active && !restricted && !unknown ? `<div class="share-platform-row"><span class="share-platform-label">Open On:</span><button class="share-platform-button snapchat" type="button" data-share-link="snapchat" aria-label="Share ask link to Snapchat">${shareIconMarkup("snapchat")}</button><button class="share-platform-button instagram" type="button" data-share-link="instagram" aria-label="Share ask link to Instagram">${shareIconMarkup("instagram")}</button></div>` : ""}
        ${(!link.is_active && !unknown) || restricted ? `<p class="ask-link-paused">${escapeHTML(inactiveCopy)}</p>` : ""}
        <div class="ask-link-controls"><button class="text-button icon-text-button" type="button" data-rotate-link>${appSymbolMarkup("reset")}<span>Reset ask link</span></button></div>
        ${state.askSafetyNoticeHistory.length ? `<button class="text-button ask-safety-history-button icon-text-button" type="button" data-ask-safety-history>${appSymbolMarkup("shield")}<span>Ask Me safety notices</span></button>` : ""}
    </article>`;
}

function askStoryPlatformLabel(platform) {
    return platform === "instagram" ? "Instagram" : "Snapchat";
}

function requestAskStoryShare(platform) {
    state.pendingAskStoryPlatform = platform;
    state.askStoryFile = null;
    state.askStoryShareURL = null;
    const label = askStoryPlatformLabel(platform);
    $("#askStoryConfirmPlatformIcon").innerHTML = shareIconMarkup(platform);
    $("#askStoryConfirmTitle").textContent = `Share on ${label}?`;
    const steps = platform === "instagram" ? "Add your link with a Link sticker." : "Add your link with Attach to Snap.";
    $("#askStoryConfirmMessage").textContent = isAndroidDevice()
        ? `Valid will create a Story image and copy your Ask Me link. ${steps}`
        : "Valid will create a story image and copy your ask link. On iPhone, choose Save Image in the next share sheet.";
    $("#askStoryConfirmStatus").textContent = "";
    state.pendingAskPrompt = $("#askLinkCard [data-ask-preview]")?.getAttribute("aria-label") || undefined;
    state.askShareRevision++;
    state.pendingAskActivation = !state.askLink?.is_active;
    if (state.pendingAskActivation) {
        $("#askStoryConfirmTitle").textContent = `Turn on Ask Me and share on ${label}?`;
        $("#askStoryConfirmMessage").textContent = "People with your link will be able to ask you anonymous questions. " + $("#askStoryConfirmMessage").textContent;
    }
    if (state.pendingAskPrompt) $("#askStoryConfirmMessage").textContent += ` “${state.pendingAskPrompt}”`;
    const button = $("#confirmAskStoryShare");
    button.dataset.label = state.pendingAskActivation ? "Turn on and continue" : "Continue";
    button.textContent = button.dataset.label;
    button.disabled = false;
    $("#askStoryConfirmDialog").showModal();
}

function renderAskStoryInstructions(platform, copied, imageHandled) {
    const label = askStoryPlatformLabel(platform);
    const steps = platform === "instagram"
        ? ["Open Instagram", "Choose the saved photo", "Add a Link sticker"]
        : ["Open Snapchat", "Go to Camera Roll", "Edit Photo + Add Link", "Tap the blue “Attach to Snap” button at the bottom"];
    $("#askStoryInstructionsPlatformIcon").innerHTML = shareIconMarkup(platform);
    $("#askStoryInstructionsStatus").textContent = `${imageHandled ? "Image ready" : "Save the image below"} • ${copied ? "Link copied" : "Tap Copy link below"}`;
    $("#askStoryInstructionsSteps").innerHTML = steps.map((step, index) => `<li><span>${index + 1}</span><strong>${escapeHTML(step)}</strong></li>`).join("");
    $("#openAskStoryApp").textContent = `Open ${label}`;
    $("#openAskStoryApp").dataset.platform = platform;
    const save = $("#saveAskStoryImage");
    const shareable = canShareStoryImage(state.askStoryFile);
    save.dataset.label = shareable ? "Share image" : "Download image";
    save.textContent = save.dataset.label;
    $("#downloadAskStoryImage").hidden = !shareable;
    $("#openAskStoryApp").classList.toggle("primary-button", imageHandled);
    $("#openAskStoryApp").classList.toggle("secondary-button", !imageHandled);
    save.classList.toggle("primary-button", !imageHandled);
    save.classList.toggle("secondary-button", imageHandled);
    if (!imageHandled) $("#openAskStoryApp").before(save);
    else $("#openAskStoryApp").after(save);
    $("#copyAskStoryLink").classList.toggle("hidden", copied);
}

function openAskStoryInstructions(platform, copied, imageHandled) {
    renderAskStoryInstructions(platform, copied, imageHandled);
    const dialog = $("#askStoryInstructionsDialog");
    if (!dialog.open) dialog.showModal();
}

function canShareStoryImage(file) {
    try { return Boolean(file && navigator.share && navigator.canShare?.({ files: [file] })); }
    catch { return false; }
}

async function presentAskStoryFile(file) {
    // iOS filters destinations by payload type. Keep the link on the
    // clipboard and the share sheet image-only, including on a fresh tap.
    if (canShareStoryImage(file)) await navigator.share({ files: [file] });
    else downloadShareFile(file);
    return true;
}

async function prepareAskStoryShare() {
    const platform = state.pendingAskStoryPlatform;
    if (!state.askLink || !platform || state.askAccess?.status !== "allowed" || state.askLinkBusy) return;
    const current = accountScope();
    const revision = state.askShareRevision;
    const sameRequest = () => current() && state.askShareRevision === revision;
    const confirmed = () => sameRequest() && state.askAccess?.status === "allowed" && $("#askStoryConfirmDialog").open;
    const prompt = state.pendingAskPrompt;
    const button = $("#confirmAskStoryShare");
    setButtonLoading(button, true, "Creating story…");
    $("#askStoryConfirmStatus").textContent = "";
    try {
        if (!state.askLink.is_active && state.pendingAskActivation) await toggleAskLink();
        if (!confirmed()) return;
        if (!state.askLink?.is_active || askAccessRestricted()) {
            $("#askStoryConfirmStatus").textContent = "Ask Me is off. Turn it on to share.";
            return;
        }
        const share = await api.trackAskShare(api.user.id, platform);
        if (!confirmed()) return;
        const shareURL = share?.share_url || state.askLink.share_url;
        const file = await (await shareCards()).createAskStoryFile(platform, prompt);
        if (!confirmed()) return;
        const copied = await copyShareLink(shareURL);
        if (!confirmed()) return;
        state.askStoryFile = file;
        state.askStoryShareURL = shareURL;
        $("#askStoryConfirmDialog").close();
        let imageHandled = false;
        try {
            imageHandled = await presentAskStoryFile(file);
        } catch (_) { /* A direct Save image tap preserves Safari's user gesture. */ }
        if (sameRequest()) openAskStoryInstructions(platform, copied, imageHandled);
    } catch (error) {
        if (confirmed()) $("#askStoryConfirmStatus").textContent = userMessage(error, "Could not create the story image.");
    } finally {
        if (sameRequest()) setButtonLoading(button, false);
    }
}

async function saveAskStoryImageAgain() {
    const platform = state.pendingAskStoryPlatform;
    const file = state.askStoryFile;
    if (!platform || !file) return;
    const button = $("#saveAskStoryImage");
    setButtonLoading(button, true, "Opening…");
    try {
        const copied = $("#copyAskStoryLink").classList.contains("hidden");
        await presentAskStoryFile(file);
        renderAskStoryInstructions(platform, copied, true);
    } catch (error) {
        if (error.name !== "AbortError") $("#askStoryInstructionsStatus").textContent = "Could not save the image. Please try again.";
    } finally {
        setButtonLoading(button, false);
    }
}

function openAskStoryApp() {
    const platform = state.pendingAskStoryPlatform;
    if (!platform) return;
    if (state.askStoryShareURL) copyShareLink(state.askStoryShareURL);
    window.location.href = platform === "instagram" ? "instagram://" : "snapchat://";
}

/**
 * The Ask Me card in its own sheet (iOS AskLinkSheet, the Inbox card's gear):
 * Settings' own card (#askLinkSection), moved in while the sheet is open and
 * put back after, so both places are one card with one set of handlers.
 */
let askLinkSettingsScreen = null;
const askLinkSectionHome = document.createComment("askLinkSection");
function openAskLinkSettings() {
    const section = $("#askLinkSection");
    if (!section || !state.askLink) return;
    if (!askLinkSettingsScreen) {
        askLinkSettingsScreen = document.createElement("section");
        askLinkSettingsScreen.id = "askLinkSettingsScreen";
        askLinkSettingsScreen.className = "detail-screen ask-link-settings-screen hidden";
        askLinkSettingsScreen.setAttribute("role", "dialog");
        askLinkSettingsScreen.setAttribute("aria-modal", "true");
        askLinkSettingsScreen.setAttribute("aria-label", "Ask Me");
        askLinkSettingsScreen.innerHTML = '<header class="detail-screen-header"><span></span><strong>Ask Me</strong><button class="detail-back-button sheet-text-control ask-link-settings-done" type="button" data-focus-on-open><span>Done</span></button></header><div class="detail-screen-content" data-ask-link-settings></div>';
        askLinkSettingsScreen.querySelector(".ask-link-settings-done").addEventListener("click", () => closeDetailScreen(askLinkSettingsScreen));
        // Closed by Done or Back: the card goes home.
        new MutationObserver(() => {
            if (!askLinkSettingsScreen.classList.contains("hidden") || !askLinkSectionHome.parentNode) return;
            askLinkSectionHome.replaceWith(section);
            if (state.askLink) renderAskLink();
            asksView?.syncAskLink(state.askLink);
        }).observe(askLinkSettingsScreen, { attributes: true, attributeFilter: ["class"] });
        document.body.append(askLinkSettingsScreen);
    }
    if (!askLinkSectionHome.parentNode) section.before(askLinkSectionHome);
    askLinkSettingsScreen.querySelector("[data-ask-link-settings]").append(section);
    section.classList.remove("hidden");
    renderAskLink();
    openDetailScreen(askLinkSettingsScreen);
}

/**
 * The Story share without its confirm step (the Ask Me prompt's Story
 * buttons, AskLinkModel.shareDirectly): a tracked link, the card with
 * `prompt`, the link copied, the share sheet or a download, then the posting
 * steps. Throws for the caller's alert.
 */
async function startAskStoryShare(platform, { prompt, link, stillOpen } = {}) {
    const current = accountScope();
    const revision = ++state.askShareRevision;
    const valid = () => current() && revision === state.askShareRevision && (!stillOpen || stillOpen());
    if (!valid()) return;
    if (link) state.askLink = link;
    state.pendingAskStoryPlatform = platform;
    state.askStoryFile = null;
    state.askStoryShareURL = null;
    const share = await api.trackAskShare(api.user.id, platform);
    if (!valid()) return;
    const shareURL = share?.share_url || state.askLink?.share_url;
    const file = await (await shareCards()).createAskStoryFile(platform, prompt);
    if (!valid()) return;
    const copied = await copyShareLink(shareURL);
    if (!valid()) return;
    state.askStoryFile = file;
    state.askStoryShareURL = shareURL;
    let imageHandled = false;
    try {
        imageHandled = await presentAskStoryFile(file);
    } catch (_) { /* A direct Save image tap preserves Safari's user gesture. */ }
    if (valid()) openAskStoryInstructions(platform, copied, imageHandled);
}

async function shareAskLink(forceCopy, platform = "other") {
    if (!state.askLink || !state.askAccess) return;
    if (askAccessRestricted()) {
        showToast(state.askAccess.message || "Your Ask Me access is restricted.");
        return;
    }
    if (!forceCopy && ["snapchat", "instagram"].includes(platform)) {
        requestAskStoryShare(platform);
        return;
    }
    try {
        const current = accountScope();
        const copied = await copyShareLink(state.askLink.share_url);
        if (!current()) return;
        if (!copied) throw new Error("Copy failed");
        const copy = $("#askLinkCard .profile-ask [data-copy-link]");
        if (copy) {
            const previous = copy.innerHTML;
            copy.innerHTML = uiIcon("check");
            copy.disabled = true;
            copy.setAttribute("aria-label", "Copied");
            haptic("success");
            setTimeout(() => {
                if (!copy.isConnected) return;
                copy.innerHTML = previous;
                copy.disabled = false;
                copy.setAttribute("aria-label", "Copy link");
            }, 2000);
        }
        showToast("Ask me link copied");
        api.trackAskShare(api.user.id, "copy").catch(() => null);
    } catch (_) {
        showToast("Could not copy that link.");
    }
}

async function toggleAskLink() {
    if (!state.askAccess && !state.askLink?.is_active) return;
    if (askAccessRestricted()) {
        showToast(state.askAccess.message || "Your Ask Me access is restricted.");
        return;
    }
    return updateAskLink(id => api.setAskLinkActive(id, !state.askLink.is_active), "Could not update your link.");
}

async function rotateAskLink() {
    const current = accountScope();
    if (!await confirmSheet({ title: "Reset ask link?", message: "Your old link will stop working. Your Ask Me on/off setting will stay the same.", confirmLabel: "Reset link", destructive: true })) return;
    if (!current()) return;
    return updateAskLink(id => api.rotateAskLink(id), "Could not replace your link.", "New ask me link created");
}

async function updateAskLink(update, failure, success) {
    if (state.askLinkBusy || !state.askLink) return;
    const current = accountScope();
    state.askLinkBusy = true;
    const card = $("#askLinkCard");
    card.inert = true;
    try {
        const link = await update(api.user.id);
        if (!current()) return;
        state.askLink = link;
        asksView?.syncAskLink(link);
        if (success) showToast(success);
    } catch (error) {
        if (current()) showToast(userMessage(error, failure));
    } finally {
        if (current()) {
            card.inert = false;
            state.askLinkBusy = false;
            renderAskLink();
        }
    }
}

function profileOriginalInformation() {
    return {
        first_name: String(state.profile?.first_name || "").trim(),
        last_name: String(state.profile?.last_name || "").trim(),
        username: String(state.profile?.username || "").trim().toLowerCase(),
        school_id: state.profile?.school_id ?? null,
        school_name: currentProfileSchoolName(),
        grade: String(state.profile?.grade || "").trim(),
        gender: normalizedProfileGender(state.profile?.gender),
    };
}

// InformationEditSheet.swift: Boy / Girl / Non-binary, sent as male / female / non-binary.
const PROFILE_GENDER_OPTIONS = [
    { value: "male", label: "Boy" },
    { value: "female", label: "Girl" },
    { value: "non-binary", label: "Non-binary" },
];

function normalizedProfileGender(value) {
    const gender = String(value || "").trim().toLowerCase();
    if (gender === "boy" || gender === "male") return "male";
    if (gender === "girl" || gender === "female") return "female";
    if (["non-binary", "nonbinary", "nb"].includes(gender)) return "non-binary";
    return "";
}

function profileGenderLabel(value) {
    return PROFILE_GENDER_OPTIONS.find((option) => option.value === normalizedProfileGender(value))?.label || "Choose your gender";
}

function profileGenderIsValid(draft = state.profileDraft) {
    return PROFILE_GENDER_OPTIONS.some((option) => option.value === draft?.gender);
}

function renderProfileGenderOptions() {
    const selected = state.profileDraft?.gender || "";
    $$("[data-profile-gender]").forEach((option) => {
        const isSelected = option.dataset.profileGender === selected;
        option.classList.toggle("selected", isSelected);
        option.setAttribute("aria-checked", String(isSelected));
    });
    $('[data-profile-done="gender"]').disabled = !profileGenderIsValid();
}

function profileNameIsValid(draft = state.profileDraft) {
    const validPart = (value) => value.length >= 2 && /^[\p{L}' -]+$/u.test(value);
    return Boolean(draft && validPart(draft.first_name) && validPart(draft.last_name));
}

function profileUsernameIsValid(draft = state.profileDraft) {
    return /^[a-z0-9_]{3,30}$/.test(draft?.username || "");
}

function availableProfileGrades() {
    const school = state.profileDraft || {};
    const minGrade = Number.isFinite(Number(school.min_grade)) ? Number(school.min_grade) : 6;
    const maxGrade = Number.isFinite(Number(school.max_grade)) ? Number(school.max_grade) : 12;
    const available = signupGradeCatalog.filter(({ gradeNumber }) => gradeNumber >= minGrade && gradeNumber <= maxGrade);
    return available.length ? available : signupGradeCatalog;
}

function profileGradeIsValid() {
    const grade = state.profileDraft?.grade;
    const original = profileOriginalInformation();
    // The grade the account already has stays valid at its own school: a
    // college's "Class of 2029 (C/O 2029)", or "Junior (C/O 2028)" as iOS and
    // web sign-up store it, neither of which is a bare label below.
    if (grade && grade === original.grade && String(state.profileDraft?.school_id ?? "") === String(original.school_id ?? "")) return true;
    return state.profileDraft?.collegeYears?.some(y => y.value === grade) ?? availableProfileGrades().some(({ name }) => name === profileGradeLabel(grade));
}

// "Junior" from either shape an account may hold: the bare label (web
// sign-ups before 2026-12-16) or "Junior (C/O 2028)" (iOS, and web since).
function profileGradeLabel(grade) {
    return String(grade || "").split(" (C/O ")[0].trim();
}

function profileChangeFlags() {
    const original = profileOriginalInformation();
    const draft = state.profileDraft || original;
    return {
        username: draft.username !== original.username,
        name: draft.first_name !== original.first_name || draft.last_name !== original.last_name,
        school: String(draft.school_id ?? "") !== String(original.school_id ?? ""),
        grade: draft.grade !== original.grade,
        gender: draft.gender !== original.gender,
    };
}

function profileChangedFieldCount() {
    return Object.values(profileChangeFlags()).filter(Boolean).length;
}

function profileDraftIsValid() {
    const draft = state.profileDraft;
    const usernameChecked = !profileChangeFlags().username || state.profileCheckedUsername === draft?.username;
    return Boolean(
        state.profile?.can_change_information !== false
        && profileChangedFieldCount()
        && profileNameIsValid(draft)
        && profileUsernameIsValid(draft)
        && usernameChecked
        && draft?.school_id != null
        && profileGradeIsValid()
        && profileGenderIsValid(draft)
    );
}

function setProfileBadge(element, changed, needsAttention) {
    element.textContent = changed ? "Changed" : (needsAttention ? "Needs attention" : "");
    element.className = changed ? "changed" : (needsAttention ? "attention" : "");
}

function syncProfileDraftFromInputs() {
    if (!state.profileDraft) return;
    state.profileDraft.first_name = $("#profileFirstName").value.trim();
    state.profileDraft.last_name = $("#profileLastName").value.trim();
    state.profileDraft.username = $("#profileUsername").value.trim().toLowerCase();
}

let graduation;
async function college() {
    const current = accountScope();
    try {
        const { createGraduation } = await import("./settings/graduation.js");
        if (current()) return graduation ||= createGraduation({
            api,state,$,current,profileRedesign,friendsMayShow,busy:votesAreInWouldCover,changed:profileChangedFieldCount,
            renderProfilePanel,renderProfileGradeOptions,writeAppCache,appCacheKey,
            refreshFriends:() => friendsPromise?.then(({store}) => { if (current()) return store.loadRequests({force:true}); }),
            refreshChats:() => state.activePanel === "chats" && chatsRouteModule?.refresh(),
        });
    } catch { if (current() && $("#profileDialog").open) $("#profileEditStatus").textContent = "Couldn't load. Try again."; }
}

function renderProfileEditorHub() {
    syncProfileDraftFromInputs();
    const draft = state.profileDraft;
    const flags = profileChangeFlags();
    const informationLocked = state.profile?.can_change_information === false;
    $("#profileUsernameValue").textContent = `@${draft.username}`;
    $("#profileNameValue").textContent = `${draft.first_name} ${draft.last_name}`.trim() || "Add your name";
    $("#profileSchoolValue").textContent = draft.school_name || "Choose your school";
    $("#profileGradeValue").textContent = draft.grade || "Choose your grade";
    $("#profileGenderValue").textContent = profileGenderLabel(draft.gender);
    setProfileBadge($("#profileUsernameBadge"), flags.username, !profileUsernameIsValid(draft) || (flags.username && state.profileCheckedUsername !== draft.username));
    setProfileBadge($("#profileNameBadge"), flags.name, !profileNameIsValid(draft));
    setProfileBadge($("#profileSchoolBadge"), flags.school, draft.school_id == null);
    setProfileBadge($("#profileGradeBadge"), flags.grade, !profileGradeIsValid());
    setProfileBadge($("#profileGenderBadge"), flags.gender, !profileGenderIsValid(draft));
    $$('[data-profile-editor]').forEach((button) => { button.disabled = informationLocked; });
    void college().then(flow => flow?.hub());
    const changeCount = profileChangedFieldCount();
    $("#profileReviewButton").textContent = changeCount === 1 ? "Review 1 change" : `Review ${changeCount} changes`;
    $("#profileReviewButton").disabled = !profileDraftIsValid();
    $("#deleteAccountButton").classList.toggle("hidden", state.config?.enable_delete_account === false);
    renderGodModeManageEntry();
    // "Oct 20, 2026", as InformationEditSheet's .abbreviated date.
    const nextChange = new Date(state.profile?.next_information_change_at || "");
    const lockedMessage = Number.isNaN(nextChange.getTime())
        ? "Username, name, school, grade, and gender are currently unavailable."
        : `Username, name, school, grade, and gender will be available again ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(nextChange)}.`;
    $("#profileEditHint").innerHTML = informationLocked
        ? `<strong>Profile changes are temporarily locked</strong><span>${escapeHTML(lockedMessage)}</span>`
        : "<strong>Profile changes are available every 14 days</strong><span>Change any combination below. Nothing is saved until you review and confirm everything.</span>";
}

// GodModeSubscriptionRow.swift: a failed web payment shows the full "Payment
// failed — update your card" row; a healthy subscription a quiet "Manage God
// Mode" (the plan sheet); one set to cancel "God Mode ends Oct 8", straight to
// where they can resubscribe.
//
// cancel_at_period_end is about the web subscription whenever there is one, so
// it says nothing then about an App Store one (reportsAppleWillNotRenew).
function godModeCancelling() {
    return state.godModeCancellation?.cancel_at_period_end === true
        && !(hasAppStoreGodMode() && state.godModeBilling.stripeStatus);
}

function godModeEndsAt() {
    if (!godModeCancelling()) return null;
    return state.godModeCancellation.subscription_expires_at || state.godModeCancellation.expires_at || null;
}

function renderGodModeManageEntry() {
    const needsPayment = godModeNeedsPaymentUpdate();
    $("#godModeBillingRow").classList.toggle("hidden", !needsPayment);
    const button = $("#godModeUnsubscribeButton");
    const cancelling = godModeCancelling();
    button.classList.toggle("hidden", needsPayment || !(hasStripeGodMode() || hasAppStoreGodMode()));
    const endsAt = formatBillingShortDate(godModeEndsAt());
    $("#godModeUnsubscribeLabel").textContent = cancelling
        ? (endsAt ? `God Mode ends ${endsAt}` : "Won\u2019t renew")
        : "Manage God Mode";
}

// GodModePlan.statusLine: "Renews Oct 15 · on the web" while Stripe says it
// renews, "Active through Oct 15 · on the web" otherwise. Only the iPhone can
// ask the App Store whether it renews, so here that is always "Active through".
function godModePlanStatusLine() {
    const billing = state.godModeBilling;
    const date = formatBillingShortDate(billing?.expiresAt || api.user?.subscription_expires_at);
    const appStore = hasAppStoreGodMode();
    const renews = !appStore && ["active", "trialing"].includes(billing?.stripeStatus || "") && billing?.cancelAtPeriodEnd !== true;
    const stateLine = date ? (renews ? `Renews ${date}` : `Active through ${date}`) : "Active";
    return `${stateLine} \u00b7 ${appStore ? "App Store" : "on the web"}`;
}

function openGodModePlan() {
    const appStore = hasAppStoreGodMode();
    if (!appStore && !hasStripeGodMode()) return;
    // GodModeManageTap.leave: there is nothing left to cancel, only to resubscribe.
    if (godModeCancelling()) return appStore ? openAppStoreSubscriptions() : void openGodModeBillingPortal($("#godModeUnsubscribeButton"));
    $("#godModePlanStatus").textContent = godModePlanStatusLine();
    const unsubscribe = $("#godModePlanUnsubscribe");
    unsubscribe.disabled = false;
    unsubscribe.removeAttribute("aria-busy");
    $("#godModePlanDialog").showModal();
}

// Set while the person is at Stripe or Apple: what they changed there is read
// again when they come back (GodModeSubscriptionRow.refreshesOnReturn).
let billingReturn = null;

async function openGodModeBillingPortal(row = $("#godModeBillingRow"), status = $("#profileGodModeStatus")) {
    if (row.disabled) return;
    row.disabled = true;
    row.setAttribute("aria-busy", "true");
    status.classList.remove("is-neutral");
    status.textContent = "";
    const current = accountScope();
    const portalWindow = window.open(STRIPE_WAIT_PAGE, "_blank");
    try {
        const { url } = await api.createGodModeBillingPortal(api.user.id);
        if (!current()) return portalWindow?.close();
        billingReturn = current;
        if (portalWindow) portalWindow.location.replace(url);
        else window.location.href = url;
    } catch (error) {
        portalWindow?.close();
        if (current()) status.textContent = friendlyErrorMessage(error, "Could not open billing. Try again.");
    } finally {
        if (current()) {
            row.disabled = false;
            row.removeAttribute("aria-busy");
        }
    }
}

// Apple's own subscriptions page: on an iPhone it opens in the App Store.
const APP_STORE_SUBSCRIPTIONS = "https://apps.apple.com/account/subscriptions";

function openAppStoreSubscriptions() {
    billingReturn = accountScope();
    // The free-week check can outlast the tap, and a late tab is blocked.
    if (!window.open(APP_STORE_SUBSCRIPTIONS, "_blank")) window.location.href = APP_STORE_SUBSCRIPTIONS;
}

async function godModeRetentionOffer(current) {
    if (typeof api.getGodModeRetentionOffer !== "function") return null;
    const button = $("#godModeUnsubscribeButton");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
        return await api.getGodModeRetentionOffer(api.user.id);
    } catch {
        return null;
    } finally {
        if (current()) {
            button.disabled = false;
            button.removeAttribute("aria-busy");
        }
    }
}

// "Oct 12", like the iOS billing copy.
function formatBillingShortDate(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// One free week, offered once, before the cancel goes through.
// Returns true when the subscriber kept God Mode or backed out.
async function offerGodModeFreeWeek(offer, current) {
    const from = formatBillingShortDate(offer.next_charge_at);
    const to = formatBillingShortDate(offer.offer_next_charge_at);
    const first = formatBillingShortDate(offer.first_reveal_at);
    const second = formatBillingShortDate(offer.second_reveal_at);
    // The free week gets no weekly refill: two reveals (day 2, day 5), each
    // only while still subscribed (granted by the server).
    // GodModeRetentionOffer.offerTerms: "Then $9.99/week. Cancel before Oct 15
    // and you'll lose your free week (God Mode ends Oct 8)."
    const terms = from && to
        ? `${offer.price_label ? `Then ${offer.price_label}. ` : ""}Cancel before ${to} and you'll lose your free week (God Mode ends ${from}).`
        : "";
    const choice = await choiceSheet({
        className: "billing-choice",
        title: "Stay for a free week?",
        message: first && second ? "Your next week is on us, with 2 reveals." : "Your next week is on us.",
        finePrint: terms,
        confirmLabel: "Get my free week",
        secondaryLabel: "Unsubscribe anyway",
    });
    if (!current() || choice === null) return true;
    if (choice === "secondary") {
        // The offer is shown once: turning it down uses it up. Never block
        // the cancel on this.
        try { await api.declineGodModeRetentionOffer(api.user.id); } catch { /* best effort */ }
        return false;
    }
    const button = $("#godModeUnsubscribeButton");
    const status = $("#profileGodModeStatus");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    status.classList.add("is-neutral");
    status.textContent = "Adding your free week...";
    try {
        const result = await api.acceptGodModeRetentionOffer(api.user.id);
        if (!current()) return true;
        const next = formatBillingShortDate(result.next_charge_at);
        const weekStarts = formatBillingShortDate(result.free_week_starts_at);
        const firstReveal = formatBillingShortDate(result.first_reveal_at);
        const secondReveal = formatBillingShortDate(result.second_reveal_at);
        status.textContent = weekStarts && firstReveal && secondReveal
            ? `Free week starts ${weekStarts}. Your reveals unlock ${firstReveal} and ${secondReveal}.`
            : next ? `Free week added. Your next charge is ${next}.` : "Free week added.";
        showToast("Free week of God Mode added");
    } catch (error) {
        if (!current()) return true;
        status.classList.remove("is-neutral");
        status.textContent = friendlyErrorMessage(error, "Could not add your free week.");
    } finally {
        if (current()) {
            button.disabled = false;
            button.removeAttribute("aria-busy");
        }
    }
    return true;
}

// "Unsubscribe" for an App Store subscription: Apple's page does it. Taking the
// free week needs the iPhone's StoreKit, so a browser only warns about losing
// one, and holds the cancel up for 3 s at most (WebGodModeCheckout.manageStep).
async function unsubscribeInAppStore() {
    const current = accountScope();
    const offer = await Promise.race([godModeRetentionOffer(current), new Promise((resolve) => setTimeout(resolve, 3000))]);
    if (!current()) return;
    if (offer?.reason === "in_free_week" && await confirmUnsubscribe("You'll lose your free week.") !== "secondary") return;
    if (current()) openAppStoreSubscriptions();
}

// Keeping is the primary action; unsubscribing stays a full, clearly labeled
// button right below it.
function confirmUnsubscribe(message) {
    return choiceSheet({
        className: "billing-choice",
        title: "Unsubscribe from God Mode?",
        message,
        confirmLabel: "Keep God Mode",
        secondaryLabel: "Unsubscribe",
    });
}

async function unsubscribeFromGodMode() {
    if (hasAppStoreGodMode()) return unsubscribeInAppStore();
    if (!hasStripeGodMode()) return;
    const current = accountScope();
    const offer = await godModeRetentionOffer(current);
    if (!current()) return;
    if (offer?.available === true) {
        if (await offerGodModeFreeWeek(offer, current)) return;
    } else {
        // Cancelling during the free week takes it back (server-enforced).
        const inFreeWeek = offer?.reason === "in_free_week";
        const choice = await confirmUnsubscribe(inFreeWeek
            ? "You'll lose your free week."
            : "You’ll keep God Mode through the end of your current billing period, and then it won’t renew.");
        if (choice !== "secondary") return;
    }
    if (!current()) return;
    const button = $("#godModeUnsubscribeButton");
    const status = $("#profileGodModeStatus");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    status.classList.add("is-neutral");
    status.textContent = "Updating your God Mode subscription...";
    try {
        const result = await api.unsubscribeFromGodMode(api.user.id);
        if (!current()) return;
        // A billing read sent before the cancel would say it still renews.
        billingRead += 1;
        state.godModeCancellation = result;
        const ending = formatBillingShortDate(result.subscription_expires_at);
        status.textContent = ending
            ? `Unsubscribed. God Mode ends ${ending}.`
            : "Unsubscribed. God Mode stays active through the current billing period.";
        showToast("God Mode renewal canceled");
        renderProfileEditorHub();
    } catch (error) {
        if (!current()) return;
        status.classList.remove("is-neutral");
        status.textContent = friendlyErrorMessage(error, "Could not unsubscribe from God Mode.");
    } finally {
        if (current()) {
            button.disabled = false;
            button.removeAttribute("aria-busy");
        }
    }
}

function renderProfileGradeOptions() {
    const selected = state.profileDraft?.grade || "";
    $("#profileGrade").value = selected;
    $("#profileGradeStatus").textContent = profileGradeIsValid() ? "" : "Choose a grade available at this school.";
    $('[data-profile-done="grade"]').disabled = !profileGradeIsValid();
    $("#profileGradeOptions").replaceChildren();
    if (profileRedesign() && state.profile?.school_id && (!graduation || graduation.grades())) return;
    const grades = availableProfileGrades();
    $("#profileGradeHint").textContent = state.profileDraft?.school_name
        ? `Grades available at ${state.profileDraft.school_name}`
        : "Choose a school first.";
    // InformationEditSheet submits "Junior (C/O 2028)", as sign-up does.
    $("#profileGradeOptions").innerHTML = grades.map(({ name, gradeNumber }) => {
        const value = `${name} (C/O ${signupGraduationYear(gradeNumber)})`;
        const isSelected = profileGradeLabel(selected) === name;
        return `<button class="signup-grade-option ${isSelected ? "selected" : ""}" type="button" role="radio" aria-checked="${isSelected}" data-profile-grade="${escapeHTML(isSelected ? selected : value)}"><span><strong>${escapeHTML(name)}</strong><small>C/O ${signupGraduationYear(gradeNumber)}</small></span></button>`;
    }).join("");
}

function renderProfileSchoolResults() {
    const query = $("#profileSchoolSearch").value.trim().toLowerCase();
    const schools = state.profileNearbySchools.filter((school) => `${school.name} ${school.city || ""} ${school.state || ""}`.toLowerCase().includes(query));
    const container = $("#profileSchoolResults");
    if (!schools.length) {
        container.innerHTML = `<p class="signup-school-empty">No nearby schools match that search.</p>`;
        return;
    }
    container.innerHTML = schools.map((school) => {
        const selected = String(state.profileDraft?.school_id) === String(school.id);
        const logoURL = school.logo_url ? api.assetURL(school.logo_url) : "";
        const initials = String(school.name || "S").split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
        return `<button class="signup-school-result ${selected ? "selected" : ""}" type="button" role="option" aria-selected="${selected}" data-profile-school="${escapeHTML(school.id)}">
            <span class="signup-school-logo">${logoURL ? mediaImageMarkup(logoURL, { initials }) : escapeHTML(initials)}</span>
            <span><strong>${escapeHTML(school.name)}</strong><small>${escapeHTML(schoolLocationLabel(school))}${Number.isFinite(Number(school.distance_miles)) ? ` · ${Number(school.distance_miles).toFixed(1)} mi` : ""}</small></span>
            <span class="signup-school-check" aria-hidden="true">${selected ? "✓" : "›"}</span>
        </button>`;
    }).join("");
}

async function lookupProfileSchools() {
    const zipCode = $("#profileSchoolZip").value.replace(/\D/g, "").slice(0, 5);
    $("#profileSchoolZip").value = zipCode;
    if (!/^\d{5}$/.test(zipCode)) {
        $("#profileSchoolStatus").textContent = "Enter a 5-digit ZIP code.";
        return;
    }
    const generation = ++state.profileSchoolLookupGeneration;
    const button = $("#profileSchoolLookup");
    setButtonLoading(button, true, "Finding schools...");
    $("#profileSchoolStatus").textContent = "";
    try {
        const response = await api.getNearbySchools(zipCode, 50);
        if (generation !== state.profileSchoolLookupGeneration) return;
        state.profileNearbySchools = response.schools || [];
        $("#profileSchoolSearch").value = "";
        $("#profileSchoolPicker").classList.remove("hidden");
        $("#profileSchoolFallback").classList.add("hidden");
        renderProfileSchoolResults();
        $("#profileSchoolStatus").textContent = state.profileNearbySchools.length
            ? `Showing ${state.profileNearbySchools.length} schools near ${zipCode}.`
            : "No schools were found near that ZIP code.";
    } catch (error) {
        if (generation !== state.profileSchoolLookupGeneration) return;
        $("#profileSchoolStatus").textContent = userMessage(error, "Couldn't load nearby schools.");
    } finally { setButtonLoading(button, false); }
}

async function selectProfileSchool(school) {
    const draft = state.profileDraft;
    if (!school || !draft || !await (await college())?.select(school,draft)) return;
    state.profileDraft.school_id = school.id;
    state.profileDraft.school_name = school.name || "";
    state.profileDraft.min_grade = school.min_grade;
    state.profileDraft.max_grade = school.max_grade;
    if (!profileGradeIsValid()) state.profileDraft.grade = "";
    setProfileEditor("hub");
}

async function requestProfileSchool() {
    const draft = state.profileDraft;
    const schoolName = $("#profileSchoolName").value.trim();
    const city = $("#profileSchoolCity").value.trim();
    const schoolState = $("#profileSchoolState").value.trim().toUpperCase();
    if (!schoolName || !city || !/^[A-Z]{2}$/.test(schoolState)) {
        $("#profileSchoolStatus").textContent = "Enter the school name, city, and 2-letter state.";
        return;
    }
    const button = $("#profileRequestSchool");
    setButtonLoading(button, true, "Checking school...");
    try {
        const response = await api.resolveSchool({ school_name: schoolName, city, state: schoolState });
        if (draft === state.profileDraft) void selectProfileSchool(response.school);
    } catch (error) {
        $("#profileSchoolStatus").textContent = userMessage(error, "Could not use that school.");
    } finally { setButtonLoading(button, false); }
}

function renderProfileReview() {
    syncProfileDraftFromInputs();
    const original = profileOriginalInformation();
    const draft = state.profileDraft;
    const flags = profileChangeFlags();
    const rows = [];
    const addRow = (title, oldValue, newValue) => rows.push(`<article class="profile-review-row"><small>${escapeHTML(title)}</small><span>${escapeHTML(oldValue || "Not set")}</span><i aria-hidden="true">↓</i><strong>${escapeHTML(newValue)}</strong></article>`);
    if (flags.name) addRow("Name", `${original.first_name} ${original.last_name}`.trim(), `${draft.first_name} ${draft.last_name}`.trim());
    if (flags.username) addRow("Username", `@${original.username}`, `@${draft.username}`);
    if (flags.school) addRow("School", original.school_name, draft.school_name);
    if (flags.grade) addRow("Grade", original.grade, draft.grade);
    if (flags.gender) addRow("Gender", profileGenderLabel(original.gender), profileGenderLabel(draft.gender));
    $("#profileReviewRows").innerHTML = rows.join("");
    $("#profileSchoolChangeNote").classList.toggle("hidden", !flags.school);
    $("#profileInformationConfirmStatus").textContent = "";
}

function setProfileEditor(editor) {
    if (!state.profileDraft) return;
    syncProfileDraftFromInputs();
    state.profileEditor = editor;
    $$('[data-profile-panel]').forEach((panel) => panel.classList.toggle("hidden", panel.dataset.profilePanel !== editor));
    const titles = { hub: "Correct profile information", username: "Username", name: "Name", school: "School", grade: "Grade", gender: "Gender", review: "Review changes" };
    $("#profileEditorTitle").textContent = titles[editor] || titles.hub;
    $("#profileEditorBack").classList.toggle("hidden", editor === "hub");
    $("#profileEditorCancel").classList.toggle("hidden", editor !== "hub");
    if (editor === "hub") renderProfileEditorHub();
    if (editor === "grade") renderProfileGradeOptions();
    if (editor === "gender") renderProfileGenderOptions();
    if (editor === "review") renderProfileReview();
    const focusByEditor = { username: "#profileUsername", name: "#profileFirstName", school: "#profileSchoolZip" };
    requestAnimationFrame(() => $(focusByEditor[editor])?.focus({ preventScroll: true }));
}

function openProfileDialog() {
    setButtonLoading($("#confirmProfileInformationSave"), false);
    const original = profileOriginalInformation();
    state.profileDraft = { ...original, min_grade: null, max_grade: null };
    state.profileNearbySchools = [];
    state.profileCheckedUsername = original.username;
    state.pendingProfileInformation = null;
    $("#profileFirstName").value = original.first_name;
    $("#profileLastName").value = original.last_name;
    $("#profileUsername").value = original.username;
    $("#profileGrade").value = original.grade;
    $("#profileSchoolZip").value = "";
    $("#profileSchoolSearch").value = "";
    $("#profileSchoolPicker").classList.add("hidden");
    $("#profileSchoolFallback").classList.add("hidden");
    $("#profileEditStatus").textContent = "";
    $(".profile-name-hint").classList.remove("invalid");
    $("#profileGodModeStatus").textContent = "";
    $("#profileGodModeStatus").classList.remove("is-neutral");
    setProfileEditor("hub");
    $("#profileDialog").showModal();
    void refreshGodModeBilling();
}

async function cancelProfileEditor() {
    if (profileChangedFieldCount() && !await confirmSheet({
        title: "Discard your changes?",
        message: "Your profile has not been changed yet.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        destructive: true,
    })) return;
    state.profileDraft = null;
    state.pendingProfileInformation = null;
    $("#profileDialog").close();
}

async function finishProfileUsername() {
    syncProfileDraftFromInputs();
    const username = state.profileDraft.username;
    if (!profileUsernameIsValid()) {
        $("#profileUsernameStatus").textContent = "Use 3–30 lowercase letters, numbers, or underscores.";
        return;
    }
    if (!profileChangeFlags().username) {
        state.profileCheckedUsername = username;
        setProfileEditor("hub");
        return;
    }
    const button = $("#profileUsernameDone");
    setButtonLoading(button, true, "Checking...");
    $("#profileUsernameStatus").textContent = "";
    try {
        const result = await api.checkUsernameAvailability(username);
        if (!result.available) {
            $("#profileUsernameStatus").textContent = `@${username} is already taken.`;
            return;
        }
        state.profileCheckedUsername = username;
        setProfileEditor("hub");
    } catch (error) {
        $("#profileUsernameStatus").textContent = userMessage(error, "Couldn't check availability. Please try again.");
    } finally { setButtonLoading(button, false); }
}

async function saveProfile(event) {
    event.preventDefault();
    if (!state.profileDraft || !$("#profileDialog").open) return;
    const current = accountScope();
    syncProfileDraftFromInputs();
    if (!profileDraftIsValid()) {
        setProfileEditor("hub");
        $("#profileEditStatus").textContent = "Finish each highlighted field before reviewing.";
        return;
    }
    const flags = profileChangeFlags();
    const draft = state.profileDraft;
    const nextInfo = {
        first_name: draft.first_name,
        last_name: draft.last_name,
        username: draft.username,
        grade: draft.grade,
        school_id: draft.school_id,
        gender: draft.gender,
    };
    state.pendingProfileInformation = { payload: nextInfo, schoolName: draft.school_name, schoolChanged: flags.school };
    const button = $("#confirmProfileInformationSave");
    setButtonLoading(button, true, "Saving...");
    $("#profileInformationConfirmStatus").textContent = "";
    try {
        const updated = await api.updateInformation(api.user.id, nextInfo);
        if (!current() || draft !== state.profileDraft) return;
        state.profile = { ...updated, school_name: updated.school_name || draft.school_name };
        if (flags.school) {
            state.classmateDirectory = null;
            state.classmates = [];
            state.activeClassmatesThisWeek = null;
            rosterVisit?.abort();
        }
        state.pendingProfileInformation = null;
        state.profileDraft = null;
        renderProfileHeader();
        renderProfilePanel();
        $("#profileForm").reset();
        $("#profileDialog").close();
        showToast("Profile updated");
        if (flags.school) await loadProfilePanel({ force: true });
    } catch (error) {
        if (current() && draft === state.profileDraft) $("#profileInformationConfirmStatus").textContent = userMessage(error, "Could not save all profile changes.");
    } finally { if (current() && draft === state.profileDraft) setButtonLoading(button, false); }
}

function renderBioCount() {
    const bio = $("#profileBio");
    if (bio.value.length > 160) bio.value = bio.value.slice(0, 160);
    $("#profileBioCount").textContent = `${bio.value.length}/160`;
    // BioEditSheet: Save Bio waits for a change and stays off while saving.
    $("#saveBioButton").disabled = bioSaving || bio.value.trim() === (state.profile?.bio || "");
}

let bioSaving = false, bioOwner;

function openBioDialog() {
    bioOwner = accountScope();
    bioSaving = false;
    setButtonLoading($("#saveBioButton"), false);
    $(".bio-sheet-cancel").disabled = false;
    // BioEditSheet: a hidden bio is still yours to see and fix (bio_review).
    const review = state.profile?.bio_review;
    $("#profileBio").value = state.profile?.bio || review?.hidden_bio || "";
    $("#bioReviewNotice").textContent = review?.message || "";
    $("#bioReviewNotice").hidden = !review?.message;
    renderBioCount();
    $("#bioEditStatus").textContent = "";
    $("#bioDialog").showModal();
}

async function saveBio(event) {
    event.preventDefault();
    const owner = bioOwner;
    const current = () => owner === bioOwner && owner?.() && $("#bioDialog").open;
    if (bioSaving || !current()) return;
    bioSaving = true;
    const button = event.currentTarget.querySelector("button[type=submit]");
    const cancel = $("#bioDialog .bio-sheet-cancel");
    // BioEditSheet: Cancel is off while the save runs, too.
    cancel.disabled = true;
    setButtonLoading(button, true, "Saving...");
    $("#bioEditStatus").textContent = "";
    try {
        const updated = await api.updateBio(api.user.id, $("#profileBio").value.trim() || null);
        if (!current()) return;
        state.profile = updated;
        renderProfileHeader();
        renderProfilePanel();
        $("#bioDialog").close();
    } catch (error) {
        if (current()) $("#bioEditStatus").textContent = userMessage(error, "Failed to update bio. Please try again.");
    } finally {
        if (current()) {
            bioSaving = false;
            cancel.disabled = false;
            setButtonLoading(button, false);
            renderBioCount();
        }
    }
}

let feedbackModule;
function loadFeedback() {
    return feedbackModule ||= import("./feedback/index.js").catch((error) => { feedbackModule = null; throw error; });
}

async function openFeedbackDialog(feedbackId = null) {
    const current = accountScope();
    try {
        const { openFeedbackSheet } = await loadFeedback();
        if (current()) openFeedbackSheet({ getAPI: () => api, current, feedbackId });
    } catch (error) { if (current()) showToast(userMessage(error)); }
}

// FeedbackPromptManager.registerPurchase: "How are we doing?" after a boost,
// a school question or God Mode, until it is answered.
function feedbackCheckIn(current = accountScope()) {
    void loadFeedback().then(({ checkIn }) => checkIn({ getAPI: () => api, current })).catch(() => null);
}

// FeedbackPromptManager.refreshTeamResponses: "We got back to you", at launch and on each return.
function checkFeedbackReplies() {
    if (!api?.user?.id || api.user.deletion_requested_at) return;
    const current = accountScope();
    void import("./feedback/notice.js").then(({ checkReplies }) => checkReplies({ api, current, busy: votesAreInWouldCover })).catch(() => null);
}

// Profile photos go through the iOS circle crop and upload format (≤1024 px JPEG
// 0.82), so large camera photos no longer hit a 5 MB wall. The new photo shows
// at once with an uploading state, and a failed upload stays retryable.
async function cropProfilePhoto(file, options = {}) {
    try {
        const { cropAvatar } = await import("./avatar-crop.js");
        return await cropAvatar(file, options);
    } catch (error) {
        showToast(userMessage(error, "That photo could not be opened. Choose a JPEG or PNG."));
        return null;
    }
}

function setPendingProfilePhoto(next) {
    if (state.pendingProfilePhoto?.url && state.pendingProfilePhoto.url !== next?.url) URL.revokeObjectURL(state.pendingProfilePhoto.url);
    state.pendingProfilePhoto = next;
    renderProfilePanel();
}

async function uploadProfilePhoto(file) {
    const pending = { file, url: state.pendingProfilePhoto?.file === file ? state.pendingProfilePhoto.url : URL.createObjectURL(file), status: "uploading" };
    setPendingProfilePhoto(pending);
    try {
        await api.uploadProfilePicture(api.user.id, file);
        await refreshProfile();
        if (state.pendingProfilePhoto === pending) setPendingProfilePhoto(null);
        successHaptic();
        showToast("Profile photo updated");
    } catch (error) {
        if (state.pendingProfilePhoto !== pending) return;
        setPendingProfilePhoto({ ...pending, status: "failed" });
        showToast(userMessage(error, "Couldn't upload your photo. Tap it to try again."));
    }
}

async function changeProfilePicture(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    // SettingsView's circle cropper strings.
    const cropped = await cropProfilePhoto(file, { title: "Choose your profile photo", instructions: "Pinch to zoom and drag to frame your photo." });
    if (cropped) await uploadProfilePhoto(cropped);
}

function questionSubmissionCost() {
    return Math.max(0, Number(state.config?.question_submission_aura_cost ?? 200));
}

function questionDraftFingerprint() {
    const image = state.questionArtworkFile || $("#questionImage").files[0];
    return JSON.stringify({
        text: $("#questionText").value.trim(),
        identity: $("input[name=questionIdentity]:checked")?.value,
        image: image ? [image.name, image.size, image.lastModified] : null,
    });
}

function updateQuestionSubmissionUI() {
    const cost = questionSubmissionCost();
    const aura = Math.max(0, Number(state.profile?.aura_points || 0));
    $("#questionAuraCost").textContent = cost.toLocaleString();
    $("#questionCurrentAura").textContent = aura.toLocaleString();
    $("#questionConfirmCost").textContent = cost.toLocaleString();
    $("#questionConfirmRemaining").textContent = Math.max(0, aura - cost).toLocaleString();
    $("#confirmQuestionSubmit").textContent = `Spend ${cost.toLocaleString()} aura`;
    const submitButton = $("#questionSubmitButton");
    submitButton.textContent = state.pendingQuestionSubmissionKey ? "Check submission" : "Submit for review";
    submitButton.disabled = !state.pendingQuestionSubmissionKey && (
        $("#questionText").value.trim().length < 3
        || !state.questionArtworkFile
        || state.questionArtworkProcessing
        || !$("#questionPermission").checked
        || aura < cost
    );
}

function resetQuestionSubmissionIfDraftChanged() {
    if (state.pendingQuestionSubmissionKey && questionDraftFingerprint() !== state.pendingQuestionDraft) {
        state.pendingQuestionSubmissionKey = null;
        state.pendingQuestionDraft = null;
        $("#questionStatus").textContent = "";
    }
    updateQuestionSubmissionUI();
}

function resetQuestionArtworkPreview() {
    if (state.questionArtworkPreviewURL?.startsWith("blob:")) URL.revokeObjectURL(state.questionArtworkPreviewURL);
    state.questionArtworkPreviewURL = null;
    state.questionArtworkFile = null;
    state.questionArtworkSourceFile = null;
    state.questionArtworkProcessing = false;
    $("#questionImagePreview").innerHTML = `<span class="question-image-placeholder"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"></rect><circle cx="9" cy="10" r="2"></circle><path d="m5.5 17 4.5-4 3 2.5 2.5-2 3 3.5"></path></svg><strong>Tap to add an image</strong><small>Square artwork works best.</small></span>`;
    $("#adjustQuestionCrop").classList.add("hidden");
    $(".question-image-change").textContent = "Choose image";
}

function readFileDataURL(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => resolve(reader.result), { once: true });
        reader.addEventListener("error", () => reject(reader.error || new Error("Could not preview image.")), { once: true });
        reader.readAsDataURL(file);
    });
}

async function loadLocalImage(file) {
    const sourceURL = await readFileDataURL(file);
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.addEventListener("load", () => resolve({ image, sourceURL }), { once: true });
        image.addEventListener("error", () => reject(new Error("decode-failed")), { once: true });
        image.src = sourceURL;
    });
}

function clearQuestionCrop() {
    state.questionCrop = null;
    $("#questionCropImage").removeAttribute("src");
    const dialog = $("#questionCropDialog");
    if (dialog.open) dialog.close();
}

function questionCropLayout() {
    const crop = state.questionCrop;
    const viewportSize = $("#questionCropViewport").clientWidth;
    if (!crop || !viewportSize) return null;
    const aspect = crop.sourceWidth / crop.sourceHeight;
    const baseWidth = aspect >= 1 ? viewportSize * aspect : viewportSize;
    const baseHeight = aspect >= 1 ? viewportSize : viewportSize / aspect;
    const zoom = Math.max(1, Math.min(4, crop.zoom));
    const maxOffsetX = Math.max(0, (baseWidth * zoom - viewportSize) / 2);
    const maxOffsetY = Math.max(0, (baseHeight * zoom - viewportSize) / 2);
    crop.offsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, crop.offsetX));
    crop.offsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, crop.offsetY));
    return { viewportSize, baseWidth, baseHeight, zoom };
}

function renderQuestionCrop() {
    const crop = state.questionCrop;
    const layout = questionCropLayout();
    if (!crop || !layout) return;
    const image = $("#questionCropImage");
    setRuntimeStyles(image, {
        width: `${layout.baseWidth}px`,
        height: `${layout.baseHeight}px`,
        transform: `translate(-50%, -50%) translate(${crop.offsetX}px, ${crop.offsetY}px) scale(${layout.zoom})`,
    });
}

async function openQuestionArtworkCrop(file) {
    if (!file) return;
    clearQuestionCrop();
    state.questionArtworkProcessing = true;
    $("#questionStatus").textContent = "";
    updateQuestionSubmissionUI();
    let loaded = null;
    try {
        loaded = await loadLocalImage(file);
        if (!loaded.image.naturalWidth || !loaded.image.naturalHeight) throw new Error("decode-failed");
        state.questionCrop = {
            file,
            image: loaded.image,
            sourceWidth: loaded.image.naturalWidth,
            sourceHeight: loaded.image.naturalHeight,
            zoom: 1,
            offsetX: 0,
            offsetY: 0,
            pointerId: null,
            lastPointerX: 0,
            lastPointerY: 0,
            hadArtwork: Boolean(state.questionArtworkFile),
        };
        $("#questionCropImage").src = loaded.sourceURL;
        $("#questionCropZoom").value = "1";
        $("#questionCropDialog").showModal();
        requestAnimationFrame(renderQuestionCrop);
    } catch (_) {
        state.questionArtworkProcessing = false;
        if (!state.questionArtworkFile) {
            $("#questionImage").value = "";
            resetQuestionArtworkPreview();
        }
        $("#questionStatus").textContent = /hei[cf]/i.test(`${file.type} ${file.name}`)
            ? "This photo is HEIC; choose a JPEG/PNG or change the camera format."
            : "That photo format could not be decoded by this browser. Choose a JPEG or PNG, or export the photo as Most Compatible.";
        updateQuestionSubmissionUI();
    }
}

function cancelQuestionArtworkCrop() {
    const hadArtwork = state.questionCrop?.hadArtwork;
    clearQuestionCrop();
    state.questionArtworkProcessing = false;
    if (!hadArtwork) {
        $("#questionImage").value = "";
        resetQuestionArtworkPreview();
    }
    updateQuestionSubmissionUI();
}

async function applyQuestionArtworkCrop() {
    const crop = state.questionCrop;
    const layout = questionCropLayout();
    if (!crop || !layout) return;
    const button = $("#applyQuestionCrop");
    setButtonLoading(button, true, "Working...");
    try {
        const sourceCropSize = Math.min(crop.sourceWidth, crop.sourceHeight) / layout.zoom;
        const sourcePixelsPerViewportPixel = sourceCropSize / layout.viewportSize;
        const sourceX = Math.max(0, Math.min(
            crop.sourceWidth - sourceCropSize,
            (crop.sourceWidth - sourceCropSize) / 2 - crop.offsetX * sourcePixelsPerViewportPixel,
        ));
        const sourceY = Math.max(0, Math.min(
            crop.sourceHeight - sourceCropSize,
            (crop.sourceHeight - sourceCropSize) / 2 - crop.offsetY * sourcePixelsPerViewportPixel,
        ));
        const outputSize = Math.min(1024, Math.max(1, Math.round(sourceCropSize)));
        const canvas = document.createElement("canvas");
        canvas.width = outputSize;
        canvas.height = outputSize;
        canvas.getContext("2d").drawImage(
            crop.image,
            sourceX,
            sourceY,
            sourceCropSize,
            sourceCropSize,
            0,
            0,
            outputSize,
            outputSize,
        );
        const blob = await canvasBlob(canvas, "image/jpeg", 0.9);
        const baseName = String(crop.file.name || "question-artwork").replace(/\.[^.]+$/, "");
        const croppedFile = new File([blob], `${baseName}-square.jpg`, { type: "image/jpeg", lastModified: Date.now() });
        if (state.questionArtworkPreviewURL?.startsWith("blob:")) URL.revokeObjectURL(state.questionArtworkPreviewURL);
        state.questionArtworkFile = croppedFile;
        state.questionArtworkSourceFile = crop.file;
        state.questionArtworkPreviewURL = await readFileDataURL(croppedFile);
        $("#questionImagePreview").innerHTML = `<img loading="lazy" decoding="async" src="${escapeHTML(state.questionArtworkPreviewURL)}" alt="Square crop preview">`;
        $("#adjustQuestionCrop").classList.remove("hidden");
        $(".question-image-change").textContent = "Choose another";
        clearQuestionCrop();
        resetQuestionSubmissionIfDraftChanged();
    } catch (_) {
        $("#questionStatus").textContent = "Could not crop that photo. Try another image.";
    } finally {
        state.questionArtworkProcessing = false;
        setButtonLoading(button, false);
        updateQuestionSubmissionUI();
    }
}

async function previewQuestionArtwork() {
    const input = $("#questionImage");
    const file = input.files[0];
    if (!file) {
        resetQuestionArtworkPreview();
        updateQuestionSubmissionUI();
        return;
    }
    if (file.size > 20 * 1024 * 1024) {
        input.value = "";
        resetQuestionArtworkPreview();
        $("#questionStatus").textContent = "Question artwork must be 20 MB or smaller before cropping.";
        updateQuestionSubmissionUI();
        return;
    }
    await openQuestionArtworkCrop(file);
}

function beginQuestionCropDrag(event) {
    const crop = state.questionCrop;
    if (!crop || event.button > 0) return;
    crop.pointerId = event.pointerId;
    crop.lastPointerX = event.clientX;
    crop.lastPointerY = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
}

function moveQuestionCrop(event) {
    const crop = state.questionCrop;
    if (!crop || crop.pointerId !== event.pointerId) return;
    crop.offsetX += event.clientX - crop.lastPointerX;
    crop.offsetY += event.clientY - crop.lastPointerY;
    crop.lastPointerX = event.clientX;
    crop.lastPointerY = event.clientY;
    renderQuestionCrop();
}

function endQuestionCropDrag(event) {
    const crop = state.questionCrop;
    if (!crop || crop.pointerId !== event.pointerId) return;
    crop.pointerId = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
}

function reviewQuestionSubmission(event) {
    event.preventDefault();
    const image = state.questionArtworkFile;
    if (!image) {
        $("#questionStatus").textContent = "Please attach artwork before submitting.";
        return;
    }
    if (image.size > 5 * 1024 * 1024) {
        $("#questionStatus").textContent = "Question artwork must be 5 MB or smaller.";
        return;
    }
    const cost = questionSubmissionCost();
    const aura = Math.max(0, Number(state.profile?.aura_points || 0));
    if (!state.pendingQuestionSubmissionKey && aura < cost) {
        $("#questionStatus").textContent = `You need ${cost.toLocaleString()} aura to submit this question.`;
        return;
    }
    if (state.pendingQuestionSubmissionKey) return confirmQuestionSubmission();
    updateQuestionSubmissionUI();
    $("#questionConfirmDialog").showModal();
}

async function confirmQuestionSubmission() {
    const form = $("#questionForm");
    const image = state.questionArtworkFile;
    if (!image) return;
    const fingerprint = questionDraftFingerprint();
    if (!state.pendingQuestionSubmissionKey || state.pendingQuestionDraft !== fingerprint) {
        state.pendingQuestionSubmissionKey = crypto.randomUUID();
        state.pendingQuestionDraft = fingerprint;
    }
    const formData = new FormData();
    formData.set("question_text", $("#questionText").value.trim());
    formData.set("include_name", String($("input[name=questionIdentity]:checked").value === "named"));
    formData.set("idempotency_key", state.pendingQuestionSubmissionKey);
    formData.set("image", image);
    $("#questionConfirmDialog").close();
    const button = $("#questionSubmitButton");
    setButtonLoading(button, true, "Submitting...");
    $("#questionStatus").textContent = "";
    try {
        const result = await api.submitQuestion(api.user.id, formData);
        clearOptimisticEarnedProfile();
        state.pendingQuestionSubmissionKey = null;
        state.pendingQuestionDraft = null;
        form.reset();
        resetQuestionArtworkPreview();
        closeDetailScreen($("#questionDialog"));
        await refreshProfile();
        showToast(result.is_duplicate ? "Already submitted · waiting for review" : "Question sent for review");
        if (!result.is_duplicate) feedbackCheckIn();
    } catch (error) {
        const definitive = error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
        if (definitive) {
            state.pendingQuestionSubmissionKey = null;
            state.pendingQuestionDraft = null;
            $("#questionStatus").textContent = userMessage(error, "Could not submit your question.");
        } else {
            $("#questionStatus").textContent = error.status === 429
                ? userMessage(error)
                : "We couldn't confirm the result. Tap “Check submission” — you won't be charged twice.";
        }
    } finally {
        setButtonLoading(button, false);
        updateQuestionSubmissionUI();
    }
}

function questionSubmissionDisplayStatus(question) {
    if (question.status === "pending") return { label: "Awaiting review", kind: "pending" };
    if (question.status === "approved" && question.question_is_active === false) return { label: "Deactivated", kind: "inactive" };
    if (question.status === "approved") return { label: "Published", kind: "approved" };
    if (question.status === "rejected") return { label: "Not approved", kind: "rejected" };
    return { label: String(question.status || "Unknown"), kind: "inactive" };
}

function clearQuestionSubmissionState() {
    state.questionSubmissionsGeneration += 1;
    state.questionSubmissions = [];
    state.questionSubmissionToRemove = null;
    state.highlightedQuestionSubmissionId = null;
    state.pendingQuestionSubmissionKey = null;
    state.pendingQuestionDraft = null;
    $("#questionHistoryList").replaceChildren();
    $("#questionHistoryStatus").textContent = "";
    $("#questionForm").reset();
    resetQuestionArtworkPreview();
    if ($("#questionRemovalDialog").open) $("#questionRemovalDialog").close();
}

function questionSubmissionDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

function questionResultsProgress(voteCount, minimumVotes) {
    const needed = Math.max(0, minimumVotes - voteCount);
    if (!voteCount) return `Results become visible after this question receives ${minimumVotes} votes.`;
    if (needed === 1) return `${voteCount} of ${minimumVotes} votes received. One more vote will reveal the results.`;
    return `${voteCount} of ${minimumVotes} votes received. ${needed} more votes will reveal the results.`;
}

// QuestionSubmissionHistoryViews: the same three states and words as iOS.
function questionSubmissionStateMarkup(question) {
    if (question.status === "pending") {
        return `<div class="question-history-state pending"><strong>Waiting for review</strong><span>Valid's moderation team is reviewing your question.</span></div>`;
    }
    if (question.status === "rejected") {
        const reason = String(question.rejection_reason || "").trim();
        return `<div class="question-history-state rejected"><strong>Not approved</strong><span>${escapeHTML(reason || "This question wasn’t approved for your school. It stays here so you can review the decision.")}</span></div>`;
    }
    if (question.status === "approved" && question.question_is_active === false) {
        return `<div class="question-history-state inactive"><strong>Question deactivated</strong><span>It won’t appear in future school polls. Existing votes and results are kept.</span></div>`;
    }
    return "";
}

function questionPollActivityMarkup(question) {
    if (question.status !== "approved") return "";
    const voteCount = Math.max(0, Number(question.vote_count) || 0);
    const minimumVotes = Math.max(1, Number(question.results_minimum_votes) || 5);
    const visibleResults = Array.isArray(question.vote_results) ? question.vote_results.slice(0, 5) : [];
    let content = "";
    if (question.results_visible === true) {
        content = visibleResults.length
            ? `<div class="question-result-list">${visibleResults.map((result) => `<div><span>${escapeHTML(result.name || "Classmate")}</span><strong>${Math.max(0, Number(result.vote_count) || 0).toLocaleString()} ${Number(result.vote_count) === 1 ? "vote" : "votes"}</strong></div>`).join("")}</div>`
            : `<p>Results are being prepared. Refresh to check again.</p>`;
    } else {
        content = `<progress value="${Math.min(voteCount, minimumVotes)}" max="${minimumVotes}"></progress><p>${escapeHTML(questionResultsProgress(voteCount, minimumVotes))}</p>`;
    }
    return `<section class="question-poll-activity"><div><strong>Poll activity</strong><span>${voteCount.toLocaleString()} ${voteCount === 1 ? "vote" : "votes"}</span></div>${content}</section>`;
}

function renderQuestionSubmissions({ loading = false } = {}) {
    const list = $("#questionHistoryList");
    if (loading && !state.questionSubmissions.length) {
        list.innerHTML = `<div class="question-history-empty" role="status">Loading your questions…</div>`;
        return;
    }
    if (!state.questionSubmissions.length) {
        list.innerHTML = `<div class="question-history-empty"><strong>No questions yet</strong><p>Questions you submit will appear here with their review status and results.</p><button class="mini-button" type="button" data-question-submit-empty>Submit a question</button></div>`;
        return;
    }
    list.innerHTML = state.questionSubmissions.map((question) => {
        const status = questionSubmissionDisplayStatus(question);
        const imageURL = question.image_url ? api.assetURL(question.image_url) : null;
        const canRemove = question.status === "pending" || (question.status === "approved" && question.question_is_active !== false);
        const removalLabel = question.status === "approved" ? "Deactivate question" : "Delete submission";
        return `<article class="question-history-card" data-question-submission="${escapeHTML(question.id)}" tabindex="-1">
            <header><span class="question-history-badge ${status.kind}">${escapeHTML(status.label)}</span><time datetime="${escapeHTML(question.submitted_at || "")}">Submitted ${escapeHTML(questionSubmissionDate(question.submitted_at))}</time></header>
            <div class="question-history-summary">${imageURL ? mediaImageMarkup(imageURL) : `<span class="question-history-image-placeholder" aria-hidden="true">▧</span>`}<div><strong>${escapeHTML(question.question_text || "Question")}</strong><small>${question.is_anonymous ? "Posted anonymously" : "Posted with your name"}</small></div></div>
            ${questionSubmissionStateMarkup(question)}
            ${questionPollActivityMarkup(question)}
            ${canRemove ? `<button class="question-history-remove" type="button" data-remove-question-submission="${escapeHTML(question.id)}">${escapeHTML(removalLabel)}</button>` : ""}
        </article>`;
    }).join("");
}

function focusQuestionSubmission(submissionId) {
    if (!submissionId) return;
    const card = [...$$("[data-question-submission]")].find((item) => item.dataset.questionSubmission === String(submissionId));
    if (!card) return;
    card.classList.add("notification-target");
    card.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    card.focus({ preventScroll: true });
}

async function loadQuestionSubmissions({ submissionId = state.highlightedQuestionSubmissionId } = {}) {
    const generation = ++state.questionSubmissionsGeneration;
    state.highlightedQuestionSubmissionId = submissionId || null;
    $("#questionHistoryStatus").textContent = "";
    renderQuestionSubmissions({ loading: true });
    try {
        const result = await api.getQuestionSubmissions(api.user.id, 100);
        if (generation !== state.questionSubmissionsGeneration) return;
        state.questionSubmissions = Array.isArray(result) ? result.slice(0, 100) : [];
        renderQuestionSubmissions();
        requestAnimationFrame(() => focusQuestionSubmission(state.highlightedQuestionSubmissionId));
    } catch (error) {
        if (generation !== state.questionSubmissionsGeneration) return;
        if (!state.questionSubmissions.length) renderQuestionSubmissions();
        $("#questionHistoryStatus").textContent = userMessage(error, "Could not load your questions. Try again.");
    }
}

function setQuestionSection(section, { submissionId = null, refresh = false } = {}) {
    const historySelected = section === "history";
    $("#questionSubmitTab").classList.toggle("active", !historySelected);
    $("#questionSubmitTab").setAttribute("aria-selected", String(!historySelected));
    $("#questionHistoryTab").classList.toggle("active", historySelected);
    $("#questionHistoryTab").setAttribute("aria-selected", String(historySelected));
    $("#questionForm").classList.toggle("hidden", historySelected);
    $("#questionHistoryPanel").classList.toggle("hidden", !historySelected);
    if (historySelected) {
        state.highlightedQuestionSubmissionId = submissionId || null;
        if (refresh || !state.questionSubmissions.length || submissionId) void loadQuestionSubmissions({ submissionId });
        else requestAnimationFrame(() => focusQuestionSubmission(submissionId));
    }
}

function openQuestionRemoval(submissionId) {
    const question = state.questionSubmissions.find((item) => String(item.id) === String(submissionId));
    if (!question) return;
    const approved = question.status === "approved";
    state.questionSubmissionToRemove = question;
    $("#questionRemovalTitle").textContent = approved ? "Deactivate question?" : "Delete submission?";
    $("#questionRemovalMessage").textContent = approved
        ? "This stops the question from appearing in future school polls. Existing polls, votes, and results will stay."
        : "This removes the submission from review and refunds the aura you spent.";
    $("#confirmQuestionRemoval").textContent = approved ? "Deactivate question" : "Delete submission";
    $("#questionRemovalStatus").textContent = "";
    $("#questionRemovalDialog").showModal();
}

async function confirmQuestionRemoval() {
    const question = state.questionSubmissionToRemove;
    if (!question) return;
    const button = $("#confirmQuestionRemoval");
    const approved = question.status === "approved";
    setButtonLoading(button, true, approved ? "Deactivating…" : "Deleting…");
    $("#questionRemovalStatus").textContent = "";
    try {
        const result = await api.deleteQuestionSubmission(api.user.id, question.id);
        if (result.question_removed_from_school) await loadQuestionSubmissions({ submissionId: question.id });
        else {
            state.questionSubmissions = state.questionSubmissions.filter((item) => String(item.id) !== String(question.id));
            renderQuestionSubmissions();
        }
        if (Number(result.aura_refunded) > 0) await refreshProfile();
        $("#questionRemovalDialog").close();
        $("#questionHistoryStatus").textContent = `${result.message || (approved ? "Question deactivated." : "Submission deleted.")}${Number(result.aura_refunded) > 0 ? ` ${Number(result.aura_refunded).toLocaleString()} aura refunded.` : ""}`;
        state.questionSubmissionToRemove = null;
    } catch (error) {
        $("#questionRemovalStatus").textContent = userMessage(error, approved ? "Could not deactivate that question." : "Could not delete that submission.");
    } finally {
        setButtonLoading(button, false);
        button.textContent = approved ? "Deactivate question" : "Delete submission";
    }
}

function openQuestionDialog({ section = "submit", submissionId = null } = {}) {
    $("#questionStatus").textContent = "";
    const maxLength = Math.max(3, Number(state.config?.max_custom_question_length ?? 280));
    $("#questionText").maxLength = maxLength;
    if (!state.questionArtworkFile) resetQuestionArtworkPreview();
    updateQuestionSubmissionUI();
    setQuestionSection(section, { submissionId, refresh: section === "history" });
    $("#questionDialog .question-submission-scroll").scrollTop = 0;
    openDetailScreen($("#questionDialog"));
}

function resetSignupPhotoPreview() {
    if (state.signupPhotoURL) URL.revokeObjectURL(state.signupPhotoURL);
    state.signupPhotoURL = null;
    state.signupPhotoFile = null;
    $("#signupPhotoPreview").innerHTML = `<span class="signup-photo-placeholder"><span class="signup-photo-person-icon"></span><small>Tap to add photo</small></span>`;
}

async function previewSignupPhoto() {
    const input = $("#signupPicture");
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    // ProfilePhotoSelectionView's cropper copy.
    const cropped = await cropProfilePhoto(file, { title: "Choose your profile photo", instructions: "Pinch to zoom and drag to frame your photo." });
    if (!cropped) return;
    if (state.signupPhotoURL) URL.revokeObjectURL(state.signupPhotoURL);
    state.signupPhotoFile = cropped;
    state.signupPhotoURL = URL.createObjectURL(cropped);
    $("#signupPhotoPreview").innerHTML = `<img decoding="async" src="${escapeHTML(state.signupPhotoURL)}" alt="">`;
}

function isAndroidDevice() {
    return navigator.userAgentData?.platform === "Android" || /Android/i.test(navigator.userAgent) || demoContacts === "samsung" || demoContacts === "otherbrowser";
}

// Contacts on the web (contacts/): one Choose Friends flow behind every button
// that offers it, the Contacts screen, and the Chrome card. Loaded on demand,
// except the picker: Chrome opens it only straight from the tap.
//
// The Chrome card is for every Android browser that says it isn't Chrome. The
// names a browser gives itself come first (Firefox, DuckDuckGo and older ones
// only say it in the user agent; Brave only with navigator.brave). An app's
// own browser (Instagram, Facebook) has its sign-in message instead.
const OTHER_BROWSERS = /SamsungBrowser\/|Firefox\/|EdgA\/|OPR\/|OPT\/|DuckDuckGo\/|Ddg\/|Vivaldi\/|YaBrowser\/|UCBrowser\/|MiuiBrowser\/|HuaweiBrowser\/|Focus\/|Klar\//i;
const CHROME_BRANDS = /^(Google Chrome|Chromium|Android WebView|HeadlessChrome|.*Not.*Brand.*)$/i;
function otherAndroidBrowser() {
    if (demoContacts === "samsung") return true;
    if (!isAndroidDevice() || isStandaloneApp() || /; wv\)|\bInstagram\b|\bFBAN\b|\bFBAV\b/i.test(navigator.userAgent)) return false;
    return Boolean(navigator.brave) || OTHER_BROWSERS.test(navigator.userAgent)
        || Boolean(navigator.userAgentData?.brands?.some(({ brand }) => !CHROME_BRANDS.test(brand)));
}

function contactsPickerSupported() {
    if (demoMode) return !window.__demoNoContactPicker && !["nopicker", "samsung", "otherbrowser"].includes(demoContacts);
    return Boolean(navigator.contacts?.select);
}

/** Opens the picker; answers { contacts } or { error }, never throws. */
function pickContacts() {
    return new Promise((resolve) => resolve(demoMode ? import("./contacts/demo.js").then(({ pick }) => pick(demoContacts))
        : navigator.contacts.select(["name", "tel"], { multiple: true })))
        .then((contacts) => ({ contacts: contacts || [] }), (error) => ({ error }));
}

/** Numbers picked in this tab, by the server's hash: for an Invite's Messages link and the Memento Send To. In memory for this account only, never stored or logged. */
function rememberContactNumbers(entries) {
    const userId = api.user.id;
    if (state.mementoInviteNumbers?.userId !== userId) state.mementoInviteNumbers = { userId, byHash: new Map() };
    for (const [hash, phone] of entries) state.mementoInviteNumbers.byHash.set(hash, phone);
}
const contactNumbers = () => (state.mementoInviteNumbers?.userId === api.user?.id ? state.mementoInviteNumbers.byHash : null);

// "" until the ask was shown; "asked" once a round's end offered it; "1" once
// Choose Friends was tapped there, so later taps open the picker directly.
const contactsExplainedKey = () => `valid:contacts-explained:${api.user?.id}`;
function contactsExplained(value) {
    try {
        if (value) localStorage.setItem(contactsExplainedKey(), value);
        return localStorage.getItem(contactsExplainedKey()) || "";
    } catch (_) { return ""; }
}

const contactsHost = {
    getAPI: () => api, demoMode, userId: () => api?.user?.id || null, scope: accountScope, config: () => state.config,
    pickerSupported: contactsPickerSupported, android: isAndroidDevice(), apple: isAppleTouchDevice(),
    pick: pickContacts, explained: () => contactsExplained("1"),
    payload: (selected) => contactUploadPayload(selected, state.config?.contact_filter_rules),
    choose: () => chooseFriends(),
    // Chrome itself, too old for the picker, has nothing to open.
    chromeHref: async () => !isAndroidDevice() || (!demoContacts && navigator.userAgentData?.brands?.some(({ brand }) => brand === "Google Chrome")) ? null
        : (await import("./contacts/chrome.js")).currentChromeLink({ signedIn: true }),
    contacts: () => state.playContacts || [], invitable: invitablePlayContacts,
    rememberNumbers: rememberContactNumbers, numberOf: (hash) => contactNumbers()?.get(hash) || null, hasNumbers: () => Boolean(contactNumbers()?.size),
    forgetContacts() {
        state.mementoInviteNumbers = null;
        state.contactClassmateIds.clear();
        writeAppCache("contact-classmates", []);
        contactsHost.arrived([]);
    },
    // Play, invites, New Chat and Send To have the new friends at once. A card
    // being answered keeps its four people.
    arrived(rows) {
        state.playContacts = Array.isArray(rows) ? rows : [];
        rememberContactAccounts(state.playContacts);
        rebuildPlayPool();
        const asked = state.questions[state.questionIndex]?.id;
        for (const id of [...state.choicesByQuestion.keys()]) if (id !== asked) state.choicesByQuestion.delete(id);
        window.dispatchEvent(new Event("valid:contacts-changed"));
        if (state.activePanel === "profile") renderProfileInviteCard();
    },
    closed() {
        if (state.activePanel !== "play" || !state.playNeedsFriends || !canStartPlay(state.playPool)) return;
        state.playNeedsFriends = false;
        void loadPlay();
    },
    offerAdds, loadBlocks: () => loadBlockedPeople(),
    blockedIds: () => state.playBlockedUserIds || [], assetURL: (path) => api.assetURL(path),
    openScreen: (screen) => openDetailScreen(screen), closeScreen: (screen, options) => closeDetailScreen(screen, options),
    openProfile: (person) => openClassmateProfile(person.user_id, person),
    createTrackedInvite, inviteStatus: () => state.inviteStatus, refreshInviteStatus,
    shareInvite: ({ surface, button }) => sharePlayInvite({ surface, button, available: accountScope() }),
    invited: (contact) => { if (contact.invite_suggested) recordPlayInvited(contact); },
    showToast, userMessage,
};

let contactsPromise = null;
function contacts() {
    contactsPromise ||= import("./contacts/index.js").then(({ createContacts }) => createContacts(contactsHost)).catch((error) => {
        contactsPromise = null;
        throw error;
    });
    return contactsPromise;
}

const contactsUnavailable = (error) => { showToast(userMessage(error, "Couldn't open your contacts. Try again.")); };

/** Resolves when the sheet closes (or nothing was chosen). */
function chooseFriends() {
    if (!api?.user?.id) return;
    const picking = contactsPickerSupported() && contactsExplained() === "1" ? pickContacts() : null;
    return contacts().then((flow) => flow.open({ picking })).catch(contactsUnavailable);
}

function openContactsScreen() {
    void contacts().then((flow) => flow.openScreen()).catch(contactsUnavailable);
}

/** Any Android browser but Chrome: "Valid works best in Chrome", on the age screen or, signed in (`current`), once. */
function offerChromeCard(current = null) {
    if (!otherAndroidBrowser()) return;
    void import("./contacts/chrome.js").then(({ currentChromeLink, showSignedOutCard, offerSignedInCard }) => (current
        ? offerSignedInCard({
            current, link: () => currentChromeLink({ signedIn: true }),
            quiet: () => state.activePanel !== "chats" && !document.hidden && !state.postAuthSheetsRunning && !document.querySelector("dialog[open], .detail-screen:not(.hidden)"),
        })
        : showSignedOutCard({ step: $(".signup-age-step"), link: () => currentChromeLink({ inviteToken: state.inviteToken, hangout: pendingPlanInvite }) }))).catch(() => null);
}

// InformationEditSheet.swift "Delete account" → SettingsView: discard pending
// edits first, warn accounts without a passkey, then confirm the 5-day deletion.
async function beginAccountDeletion() {
    if (profileChangedFieldCount() && !await confirmSheet({
        title: "Discard edits and continue?",
        message: "Your username, name, school, grade, and gender edits will not be saved.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        destructive: true,
    })) return;
    state.profileDraft = null;
    state.pendingProfileInformation = null;
    if ($("#profileDialog").open) $("#profileDialog").close();
    // SettingsView.passkeyWarningMessage(.deleteAccount): "Set Up Passkey" is the main button.
    if (accountNeedsPasskey()) {
        const choice = await choiceSheet({
            title: "Don't Lose Your Account",
            message: "You don't have a passkey. If you delete the app and lose access to this phone number during the 5-day countdown, you won't be able to recover your account. Set up a passkey first.",
            confirmLabel: "Set Up Passkey",
            secondaryLabel: "Delete Anyway",
        });
        if (choice === "confirm") return void addBackupPasskey();
        if (choice !== "secondary") return;
    }
    openDeleteAccountDialog();
}

const ACCOUNT_DELETION_GRACE_DAYS = 5;
const accountDeletionHidesKey = (userId) => `valid:account-deletion-hides-from-polls:${userId}`;

// GodModeDeletionNotice.lines: deleting never cancels a subscription.
function accountDeletionBillingNotices() {
    const billing = state.godModeBilling?.userId === api.user?.id ? state.godModeBilling : null;
    const lines = [];
    if (billing?.provider === "apple" || billing?.manage === "app_store") {
        lines.push("Deleting your account doesn't cancel your App Store subscription. Manage it in Settings > Apple Account > Subscriptions.");
    }
    const webBilling = billing?.provider === "stripe" || billing?.manage === "stripe_portal"
        || ["active", "trialing", "past_due", "unpaid", "paused", "incomplete"].includes(billing?.stripeStatus || "");
    if (webBilling) lines.push("Deleting your account doesn't cancel your web subscription.");
    return lines;
}

function renderDeleteAccountDialog() {
    const hide = $("#deleteAccountHideFromPolls").getAttribute("aria-checked") === "true";
    const voting = $("#deleteAccountVotingLine");
    voting.textContent = hide
        ? "No one will be able to vote for you in polls, even friends who have your number saved."
        : "Once it's gone, friends who have your number saved can still vote for you in polls.";
    voting.classList.toggle("emphasis", hide);
    $("#deleteAccountHideFromPolls").classList.toggle("on", hide);
    $("#deleteAccountBillingNotices").innerHTML = accountDeletionBillingNotices().map((line) => `<p>${escapeHTML(line)}</p>`).join("");
}

function openDeleteAccountDialog() {
    $("#deleteAccountForm").reset();
    // Off by default: hiding is opt-in (DeleteAccountModal.hideFromPollsByDefault).
    $("#deleteAccountHideFromPolls").setAttribute("aria-checked", "false");
    $("#deleteAccountStatus").textContent = "";
    renderDeleteAccountDialog();
    $("#deleteAccountDialog").showModal();
    // The billing lines arrive with the billing status.
    void refreshGodModeBilling().then(() => {
        if ($("#deleteAccountDialog").open) renderDeleteAccountDialog();
    });
}

// SettingsViewModel.requestAccountDeletion: the account stays signed in and
// the countdown screen takes over.
async function requestAccountDeletion(event) {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type=submit]");
    const hideFromPolls = $("#deleteAccountHideFromPolls").getAttribute("aria-checked") === "true";
    setButtonLoading(button, true, "Scheduling...");
    $("#deleteAccountStatus").textContent = "";
    let result;
    try {
        result = await api.requestAccountDeletion(api.user.id, { hideFromPolls });
    } catch (error) {
        setButtonLoading(button, false);
        $("#deleteAccountStatus").textContent = hideFromPolls
            ? "We couldn't delete your account or hide your number. Nothing changed. Please try again."
            : "We couldn't schedule deletion. Please try again.";
        return;
    }
    setButtonLoading(button, false);
    const hidden = result?.hidden_from_polls === true;
    try { localStorage.setItem(accountDeletionHidesKey(api.user.id), hidden ? "1" : "0"); } catch { /* The note falls back to the default wording. */ }
    void forgetPlayVotes();
    api.user.deletion_requested_at = result?.requested_at || new Date().toISOString();
    state.accountDeletionScheduledFor = result?.scheduled_for || null;
    $("#deleteAccountDialog").close();
    if (hideFromPolls && !hidden) {
        // An older server, or one that skipped the hide: the account is still deleted.
        await confirmSheet({ title: "Couldn't hide your number", message: `Your account will still be deleted in ${ACCOUNT_DELETION_GRACE_DAYS} days.`, confirmLabel: "OK", cancelLabel: "Close" });
    }
    showPendingDeletion();
}

function accountDeletionScheduledFor() {
    const scheduled = new Date(state.accountDeletionScheduledFor || "");
    if (!Number.isNaN(scheduled.getTime())) return scheduled;
    const requestedAt = new Date(api.user?.deletion_requested_at || "");
    return new Date(requestedAt.getTime() + ACCOUNT_DELETION_GRACE_DAYS * 86_400_000);
}

function renderPendingDeletionCountdown() {
    const scheduled = accountDeletionScheduledFor();
    if (Number.isNaN(scheduled.getTime())) return;
    const total = Math.max(0, Math.ceil((scheduled.getTime() - Date.now()) / 1000));
    const parts = { days: Math.floor(total / 86_400), hours: Math.floor((total % 86_400) / 3_600), minutes: Math.floor((total % 3_600) / 60), seconds: total % 60 };
    const units = { days: "d", hours: "h", minutes: "m", seconds: "s" };
    for (const [key, value] of Object.entries(parts)) {
        $(`[data-countdown-unit="${key}"]`).textContent = `${String(value).padStart(2, "0")} ${units[key]}`;
    }
    $("#pendingDeletionCountdown").setAttribute("aria-label", `${parts.days} days, ${parts.hours} hours, ${parts.minutes} minutes, ${parts.seconds} seconds remaining`);
    if (total <= 0) {
        // AuthService.finishExpiredAccountDeletion: time's up, sign out here.
        clearInterval(state.pendingDeletionTimer);
        state.pendingDeletionTimer = null;
        $("#pendingDeletionDialog").close();
        api.clearSession();
        showSignedOut("Your account has been deleted.");
        void forgetPlayVotes();
    }
}

function showPendingDeletion() {
    let hides = false;
    try { hides = localStorage.getItem(accountDeletionHidesKey(api.user?.id)) === "1"; } catch { hides = false; }
    $("#pendingDeletionCopy").textContent = hides
        ? "After deletion, you won't receive any more compliments in Valid. No one can vote for you in polls, even friends who have your number saved, until you come back."
        : "After deletion, you won't receive any more compliments in Valid, but friends who have your number saved can still vote for you in polls.";
    $("#pendingDeletionStatus").textContent = "";
    clearInterval(state.pendingDeletionTimer);
    renderPendingDeletionCountdown();
    state.pendingDeletionTimer = setInterval(renderPendingDeletionCountdown, 1000);
    const dialog = $("#pendingDeletionDialog");
    if (!dialog.open) dialog.showModal();
}

async function cancelAccountDeletion() {
    const button = $("#cancelDeletionButton");
    setButtonLoading(button, true, "Keeping account…");
    $("#pendingDeletionStatus").textContent = "";
    try {
        await api.cancelAccountDeletion(api.user.id);
        api.user.deletion_requested_at = null;
        state.accountDeletionScheduledFor = null;
        clearInterval(state.pendingDeletionTimer);
        state.pendingDeletionTimer = null;
        try { localStorage.removeItem(accountDeletionHidesKey(api.user.id)); } catch { /* Nothing saved. */ }
        $("#pendingDeletionDialog").close();
        showToast("Your account is staying on Valid");
    } catch (error) {
        $("#pendingDeletionStatus").textContent = "We couldn't keep your account. Check your connection and try again.";
    } finally {
        setButtonLoading(button, false);
    }
}

const PASSKEY_SIGN_OUT_WARNING = "You don't have a passkey. If you lose access to this phone number after signing out, you won't be able to recover your account. Set up a passkey first.";

// SettingsView.beginPasskeyProtectedAction(.signOut): an account without a
// passkey is warned first ("Set Up Passkey" is the main button); then unsent
// chat items are counted (SignOutUnsentItemsAlert.swift) before signing out.
async function confirmSignOut() {
    const button = $("#profileSignOutButton");
    if (button.disabled) return;
    if (accountNeedsPasskey()) {
        const choice = await choiceSheet({
            title: "Don't Lose Your Account",
            message: PASSKEY_SIGN_OUT_WARNING,
            confirmLabel: "Set Up Passkey",
            secondaryLabel: "Sign Out Anyway",
        });
        if (choice === "confirm") return void addBackupPasskey();
        if (choice !== "secondary") return;
    }
    button.disabled = true;
    try {
        const userId = api.user?.id;
        const unsent = userId ? await import("./chat/outbox.js")
            .then(async ({ listChatTextOutbox, listChatMediaOutbox }) => (await listChatTextOutbox(userId)).length + (await listChatMediaOutbox(userId)).length)
            .catch(() => 0) + await waitingPlayVotes(userId) : 0;
        if (!await confirmDiscardUnsent(unsent)) return;
        if (userId) {
            try { localStorage.removeItem(notificationCategoryCacheKey(userId)); } catch { /* Nothing saved. */ }
        }
        await logoutAndReset();
    } finally {
        button.disabled = false;
    }
}

async function confirmDiscardUnsent(unsent) {
    return unsent < 1 || confirmSheet({
        title: "Sign out?",
        message: unsent === 1 ? "You have 1 unsent item that will be discarded." : `You have ${unsent} unsent items that will be discarded.`,
        confirmLabel: "Sign Out",
        destructive: true,
    });
}

function logoutAndReset() { return withSignOutLock(resetAfterSignOut); }
async function resetAfterSignOut() {
    const userId = api.user?.id;
    if (state.webPushSigningOut) return;
    state.webPushSigningOut = true;
    clearCachedAppState();
    forgetSharedLink();
    // Here, not in clearCachedAppState: a start that finds no session must keep
    // a sign-up in progress (its draft is read when the sign-up opens).
    clearSignupDraft();
    void forgetPlayVotes();
    // For You stops before anything else: no watch event is recorded after this.
    await forYouPromise?.then((forYou) => forYou.reset()).catch(() => null);
    if (addLinksPromise || addLinkWaiting()) await addLinks().then((links) => links.reset()).catch(() => null);
    await presenceLifecycle?.stop();
    await preloadRoute("chats").then((route) => route?.beforeSessionEnd?.()).catch(() => null);
    // While the session still works, so the server's row goes too.
    const released = releaseDeviceForAccount();
    await detachWebPushSubscription({ server: true }).catch(() => null);
    await released;
    const ended = await endWebSession(api);
    await import("./chat/outbox.js")
        .then(({ clearChatOutboxes }) => clearChatOutboxes(userId))
        .catch(() => null);
    await Promise.all([forgetForYouOutboxes(), forgetPlayVotes()]);
    clearQuestionSubmissionState();
    api.clearSession();
    if (!ended && !signOutPending()) {
        state.webPushSigningOut = false;
        showSignedOut(UNCONFIRMED_LOGOUT);
        return;
    }
    location.replace("./?signin=1");
}

async function stopCallListener() {
    if (!callListenerStarted) return;
    callListenerStarted = false;
    await import("./calls/service.js").then(({ stopCallListener: stop }) => stop(api)).catch(() => null);
}

function switchPanel(panel, { historyMode = "push", restoreScroll = true, tabTap = false, ...chats } = {}) {
    if (!["feed", "play", "chats", "profile"].includes(panel)) return;
    if (panel === "chats" && !(state.config?.enable_chats === true && state.config?.enable_web_chats === true)) return;
    const previousPanel = state.activePanel;
    if (previousPanel !== panel) state.tabScrollPositions[previousPanel] = window.scrollY;
    else if (historyMode !== "none") state.tabScrollPositions[panel] = 0;
    if (previousPanel === "profile" && panel !== "profile") profileInviteVisit++;
    state.activePanel = panel;
    if (panel !== "chats") chatPresence?.setWatched([]);
    document.body.classList.toggle("play-active", panel === "play");
    const direction = ["feed", "play", "chats", "profile"].indexOf(panel) >= ["feed", "play", "chats", "profile"].indexOf(previousPanel) ? "forward" : "back";
    $("#appView").dataset.navigationDirection = direction;
    $$(".panel").forEach((element) => element.classList.add("hidden"));
    mountUIRoot($(`#${panel}Panel`)).classList.remove("hidden");
    $$(".nav-item").forEach((button) => {
        const active = button.dataset.panel === panel;
        button.classList.toggle("active", active);
        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });
    if (historyMode !== "none") writeNavigationState(historyMode);
    const targetScroll = restoreScroll ? state.tabScrollPositions[panel] || 0 : 0;
    restorePanelScroll(panel, targetScroll);
    renderTabBadges();
    syncForYou();
    // A return to the Inbox starts a new visit; redraw its chip counts.
    if (panel === "feed" && previousPanel !== panel && state.feedItems.length) renderFeed();
    void activatePanelRoute(panel, tabTap, chats);
}

let panelScrollRestoreGeneration = 0;

function restorePanelScroll(panel, targetScroll) {
    const generation = ++panelScrollRestoreGeneration;
    const apply = () => {
        if (generation === panelScrollRestoreGeneration && state.activePanel === panel) {
            window.scrollTo(0, targetScroll);
        }
    };
    apply();
    requestAnimationFrame(() => {
        apply();
        requestAnimationFrame(apply);
    });
}

// What the Chats view is built with, whether Chats or the Camera tab opens it first.
function chatsRouteContext() {
    return {
        root: $("#chatsRoot"), api, presence: chatPresence, getProfile: () => state.profile,
        getUser: () => api.user,
        getConfig: () => state.config,
        softHaptic, successHaptic, haptic, showToast,
        installSwipeBack: edgeSwipeBackSupported() ? installEdgeSwipeBack : null,
        onUnreadChange: renderChatUnreadBadge,
        notifications: chatNotificationBridge,
        demoMode, contactsHost, openChatFromElsewhere, openDetailScreen, closeDetailScreen,
        chatDestinations: { state, asks, addLinks, showSchoolQuiz, tbhRequestsEnabled, openTbhDetail, openFeedDetail, prepareFeedView, forYouMayShow, commitFeedItems, hidesBlockedFeedRow },
        getForYou: () => forYouPromise,
        onChatsLoaded: (chats) => mementoDay.setChats(chats),
        isBlocked: repeatPartnerBlocked, ensureBlocks: loadBlockedPeople,
        // Chats → Requests: the Friends store's add requests beside the invitations.
        getFriends: () => (friendsMayShow() ? friends() : null), offerAdds,
        openProfile: (person) => openClassmateProfile(person.user_id, person), safety: safetyFlows,
        onPlay: async () => {
            if (!state.profile?.school_id) return showToast('Join a school to play the Game of the Week.');
            await openWeeklyGame({ launch: true });
            void refreshWeeklyGame();
        },
    };
}

// MainTabView's middle Camera tab (CameraTabItem, CameraTabCover). It opens
// the Memento camera while a chat still needs today's Memento, otherwise the
// shoot-first camera; Send to picks where the capture goes.
const mementoDay = createMementoDay();
let chatsRouteModule = null;
let mementoDayLoadedAt = 0;
let mementoDayMidnightTimer = null;
const chatsOn = () => state.config?.enable_chats === true && state.config?.enable_web_chats === true;
const storiesOn = () => state.config?.enable_stories === true && state.config?.enable_web_stories === true;
const mementosOn = () => chatsOn() && state.config?.enable_chat_daily_ledger === true && state.config?.enable_web_mementos === true;

function renderCameraTab() {
    const button = $("[data-camera-tab]");
    if (!button) return;
    button.classList.toggle("hidden", !(chatsOn() || storiesOn()));
    const status = mementosOn() ? mementoDay.status() : null;
    $("#cameraTabDot").classList.toggle("hidden", !status?.isDue);
    button.setAttribute("aria-description", cameraTabHint(status));
}

// The first 50 chats (what iOS caches) say which still need today's Memento.
async function refreshMementoDay({ force = false } = {}) {
    if (!api.user?.id || !mementosOn()) return renderCameraTab();
    if (!force && Date.now() - mementoDayLoadedAt < 5 * 60_000) return;
    mementoDayLoadedAt = Date.now();
    const current = accountScope();
    try {
        const response = await api.getChats(api.user.id, 50, 0);
        if (!current()) return;
        mementoDay.setChats(response?.items || response || []);
    } catch (_) {
        mementoDayLoadedAt = 0;
    }
    // Just after local midnight a new Memento is due.
    clearTimeout(mementoDayMidnightTimer);
    const midnight = new Date();
    midnight.setHours(24, 0, 5, 0);
    mementoDayMidnightTimer = setTimeout(() => void refreshMementoDay({ force: true }), midnight - Date.now());
}

// After the first feed paint, while the page is idle: fetch the Chats route,
// which the camera also runs on, unless the browser asks to save data.
function warmChatsRoute() {
    if (navigator.connection?.saveData) return;
    const warm = () => { void preloadCameraRoute().catch(() => null); };
    if (typeof requestIdleCallback === "function") requestIdleCallback(warm, { timeout: 5_000 });
    else setTimeout(warm, 1_000);
}

function preloadCameraRoute() {
    if (chatsRouteModule) return Promise.resolve(chatsRouteModule);
    return preloadRoute("chats").then((route) => (chatsRouteModule = route));
}

async function openCamera({ startsWithStory = false, day1 = null } = {}) {
    if (!api.user?.id || !(chatsOn() || storiesOn())) return false;
    const status = mementosOn() ? mementoDay.status() : null;
    // CameraTabState.opening: no answer yet counts as due. The day-one step
    // (memento/day-one.js) always opens the Memento camera.
    const mementoAvailable = mementosOn() && !startsWithStory && (Boolean(day1) || (status?.isDue ?? true));
    // Synchronous once loaded, so the camera is asked for inside the tap.
    const route = chatsRouteModule || await preloadCameraRoute().catch(() => null);
    if (!route) { showToast("The camera needs a connection to load. Try again."); return false; }
    const view = route.ensureView(chatsRouteContext());
    return view.openCaptureFlow({
        mode: mementoAvailable ? "memento" : "snap",
        startsWithStory, mementoAvailable, day1,
        inviteNumbers: contactNumbers,
        postedChatIds: () => mementoDay.postedChatIds(),
        onMementoSent: (chatIds, choice) => { mementoDay.sendStarted(chatIds); day1?.sent(choice); },
        onClose: () => {
            void refreshMementoDay({ force: true });
            void feedView?.refreshStories?.();
            void day1?.closed();
        },
    });
}

// Tabs whose route code failed to load; the next visit or reconnect retries.
const failedPanelRoutes = new Set();

function activatePanelRoute(panel, tabTap, chats) {
    const context = { isCurrent: () => state.activePanel === panel };
    if (panel === "feed") Object.assign(context, {
        refreshGate: refreshFeedGateStatus,
        isLocked: isFeedVoteLocked,
        hasItems: () => state.feedItems.length > 0,
        isStale: () => feedIsStale(FEED_TAB_RETURN_FRESHNESS_MS),
        load: loadFeed,
    });
    if (panel === "play") context.load = loadPlay;
    if (panel === "chats") {
        Object.assign(context, chatsRouteContext(), chats);
        if (pendingPlanInvite) {
            const viewer = api.user.id;
            context.takePlanInvite = () => {
                if (viewer !== api.user?.id) return null;
                const token = pendingPlanInvite;
                pendingPlanInvite = null;
                return token;
            };
        } else if (tabTap) {
            const actor = readAppCache("chat-account");
            if (actor) {
                // Install before the lazy route loads. Any intervening input
                // cancels the one tap, including Back during a cold import.
                const intent = new AbortController(), current = accountScope();
                const cancel = () => intent.abort();
                for (const name of ["pointerdown", "keydown", "click", "wheel", "popstate", "visibilitychange", "pagehide"]) {
                    addEventListener(name, cancel, { capture:true, passive:true, signal:intent.signal });
                }
                setTimeout(cancel, 4000);
                context.chatAccount = () => !intent.signal.aborted && current() && readAppCache("chat-account") === actor && actor;
            }
        }
    } else pendingPlanInvite = null;
    if (panel === "profile") context.load = loadProfilePanel;
    if (panel === "chats" && friendsMayShow()) void friends().then((people) => people.mountChats($("#chatsRoot"))).catch(() => null);
    if (panel === "chats") void activityInbox().then((inbox) => inbox.mountBell($("#chatsRoot"))).catch(() => null);
    return activateRoute(panel, context).then(() => {
        const recovered = failedPanelRoutes.delete(panel);
        $(`#${panel}Panel [data-route-retry-card]`)?.remove();
        // Rows loaded while the Feed's code was missing were never drawn.
        if (recovered && panel === "feed" && context.isCurrent()) renderFeed();
    }, () => {
        if (!context.isCurrent()) return;
        failedPanelRoutes.add(panel);
        // Chats is drawn only by its route; the other tabs still render from app.js.
        if (panel === "chats") return showChatsRetry();
        if (panel === "feed") return context.refreshGate().then(() => {
            if (!context.isLocked() && !context.hasItems()) return context.load(true);
        });
        return context.load();
    });
}

function showChatsRetry() {
    const root = $("#chatsRoot");
    if (root.querySelector("[data-route-retry-card]")) return;
    const card = $("#chatsRetryTemplate").content.firstElementChild.cloneNode(true);
    card.querySelector("button").onclick = () => {
        card.remove();
        void activatePanelRoute("chats");
    };
    root.prepend(card);
}

function retryFailedPanelRoute() {
    if (failedPanelRoutes.has(state.activePanel) && api.user?.id) {
        $(`#${state.activePanel}Panel [data-route-retry-card]`)?.remove();
        void activatePanelRoute(state.activePanel);
    }
}

async function refreshActivePanel() {
    softHaptic("medium");
    if (state.activePanel === "feed") {
        await loadFeed(true);
        await (await prepareFeedView()).refreshStories?.();
    }
    else if (state.activePanel === "chats") {
        const route = await preloadRoute("chats");
        await route.refresh?.();
    }
    else if (state.activePanel === "profile") await loadProfilePanel({ force: true });
    else await loadPlay();
    successHaptic();
}

// A pull only refreshes when the drag starts on the page itself at the top:
// not inside a scrolled container, and never inside a fixed-position layer
// (the chat room is fixed, so window.scrollY stays 0 while its history scrolls).
function pullRefreshAllowedFrom(target) {
    for (let element = target instanceof Element ? target : null; element && element !== document.body; element = element.parentElement) {
        if (element.scrollTop > 0) return false;
        const style = getComputedStyle(element);
        if (style.position === "fixed" || style.position === "sticky" && element.scrollHeight > element.clientHeight) return false;
    }
    return true;
}

function beginPullRefresh(event) {
    state.pullRefreshStartY = null;
    // iOS refreshes only the Feed and Chats lists by pulling.
    if (!document.body.classList.contains("authenticated") || !["feed", "chats"].includes(state.activePanel) || state.pullRefreshing || window.scrollY > 0
        || $("dialog[open], .detail-screen:not(.hidden)") || event.touches?.length > 1 || !pullRefreshAllowedFrom(event.target)) return;
    state.pullRefreshStartY = event.touches?.[0]?.clientY ?? null;
    state.pullRefreshDistance = 0;
}

let pullRefreshFrame = null;

function renderPullRefreshDistance() {
    pullRefreshFrame = null;
    const indicator = $("#pullRefreshIndicator");
    setRuntimeStyles(indicator, {
        "--pull-distance": `${state.pullRefreshDistance}px`,
        "--pull-opacity": String(Math.min(1, state.pullRefreshDistance / 50)),
    });
    // Follow the finger exactly; the transition only animates the release.
    indicator.classList.add("dragging");
    indicator.classList.toggle("ready", state.pullRefreshDistance >= 64);
}

function movePullRefresh(event) {
    if (state.pullRefreshStartY === null) return;
    const currentY = event.touches?.[0]?.clientY;
    if (!Number.isFinite(currentY)) return;
    state.pullRefreshDistance = Math.max(0, Math.min(110, (currentY - state.pullRefreshStartY) * .55));
    if (pullRefreshFrame === null) pullRefreshFrame = requestAnimationFrame(renderPullRefreshDistance);
}

async function endPullRefresh() {
    if (state.pullRefreshStartY === null) return;
    const shouldRefresh = state.pullRefreshDistance >= 64;
    state.pullRefreshStartY = null;
    state.pullRefreshDistance = 0;
    if (pullRefreshFrame !== null) cancelAnimationFrame(pullRefreshFrame);
    pullRefreshFrame = null;
    const indicator = $("#pullRefreshIndicator");
    indicator.classList.remove("ready", "dragging");
    if (!shouldRefresh) {
        clearRuntimeStyles(indicator, "--pull-distance", "--pull-opacity");
        return;
    }
    // Hold a spinner at the threshold until the refresh finishes.
    state.pullRefreshing = true;
    indicator.classList.add("refreshing");
    $("#pullRefreshStatus").textContent = "Refreshing…";
    setRuntimeStyles(indicator, { "--pull-distance": "64px", "--pull-opacity": "1" });
    try {
        await refreshActivePanel();
    } catch (_) {
        // Each panel reports its own load errors inline.
    } finally {
        state.pullRefreshing = false;
        indicator.classList.remove("refreshing");
        $("#pullRefreshStatus").textContent = "Updated";
        clearRuntimeStyles(indicator, "--pull-distance", "--pull-opacity");
    }
}

// Screens that pop like a UINavigationController (detail screens, the chat room).
function edgeSwipeBackSupported() {
    return isAndroidDevice() || (isStandaloneApp() && isAppleTouchDevice());
}

function installNativeSheetGestures() {
    if (edgeSwipeBackSupported()) {
        for (const screen of $$(".detail-screen")) installEdgeSwipeBack(screen, () => closeDetailScreen(screen));
    }
    // Sheets drag down on every phone, iPhone included (styles.css: dialog.modal at <=470px).
    for (const dialog of $$("dialog.modal, #godModePitchDialog")) {
        if (dialog.dataset.sheetGesture === "1" || dialog.id === "auraSpendDialog" || dialog.classList.contains("reaction-picker-dialog")) continue;
        dialog.dataset.sheetGesture = "1";
        let startY = null;
        let dragDistance = 0;
        let dragFrame = null;
        dialog.addEventListener("pointerdown", (event) => {
            // The God Mode paywall is a sheet at every width (GodModePitchView).
            if (dialog.id !== "godModePitchDialog" && !matchMedia("(max-width: 470px)").matches) return;
            const rect = dialog.getBoundingClientRect();
            if (event.clientY - rect.top > 72 || event.target.closest("button, input, textarea, select, a")) return;
            startY = event.clientY;
            dialog.setPointerCapture?.(event.pointerId);
        });
        dialog.addEventListener("pointermove", (event) => {
            if (startY === null) return;
            dragDistance = Math.max(0, event.clientY - startY);
            if (dragFrame !== null) return;
            dragFrame = requestAnimationFrame(() => {
                dragFrame = null;
                setRuntimeStyles(dialog, { "--sheet-drag": `${dragDistance}px` });
            });
        });
        const finish = (event) => {
            if (startY === null) return;
            const distance = Math.max(0, event.clientY - startY);
            startY = null;
            dragDistance = 0;
            if (dragFrame !== null) cancelAnimationFrame(dragFrame);
            dragFrame = null;
            clearRuntimeStyles(dialog, "--sheet-drag");
            if (distance > 90 && dialog.open) dialog.close();
        };
        dialog.addEventListener("pointerup", finish);
        dialog.addEventListener("pointercancel", () => {
            startY = null;
            dragDistance = 0;
            if (dragFrame !== null) cancelAnimationFrame(dragFrame);
            dragFrame = null;
            clearRuntimeStyles(dialog, "--sheet-drag");
        });
    }

}

function isAppleTouchDevice() {
    return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

// UIKit-style interactive pop: a drag from the left edge moves the screen with
// the finger (rubber-banding past the edge) and completes past a third of the
// width or on a fast flick. Installed iPhone apps have no browser back gesture.
// `onTrack` runs when a drag is recognised (e.g. to reveal the screen below);
// `onSettle(complete)` runs once it has finished, before `onBack`.
function installEdgeSwipeBack(screen, onBack, { onTrack, onSettle } = {}) {
    const EDGE = 24;
    let gesture = null;
    const setOffset = (x) => setRuntimeStyles(screen, { "--swipe-x": `${x}px` });
    const finish = (complete) => {
        const width = screen.getBoundingClientRect().width;
        const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
        screen.classList.remove("swipe-tracking");
        const settle = () => {
            screen.classList.remove("swipe-settling");
            clearRuntimeStyles(screen, "--swipe-x");
            onSettle?.(complete);
            if (complete) onBack();
        };
        if (reduceMotion) return settle();
        screen.classList.add("swipe-settling");
        setOffset(complete ? width : 0);
        setTimeout(settle, 240);
    };
    screen.addEventListener("touchstart", (event) => {
        const touch = event.touches[0];
        if (event.touches.length !== 1 || touch.clientX > EDGE || screen.classList.contains("swipe-settling")
            || event.target.closest("input, textarea, select, [contenteditable='true']")) return;
        gesture = { x: touch.clientX, y: touch.clientY, dx: 0, tracking: false, samples: [[touch.clientX, event.timeStamp]] };
    }, { passive: true });
    screen.addEventListener("touchmove", (event) => {
        if (!gesture) return;
        const touch = event.touches[0];
        const dx = touch.clientX - gesture.x;
        const dy = touch.clientY - gesture.y;
        if (!gesture.tracking) {
            // Decide once: a mostly vertical drag is a scroll, not a back swipe.
            if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { gesture = null; return; }
            if (dx < 8) return;
            gesture.tracking = true;
            screen.classList.add("swipe-tracking");
            onTrack?.();
        }
        event.preventDefault();
        // Past the left edge the screen resists like a rubber band.
        gesture.dx = dx >= 0 ? dx : -Math.sqrt(-dx) * 2;
        gesture.samples = [...gesture.samples.slice(-4), [touch.clientX, event.timeStamp]];
        setOffset(gesture.dx);
    }, { passive: false });
    const end = (event) => {
        if (!gesture) return;
        const { tracking, dx, samples } = gesture;
        gesture = null;
        if (!tracking) return;
        const [[firstX, firstTime], [lastX, lastTime]] = [samples[0], samples.at(-1)];
        const velocity = (lastX - firstX) / Math.max(1, lastTime - firstTime);
        const width = screen.getBoundingClientRect().width;
        finish(event.type === "touchend" && dx > 0 && (dx > width / 3 || velocity > 0.5));
    };
    screen.addEventListener("touchend", end, { passive: true });
    screen.addEventListener("touchcancel", end, { passive: true });
}

// ConnectionIndicatorModel: "Connecting…" floats over the Feed once the
// network has been gone 1.5 s (a blip never shows) and goes when it returns.
const CONNECTING_SHOW_AFTER_MS = 1500;
let connectingTimer = 0;
function updateNetworkStatus() {
    const offline = !navigator.onLine;
    const banner = $("#networkBanner");
    clearTimeout(connectingTimer);
    if (offline) {
        connectingTimer = setTimeout(() => banner.classList.toggle("hidden", navigator.onLine), CONNECTING_SHOW_AFTER_MS);
        return;
    }
    banner.classList.add("hidden");
    // Whatever the Feed couldn't load offline loads again now.
    if (state.feedFailedOffline) {
        state.feedFailedOffline = false;
        if (api.user?.id) void loadFeed(true);
    }
}

function isStandaloneApp() {
    return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

function androidInstallRequested() {
    // Only Chrome installs from here, and that screen waits for its installer.
    if (demoMode || !isAndroidDevice() || otherAndroidBrowser() || isStandaloneApp()) return false;
    if (new URLSearchParams(location.search).get("install") !== "1") return false;
    try {
        return localStorage.getItem("valid:pwa-installed") !== "1";
    } catch (_) {
        return true;
    }
}

function showAndroidInstallGate() {
    const dialog = $("#androidInstallDialog");
    if (!dialog.open) dialog.showModal();
    const button = $("#androidInstallButton");
    button.disabled = false;
    $("#androidInstallStatus").textContent = state.installPrompt
        ? "Chrome is ready to install Valid."
        : "Waiting for Chrome’s installer…";
}

function markWebAppInstalled() {
    try {
        localStorage.setItem("valid:pwa-installed", "1");
    } catch (_) {
        // Installation still completed when storage is unavailable.
    }
}

function finishAndroidInstall() {
    markWebAppInstalled();
    const dialog = $("#androidInstallDialog");
    if (dialog.open) dialog.close();
    const params = new URLSearchParams(location.search);
    params.delete("install");
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
    $("#installAppButton").classList.add("hidden");
    restoreOrStartAuthFlow();
}

async function installWebApp() {
    if (iosInstallAvailable()) return openIOSInstall();
    if (!state.installPrompt) {
        if ($("#androidInstallDialog").open) {
            $("#androidInstallStatus").textContent = "Open Chrome’s ⋮ menu and choose Install app or Add to Home screen.";
        }
        return;
    }
    const prompt = state.installPrompt;
    state.installPrompt = null;
    await prompt.prompt();
    const choice = await prompt.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") {
        finishAndroidInstall();
        showToast("Valid is installed");
        return;
    }
    if ($("#androidInstallDialog").open) {
        $("#androidInstallStatus").textContent = "Installation was canceled. Tap Install Valid when you’re ready.";
    }
}

// The "Valid is ready to update" card. It must stay tappable over anything the
// app shows: an open modal <dialog> (every Android bottom sheet, the passkey
// prompt) makes the rest of the document inert, so a card outside it can be
// seen through the backdrop but not tapped (web-v114 support case). The card
// is a manual popover that lives inside the topmost open modal dialog, where it
// is not inert, and is re-shown there so it paints above the dialog itself.
const APP_UPDATE_RETRY_MS = 2000;
const APP_UPDATE_AUTO_KEY = "valid:auto-update-attempt";
const APP_UPDATE_AUTO_COOLDOWN_MS = 10 * 60_000;
// Set before every update reload: the browser may still be activating the new
// worker (it waits for the old one's in-flight requests), so the next page
// keeps asking for it and reloads once it takes over.
const APP_UPDATE_PENDING_KEY = "valid:app-update-pending";
const FIRST_WORKER_DELAY_MS = 2_500;
const APP_UPDATE_PENDING_MS = 60_000;
const APP_UPDATE_GIVE_UP_MS = 15_000;
// Browsers re-check the worker only on a navigation, so an installed app that
// is resumed from the background would never hear of a new version. Check on
// resume and every 30 minutes while visible; a found update only shows the
// card (it never reloads by itself mid-use).
const APP_UPDATE_CHECK_INTERVAL_MS = 30 * 60_000;
const APP_UPDATE_CHECK_MIN_GAP_MS = 60_000;
let appUpdateCheckedAt = 0;
const modalDialogOpenOrder = new Map();
let modalDialogOpenCounter = 0;
let appUpdatePlacementQueued = false;
let appUpdateRetryTimers = [];
let appUserInteracted = false;
const watchedAppUpdateWorkers = new WeakSet();

function appUpdatePromptVisible() {
    return !$("#appUpdatePrompt").classList.contains("hidden");
}

function topmostModalDialog() {
    let topmost = null;
    let topmostOrder = -1;
    for (const dialog of document.querySelectorAll("dialog[open]")) {
        let modal = false;
        try { modal = dialog.matches(":modal"); } catch (_) { modal = false; }
        if (!modal) continue;
        if (!modalDialogOpenOrder.has(dialog)) modalDialogOpenOrder.set(dialog, ++modalDialogOpenCounter);
        const order = modalDialogOpenOrder.get(dialog);
        if (order > topmostOrder) {
            topmost = dialog;
            topmostOrder = order;
        }
    }
    return topmost;
}

function placeAppUpdatePrompt() {
    appUpdatePlacementQueued = false;
    const prompt = $("#appUpdatePrompt");
    if (!prompt || !appUpdatePromptVisible()) return;
    const host = topmostModalDialog() || document.body;
    if (prompt.parentElement !== host) host.append(prompt);
    prompt.classList.toggle("in-dialog", host !== document.body);
    if (typeof prompt.showPopover !== "function" || !prompt.hasAttribute("popover")) return;
    try {
        if (prompt.matches(":popover-open")) prompt.hidePopover();
        prompt.showPopover();
    } catch (_) { /* The fixed-position card still shows inside the host. */ }
}

function scheduleAppUpdatePromptPlacement() {
    if (appUpdatePlacementQueued) return;
    appUpdatePlacementQueued = true;
    queueMicrotask(placeAppUpdatePrompt);
}

function watchModalDialogsForAppUpdate() {
    new MutationObserver((records) => {
        for (const record of records) {
            const dialog = record.target;
            if (!(dialog instanceof HTMLDialogElement)) continue;
            if (dialog.open) modalDialogOpenOrder.set(dialog, ++modalDialogOpenCounter);
            else modalDialogOpenOrder.delete(dialog);
        }
        if (appUpdatePromptVisible()) scheduleAppUpdatePromptPlacement();
    }).observe(document.body, { attributes: true, attributeFilter: ["open"], subtree: true });
    // A closing dialog may be removed from the DOM right after (ui-dialogs.js);
    // move the card back out before it goes with it.
    document.addEventListener("close", () => {
        if (appUpdatePromptVisible()) placeAppUpdatePrompt();
    }, true);
    const prompt = $("#appUpdatePrompt");
    // Keep sheet drag and backdrop-dismiss handlers on the host dialog from
    // treating a tap on the card as a tap on the sheet or its backdrop.
    for (const type of ["pointerdown", "click"]) {
        prompt.addEventListener(type, (event) => event.stopPropagation());
    }
}

function setAppUpdateButton(mode) {
    const button = $("#applyAppUpdate");
    const busy = mode === "busy";
    button.disabled = busy;
    button.setAttribute("aria-busy", busy ? "true" : "false");
    button.textContent = busy ? "Updating…" : mode === "retry" ? "Try again" : "Update";
}

function hideAppUpdatePrompt() {
    const prompt = $("#appUpdatePrompt");
    try { if (prompt.matches(":popover-open")) prompt.hidePopover(); } catch (_) { /* Not a popover. */ }
    prompt.classList.add("hidden");
    prompt.classList.remove("in-dialog");
    if (prompt.parentElement !== document.body) document.body.append(prompt);
}

function showAppUpdatePrompt(worker) {
    if (!worker) return;
    watchAppUpdateWorker(worker);
    state.waitingServiceWorker = worker;
    // A newer worker arrived while an update was already under way: send it on.
    if (state.appUpdateRequested) {
        worker.postMessage({ type: "SKIP_WAITING" });
        return;
    }
    setAppUpdateButton("idle");
    $("#appUpdatePrompt").classList.remove("hidden");
    placeAppUpdatePrompt();
}

function watchAppUpdateWorker(worker) {
    if (watchedAppUpdateWorkers.has(worker)) return;
    watchedAppUpdateWorkers.add(worker);
    worker.addEventListener("statechange", () => {
        if (worker.state === "activated" && state.appUpdateRequested) reloadForAppUpdate();
        if (worker.state !== "redundant" || state.waitingServiceWorker !== worker) return;
        // The worker the card points at was replaced; follow the newest one.
        navigator.serviceWorker.getRegistration().then((registration) => {
            if (registration?.waiting && registration.waiting !== worker) showAppUpdatePrompt(registration.waiting);
            else if (!registration?.waiting && !registration?.installing && !state.appUpdateRequested) hideAppUpdatePrompt();
        }).catch(() => null);
    });
}

let appUpdateReloading = false;
function reloadForAppUpdate() {
    if (appUpdateReloading) return;
    appUpdateReloading = true;
    for (const timer of appUpdateRetryTimers) clearTimeout(timer);
    appUpdateRetryTimers = [];
    // A reload can race the activation and come back from the old worker;
    // the next page checks and finishes the job (see resumePendingAppUpdate).
    try { sessionStorage.setItem(APP_UPDATE_PENDING_KEY, `${Date.now()}:${appUpdateReloadCount + 1}`); } catch (_) { /* Reload anyway. */ }
    location.reload();
}

async function currentWaitingWorker() {
    try {
        const registration = await navigator.serviceWorker.getRegistration();
        return registration?.waiting || null;
    } catch (_) {
        return null;
    }
}

async function applyAppUpdate({ automatic = false } = {}) {
    if (state.appUpdateRequested) return;
    state.appUpdateRequested = true;
    if (!automatic) setAppUpdateButton("busy");
    const worker = await currentWaitingWorker() || state.waitingServiceWorker;
    if (!worker || worker.state === "redundant" || worker.state === "activated") {
        // Nothing left to activate: the new worker already controls this page
        // (or the update vanished). A reload loads whatever is current.
        reloadForAppUpdate();
        return;
    }
    watchAppUpdateWorker(worker);
    state.waitingServiceWorker = worker;
    worker.postMessage({ type: "SKIP_WAITING" });
    // controllerchange normally reloads within a few hundred ms. If it never
    // comes, ask whichever worker is waiting now, then reload regardless: a
    // fresh launch shows the card again if the worker is still waiting.
    appUpdateRetryTimers.push(setTimeout(async () => {
        const retryWorker = await currentWaitingWorker();
        if (retryWorker) {
            watchAppUpdateWorker(retryWorker);
            state.waitingServiceWorker = retryWorker;
            retryWorker.postMessage({ type: "SKIP_WAITING" });
        }
    }, APP_UPDATE_RETRY_MS));
    appUpdateRetryTimers.push(setTimeout(reloadForAppUpdate, APP_UPDATE_RETRY_MS * 2));
}

// After a fallback reload: keep the update request alive for a few seconds so
// a late activation still reloads onto the new version, then hand control back
// to the card (enabled) if nothing happened.
// How many update reloads led to this page (0 = none pending). Capped so a
// page that keeps coming back stale can never reload in a loop.
const APP_UPDATE_MAX_RELOADS = 3;
let appUpdateReloadCount = 0;

function takePendingAppUpdate() {
    try {
        const [since, count] = String(sessionStorage.getItem(APP_UPDATE_PENDING_KEY) || "").split(":").map(Number);
        sessionStorage.removeItem(APP_UPDATE_PENDING_KEY);
        if (!(since > 0) || Date.now() - since > APP_UPDATE_PENDING_MS) return 0;
        return Math.max(1, Number.isFinite(count) ? count : 1);
    } catch (_) {
        return 0;
    }
}

// The hashed release this document was built from (dist only), e.g. the
// "<release>" in /app/_static/<release>/app.js.
function pageRelease() {
    const entry = document.querySelector('script[type="module"][src]')?.src || "";
    return entry.match(/\/_static\/([0-9a-f]{8,})\//)?.[1] || null;
}

// True when the active worker's app-shell cache is a different release than
// this document: the reload raced the activation and the old worker served it.
async function pageIsBehindActiveWorker() {
    const release = pageRelease();
    if (!release || typeof caches === "undefined") return false;
    const registration = await navigator.serviceWorker.getRegistration();
    const active = registration?.active;
    if (!active) return false;
    if (active.state !== "activated") {
        await new Promise((resolve) => {
            const timer = setTimeout(resolve, 5000);
            active.addEventListener("statechange", () => {
                if (active.state === "activated" || active.state === "redundant") {
                    clearTimeout(timer);
                    resolve();
                }
            });
        });
    }
    const shells = (await caches.keys()).filter((name) => name.startsWith("valid-web-"));
    return shells.length > 0 && !shells.some((name) => name.includes(release));
}

// After a fallback reload: keep the update request alive for a while so a late
// activation still reloads onto the new version, then hand control back to the
// card (enabled) if nothing happened. The flag is consumed, so this reloads at
// most once more.
function resumePendingAppUpdate(registration) {
    const worker = registration.waiting || registration.installing;
    if (worker) {
        watchAppUpdateWorker(worker);
        state.waitingServiceWorker = worker;
        if (worker === registration.waiting) worker.postMessage({ type: "SKIP_WAITING" });
    } else {
        // Nothing waiting: either this page is current (done) or it came back
        // from the old worker while the new one activated (reload once more).
        pageIsBehindActiveWorker().catch(() => false).then((behind) => {
            if (behind && appUpdateReloadCount < APP_UPDATE_MAX_RELOADS) {
                reloadForAppUpdate();
                return;
            }
            for (const timer of appUpdateRetryTimers) clearTimeout(timer);
            appUpdateRetryTimers = [];
            state.appUpdateRequested = false;
        });
    }
    appUpdateRetryTimers.push(setTimeout(() => {
        if (appUpdateReloading) return;
        state.appUpdateRequested = false;
        if (registration.waiting) showAppUpdatePrompt(registration.waiting);
    }, APP_UPDATE_GIVE_UP_MS));
}

function checkForAppUpdate(registration) {
    if (document.visibilityState !== "visible" || navigator.onLine === false || state.appUpdateRequested) return;
    if (Date.now() - appUpdateCheckedAt < APP_UPDATE_CHECK_MIN_GAP_MS) return;
    appUpdateCheckedAt = Date.now();
    registration.update().catch(() => null);
}

function watchForAppUpdates(registration) {
    const check = () => checkForAppUpdate(registration);
    document.addEventListener("visibilitychange", check);
    addEventListener("online", check);
    setInterval(check, APP_UPDATE_CHECK_INTERVAL_MS);
}

function noteAppUserInteraction() {
    appUserInteracted = true;
}

// At a cold start nothing is on screen yet, so a worker that is already waiting
// is applied straight away instead of asking. Guarded against reload loops.
function maybeApplyAppUpdateAtLaunch(registration) {
    if (!registration.waiting || !navigator.serviceWorker.controller || appUserInteracted) return false;
    if (document.visibilityState !== "visible" || performance.now() > 15_000) return false;
    try {
        const last = Number(localStorage.getItem(APP_UPDATE_AUTO_KEY) || 0);
        if (Date.now() - last < APP_UPDATE_AUTO_COOLDOWN_MS) return false;
        localStorage.setItem(APP_UPDATE_AUTO_KEY, String(Date.now()));
    } catch (_) {
        return false;
    }
    state.waitingServiceWorker = registration.waiting;
    void applyAppUpdate({ automatic: true });
    return true;
}

// The first visit's worker downloads the whole offline copy. It waits until the
// first screen is done with the connection, or until something needs a worker
// (For You media). Later starts register at once: their files are on the device.
function registerWorkerWhenQuiet() {
    let updating = false;
    try { updating = Boolean(sessionStorage.getItem(APP_UPDATE_PENDING_KEY)); } catch (_) { /* No storage, no update to resume. */ }
    if (updating || navigator.serviceWorker.controller) return registerAppServiceWorker();
    let timer = null;
    const start = () => {
        clearTimeout(timer);
        removeEventListener("load", settle);
        removeEventListener("valid:worker-needed", start);
        registerAppServiceWorker();
    };
    const settle = () => { clearTimeout(timer); timer = setTimeout(start, FIRST_WORKER_DELAY_MS); };
    addEventListener("valid:worker-needed", start);
    if (document.readyState === "complete") settle();
    else {
        addEventListener("load", settle);
        timer = setTimeout(start, 4 * FIRST_WORKER_DELAY_MS);
    }
}

function registerAppServiceWorker() {
    // Set before register() resolves: the new worker can take control (and
    // fire controllerchange) while this page is still starting.
    appUpdateReloadCount = takePendingAppUpdate();
    const resumingUpdate = appUpdateReloadCount > 0;
    if (resumingUpdate) state.appUpdateRequested = true;
    for (const type of ["pointerdown", "keydown"]) addEventListener(type, noteAppUserInteraction, { capture: true, once: true });
    watchModalDialogsForAppUpdate();
    navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" }).then((registration) => {
        refreshWebPushStatus();
        if (resumingUpdate) {
            resumePendingAppUpdate(registration);
        } else if (registration.waiting && !maybeApplyAppUpdateAtLaunch(registration)) {
            showAppUpdatePrompt(registration.waiting);
        }
        registration.addEventListener("updatefound", () => {
            const worker = registration.installing;
            worker?.addEventListener("statechange", () => {
                if (worker.state === "installed" && navigator.serviceWorker.controller) showAppUpdatePrompt(worker);
            });
        });
        watchForAppUpdates(registration);
    }).catch(() => null);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!state.appUpdateRequested) {
            // A different window can activate an update before this one
            // observes installation. Never reload over work in this window.
            const worker = navigator.serviceWorker.controller;
            if (worker && !appUpdatePromptVisible()) {
                pageIsBehindActiveWorker().then(behind => {
                    if (behind && worker === navigator.serviceWorker.controller &&
                        !state.appUpdateRequested && !appUpdatePromptVisible()) showAppUpdatePrompt(worker);
                }).catch(() => null);
            }
            return;
        }
        // The new version controls the page now. A fallback reload started
        // while it was taking over can be dropped by Chrome (the page then
        // stayed on the old version), so this reload always goes ahead.
        appUpdateReloading = false;
        reloadForAppUpdate();
    });
}

function webPushSupported() {
    return !demoMode
        && window.isSecureContext
        && "serviceWorker" in navigator
        && "PushManager" in window
        && "Notification" in window;
}

function urlBase64ToUint8Array(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function renderWebPushStatus() {
    // The bell needs the account's muted categories before Profile is opened.
    // Share Settings' five-minute read and any request already in flight.
    if (api.user?.id && state.config?.activity_log_enabled && chatsOn() && notificationPermissionState() === "allowed") {
        void loadNotificationCategories();
    }
    // Settings → Notifications: the row's summary and the sheet's banner
    // follow permission and subscription changes.
    renderNotificationSettings();
    renderFeedNotificationPrompt();
    // The chat notification cards follow permission and subscription changes.
    dispatchEvent(new CustomEvent("valid:web-push-status"));
}

function subscriptionUsesVapidKey(subscription, publicKey) {
    const currentKey = subscription?.options?.applicationServerKey;
    if (!currentKey) return true;
    const expected = urlBase64ToUint8Array(publicKey);
    const current = new Uint8Array(currentKey);
    return current.length === expected.length && current.every((value, index) => value === expected[index]);
}

async function readyServiceWorker(timeoutMs = 5_000) {
    let timeout;
    try {
        return await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((resolve) => { timeout = setTimeout(() => resolve(null), timeoutMs); }),
        ]);
    } finally {
        clearTimeout(timeout);
    }
}

async function syncWebPushSubscription(subscription) {
    const config = await api.getWebPushConfig();
    if (!config?.enabled || !config.vapid_public_key) {
        throw new Error("Notifications are not configured yet.");
    }
    let current = subscription;
    if (!subscriptionUsesVapidKey(current, config.vapid_public_key)) {
        await current.unsubscribe();
        const registration = await readyServiceWorker();
        if (!registration) throw new Error("Notification setup is not ready. Try again in a moment.");
        current = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(config.vapid_public_key),
        });
    }
    const result = await api.registerWebPushSubscription(api.user.id, current.toJSON());
    if (result?.registered !== true) {
        throw new Error("Valid could not confirm notification setup. Tap to retry.");
    }
    state.webPushSubscription = current;
    state.webPushRegistrationState = "on";
    state.webPushRegistrationError = "";
    webPushSyncedAt = Date.now();
    rememberPushOwner(api.user.id);
    // The push service rejected this endpoint since (404/410: the server
    // pruned it), so this browser holds a dead subscription. Only `pruned`
    // says so: `created` is also true after a suspension or the per-account
    // cap removed a healthy row. A server that sends neither never heals.
    if (result.pruned === true) void healDeadWebPushSubscription(current);
    return current;
}

// focus and visibilitychange both fire on return; share one status read.
function refreshWebPushStatus(options = {}) {
    if (!options.sync && state.webPushStatusRefresh) return state.webPushStatusRefresh;
    const refresh = readWebPushStatus(options).finally(() => {
        if (state.webPushStatusRefresh === refresh) state.webPushStatusRefresh = null;
    });
    if (!options.sync) state.webPushStatusRefresh = refresh;
    return refresh;
}

async function readWebPushStatus({ sync = false } = {}) {
    await state.deviceRelease?.catch?.(() => null);
    if (!webPushSupported()) {
        renderWebPushStatus();
        return;
    }
    try {
        const registration = await readyServiceWorker();
        if (!registration) throw new Error("Notification setup is not ready. Try again in a moment.");
        state.webPushSubscription = await registration.pushManager.getSubscription();
    } catch (_) {
        state.webPushSubscription = null;
    }
    if (!state.webPushSubscription) {
        state.webPushRegistrationState = "off";
        state.webPushRegistrationError = "";
        // Allowed but not subscribed (cleared site data, an expired or revoked
        // subscription, another account signed out here): subscribe again.
        void resubscribeWebPushQuietly();
    }
    if (sync && state.webPushSubscription && api.user?.id) {
        state.webPushRegistrationState = "syncing";
        renderWebPushStatus();
        try {
            await syncWebPushSubscription(state.webPushSubscription);
        } catch (error) {
            state.webPushRegistrationState = "error";
            state.webPushRegistrationError = userMessage(error, "Could not finish notification setup.");
        }
    } else if (state.webPushSubscription && state.webPushRegistrationState === "off") {
        state.webPushRegistrationState = "syncing";
    }
    renderWebPushStatus();
}

// `server`: also delete the server's row, which needs the account's session
// (a sign-out in place has none left: see releaseDeviceForAccount).
async function detachWebPushSubscription({ server = true } = {}) {
    const userId = api.user?.id;
    if (!webPushSupported() || (server && !userId)) return;
    const registration = state.webPushSubscription ? null : await readyServiceWorker(1_500);
    const subscription = state.webPushSubscription || await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    rememberPushOwner(null);
    state.webPushSubscription = null;
    state.webPushRegistrationState = "off";
    state.webPushRegistrationError = "";
    if (server) await api.deleteWebPushSubscription(userId, endpoint).catch(() => null);
    renderWebPushStatus();
}

// Which account this browser's push subscription is registered for (the id
// only, beside the session hint): kept through a sign-out in place, so the
// same account signing back in keeps its notifications without a new
// subscribe; another account signing in removes it first.
const PUSH_OWNER_KEY = "valid:pwa:v1:push-owner";

function pushOwner() {
    try { return localStorage.getItem(PUSH_OWNER_KEY) || null; } catch (_) { return null; }
}

function rememberPushOwner(userId) {
    try {
        if (userId) localStorage.setItem(PUSH_OWNER_KEY, String(userId));
        else localStorage.removeItem(PUSH_OWNER_KEY);
    } catch (_) { /* Without storage, another account's sign-in keeps the old behaviour. */ }
    reportPushOwner();
}

// The worker registers a replaced subscription (pushsubscriptionchange) for
// this account on its own, so it is told whose it is.
function reportPushOwner() {
    if (!("serviceWorker" in navigator)) return;
    const message = () => ({ type: "VALID_PUSH_OWNER", userId: pushOwner() });
    navigator.serviceWorker.controller?.postMessage(message());
    void navigator.serviceWorker.ready.then((registration) => registration?.active?.postMessage(message())).catch(() => null);
}

// A subscription the push service rejected (the server answers `pruned`) is
// replaced: unsubscribed, then subscribed again without a prompt (permission
// is already granted). If the browser refuses that without a tap (iPhone may),
// the existing "Turn on" card shows. At most once per start and once an hour,
// and only for the signed-in account the subscription belongs to.
const PUSH_HEAL_KEY = "valid:pwa:v1:push-heal-at";
const PUSH_HEAL_INTERVAL_MS = 60 * 60_000;
let pushHealedThisStart = false;
let webPushSyncedAt = 0;

async function healDeadWebPushSubscription(subscription) {
    const userId = api.user?.id;
    if (!userId || pushHealedThisStart || pushOwner() !== String(userId) || Notification.permission !== "granted"
        || webPushTurnedOff(userId)) return false;
    let last = 0;
    try { last = Number(localStorage.getItem(PUSH_HEAL_KEY) || 0); } catch (_) { /* Treated as never. */ }
    if (Date.now() - last < PUSH_HEAL_INTERVAL_MS) return false;
    pushHealedThisStart = true;
    try { localStorage.setItem(PUSH_HEAL_KEY, String(Date.now())); } catch (_) { /* This start's marker still holds. */ }
    await subscription.unsubscribe().catch(() => false);
    rememberPushOwner(null);
    state.webPushSubscription = null;
    state.webPushRegistrationState = "off";
    state.webPushRegistrationError = "";
    renderWebPushStatus();
    return resubscribeWebPushQuietly();
}

// Re-registered on return to the app at most hourly, so a row the server
// lost comes back (and a dead endpoint is noticed) without waiting for a sign-in.
function webPushResyncDue() {
    return Boolean(api.user?.id) && Date.now() - webPushSyncedAt >= PUSH_HEAL_INTERVAL_MS;
}

// An account leaving this device (logout, or a sign-out in place: session
// expiry, account deletion, "use another account", a start that finds no
// session, another account signing in). Synchronous first, so none of it can
// land after the next account's first render: the icon badge and the
// worker's count reset, private media leaves the worker's cache, and the
// worker shows only a neutral notice for pushes until someone signs in.
// Then the call listener (and any ring) stops. The push subscription is
// handled by the callers (it may serve the same account again).
// Whether an account is signed in on this page, as last told to the worker
// (null until the session check or a sign-in decides it).
let deviceSignedIn = null;

// Tells the worker whether an account is signed in here (its push notices
// depend on it). Sent to the controller at once and to the active worker once
// it is ready, so a page with no controller (a hard reload, a worker just
// registered again) still reaches it; re-sent on controllerchange and at
// start-up. Never waits: sign-in and departures go on.
function reportSignedInState(signedIn = deviceSignedIn) {
    if (signedIn === null || !("serviceWorker" in navigator)) return;
    deviceSignedIn = signedIn;
    const message = () => ({ type: deviceSignedIn ? "VALID_SIGNED_IN" : "VALID_SIGNED_OUT" });
    navigator.serviceWorker.controller?.postMessage(message());
    // The current state when it lands, not the one when it was asked for.
    void navigator.serviceWorker.ready.then((registration) => registration?.active?.postMessage(message())).catch(() => null);
}

function releaseDeviceForAccount() {
    const worker = navigator.serviceWorker?.controller;
    worker?.postMessage({ type: "VALID_CLEAR_MEDIA_CACHE" });
    // A worker that is active but not controlling this page (a hard reload) holds the keys too.
    void navigator.serviceWorker?.ready.then((registration) => {
        if (registration?.active && registration.active !== worker) registration.active.postMessage({ type: "VALID_CLEAR_MEDIA_CACHE" });
    }).catch(() => null);
    worker?.postMessage({ type: "VALID_BADGE_SYNC", count: 0 });
    reportSignedInState(false);
    state.syncedBadgeCount = null;
    if ("clearAppBadge" in navigator) Promise.resolve(navigator.clearAppBadge()).catch(() => null);
    return stopCallListener();
}

async function toggleWebPush() {
    if (!webPushSupported() && iosInstallAvailable()) return openIOSInstall();
    const button = $("#notificationButton");
    if (state.webPushBusy || !webPushSupported()) return;
    if (Notification.permission === "denied") {
        showToast("Allow notifications for Valid in your browser settings.");
        return;
    }

    state.webPushBusy = true;
    button.disabled = true;
    renderFeedNotificationPrompt();
    try {
        // Permission requests must begin in the original tap task. Awaiting the
        // service worker first can consume transient user activation on mobile.
        const permissionPromise = Notification.permission === "default"
            ? Notification.requestPermission()
            : Promise.resolve(Notification.permission);
        const registration = await readyServiceWorker();
        if (!registration) throw new Error("Notification setup is not ready. Try again in a moment.");
        const existing = state.webPushSubscription || await registration.pushManager.getSubscription();
        if (existing) {
            if (state.webPushRegistrationState === "on") {
                // Turned off here on purpose: the quiet re-subscribe must not undo it.
                setWebPushTurnedOff(api.user?.id, true);
                await detachWebPushSubscription();
                showToast("Notifications turned off");
            } else {
                setWebPushTurnedOff(api.user?.id, false);
                state.webPushSubscription = existing;
                state.webPushRegistrationState = "syncing";
                renderWebPushStatus();
                await syncWebPushSubscription(existing);
                renderWebPushStatus();
                showToast("Notifications are on");
            }
            return;
        }

        const configPromise = api.getWebPushConfig();
        const [permission, config] = await Promise.all([permissionPromise, configPromise]);
        if (permission !== "granted") {
            renderWebPushStatus();
            showToast("Notifications were not enabled.");
            return;
        }
        setWebPushTurnedOff(api.user?.id, false);
        await subscribeWebPush(registration, config);
        showToast("Notifications are on");
    } catch (error) {
        if (state.webPushSubscription) {
            state.webPushRegistrationState = "error";
            state.webPushRegistrationError = userMessage(error, "Could not finish notification setup.");
        } else {
            state.webPushRegistrationState = "off";
        }
        renderWebPushStatus();
        showToast(userMessage(error, "Could not enable notifications."));
    } finally {
        state.webPushBusy = false;
        button.disabled = false;
        renderWebPushStatus();
    }
}

async function subscribeWebPush(registration, config) {
    if (!config?.enabled || !config.vapid_public_key) {
        throw new Error("Notifications are not configured yet.");
    }
    state.webPushRegistrationState = "syncing";
    renderWebPushStatus();
    const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.vapid_public_key),
    });
    state.webPushSubscription = subscription;
    await syncWebPushSubscription(subscription);
    renderWebPushStatus();
    return subscription;
}

const webPushTurnedOffKey = (userId) => `valid:web-push-turned-off:${userId}`;

// Also kept in memory: with storage blocked, the next focus would otherwise
// quietly undo an "off" chosen a moment ago in this page.
const webPushTurnedOffThisPage = new Set();

function webPushTurnedOff(userId) {
    if (!userId) return false;
    if (webPushTurnedOffThisPage.has(userId)) return true;
    try { return localStorage.getItem(webPushTurnedOffKey(userId)) === "1"; }
    catch (_) { return false; }
}

function setWebPushTurnedOff(userId, off) {
    if (!userId) return;
    if (off) webPushTurnedOffThisPage.add(userId);
    else webPushTurnedOffThisPage.delete(userId);
    try {
        if (off) localStorage.setItem(webPushTurnedOffKey(userId), "1");
        else localStorage.removeItem(webPushTurnedOffKey(userId));
    } catch (_) { /* Without storage, a turned-off switch can come back on a later visit. */ }
}

const QUIET_RESUBSCRIBE_RETRY_MS = 10 * 60_000;
let quietResubscribe = null;

// Permission is already "granted" but this browser has no subscription, so
// pushes for this account go nowhere. Subscribe again without asking (no
// prompt is shown for a granted permission). One attempt at a time; after a
// failure, wait before trying again so focus/visibility events cannot loop.
function resubscribeWebPushQuietly(source = null) {
    const userId = api.user?.id;
    if (!userId || state.webPushSigningOut || state.webPushBusy || !webPushSupported()
        || Notification.permission !== "granted" || state.webPushSubscription || webPushTurnedOff(userId)) {
        return Promise.resolve(false);
    }
    if (quietResubscribe?.running) return quietResubscribe.running;
    if (quietResubscribe?.userId === userId && Date.now() - quietResubscribe.failedAt < QUIET_RESUBSCRIBE_RETRY_MS) {
        return Promise.resolve(false);
    }
    const attempt = { userId, failedAt: 0, running: null };
    quietResubscribe = attempt;
    attempt.running = (async () => {
        try {
            await state.deviceRelease?.catch?.(() => null);
            const registration = await readyServiceWorker();
            if (!registration) throw new Error("Notification setup is not ready.");
            const [existing, config] = await Promise.all([registration.pushManager.getSubscription(), api.getWebPushConfig()]);
            // The account, permission or another path may have changed meanwhile.
            if (api.user?.id !== userId || state.webPushSigningOut || state.webPushBusy
                || Notification.permission !== "granted" || state.webPushSubscription
                || webPushTurnedOff(userId)) return false;
            if (existing) {
                state.webPushSubscription = existing;
                state.webPushRegistrationState = "syncing";
                await syncWebPushSubscription(existing);
                renderWebPushStatus();
                return false;
            }
            await subscribeWebPush(registration, config);
            void api.recordNotificationPreferencesAction("web_resubscribed", source).catch(() => null);
            return true;
        } catch (_) {
            attempt.failedAt = Date.now();
            state.webPushRegistrationState = state.webPushSubscription ? "error" : "off";
            renderWebPushStatus();
            return false;
        } finally {
            attempt.running = null;
        }
    })();
    return attempt.running;
}

// The chat card's "Notify me". The browser is asked first, synchronously
// inside the tap: mobile Chrome needs the user gesture, and awaiting the
// service worker first can consume it.
function enableWebPushFromPrompt() {
    if (!webPushSupported()) return Promise.resolve({ permission: "unsupported", prompted: false, subscribed: false });
    const prompted = Notification.permission === "default";
    const permissionPromise = prompted ? Notification.requestPermission() : Promise.resolve(Notification.permission);
    return finishWebPushFromPrompt(prompted, permissionPromise);
}

async function finishWebPushFromPrompt(prompted, permissionPromise) {
    if (state.webPushBusy) {
        return { permission: await permissionPromise.catch(() => Notification.permission), prompted, subscribed: false };
    }
    const button = $("#notificationButton");
    state.webPushBusy = true;
    button.disabled = true;
    let permission = Notification.permission;
    try {
        permission = await permissionPromise;
        if (permission !== "granted") return { permission, prompted, subscribed: false };
        setWebPushTurnedOff(api.user?.id, false);
        const registration = await readyServiceWorker();
        if (!registration) throw new Error("Notification setup is not ready. Try again in a moment.");
        const existing = state.webPushSubscription || await registration.pushManager.getSubscription();
        if (existing) {
            state.webPushSubscription = existing;
            state.webPushRegistrationState = "syncing";
            renderWebPushStatus();
            await syncWebPushSubscription(existing);
        } else {
            await subscribeWebPush(registration, await api.getWebPushConfig());
        }
        return { permission, prompted, subscribed: true };
    } catch (error) {
        if (state.webPushSubscription) {
            state.webPushRegistrationState = "error";
            state.webPushRegistrationError = userMessage(error, "Could not finish notification setup.");
        } else {
            state.webPushRegistrationState = "off";
        }
        return { permission: Notification.permission, prompted, subscribed: false, error };
    } finally {
        state.webPushBusy = false;
        button.disabled = false;
        renderWebPushStatus();
    }
}

// What the chat notification cards need. iPhone Safari outside the Home
// Screen app has no Web Push; it keeps the Add to Home Screen sheet instead.
const chatNotificationBridge = {
    // iPhone Safari outside the Home Screen app cannot get Web Push: the chat
    // card still shows there, offering "Add to Home Screen".
    permission() {
        if (!webPushSupported()) return iosInstallAvailable() ? "install" : "unsupported";
        return Notification.permission;
    },
    install: () => openIOSInstall(),
    enable: enableWebPushFromPrompt,
    ensureSubscribed: (source) => resubscribeWebPushQuietly(source),
    subscribed: () => Boolean(state.webPushSubscription) && !webPushTurnedOff(api.user?.id),
    record: (action, source) => api.recordNotificationPreferencesAction(action, source),
};

// The notification soft prompt (Play congrats, onboarding) uses the same
// Web Push path as the chat cards. The localhost demo has no push service:
// ?push=default|denied fakes a browser there (?pushanswer= what it answers).
function demoNotificationBridge() {
    const params = new URLSearchParams(location.search);
    let permission = params.get("push");
    if (!["default", "denied", "granted"].includes(permission)) return null;
    return {
        permission: () => permission,
        enable() {
            const prompted = permission === "default";
            if (prompted) permission = ["granted", "denied", "default"].includes(params.get("pushanswer")) ? params.get("pushanswer") : "granted";
            return new Promise((resolve) => setTimeout(() => resolve({ permission, prompted, subscribed: permission === "granted" }), 150));
        },
        ensureSubscribed: () => Promise.resolve(false),
        subscribed: () => permission === "granted",
        record: () => Promise.resolve(null),
    };
}

function bindEvents() {
    $("#passkeyButton").addEventListener("click", handlePasskeySignIn);
    // A profile's "Ask anonymously": the in-app composer (iOS UserProfileView
    // askAction), not the public page; the link stays as the fallback.
    $("#classmateProfileCard").addEventListener("click", (event) => {
        const link = event.target.closest(".classmate-ask-button");
        const publicToken = state.selectedClassmateAskTarget?.public_token;
        if (!link || !publicToken || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void asks().then((module) => module.openComposer({ publicToken, shareToken: null })).catch(() => { location.href = link.href; });
    });
    $('#signupRecoverAccount').addEventListener('click', () => openSignInSheet({ startPasskey: true }));
    // "Already have an account? Log in" opens the sheet and, in the same tap,
    // the passkey prompt (iOS starts Face ID as the sheet appears).
    $("[data-signup-login]").addEventListener("click", () => openSignInSheet({ startPasskey: true }));
    $("#signInDialog").addEventListener("click", (event) => {
        if (event.target.closest("[data-sign-in-cancel]")) closeSignInSheet();
        if (event.target.closest("[data-sign-in-phone]")) showSignInSection("phone");
        if (event.target.closest("[data-sign-in-passkey]")) showSignInSection("passkey");
        if (event.target.closest("[data-sign-in-change-phone]")) {
            clearInterval(state.signInResendTimer);
            state.signInPhone = null;
            showSignInSection("phone");
        }
    });
    $("#signInDialog").addEventListener("close", () => clearInterval(state.signInResendTimer));
    $("#signInPhone").addEventListener("input", (event) => {
        signInPhoneEdited(event.currentTarget);
        $("#signInPhoneStatus").textContent = "";
    });
    $("#signInPhone").addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !$("#signInSendCode").disabled) {
            event.preventDefault();
            sendSignInCode();
        }
    });
    $("#signInSendCode").addEventListener("click", () => sendSignInCode());
    $("#signInResend").addEventListener("click", (event) => sendSignInCode(event.currentTarget));
    $("#signInCode").addEventListener("input", (event) => {
        event.currentTarget.value = event.currentTarget.value.replace(/\D/g, "").slice(0, 6);
        $("#signInVerify").disabled = event.currentTarget.value.length !== 6;
        $("#signInCodeStatus").textContent = "";
    });
    $("#signInCode").addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !$("#signInVerify").disabled) {
            event.preventDefault();
            verifySignInCode();
        }
    });
    $("#signInVerify").addEventListener("click", verifySignInCode);
    $("#useAnotherAccountButton").addEventListener("click", useAnotherAccount);
    $("#signupCopyInvite").addEventListener("click", async event => {
        const button = event.currentTarget;
        const url = signupInviteURL(state.inviteToken);
        if (button.disabled || button.classList.contains("hidden") || !url) return;
        button.disabled = true;
        // A modal makes document-level clipboard fallbacks inert.
        let copied = false;
        try {
            await navigator.clipboard.writeText(url);
            copied = true;
        } catch (_) { /* The original invite also works in Chrome. */ }
        button.disabled = false;
        if (button.classList.contains("hidden") || !$("#signupDialog").open || url !== signupInviteURL(state.inviteToken)) return;
        $("#signupStatus").textContent = copied
            ? "Link copied. Paste it in Chrome to join."
            : "Couldn’t copy. Open the original invite in Chrome.";
    });
    $("#signupForm").addEventListener("submit", createAccount);
    $("#signupPicture").addEventListener("change", previewSignupPhoto);
    $("#signupPhone").addEventListener("input", (event) => {
        event.currentTarget.value = formatSignupPhone(event.currentTarget.value);
        const digits = signupPhoneDigits(event.currentTarget.value);
        if (state.signupVerifiedPhone !== digits) {
            state.signupPhoneVerified = false;
            state.signupPhoneProof = null;
            state.signupVerifiedPhone = null;
            $("#signupPhoneCode").value = "";
        }
        $("#signupStatus").textContent = "";
    });
    $("#signupPhoneCode").addEventListener("input", (event) => {
        event.currentTarget.value = event.currentTarget.value.replace(/\D/g, "").slice(0, 10);
        $("#signupStatus").textContent = "";
    });
    $("#signupUsername").addEventListener("input", (event) => {
        const input = event.currentTarget;
        const cursor = input.selectionStart;
        input.value = input.value.toLowerCase().replace(/[^a-z0-9_]/g, "");
        if (cursor !== null) input.setSelectionRange(Math.min(cursor, input.value.length), Math.min(cursor, input.value.length));
        state.signupUsernameChecked = null;
        $("#signupStatus").textContent = "";
        scheduleSignupUsernameCheck();
    });
    $("#signupUsernameStatus").addEventListener("click", (event) => {
        const use = event.target.closest("[data-signup-use-username]");
        if (!use) return;
        $("#signupUsername").value = use.dataset.signupUseUsername;
        state.signupUsernameChecked = null;
        advanceSignup($("#signupUsernameContinue"));
    });
    $("#signupZip").addEventListener("input", (event) => {
        event.currentTarget.value = event.currentTarget.value.replace(/\D/g, "").slice(0, 5);
        $("#signupStatus").textContent = "";
        renderSignupSchoolStep();
        if (event.currentTarget.value.length === 5) lookupSignupSchools();
    });
    $("#signupZip").addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            lookupSignupSchools();
        }
    });
    $("#signupFindSchools").addEventListener("click", () => lookupSignupSchools());
    $("#signupZipAlt").addEventListener("click", openAddSchoolSheet);
    $("#signupSchoolSearch").addEventListener("input", (event) => {
        const query = event.currentTarget.value.trim();
        $("#signupStatus").textContent = "";
        // A ZIP typed in the search box finds the schools around it.
        if (/^\d{5}$/.test(query) && query !== state.signupLastZip) void lookupSignupSchools(query);
        else renderSignupSchoolStep();
    });
    $("#signupSchoolSearch").addEventListener("keydown", (event) => {
        if (event.key === "Enter") event.preventDefault();
    });
    $(".signup-school-step").addEventListener("click", (event) => {
        const school = event.target.closest("[data-signup-school]");
        if (school) selectSignupSchool(school.dataset.signupSchool);
        if (event.target.closest("[data-signup-zip-again]")) showSignupZipCard("before-adding");
        if (event.target.closest("[data-signup-add-school]")) openAddSchoolSheet();
    });
    $("#addSchoolForm").addEventListener("submit", submitAddSchool);
    $("#addSchoolMinGrade").addEventListener("change", (event) => syncAddSchoolGrades(event.currentTarget));
    $("#addSchoolMaxGrade").addEventListener("change", (event) => syncAddSchoolGrades(event.currentTarget));
    $("#addSchoolZip").addEventListener("input", (event) => { event.currentTarget.value = event.currentTarget.value.replace(/\D/g, "").slice(0, 5); });
    $("#addSchoolState").addEventListener("input", (event) => { event.currentTarget.value = event.currentTarget.value.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase(); });
    $("#addSchoolSelect").addEventListener("click", selectAddedSchool);
    $("#signupChooseFriends").addEventListener("click", chooseSignupContacts);
    $("#signupInviteFriends").addEventListener("click", (event) => shareSignupInvite(event.currentTarget));
    $("#signupLetsGo").addEventListener("click", (event) => finishSignupOnboarding(event.currentTarget));
    let signupAgeScrollFrame = null;
    $("#signupAgeWheel").addEventListener("scroll", (event) => {
        const wheel = event.currentTarget;
        if (signupAgeScrollFrame) cancelAnimationFrame(signupAgeScrollFrame);
        signupAgeScrollFrame = requestAnimationFrame(() => {
            // Hiding the age step can reset the scroller and emit a late event.
            // Never let that overwrite the age the user already committed.
            if (state.signupStep !== SIGNUP_STEP.age) {
                signupAgeScrollFrame = null;
                return;
            }
            const rows = $$('[data-signup-age]');
            const row = rows[Math.max(0, Math.min(rows.length - 1, Math.round(wheel.scrollTop / 40)))];
            selectSignupAge(row.dataset.signupAge, { scroll: false });
            signupAgeScrollFrame = null;
        });
    }, { passive: true });
    $("#signupAgeWheel").addEventListener("keydown", (event) => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const rows = $$('[data-signup-age]');
        const index = rows.findIndex((option) => option.getAttribute("aria-selected") === "true");
        selectSignupAge(rows[Math.max(0, Math.min(rows.length - 1, index + direction))].dataset.signupAge);
    });
    $("#signupDialog").addEventListener("cancel", (event) => {
        // The age screen is the signed-out root: Escape never closes it.
        event.preventDefault();
        if (state.signupStep > SIGNUP_STEP.age && !$(".signup-back-button").classList.contains("hidden")) signupStepBack();
    });
    $("#signupDialog").addEventListener("click", (event) => {
        const age = event.target.closest("[data-signup-age]");
        // Commit the exact tapped age immediately. A smooth scroll can continue
        // after the user advances and overwrite the hidden value mid-signup.
        if (age) selectSignupAge(age.dataset.signupAge);
        const grade = event.target.closest("[data-signup-grade]");
        if (grade) selectSignupGrade(grade.dataset.signupGrade);
        const gender = event.target.closest("[data-signup-gender]");
        if (gender) selectSignupGender(gender.dataset.signupGender);
        const next = event.target.closest("[data-signup-next]");
        if (next) advanceSignup(next);
        if (event.target.closest("[data-signup-skip-photo]")) {
            resetSignupPhotoPreview();
            setSignupStep(SIGNUP_STEP.passkey);
        }
        const resendCode = event.target.closest("[data-signup-resend-code]");
        if (resendCode) resendSignupPhoneCode(resendCode);
        if (event.target.closest("[data-signup-change-phone]")) changeSignupPhone();
        if (event.target.closest("[data-signup-back]")) signupStepBack();
    });
    $("#logoutButton").addEventListener("click", logoutAndReset);
    $$(".segment").forEach((button) => button.addEventListener("click", () => {
        state.feedType = button.dataset.feed;
        state.myVotesOnly = false;
        state.schoolFeedContent = "all";
        $$(".segment").forEach((segment) => segment.classList.toggle("active", segment === button));
        renderFeedFilters();
        loadFeed(true);
    }));
    $("#personalInboxControls").addEventListener("click", (event) => {
        const button = event.target.closest("[data-inbox-filter]");
        if (!button || !PERSONAL_INBOX_FILTERS[button.dataset.inboxFilter]) return;
        state.personalInboxFilter = button.dataset.inboxFilter;
        softHaptic();
        renderFeed();
        button.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest", inline: "center" });
    });
    $("#schoolFeedControls").addEventListener("click", (event) => {
        const sort = event.target.closest("[data-school-sort]");
        const content = event.target.closest("[data-school-content]");
        if (sort) {
            state.schoolFeedSort = sort.dataset.schoolSort;
            $$("[data-school-sort]").forEach((button) => button.classList.toggle("active", button === sort));
            sort.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest", inline: "center" });
        }
        if (content) {
            state.schoolFeedContent = content.dataset.schoolContent;
            state.myVotesOnly = state.schoolFeedContent === "my_votes";
            $$("[data-school-content]").forEach((button) => button.classList.toggle("active", button === content));
            content.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest", inline: "center" });
        }
        if (sort || content) loadFeed(true);
    });
    $("#feedSearch").addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        void inboxSearch().then((search) => search.submit()).catch(() => null);
    });
    $("#feedSearch").addEventListener("input", (event) => {
        state.feedSearch = event.currentTarget.value;
        state.feedPickedClassmate = "";
        state.inboxSearch = null;
        // The search module (and the words under the results) loads at the first keystroke.
        const firstLoad = !inboxSearchModule;
        void inboxSearch().then((search) => { search.drop(); if (firstLoad) renderFeed(); }).catch(() => null);
        state.feedClassmateResults = [];
        renderFeed();
        scheduleFeedSearch();
    });
    $("#feedClassmateResults").addEventListener("click", (event) => {
        const classmate = event.target.closest("[data-feed-classmate]");
        if (classmate) selectFeedClassmate(classmate.dataset.feedClassmate);
    });
    $("#giveTbhList").addEventListener("click", (event) => {
        const request = event.target.closest("[data-give-tbh-request]");
        if (!request) return;
        $("#giveTbhDialog").close();
        openTbhComposer(request.dataset.giveTbhRequest);
    });
    // FeedView+PersonalInbox pages ahead on its own: a sentinel below the list.
    if ("IntersectionObserver" in window) {
        new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) maybeLoadMoreFeed();
        }, { rootMargin: "0px 0px 600px 0px" }).observe($("#loadMoreFeed"));
    }
    for (const root of [$('#feedDetailDialog'), $('#tbhDetailDialog')]) root.addEventListener('click', event => {
        const send = event.target.closest('[data-send-content]');
        if (send) void sendContentLink(send);
        const reveal = event.target.closest('[data-reveal-question-submitter]');
        if (reveal) void revealQuestionSubmitter(reveal);
        const picker = event.target.closest('[data-reaction-picker]');
        const reactors = event.target.closest('[data-reactors]');
        if (picker) openReactionPicker(picker.dataset.reactionPicker, picker);
        if (reactors) openReactorList(reactors.dataset.reactors);
        const share = event.target.closest('[data-share-tbh]');
        if (share) void shareTbhDetail(share.dataset.shareTbh);
    });
    $("#feedList").addEventListener("click", (event) => {
        const commentsTarget = event.target.closest("[data-comments-target]");
        if (commentsTarget) return void openCommentsFromValue(commentsTarget.dataset.commentsTarget);
        const reactionPicker = event.target.closest("[data-reaction-picker]");
        const reactors = event.target.closest("[data-reactors]");
        if (reactionPicker) return openReactionPicker(reactionPicker.dataset.reactionPicker, reactionPicker);
        if (reactors) return openReactorList(reactors.dataset.reactors);
        if (event.target.closest("[data-give-tbh]")) return openGiveTbhSheet();
        const feedProfile = event.target.closest("[data-feed-profile]");
        if (feedProfile) return void openFeedRowProfile(feedProfile.dataset.feedProfile);
        const person = event.target.closest("[data-opens-person]");
        if (person) return openPersonLink(person.dataset);
        const tbhRequest = event.target.closest("[data-tbh-request]");
        const tbhMenu = event.target.closest("[data-tbh-menu]");
        const tbhDetail = event.target.closest("[data-tbh-detail]");
        if (tbhMenu) return void openTbhRequestMenu(tbhMenu.dataset.tbhMenu);
        if (tbhRequest) return openTbhComposer(tbhRequest.dataset.tbhRequest);
        if (tbhDetail) return openTbhDetail(tbhDetail.dataset.tbhDetail);
        const anonymousQuestion = event.target.closest("[data-anonymous-question]");
        if (anonymousQuestion) return openAnonymousQuestionDialog(anonymousQuestion.dataset.anonymousQuestion);
        const searchResult = event.target.closest("[data-search-result]");
        if (searchResult) return void inboxSearch().then((search) => search.open(searchResult.dataset.searchResult, searchResult.dataset.searchKey)).catch(() => null);
        const detail = event.target.closest("[data-feed-detail]");
        if (detail) openFeedDetail(detail.dataset.feedDetail);
    });
    $("#feedDetailDialog").addEventListener("click", (event) => {
        const commentsTarget = event.target.closest("[data-comments-target]");
        if (commentsTarget) return void openCommentsFromValue(commentsTarget.dataset.commentsTarget);
        const menuButton = event.target.closest("[data-toggle-feed-menu]");
        if (menuButton) toggleDetailActionMenu(menuButton);
        if (event.target.closest("[data-close-feed-detail]")) {
            state.selectedFeedItemId = null;
            closeDetailScreen($("#feedDetailDialog"));
        }
        if (event.target.closest("#revealFeedSenderButton")) revealFeedSender();
        const person = event.target.closest("[data-opens-person]");
        if (person) openPersonLink(person.dataset);
        const share = event.target.closest("[data-share-feed-platform]");
        if (share) shareFeedItem(share.dataset.shareFeedPlatform);
        if (event.target.closest("[data-report-feed-item]")) {
            closeDetailActionMenus();
            moderateFeedItem("report");
        }
        if (event.target.closest("[data-dismiss-feed-item]")) {
            closeDetailActionMenus();
            moderateFeedItem("dismiss");
        }
        if (event.target.closest("[data-block-feed-submitter]")) {
            closeDetailActionMenus();
            moderateFeedItem("block");
        }
    });
    $("#feedGateLock").addEventListener("click", (event) => {
        if (event.target.closest("[data-vote-to-unlock]")) switchPanel("play");
        if (event.target.closest("[data-enable-feed-notifications]")) handleFeedNotificationCard();
    });
    $("#anonymousAnswerForm").addEventListener("submit", (event) => {
        event.preventDefault();
        void saveAnonymousAnswer();
    });
    $("#anonymousAnswerText").addEventListener("input", updateAnonymousAnswerButton);
    $("#acknowledgeAskSafetyNotice").addEventListener("click", acknowledgeAskSafetyNotice);
    $("#askSafetyNoticeDialog").addEventListener("cancel", (event) => event.preventDefault());
    $("#anonymousQuestionDialog").addEventListener("click", (event) => {
        const menuButton = event.target.closest("[data-toggle-anonymous-menu]");
        if (menuButton) toggleDetailActionMenu(menuButton);
        if (event.target.closest("[data-close-anonymous]")) {
            state.selectedAnonymousQuestionId = null;
            closeDetailScreen($("#anonymousQuestionDialog"));
        }
        const action = event.target.closest("[data-anonymous-action]");
        const share = event.target.closest("[data-share-anonymous]");
        if (action) {
            closeDetailActionMenus();
            handleAnonymousSafetyAction(action.dataset.anonymousAction);
        }
        if (share) shareAnonymousAnswer(share.dataset.shareAnonymous);
        if (event.target.closest("#copyAnonymousAskLink")) void asksView?.messageShare.copyLink();
    });
    document.addEventListener("click", (event) => {
        if (!event.target.closest(".detail-overflow")) closeDetailActionMenus();
    });
    mementoDay.subscribe(renderCameraTab);
    $("[data-camera-tab]").addEventListener("pointerdown", () => { void preloadCameraRoute().catch(() => null); }, { passive: true });
    $("[data-camera-tab]").addEventListener("click", (event) => {
        if (event.detail > 0) event.currentTarget.blur();
        void openCamera();
    });
    $$(".nav-item[data-panel]").forEach((button) => {
        // The outlined icon, and the filled one shown while the tab is selected (TabIcon).
        const wrap = button.querySelector("[data-tab-icon]");
        if (wrap && !wrap.querySelector("svg")) wrap.insertAdjacentHTML("afterbegin", uiIcon(wrap.dataset.tabIcon) + uiIcon(`${wrap.dataset.tabIcon}-filled`));
        const preload = () => { void preloadRoute(button.dataset.panel); };
        button.addEventListener("pointerenter", preload, { passive: true });
        button.addEventListener("focus", preload);
        button.addEventListener("click", (event) => {
            const panel = button.dataset.panel;
            if (event.detail > 0) button.blur();
            if (panel === state.activePanel) {
                // Re-tap: back to the tab's root and top, without a new history entry.
                if (panel === "chats" && new URLSearchParams(location.search).has("chat")) {
                    const url = new URL(location.href);
                    url.searchParams.delete("chat");
                    url.searchParams.delete("message");
                    url.searchParams.delete("call");
                    history.replaceState({ ...history.state, validApp: true, panel: "chats" }, "", `${url.pathname}${url.search}`);
                }
                switchPanel(panel, { historyMode: "replace", restoreScroll: false });
                return;
            }
            if (panel === "feed" && history.state?.tabOverFeed === true) {
                history.back();
                return;
            }
            switchPanel(panel, { historyMode: state.activePanel === "feed" ? "push" : "replace", tabTap: event.isTrusted });
        });
    });
    $("#playCard").addEventListener("click", (event) => {
        const menuButton = event.target.closest("[data-toggle-play-menu]");
        if (menuButton) toggleDetailActionMenu(menuButton);
        const choice = event.target.closest("[data-choice]");
        const skip = event.target.closest("[data-skip]");
        const invite = event.target.closest("[data-invite-unlock]");
        const person = event.target.closest("[data-opens-person]");
        if (person) openPersonLink(person.dataset);
        if (choice) answerPlayQuestion(choice.dataset.choice);
        if (skip) skipPlayQuestion(Number(skip.dataset.skip));
        if (invite) inviteAndUnlock(invite);
        if (event.target.closest("[data-retry-play-load]")) void loadPlay();
        if (event.target.closest("[data-shuffle]")) shufflePlayChoices();
        if (event.target.closest("[data-nominate]")) openNominationDialog();
        const safetyAction = event.target.closest("[data-play-question-action]");
        if (safetyAction) {
            closeDetailActionMenus();
            moderatePlayQuestion(safetyAction.dataset.playQuestionAction);
        }
        const finish = event.target.closest("[data-finish-play]");
        if (finish) finishPlaySet(finish);
        if (event.target.closest("[data-open-question]")) openQuestionDialog();
        const revealSubmitter = event.target.closest("[data-play-reveal-submitter]");
        if (revealSubmitter) revealPlayQuestionSubmitter(revealSubmitter);
        const suggested = event.target.closest("[data-invite-suggested]");
        if (suggested) inviteSuggestedPlayFriend(suggested);
        if (event.target.closest("[data-play-next-round]")) { playEndCard?.clear(); void unlockPlay(); }
        if (event.target.closest("[data-play-memento]")) openMementoFromPlay();
        if (event.target.closest("[data-play-congrats-game]")) openWeeklyGame();
    });
    document.addEventListener("visibilitychange", recheckPlayInviteOnReturn);
    $("#weeklyGameRoot").addEventListener("click", (event) => {
        if (event.target.closest("[data-weekly-game-hide]")) {
            setWeeklyGameHidden(true);
            softHaptic();
            return renderWeeklyGameEntry();
        }
        if (event.target.closest("[data-weekly-game-restore]")) {
            setWeeklyGameHidden(false);
            softHaptic();
            return renderWeeklyGameEntry();
        }
        if (event.target.closest("[data-open-quiz]")) return void showSchoolQuiz();
        const tile = event.target.closest("[data-weekly-game-tile]");
        if (tile) return void openWeeklyGame({ release: weeklyGameState.slots[Number(tile.dataset.weeklyGameTile)]?.release || null });
        if (event.target.closest("[data-weekly-game-open]")) void openWeeklyGame();
    });
    $("#weeklyGameRoot").addEventListener("error", event => {
        if (event.target.matches?.("[data-open-quiz] img") && !event.target.src.endsWith("/quiz/brain.svg")) {
            event.target.src = "/quiz/brain.svg";
        }
    }, true);
    $("#nominationSearch").addEventListener("input", renderNominationList);
    $("#nominationTabs").addEventListener("click", (event) => {
        const tab = event.target.closest("[data-nomination-tab]");
        if (!tab || state.nominationTab === tab.dataset.nominationTab) return;
        state.nominationTab = tab.dataset.nominationTab;
        softHaptic();
        renderNominationList();
    });
    $("#nominationList").addEventListener("click", (event) => {
        const candidate = event.target.closest("[data-nomination]");
        if (candidate) nominateClassmate(candidate.dataset.nomination);
    });
    $("#askLinkCard").addEventListener("click", (event) => {
        const retry = event.target.closest("[data-retry-ask-access]");
        if (retry) return void retryAskAccess(retry);
        if (event.target.closest("[data-profile-ask-settings]")) return openAskLinkSettings();
        const share = event.target.closest("[data-share-link]");
        if (share) shareAskLink(false, share.dataset.shareLink || "other");
        if (event.target.closest("[data-copy-link]")) shareAskLink(true);
        if (event.target.closest("[data-toggle-link]")) toggleAskLink();
        if (event.target.closest("[data-rotate-link]")) rotateAskLink();
        if (event.target.closest("[data-ask-safety-history]")) openAskSafetyHistory();
    });
    $("#confirmAskStoryShare").addEventListener("click", prepareAskStoryShare);
    $("#saveAskStoryImage").addEventListener("click", saveAskStoryImageAgain);
    $("#downloadAskStoryImage").addEventListener("click", () => {
        if (state.askStoryFile) downloadShareFile(state.askStoryFile);
    });
    $("#openAskStoryApp").addEventListener("click", openAskStoryApp);
    $("#copyAskStoryLink").addEventListener("click", async () => {
        if (!state.askStoryShareURL) return;
        const copied = await copyShareLink(state.askStoryShareURL);
        if (copied) {
            $("#copyAskStoryLink").classList.add("hidden");
            $("#askStoryInstructionsStatus").textContent = "Story image ready • Link copied";
        } else {
            $("#askStoryInstructionsStatus").textContent = "Could not copy automatically. Tap your ask link in Settings to copy it.";
        }
    });
    $("#profilePanel").addEventListener("click", (event) => {
        if (event.target.closest("[data-profile-settings]")) openDetailScreen($("#profileSettingsScreen"));
        if (event.target.closest("[data-close-settings]")) closeDetailScreen($("#profileSettingsScreen"));
        if (event.target.closest("[data-profile-friends]")) void friends().then((people) => people.open({ section: "friends" }));
        if (event.target.closest("[data-open-god-mode]")) openGodModePitch();
        if (event.target.closest("[data-edit-photo]")) {
            if (state.pendingProfilePhoto?.status === "uploading") return;
            if (state.pendingProfilePhoto?.status === "failed") return void uploadProfilePhoto(state.pendingProfilePhoto.file);
            $("#profilePictureInput").click();
        }
        if (event.target.closest("[data-edit-bio]")) openBioDialog();
        if (event.target.closest("[data-edit-profile]")) openProfileDialog();
        if (event.target.closest("[data-votes-are-in-entry]")) void votesAreIn().then((recap) => recap.open({ source: "settings" }));
        if (event.target.closest("[data-profile-ask]")) void asks().then(module => module.openDirectory()).catch(() => null);
        if (event.target.closest("#viewClassmatesButton")) openClassmateDirectory();
        if (event.target.closest("#findContactsButton")) openContactsScreen();
        if (event.target.closest("#profileSignOutButton")) void confirmSignOut();
        const invite = event.target.closest("[data-profile-invite]");
        if (invite) shareProfileInvite(invite, invite.dataset.profileInvite);
        const friend = event.target.closest("[data-profile-invite-contact]");
        if (friend) void inviteProfileFriend(friend);
        if (event.target.closest("[data-profile-invite-list]")) openInviteFriendsDialog("profile_invite");
        if (event.target.closest("[data-open-creator-program]")) openCreatorProgram();
        const schoolUnlock = event.target.closest("[data-school-unlock]");
        if (schoolUnlock?.dataset.schoolUnlock === "vote") switchPanel("play");
        if (schoolUnlock?.dataset.schoolUnlock === "invite") shareProfileInvite(schoolUnlock, "imessage");
        const rankedClassmate = event.target.closest("[data-school-classmate]");
        if (rankedClassmate) openClassmateProfile(rankedClassmate.dataset.schoolClassmate);
        const purchase = event.target.closest("[data-buy-aura]");
        if (purchase?.dataset.buyAura === "global") openAuraSpend("global");
        if (purchase?.dataset.buyAura === "targeted") openTargetedBoostPicker();
        if (purchase?.dataset.buyAura === "tbh") openTbhRequestPurchase();
        if (purchase?.dataset.buyAura === "question") openQuestionDialog();
    });
    $("#tbhRequestDialog").addEventListener("click", (event) => {
        if (event.target.closest("[data-close-tbh-request]")) {
            if (state.selectedTbhTargetId && !event.target.closest(".tbh-success")) {
                state.selectedTbhTargetId = null;
                renderTbhRequestFlow();
            } else closeDetailScreen($("#tbhRequestDialog"));
            return;
        }
        const target = event.target.closest("[data-tbh-target]");
        if (target && !target.disabled) {
            state.selectedTbhTargetId = target.dataset.tbhTarget;
            state.selectedTbhPrompt = "anything";
            state.tbhRequestIdempotencyKey = newIdempotencyKey();
            renderTbhRequestFlow();
        }
        const prompt = event.target.closest("[data-tbh-prompt]");
        if (prompt) { state.selectedTbhPrompt = prompt.dataset.tbhPrompt; renderTbhRequestFlow(); }
        const submit = event.target.closest("[data-send-tbh-request]");
        if (submit) submitTbhRequest(submit);
    });
    $("#tbhComposerDialog").addEventListener("click", (event) => {
        if (event.target.closest("[data-close-tbh-composer]")) closeDetailScreen($("#tbhComposerDialog"));
        const starter = event.target.closest("[data-tbh-starter]");
        if (starter) {
            state.selectedTbhStarter = starter.dataset.tbhStarter;
            $("#tbhResponseText").value = state.selectedTbhStarter;
            $("#tbhResponseText").focus();
            updateTbhComposer();
        }
    });
    $("#tbhResponseText").addEventListener("input", updateTbhComposer);
    $("#tbhComposerForm").addEventListener("submit", submitTbhResponse);
    $("#tbhDetailDialog").addEventListener("click", (event) => {
        const commentsTarget = event.target.closest("[data-comments-target]");
        if (commentsTarget) return void openCommentsFromValue(commentsTarget.dataset.commentsTarget);
        if (event.target.closest("[data-close-tbh-detail]")) closeDetailScreen($("#tbhDetailDialog"));
    });
    $("#reactionPickerOptions").addEventListener("click", (event) => {
        const button = event.target.closest("[data-select-reaction]");
        if (!button || !state.reactorTarget) return;
        const [type, id] = state.reactorTarget.split(":");
        const item = reactionItems(type, id)[0];
        const next = item?.current_user_reaction === button.dataset.selectReaction ? null : button.dataset.selectReaction;
        $("#reactionPickerDialog").close();
        setReactionForTarget(state.reactorTarget, next);
    });
    document.addEventListener("pointerdown", (event) => {
        const dialog = $("#reactionPickerDialog");
        if (dialog.open && !event.target.closest("#reactionPickerDialog") && !event.target.closest("[data-reaction-picker]")) dialog.close();
    });
    $("#godModePitchDialog").addEventListener("click", (event) => {
        if (event.target.closest("[data-close-dialog]")) {
            $("#godModePitchDialog").close();
            return;
        }
        const planButton = event.target.closest("[data-god-mode-plan]");
        if (planButton) {
            selectGodModePlan(planButton.dataset.godModePlan);
            return;
        }
        const update = event.target.closest("[data-manage-billing]");
        if (update) return void openGodModeBillingPortal(update, $("#godModeCheckoutStatus"));
        const checkoutButton = event.target.closest("[data-start-god-mode]");
        if (checkoutButton) {
            startGodModeCheckout(checkoutButton);
            return;
        }
        if (!event.target.closest("[data-earn-god-mode]")) return;
        $("#godModePitchDialog").close();
        openEarnGodModeDialog();
    });
    $("#godModeEarnChooserDialog").addEventListener("click", (event) => {
        const option = event.target.closest("[data-earn-option]")?.dataset.earnOption;
        if (!option) return;
        $("#godModeEarnChooserDialog").close();
        if (option === "invite") openInviteFriendsDialog();
        if (option === "creator") openCreatorProgram();
    });
    $("#earnGodModeDialog").addEventListener("click", (event) => {
        const button = event.target.closest("[data-share-god-mode-invite]");
        if (button) shareGodModeInvite(button, button.dataset.shareGodModeInvite);
        const row = event.target.closest("[data-play-invite-contact]");
        const contact = row && invitablePlayContacts().find((item) => playContactKey(item) === row.dataset.playInviteContact);
        if (contact) shareGodModeInvite(row, "other", contact);
    });
    window.addEventListener("valid:contacts-changed", () => { if ($("#earnGodModeDialog").open) renderEarnContacts(); });
    $("#pollSummaryDialog").addEventListener("click", (event) => {
        if (event.target.closest("[data-close-top-poll]")) {
            event.preventDefault();
            closeTopPoll();
            return;
        }
        if (event.target.closest("[data-share-top-poll]")) shareTopPoll();
    });
    $("#pollSummaryDialog").addEventListener("cancel", () => { state.selectedTopPoll = null; });
    $("#profilePictureInput").addEventListener("change", changeProfilePicture);
    $("#addPasskeyButton").addEventListener("click", () => addBackupPasskey($("#addPasskeyButton")));
    $("#enrollPasskeyButton").addEventListener("click", () => addBackupPasskey($("#enrollPasskeyButton")));
    $("#privacyButton").addEventListener("click", async () => {
        const userId = api.user?.id;
        if (!userId) return;
        try {
            const { openPrivacy } = await safety();
            await openPrivacy({
                api, userId, parentCodeCheck,
                showsActivityStatus: state.config?.enable_chats === true && state.config?.enable_web_chats === true,
                presence: chatPresence,
                openBlocked: async () => {
                    try {
                        const { openBlockedUsers } = await import("./blocked-users.js");
                        if (api.user?.id === userId) openBlockedUsers({ api, userId, backLabel: "Back to Privacy", hiddenAskers: (section) => asks().then((module) => module.mountHiddenAskers(section)) });
                    } catch (_) { showToast("Blocked users could not be loaded. Please try again."); }
                },
                // PrivacySettingsView: Blocked For You profiles, while For You is on (its module is loaded).
                openForYouBlocks: forYouPromise ? () => void forYouPromise.then((forYou) => forYou.openBlocks()).catch(() => null) : null,
            });
        } catch (_) { showToast("Privacy couldn’t be loaded. Please try again."); }
    });
    $("#feedbackButton").addEventListener("click", () => openFeedbackDialog());
    $("#classmateProfileDialog").addEventListener("click", (event) => {
        const menuButton = event.target.closest("[data-toggle-classmate-menu]");
        if (menuButton) toggleDetailActionMenu(menuButton);
        if (event.target.closest("[data-report-classmate]")) { closeDetailActionMenus(); moderateSelectedClassmate("report"); }
        if (event.target.closest("[data-block-classmate]")) { closeDetailActionMenus(); moderateSelectedClassmate("block"); }
        const poll = event.target.closest("[data-top-poll]");
        const allTime = state.selectedClassmateTopQuestionsAllTime, weekly = state.selectedClassmateTopQuestionsWeekly;
        if (poll) openTopPoll(poll.dataset.topPoll, poll.closest("#classmateWeeklyPolls") || !allTime?.length ? weekly : allTime);
        if (event.target.closest("#classmateKnownAll")) profilePage((page) => page.openAll({ weekly, allTime }));
        const photo = event.target.closest("[data-enlarge-photo]");
        if (photo) void import("./profile/photo.js").then(({ enlargePhoto }) => enlargePhoto(photo)).catch(() => null);
        if (event.target.closest("[data-classmate-tbh]")) void openTbhRequestPurchase(state.selectedClassmateProfile);
    });
    $("#backToClassmatesButton").addEventListener("click", backToClassmates);
    // Every Choose Friends button and row, in any screen or sheet.
    document.addEventListener("click", (event) => { if (event.target.closest?.("[data-choose-friends]")) void chooseFriends(); });
    $("#confirmAuraSpend").addEventListener("click", confirmAuraSpend);
    $("#auraSpendDialog").addEventListener("close", () => {
        state.pendingAuraPurchase = null;
    });
    // AuraSpendConfirmationModal: a tap on the dimmed screen around the card cancels.
    $("#auraSpendDialog").addEventListener("click", ({ target, currentTarget }) => { if (target === currentTarget) currentTarget.close(); });
    $("#deleteAccountForm").addEventListener("submit", requestAccountDeletion);
    $("#deleteAccountButton").addEventListener("click", () => void beginAccountDeletion());
    $("#cancelDeletionButton").addEventListener("click", cancelAccountDeletion);
    $("#deleteAccountHideFromPolls").addEventListener("click", (event) => {
        const button = event.currentTarget;
        button.setAttribute("aria-checked", String(button.getAttribute("aria-checked") !== "true"));
        haptic("selection");
        renderDeleteAccountDialog();
    });
    $("#installAppButton").addEventListener("click", installWebApp);
    $("#androidInstallButton").addEventListener("click", installWebApp);
    $("#androidInstallDialog").addEventListener("cancel", (event) => event.preventDefault());
    $("#applyAppUpdate").addEventListener("click", () => {
        applyAppUpdate().catch(() => {
            state.appUpdateRequested = false;
            setAppUpdateButton("retry");
        });
    });
    $("#notificationButton").addEventListener("click", openNotificationSettings);
    $("#notificationPermissionButton").addEventListener("click", () => {
        // Asked inside the tap: mobile browsers need the user gesture.
        void toggleWebPush().finally(renderNotificationSettings);
        renderNotificationSettings();
    });
    $("#notificationCategoryCard").addEventListener("click", (event) => {
        const row = event.target.closest("[data-notification-category]");
        if (!row) return;
        haptic("selection");
        void setNotificationCategory(row.dataset.notificationCategory, row.getAttribute("aria-checked") !== "true");
    });
    $("#questionForm").addEventListener("submit", reviewQuestionSubmission);
    $("#questionForm").addEventListener("input", resetQuestionSubmissionIfDraftChanged);
    $("#questionForm").addEventListener("change", resetQuestionSubmissionIfDraftChanged);
    $("#questionSubmitTab").addEventListener("click", () => setQuestionSection("submit"));
    $("#questionHistoryTab").addEventListener("click", () => setQuestionSection("history", { refresh: true }));
    $("#refreshQuestionHistory").addEventListener("click", () => loadQuestionSubmissions());
    $("#questionHistoryList").addEventListener("click", (event) => {
        if (event.target.closest("[data-question-submit-empty]")) setQuestionSection("submit");
        const removal = event.target.closest("[data-remove-question-submission]");
        if (removal) openQuestionRemoval(removal.dataset.removeQuestionSubmission);
    });
    $("#confirmQuestionRemoval").addEventListener("click", confirmQuestionRemoval);
    $("#questionRemovalDialog").addEventListener("close", () => {
        state.questionSubmissionToRemove = null;
        $("#questionRemovalStatus").textContent = "";
    });
    $("#questionImage").addEventListener("change", previewQuestionArtwork);
    $("#adjustQuestionCrop").addEventListener("click", () => openQuestionArtworkCrop(state.questionArtworkSourceFile));
    $("#cancelQuestionCrop").addEventListener("click", cancelQuestionArtworkCrop);
    $("#applyQuestionCrop").addEventListener("click", applyQuestionArtworkCrop);
    $("#questionCropDialog").addEventListener("cancel", (event) => {
        event.preventDefault();
        cancelQuestionArtworkCrop();
    });
    $("#questionCropZoom").addEventListener("input", (event) => {
        if (!state.questionCrop) return;
        state.questionCrop.zoom = Number(event.currentTarget.value);
        renderQuestionCrop();
    });
    $("#questionCropViewport").addEventListener("pointerdown", beginQuestionCropDrag);
    $("#questionCropViewport").addEventListener("pointermove", moveQuestionCrop);
    $("#questionCropViewport").addEventListener("pointerup", endQuestionCropDrag);
    $("#questionCropViewport").addEventListener("pointercancel", endQuestionCropDrag);
    window.addEventListener("resize", renderQuestionCrop);
    $("#confirmQuestionSubmit").addEventListener("click", confirmQuestionSubmission);
    $("#closeQuestionPage").addEventListener("click", () => closeDetailScreen($("#questionDialog")));
    $("#profileForm").addEventListener("submit", saveProfile);
    $("#profileEditorBack").addEventListener("click", () => setProfileEditor("hub"));
    $("#profileEditorCancel").addEventListener("click", cancelProfileEditor);
    $("#profileReviewButton").addEventListener("click", () => setProfileEditor("review"));
    $("#godModeUnsubscribeButton").addEventListener("click", openGodModePlan);
    $("#godModeBillingRow").addEventListener("click", () => void openGodModeBillingPortal());
    $("#godModePlanUnsubscribe").addEventListener("click", () => {
        // "Unsubscribe" is the final intent: only now is the free-week offer checked.
        $("#godModePlanDialog").close();
        void unsubscribeFromGodMode();
    });
    $("#profileSchoolLookup").addEventListener("click", lookupProfileSchools);
    $("#profileSchoolSearch").addEventListener("input", renderProfileSchoolResults);
    $("#profileShowSchoolFallback").addEventListener("click", () => {
        $("#profileSchoolPicker").classList.add("hidden");
        $("#profileSchoolFallback").classList.remove("hidden");
        $("#profileSchoolStatus").textContent = "Enter the school exactly as it should appear.";
        $("#profileSchoolName").focus();
    });
    $("#profileBackToNearby").addEventListener("click", () => {
        $("#profileSchoolFallback").classList.add("hidden");
        $("#profileSchoolPicker").classList.toggle("hidden", !state.profileNearbySchools.length);
        $("#profileSchoolStatus").textContent = state.profileNearbySchools.length ? "Choose a nearby school." : "Enter a ZIP code to find nearby schools.";
    });
    $("#profileRequestSchool").addEventListener("click", requestProfileSchool);
    $("#profileForm").addEventListener("click", (event) => {
        const editor = event.target.closest("[data-profile-editor]");
        if (editor) setProfileEditor(editor.dataset.profileEditor);
        const school = event.target.closest("[data-profile-school]");
        if (school) selectProfileSchool(state.profileNearbySchools.find((candidate) => String(candidate.id) === String(school.dataset.profileSchool)));
        const grade = event.target.closest("[data-profile-grade]");
        if (grade && state.profileDraft) {
            state.profileDraft.grade = grade.dataset.profileGrade;
            renderProfileGradeOptions();
        }
        const done = event.target.closest("[data-profile-done]");
        if (done?.dataset.profileDone === "username") finishProfileUsername();
        if (done?.dataset.profileDone === "name") {
            syncProfileDraftFromInputs();
            $(".profile-name-hint").classList.toggle("invalid", !profileNameIsValid());
            if (profileNameIsValid()) setProfileEditor("hub");
        }
        if (done?.dataset.profileDone === "grade" && profileGradeIsValid()) setProfileEditor("hub");
        const gender = event.target.closest("[data-profile-gender]");
        if (gender && state.profileDraft) {
            state.profileDraft.gender = gender.dataset.profileGender;
            renderProfileGenderOptions();
        }
        if (done?.dataset.profileDone === "gender" && profileGenderIsValid()) setProfileEditor("hub");
    });
    $("#profileFirstName").addEventListener("input", (event) => {
        event.target.value = event.target.value.replace(/[^\p{L}' -]/gu, "");
        syncProfileDraftFromInputs();
        $(".profile-name-hint").classList.toggle("invalid", !profileNameIsValid());
    });
    $("#profileLastName").addEventListener("input", (event) => {
        event.target.value = event.target.value.replace(/[^\p{L}' -]/gu, "");
        syncProfileDraftFromInputs();
        $(".profile-name-hint").classList.toggle("invalid", !profileNameIsValid());
    });
    $("#profileUsername").addEventListener("input", (event) => {
        event.target.value = event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "");
        syncProfileDraftFromInputs();
        state.profileCheckedUsername = state.profileDraft.username === profileOriginalInformation().username ? state.profileDraft.username : null;
        $("#profileUsernameStatus").textContent = profileUsernameIsValid() ? "" : "Use 3–30 lowercase letters, numbers, or underscores.";
    });
    $("#profileDialog").addEventListener("cancel", (event) => {
        event.preventDefault();
        cancelProfileEditor();
    });
    $("#streakCelebration").addEventListener("click", hideStreakCelebration);
    $("#bioForm").addEventListener("submit", saveBio);
    $("#profileBio").addEventListener("input", renderBioCount);
    $$("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
    if (!demoMode) onOtherSignOut(resumed => {
        if (resumed && !api.hasSession()) return;
        api.clearSession();
        showSignedOut();
        void forgetPlayVotes();
        void waitForSignOut();
    });
    addEventListener("valid:session-expired", () => showSignedOut("You were signed out. Log in again."));
    addEventListener("popstate", handleAppPopState);
    addEventListener("offline", updateNetworkStatus);
    addEventListener("online", updateNetworkStatus);
    addEventListener("online", retryFailedPanelRoute);
    addEventListener("online", retryPendingPlaySkips);
    addEventListener("online", resumePlayVotes);
    addEventListener("online", resumeReceipts);
    addEventListener("online", () => { if (sessionRestorePending) void restoreOrStartAuthFlow(); });
    $("#retrySessionButton").addEventListener("click", restoreOrStartAuthFlow);
    addEventListener("focus", checkStripeCheckout);
    addEventListener("focus", () => refreshWebPushStatus({ sync: webPushResyncDue() }));
    document.addEventListener("visibilitychange", () => {
        clearInterval(state.playLockTimer);
        state.playLockTimer = null;
        const tick = state.playLockTick;
        if (!document.hidden && tick) {
            tick();
            if (state.playLockTick === tick) state.playLockTimer = setInterval(tick, 1000);
        }
        if (document.visibilityState === "visible") {
            resumeReceipts();
            resumePlayVotes();
            const invite = rewardReturn;
            rewardReturn = null;
            if (invite?.current() && invite.visible()) void refreshInviteStatus(invite.visible);
            const billing = billingReturn;
            billingReturn = null;
            if (billing?.()) void refreshPaywallBilling();
            refreshWebPushStatus();
            refreshAskSafetyState();
            refreshFeedIfStale(FEED_FOREGROUND_REFRESH_MS);
            if (state.activePanel === "profile" && api.user?.id && profileRedesign()) profilePage((page) => void page.visit());
            void refreshMementoDay();
            void refreshConfig();
            void refreshBanner();
            // Reset the worker's push counter to what the app shows now.
            state.syncedBadgeCount = null;
        }
        if (document.body.classList.contains("authenticated")) {
            renderTabBadges();
            if (state.activePanel === "feed") renderFeed();
        }
    });
    $("#appView").addEventListener("touchstart", beginPullRefresh, { passive: true });
    $("#appView").addEventListener("touchmove", movePullRefresh, { passive: true });
    $("#appView").addEventListener("touchend", endPullRefresh, { passive: true });
    $("#appView").addEventListener("touchcancel", () => {
        state.pullRefreshDistance = 0;
        void endPullRefresh();
    }, { passive: true });
    addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        state.installPrompt = event;
        $("#installAppButton").classList.remove("hidden");
        if ($("#androidInstallDialog").open) {
            $("#androidInstallStatus").textContent = "Chrome is ready to install Valid.";
        }
    });
    addEventListener("appinstalled", () => {
        state.installPrompt = null;
        finishAndroidInstall();
        showToast("Valid is on your home screen");
    });
}

let authFlowStarted = false;
let sessionRestorePending = false;
let sessionRestoreInFlight = false;

function startApp() {
    followBlockChanges();
    // Start the session check before wiring the UI so a returning user's
    // request is on the network as early as possible; its result lands after
    // this synchronous setup.
    applyDeviceAuthCopy();
    if (!passkeysSupported() && !demoMode) {
        $("#passkeyButton").disabled = true;
        $("#authStatus").textContent = "This browser does not support passkeys. Try current Chrome, Safari, or Edge.";
        showAuthBrowserHelp({ code: 'passkeys_unavailable' }, false);
    }
    const androidInstallGate = androidInstallRequested();
    if (!androidInstallGate) restoreOrStartAuthFlow();
    $$('[data-share-anonymous], [data-share-feed-platform]').forEach((button) => {
        const platform = button.dataset.shareAnonymous || button.dataset.shareFeedPlatform;
        const label = platform ? `${platform[0].toUpperCase()}${platform.slice(1)}` : "Share";
        button.innerHTML = `${shareIconMarkup(platform)}${button.classList.contains("expanded") ? shareButtonLabel(label) : ""}`;
    });
    syncVisualViewport();
    window.visualViewport?.addEventListener("resize", scheduleVisualViewportSync);
    window.visualViewport?.addEventListener("scroll", scheduleVisualViewportSync);
    addEventListener("resize", scheduleVisualViewportSync);
    document.addEventListener("focusin", () => {
        scheduleVisualViewportSync();
        setTimeout(keepFocusedControlVisible, 250);
    });
    document.addEventListener("focusout", () => {
        scheduleVisualViewportSync();
        scheduleStaleViewportCheck();
    });
    window.visualViewport?.addEventListener("resize", scheduleStaleViewportCheck);
    window.visualViewport?.addEventListener("scroll", scheduleStaleViewportCheck);
    addEventListener("pageshow", scheduleStaleViewportCheck);
    addEventListener("orientationchange", scheduleStaleViewportCheck);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible") return;
        scheduleStaleViewportCheck();
        // iOS AskMePromptHost offers again each time the app becomes active.
        if (document.body.classList.contains("authenticated")) { offerAskMePrompt(); checkFeedbackReplies(); }
    });
    bindEvents();
    installNativeSheetGestures();
    initializeParkedUI();
    if (!navigator.onLine) updateNetworkStatus();
    if ("serviceWorker" in navigator) {
        if (!demoMode) registerWorkerWhenQuiet();
        navigator.serviceWorker.addEventListener("message", handleServiceWorkerMessage);
        addEventListener("valid:active-chat", reportActiveChat);
        document.addEventListener("visibilitychange", reportActiveChat);
        navigator.serviceWorker.addEventListener("controllerchange", reportActiveChat);
        // A swapped or late worker learns whether anyone is signed in here, and whose subscription it holds.
        navigator.serviceWorker.addEventListener("controllerchange", () => { reportSignedInState(); reportPushOwner(); });
        void navigator.serviceWorker.ready.then(() => { reportSignedInState(); reportPushOwner(); }).catch(() => null);
    }
    renderIOSInstallRow();
    if (androidInstallGate) {
        showAuthView();
        showAndroidInstallGate();
    } else if (iosInstallAvailable() && new URLSearchParams(location.search).get("install") === "1") void openIOSInstall();
}

async function restoreOrStartAuthFlow() {
    if (sessionRestoreInFlight || (authFlowStarted && !sessionRestorePending)) return;
    authFlowStarted = true;
    // This tab's parent view (app/parents/session.js) comes back before any account is looked for.
    try { if (sessionStorage["valid:parent"] && await parents("resume")) return; } catch (_) { /* No storage, no parent view. */ }
    if (!demoMode && signOutPending()) {
        forgetSignedInAccount();
        void forgetPlayVotes();
        sessionRestorePending = false;
        return waitForSignOut();
    }
    if (!demoMode) {
        sessionRestoreInFlight = true;
        // Keep the launch splash while the session is unknown; a very slow check
        // falls back to the recovery card with its "Checking your session" status.
        clearTimeout(state.launchSplashTimer);
        state.launchSplashTimer = setTimeout(() => showSessionRecovery("Checking your session…", { checking: true }), 6_000);
        const revision = api.sessionRevision;
        $("#retrySessionButton").disabled = true;
        $("#retrySessionButton").textContent = "Loading account…";
        if (!$("#sessionRecoveryCard").classList.contains("hidden")) $("#sessionRecoveryStatus").textContent = "Checking your session…";
        if (!sessionRestorePending) showPendingSessionFrame();
        try {
            const session = await api.restoreSession();
            // An explicit sign-in completed while this older read was in flight.
            if (api.sessionRevision !== revision) return;
            if (!session?.user?.id) throw new Error("Incomplete session response");
            api.saveSession(session);
            await showSignedIn();
            return;
        } catch (error) {
            if (api.hasSession() || (!error.confirmedSessionInvalid && revision !== api.sessionRevision)) return;
            if (!error.confirmedSessionInvalid) {
                sessionRestorePending = true;
                showSessionRecovery(navigator.onLine === false
                    ? "You’re offline. Reconnect to restore your session."
                    : "We couldn’t check your session. Reconnect and try again; you don’t need to create another account.");
                return;
            }
            sessionRestorePending = false;
            hideSessionRecovery();
            // No session: the last account's cache and the frame hint go.
            forgetSignedInAccount();
        } finally {
            sessionRestoreInFlight = false;
            $("#retrySessionButton").disabled = false;
            $("#retrySessionButton").textContent = "Try again";
        }
    }
    resumePlayVotes();
    // GettingStartedView is the root for new and returning visitors alike;
    // ?signin=1 (sign-out, push links) opens the sign-in sheet over it.
    // The localhost demo also opens it by default (its fixtures sign in with
    // one tap); ?signup=1 shows the bare age screen there.
    const authParams = new URLSearchParams(window.location.search);
    const signIn = authParams.get("signup") !== "1" && (authParams.get("signin") === "1" || demoMode);
    showSignedOutRoot({ signIn });
}

if (demoMode) {
    import("./demo-api.js").then(({ DemoAPI }) => {
        api = new DemoAPI();
        return demoContacts && import("./contacts/demo.js").then(({ install }) => install(api, demoContacts));
    }).then(() => {
        startApp();
    });
} else startApp();
