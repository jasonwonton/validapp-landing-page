import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COPY, FeedList, REPORT_REASONS, canFollow, commentsTitle, compactTime, followBadge, formatShort, formatStat, friendsLiked, likedByLine,
    profileFollowButton, profileStats, refusalText, repliesToggle, watchOnlyLine,
} from "../../app/for-you/model.js";
import { ProfileDwell, VideoMeasure, Visits, WatchSession, isQuickSkip } from "../../app/for-you/measure.js";
import { createHearts } from "../../app/for-you/hearts.js";
import { createOutbox } from "../../app/for-you/outbox.js";
import { connectionHint, createMediaKeys, forYouEnabled, isOffAnswer, isWebOff, linkExpiry, linkIsSlow, markSlowLink, needsMediaKey, pickVideo } from "../../app/for-you/contract.js";

const post = (id, extra = {}) => ({
    id, kind: "video", owner: { user_id: `owner-${id}`, identity_kind: "alt", username: `u${id}` },
    media: [{ content_type: "video/mp4", url: "https://x/720.mp4", variants: [] }],
    recommendation: { token: `t-${id}` }, ...extra,
});

function memoryStorage() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

function fakeTimers() {
    let clock = 0;
    const timers = [];
    return {
        now: () => clock,
        setTimer: (fn, ms) => { const timer = { fn, at: clock + ms }; timers.push(timer); return timer; },
        clearTimer: (timer) => { const index = timers.indexOf(timer); if (index >= 0) timers.splice(index, 1); },
        async advance(ms) {
            clock += ms;
            for (const timer of timers.filter((item) => item.at <= clock)) {
                timers.splice(timers.indexOf(timer), 1);
                await timer.fn();
            }
            await new Promise((resolve) => setImmediate(resolve));
        },
    };
}

// ---- copy and formatting (iOS word for word) ---------------------------------

test("counts read like the iPhone's (ForYouCountFormat.short)", () => {
    assert.equal(formatShort(0), "0");
    assert.equal(formatShort(999), "999");
    assert.equal(formatShort(1000), "1K");
    assert.equal(formatShort(1049), "1K");
    assert.equal(formatShort(1250), "1.2K");
    assert.equal(formatShort(9999), "9.9K");
    assert.equal(formatShort(12_400), "12K");
    assert.equal(formatShort(999_999), "999K");
    assert.equal(formatShort(1_500_000), "1.5M");
    assert.equal(formatStat(null), "–");
    assert.equal(formatStat(1204), "1.2K");
});

test("comment titles, times and reply toggles", () => {
    assert.equal(commentsTitle(0), "Comments");
    assert.equal(commentsTitle(1), "1 comment");
    assert.equal(commentsTitle(1500), "1.5K comments");
    const now = Date.parse("2026-12-16T12:00:00Z");
    assert.equal(compactTime("2026-12-16T11:59:30Z", now), "now");
    assert.equal(compactTime("2026-12-16T11:15:00Z", now), "45m");
    assert.equal(compactTime("2026-12-16T09:00:00Z", now), "3h");
    assert.equal(compactTime("2026-12-13T12:00:00Z", now), "3d");
    assert.equal(compactTime("2026-11-16T12:00:00Z", now), "4w");
    assert.equal(repliesToggle(1), "View 1 reply");
    assert.equal(repliesToggle(5), "View 5 replies");
    assert.equal(repliesToggle(5, 2), "View 3 more");
});

test("friends liked never joins an alt, viewer, owner, duplicate or blocked person", () => {
    const row = post("p", { liked_by_friends: [{ user_id: "friend", username: " leo " }] });
    const likes = () => friendsLiked(row, "me", id => id === "blocked");
    assert.equal(likes(), null);
    row.owner.identity_kind = "main";
    for (const user_id of ["me", "owner-p", "friend", "blocked", ""]) {
        row.liked_by_friends[1] = { user_id, first_name: "Hidden" };
        row.liked_by_friends_count = 2;
        const { friends, total } = likes();
        assert.equal(likedByLine(friends, total), "Liked by leo");
        assert.deepEqual(friends.map(item => item.user_id), ["friend"]);
    }
    row.liked_by_friends = [{ user_id: "blocked" }];
    assert.equal(likes(), null);
});

test("liked-by, refusal and watch-only lines are the iPhone's", () => {
    assert.equal(likedByLine([{ first_name: "Maya" }]), "Liked by Maya");
    assert.equal(likedByLine([{ first_name: "Maya" }, { username: "leo" }]), "Liked by Maya and leo");
    assert.equal(likedByLine([{ first_name: "Maya" }, { first_name: "Leo" }], 4), "Liked by Maya and 3 others");
    assert.equal(likedByLine([{ }], 2), "Liked by A friend and 1 other");
    assert.equal(refusalText("comments_off"), "Comments are off for this post.");
    assert.equal(refusalText("mystery"), "You can't comment on this post.");
    assert.equal(watchOnlyLine({ for_you_mode: "profile" }), null);
    assert.equal(watchOnlyLine({ for_you_mode: "watch_only", for_you_mode_reason: "age" }), COPY.watchOnlyAge);
    assert.equal(watchOnlyLine({ for_you_mode: "watch_only", for_you_mode_reason: "parent" }), "A parent turned off For You profiles.");
});

test("Follow is offered to anyone but watch only; with no profile it opens setup first", () => {
    assert.equal(canFollow({ identity_id: "i1", for_you_mode: "profile" }), true);
    assert.equal(canFollow({ identity_id: null, for_you_mode: "profile" }), true);
    assert.equal(canFollow({ identity_id: "i1", for_you_mode: "watch_only" }), false);
    assert.equal(canFollow(null), true);
});

test("the report reasons and wire values match ForYouReportSheet, in order", () => {
    assert.deepEqual(REPORT_REASONS.map((reason) => reason.value),
        ["nudity", "bullying", "violence", "self_harm", "hate", "spam", "impersonation", "minor_safety", "other"]);
    assert.equal(REPORT_REASONS[7].label, "Someone under 13 / a child's safety");
});

test("follow badge and profile button states", () => {
    const owner = (follow) => ({ owner: { identity_kind: "alt", username: "maya", user_id: "i1", follow } });
    assert.equal(followBadge(owner({ following: true, can_follow: true })), null);
    assert.equal(followBadge(owner({ following: false, can_follow: true })).label, "Follow @maya");
    assert.equal(followBadge(owner({ following: false, can_follow: true, follows_you: true })).label, "Follow back @maya");
    assert.equal(followBadge(owner({ following: false, can_follow: true, is_private: true })).label, "Request to follow @maya");
    assert.equal(followBadge(owner({ following: false, requested: true })).state, "requested");
    assert.equal(followBadge({ owner: { identity_kind: "main", follow: { can_follow: true } } }), null);
    assert.equal(profileFollowButton({ is_following: true }).label, "Unfollow");
    assert.equal(profileFollowButton({ requested: true }).label, "Requested");
    assert.equal(profileFollowButton({ can_follow: true, follows_you: true }).label, "Follow back");
    assert.equal(profileFollowButton({ can_follow: false }), null);
    // Under-18 owners: the server sends null counts and the row is hidden.
    assert.deepEqual(profileStats({ followers: null, following: null }), []);
    assert.deepEqual(profileStats({ posts: 1, followers: 1, following: 2, likes: 1204 }).map((stat) => `${stat.value} ${stat.label}`),
        ["1 Post", "1 Follower", "2 Following", "1.2K Likes"]);
});

// ---- the client-side removals ---------------------------------------------------

test("Not interested and reported posts leave at once and never come back", () => {
    const list = new FeedList();
    list.append({ posts: [post("a"), post("b"), post("c")], next_cursor: "n1" });
    assert.equal(list.removePost("b"), 1);
    assert.deepEqual(list.posts.map((item) => item.id), ["a", "c"]);
    list.append({ posts: [post("b"), post("d")], next_cursor: null });
    assert.deepEqual(list.posts.map((item) => item.id), ["a", "c", "d"]);
    assert.equal(list.hasMore, false);
});

test("a blocked profile's posts leave at once, and later pages drop them too", () => {
    const list = new FeedList();
    const mine = (id) => post(id, { owner: { user_id: "creator", identity_kind: "alt" } });
    list.append({ posts: [post("a"), mine("b"), post("c"), mine("d")] });
    assert.deepEqual(list.blockOwner("creator"), ["b", "d"]);
    assert.deepEqual(list.posts.map((item) => item.id), ["a", "c"]);
    list.append({ posts: [mine("e"), post("f")] });
    assert.deepEqual(list.posts.map((item) => item.id), ["a", "c", "f"]);
    // A main-account block is separate from a profile block with the same id.
    const accounts = new FeedList();
    accounts.append({ posts: [post("m", { owner: { user_id: "creator", identity_kind: "main" } }), mine("p")] });
    accounts.blockOwner("creator", { alt: false });
    assert.deepEqual(accounts.posts.map((item) => item.id), ["p"]);
});

// ---- the contract adapter --------------------------------------------------------

test("video: 480p on cellular or Save-Data, else 720p, never the master", () => {
    const media = { url: "https://x/web.mp4", variants: [{ quality: "720p", url: "https://x/720.mp4" }, { quality: "480p", url: "https://x/480.mp4" }] };
    assert.deepEqual(pickVideo(media, { saveData: false, cellular: false }), { url: "https://x/720.mp4", rendition: "720p" });
    assert.deepEqual(pickVideo(media, { saveData: true, cellular: false }), { url: "https://x/480.mp4", rendition: "480p" });
    assert.deepEqual(pickVideo(media, { saveData: false, cellular: true }), { url: "https://x/480.mp4", rendition: "480p" });
    assert.deepEqual(pickVideo({ url: "https://x/web.mp4", variants: [] }, {}), { url: "https://x/web.mp4", rendition: "720p" });
    assert.deepEqual(pickVideo({ url: null, variants: [{ quality: "hevc", url: "https://x/master.mov" }] }, {}), null);
});

test("video: a link that ran dry gets 480p for ten minutes, then 720p again", () => {
    const media = { url: "https://x/web.mp4", variants: [{ quality: "720p", url: "https://x/720.mp4" }, { quality: "480p", url: "https://x/480.mp4" }] };
    const now = Date.now(), minutes = 60 * 1000;
    // An iPhone: no navigator.connection to ask.
    assert.equal(pickVideo(media, connectionHint({})).rendition, "720p");
    markSlowLink(now);
    assert.equal(pickVideo(media, connectionHint({})).rendition, "480p");
    // No 480p made yet: the 720p still plays.
    assert.equal(pickVideo({ variants: media.variants.slice(0, 1) }, connectionHint({})).rendition, "720p");
    assert.equal(linkIsSlow(now + 9 * minutes), true);
    assert.equal(linkIsSlow(now + 10 * minutes), false);
    markSlowLink(now - 10 * minutes);
    assert.equal(pickVideo(media, connectionHint({})).rendition, "720p");
});

test("the switch: /config only, a local flag on local hosts only", () => {
    const loc = (hostname, search = "") => ({ hostname, search });
    const storage = memoryStorage();
    assert.equal(forYouEnabled({ enable_web_for_you: true, for_you_enabled: true }, { location: loc("validapp.lol"), storage }), true);
    assert.equal(forYouEnabled({ enable_web_for_you: true, for_you_enabled: false }, { location: loc("validapp.lol"), storage }), false);
    assert.equal(forYouEnabled({ enable_web_for_you: false }, { location: loc("validapp.lol", "?foryou=1"), storage }), false);
    assert.equal(forYouEnabled({}, { location: loc("127.0.0.1", "?foryou=1"), storage }), true);
    assert.equal(forYouEnabled({}, { location: loc("127.0.0.1"), storage }), false);
    assert.equal(forYouEnabled({}, { location: loc("127.0.0.1", "?foryou=0"), storage }), false);
});

test("off answers hide For You; other errors don't", () => {
    assert.equal(isOffAnswer({ status: 404, detail: { code: "for_you_web_off" } }), true);
    assert.equal(isOffAnswer({ status: 404, detail: "Not found" }), true);
    assert.equal(isOffAnswer({ status: 403, detail: { code: "for_you_parent_off" } }), true);
    assert.equal(isOffAnswer({ status: 404, detail: { code: "post_unavailable", reason: "for_you_parent_off" } }), true);
    assert.equal(isOffAnswer({ status: 404, detail: { code: "identity_unavailable" } }), false);
    assert.equal(isOffAnswer({ status: 503, detail: "Retry" }), false);
});

test("a profile, post or like answer turns For You off only for the switch or a parent, never for a plain 404", () => {
    assert.equal(isWebOff({ status: 404, detail: { code: "for_you_web_off", message: "Not found" } }), true);
    assert.equal(isWebOff({ status: 403, detail: { code: "for_you_parent_off" } }), true);
    assert.equal(isWebOff({ status: 404, detail: { code: "post_unavailable", reason: "for_you_parent_off" } }), true);
    assert.equal(isWebOff({ status: 404, detail: "Not found" }), false);
    assert.equal(isWebOff({ status: 404, detail: { code: "identity_unavailable" } }), false);
    assert.equal(isWebOff({ status: 401, detail: "Authentication required" }), false);
    assert.equal(isWebOff(null), false);
});

test("media keys go to the service worker once per value, never in a URL", () => {
    const messages = [];
    const keys = createMediaKeys({ serviceWorker: { controller: { postMessage: (message) => messages.push(message) } } });
    const keyed = { media: [{ url: "https://stories.validappcdn.com/a.mp4?v=1&e=99", request_headers: { "x-valid-media-key": "k1" } }], owner: {} };
    assert.equal(needsMediaKey(keyed), true);
    assert.equal(keys.hand(keyed), true);
    assert.equal(keys.hand(keyed), true);
    assert.deepEqual(messages, [{ type: "VALID_MEDIA_KEY", origin: "https://stories.validappcdn.com", headers: { "x-valid-media-key": "k1" } }]);
    assert.equal(createMediaKeys({ serviceWorker: { controller: null } }).hand(keyed), false);
    assert.equal(linkExpiry("https://stories.validappcdn.com/a.mp4?v=1&e=1800000000"), 1_800_000_000_000);
});

// ---- measuring (ForYouPlaybackMeasurement, ForYouWatchSession) ---------------------

test("watch time counts only real progress while playing and visible", () => {
    const measure = new VideoMeasure();
    const at = (position, host, playing = true, visible = true) => measure.advance({ position, host, duration: 10, playing, visible });
    at(0, 0); at(0.25, 0.25); at(0.5, 0.5);
    assert.equal(measure.watchedMs, 500);
    at(0.5, 3.0, false); at(0.5, 4.0, false);          // paused: nothing
    at(0.5, 4.25); at(0.75, 4.5);                       // the first sample after a pause only restarts
    assert.equal(measure.watchedMs, 750);
    at(0.75, 5, true, false); at(1.75, 6, true, false); // tab hidden: nothing
    at(1.75, 6.25); at(6, 6.5);                         // a seek forward is not watching
    assert.equal(measure.watchedMs, 750);
    at(6.2, 8.8);                                       // a 2.3 s gap (timer throttled) counts nothing
    assert.equal(measure.watchedMs, 750);
});

test("first pass is coverage capped at the length; loops add watch time only", () => {
    const measure = new VideoMeasure();
    let host = 0;
    for (let position = 0; position <= 4; position += 0.25) measure.advance({ position, host: (host += 0.25), duration: 4, playing: true, visible: true });
    measure.loop();
    for (let position = 0; position <= 2; position += 0.25) measure.advance({ position, host: (host += 0.25), duration: 4, playing: true, visible: true });
    assert.equal(measure.firstPassMs, 4000);
    assert.equal(measure.watchedMs, 6000);
    assert.equal(measure.loops, 1);
});

test("quick skips use the server's rule (min 2 s, 20% of the length; 3 s a photo)", () => {
    assert.equal(isQuickSkip({ firstPassMs: 1999, durationMs: 30_000 }), true);
    assert.equal(isQuickSkip({ firstPassMs: 2000, durationMs: 30_000 }), false);
    assert.equal(isQuickSkip({ firstPassMs: 900, durationMs: 5_000 }), true);
    assert.equal(isQuickSkip({ firstPassMs: 1000, durationMs: 5_000 }), false);
    assert.equal(isQuickSkip({ firstPassMs: 500, photos: 1 }), true);
    assert.equal(isQuickSkip({ firstPassMs: 600, photos: 1 }), false);
});

test("a showing makes 5 s checkpoints and one final event, with rising sequences", () => {
    const session = new WatchSession(post("v"), { visit: { position: 2, entry: "feed" } });
    const measure = new VideoMeasure();
    session.shown(0);
    session.firstFrame(180);
    let host = 0.2, events = [];
    for (let position = 0; position <= 11; position += 0.25) {
        measure.advance({ position, host: (host += 0.25), duration: 20, playing: true, visible: true });
        session.video(measure, { rendition: "720p", muted: true });
        if (session.checkpointDue) events.push(session.event("playback", host * 1000, { wallClock: 1_800_000_000_000 }));
    }
    session.end(host * 1000 + 50, { pagedAway: true });
    events.push(session.event("playback", host * 1000 + 50, { wallClock: 1_800_000_000_000 }));
    assert.deepEqual(events.map((event) => [event.sequence, event.watch_ms, event.ended]), [[1, 5000, false], [2, 10000, false], [3, 11000, true]]);
    const last = events.at(-1);
    assert.equal(last.impression_token, "t-v");
    assert.equal(last.first_frame_ms, 180);
    assert.equal(last.sound_on, false);
    assert.equal(last.rendition, "720p");
    assert.equal(last.visit_position, 2);
    assert.equal(last.visit_entry, "feed");
    assert.equal(last.playback_at, 1_800_000_000);
    assert.equal(last.left_app, undefined);
});

test("hiding the tab ends the showing with left_app; unmuting is counted", () => {
    const session = new WatchSession(post("v"));
    session.shown(0);
    session.sound({ muted: true });
    session.sound({ muted: false });
    session.end(1000, { leftApp: true });
    const event = session.event("playback", 1000);
    assert.equal(event.left_app, true);
    assert.equal(event.unmutes, 1);
    assert.equal(event.sound_on, true);
});

test("photos: dwell ticks, depth at 0.5 s a photo, first pass capped at 3 s each", () => {
    const session = new WatchSession(post("p", { kind: "carousel" }), { photos: 2 });
    session.shown(0);
    for (let tick = 1; tick <= 16; tick++) session.dwell(250, 0, tick * 250);
    session.photoShown(1);
    session.dwell(250, 1, 4250);
    const event = session.event("playback", 4250);
    assert.equal(event.watch_ms, 4250);
    assert.equal(event.first_pass_ms, 3250);
    assert.equal(event.photo_depth, 1);
    assert.equal(event.photo_swipes, 1);
    assert.equal(event.rendition, "photo");
    assert.equal(session.dwell(250, 5, 4500), false);
});

test("pauses and comments are counted with their time", () => {
    const session = new WatchSession(post("v"));
    session.shown(0);
    session.paused(true, 1000);
    session.paused(false, 3000);
    session.commentsOpened(4000);
    const open = session.event("playback", 6000);
    assert.equal(open.pauses, 1);
    assert.equal(open.pause_ms, 2000);
    assert.equal(open.comment_opens, 1);
    assert.equal(open.comment_ms, 2000);
});

test("a stall counts only after the first frame", () => {
    const session = new WatchSession(post("v"));
    session.shown(0);
    session.stallStarted(100);
    session.stallEnded(400);
    session.firstFrame(500);
    session.stallStarted(1000);
    session.stallEnded(1600);
    const event = session.event("playback", 2000);
    assert.equal(event.stalls, 1);
    assert.equal(event.stall_ms, 600);
});

test("visits: a new one after a 2-minute gap, places in order", () => {
    const visits = new Visits();
    assert.equal(visits.playing(0, "feed"), true);
    assert.deepEqual(visits.place("a"), { position: 1, entry: "feed" });
    assert.deepEqual(visits.place("b"), { position: 2, entry: "feed" });
    assert.deepEqual(visits.place("a"), { position: 1, entry: "feed" });
    visits.stopped(1000);
    assert.equal(visits.playing(60_000, "other"), false);
    visits.stopped(70_000);
    assert.equal(visits.playing(200_000, "other"), true);
    assert.deepEqual(visits.place("a"), { position: 1, entry: "other" });
});

test("profile dwell splits profile and post-viewer time, pauses while hidden", () => {
    const dwell = new ProfileDwell(0);
    dwell.sawTile(0); dwell.sawTile(5);
    dwell.move("postViewer", 2000);
    dwell.openedPost();
    dwell.setActive(false, 3000);
    dwell.setActive(true, 10_000);
    dwell.move("profile", 11_000);
    assert.deepEqual(dwell.values(12_000), { profile_ms: 3000, profile_post_ms: 2000, profile_posts_opened: 1, profile_rows_seen: 2 });
});

// ---- the outbox (PostEventOutbox) ----------------------------------------------------

const playback = (token, sequence, extra = {}) => ({ post_id: `p-${token}`, type: "playback", impression_token: token, sequence, ...extra });

test("the first event waits 60 s; a newer checkpoint replaces the queued one", async () => {
    const timers = fakeTimers();
    const sent = [];
    const outbox = createOutbox({ send: async (body) => sent.push(body), ...timers, storage: memoryStorage(), storageKey: "k" });
    outbox.record(playback("a", 1));
    outbox.record(playback("a", 2));
    outbox.record(playback("b", 1));
    await timers.advance(59_000);
    assert.equal(sent.length, 0);
    await timers.advance(1_000);
    assert.deepEqual(sent[0].events.map((event) => [event.impression_token, event.sequence]), [["a", 2], ["b", 1]]);
});

test("actions go at once; events without a token are never sent", async () => {
    const timers = fakeTimers();
    const sent = [];
    const outbox = createOutbox({ send: async (body) => sent.push(body), ...timers, storage: memoryStorage() });
    outbox.record({ post_id: "p", type: "like", impression_token: null });
    outbox.record({ post_id: "p", type: "like", impression_token: "t", sequence: 1 });
    await timers.advance(0);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].events.map((event) => event.type), ["like"]);
});

test("batches of 50; 429 waits for Retry-After; a 4xx batch is split to drop the bad event", async () => {
    const timers = fakeTimers();
    const calls = [];
    let mode = "busy";
    const outbox = createOutbox({
        ...timers, storage: memoryStorage(),
        send: async (body) => {
            calls.push(body.events.length);
            if (mode === "busy") throw Object.assign(new Error("busy"), { status: 429, retryAfterSeconds: 30 });
            if (body.events.some((event) => event.bad)) throw Object.assign(new Error("bad"), { status: 422 });
        },
    });
    for (let index = 0; index < 51; index++) outbox.record(playback(`t${index}`, 1, index === 7 ? { bad: true } : {}));
    await timers.advance(0);
    assert.deepEqual(calls, [50]);
    mode = "ok";
    await timers.advance(29_000);
    assert.deepEqual(calls, [50]);
    await timers.advance(1_000);
    assert.equal(outbox.pending().length, 0);
    assert.equal(calls[1], 50);
});

test("the queue survives a reload; a hide sends with keepalive and keeps it until answered", async () => {
    const storage = memoryStorage();
    const timers = fakeTimers();
    const first = createOutbox({ send: async () => { throw Object.assign(new Error("offline"), { status: 0 }); }, ...timers, storage, storageKey: "k" });
    first.record(playback("a", 1));
    const beacons = [];
    first.flushOnHide((body) => { beacons.push(body); return new Promise(() => {}); });
    assert.equal(beacons.length, 1);
    const second = createOutbox({ send: async () => {}, ...fakeTimers(), storage, storageKey: "k" });
    assert.deepEqual(second.pending().map((event) => event.impression_token), ["a"]);
});

test("an answer that lands after the account changed is never used (no posts, no media key)", async () => {
    const { createForYouAPI } = await import("../../app/for-you/api.js");
    let user = "account-a";
    let answer;
    const demo = { request: () => new Promise((resolve) => { answer = resolve; }) };
    const api = createForYouAPI({ getAPI: () => ({}), getUserId: () => user, demo });
    const page = api.page();
    user = "account-b";
    answer({ posts: [{ id: "p1", media: [{ url: "https://stories.validappcdn.com/x?v=1", request_headers: { "x-valid-media-key": "a-key" } }] }], next_cursor: null });
    await assert.rejects(page, (error) => error.staleAccount === true);
    // The same account still gets its answer.
    const same = api.page();
    answer({ posts: [], next_cursor: null });
    assert.deepEqual(await same, { posts: [], next_cursor: null });
});

test("Messages and the crisis text line use the sms: form iPhone and Android both read", async () => {
    globalThis.btoa ||= (value) => Buffer.from(value, "binary").toString("base64");
    const { messagesHref } = await import("../../app/for-you/share.js");
    const { SUPPORT_COPY } = await import("../../app/for-you/support.js");
    assert.equal(messagesHref("https://validapp.lol/v/x?s=abc"), "sms:?&body=https%3A%2F%2Fvalidapp.lol%2Fv%2Fx%3Fs%3Dabc");
    assert.deepEqual(SUPPORT_COPY.resources.map((item) => item.href), ["tel:988", "sms:988", "sms:741741?&body=HOME"]);
});

test("a chat send is refused once its account has signed out", async () => {
    const { createForYouAPI } = await import("../../app/for-you/api.js");
    let user = "account-a";
    const sent = [];
    const api = createForYouAPI({ getAPI: () => ({ sendChatMessage: async (owner, chatId) => { sent.push([owner, chatId]); } }), getUserId: () => user });
    const owner = api.account();
    await api.sendToChat("c1", "link", "r1", owner);
    user = "account-b";
    await assert.rejects(api.sendToChat("c2", "link", "r2", owner), (error) => error.staleAccount === true);
    assert.deepEqual(sent, [["account-a", "c1"]]);
});

test("the first viewer-bound video waits for its worker, including after a controller change", async () => {
    const replies = [];
    const controller = () => ({ postMessage(_message, ports) { replies.push(ports?.[0]); } });
    const serviceWorker = { controller: controller() };
    const keys = createMediaKeys({ serviceWorker });
    const post = { media: [{ url: "https://stories.validappcdn.com/a.mp4?v=1", request_headers: { "x-valid-media-key": "fixture" } }] };
    for (let count = 1; count <= 2; count++) {
        serviceWorker.controller = controller();
        keys.hand(post);
        keys.hand(post);
        assert.equal(replies.length, count);
        let ready = false;
        const pending = keys.ready().then(() => { ready = true; });
        await new Promise(resolve => setTimeout(resolve, 5));
        assert.equal(ready, false);
        replies.at(-1).postMessage(true);
        await pending;
        assert.equal(ready, true);
        replies.at(-1).close();
    }
});

for (const status of [0, 408, 503, 403]) {
    test(`a second player's Undo follows an uncertain heart but skips a known refusal (HTTP ${status})`, async () => {
        const profile = post("same", { liked_by_me: false, counts: { likes: 41 } });
        const feed = structuredClone(profile);
        const writes = [];
        let release;
        const hearts = createHearts({
            api: {
                userId: () => "viewer",
                like() {
                    writes.push("PUT");
                    return new Promise((_, reject) => { release = () => reject({ status }); });
                },
                async unlike() { writes.push("DELETE"); },
            },
            selection: () => ({ identity_id: "profile" }),
            enabled: () => true,
            actorCheck: () => null,
            onChange: (_, state) => hearts.apply(feed, state),
        });
        const first = hearts.toggle(profile, true, assert.fail, assert.fail);
        await Promise.resolve();
        assert.equal(feed.liked_by_me, true);
        const undo = hearts.toggle(feed, false, assert.fail, assert.fail);
        assert.deepEqual(writes, ["PUT"]);
        release();
        await Promise.all([first, undo]);
        assert.deepEqual(writes, status === 403 ? ["PUT"] : ["PUT", "DELETE"]);
        for (const copy of [profile, feed]) {
            assert.equal(copy.liked_by_me, false);
            assert.equal(copy.counts.likes, 41);
        }
    });
}

function droppedHeart({ status = 408, liked = false, main = false, read, check = () => null } = {}) {
    const card = post("one", { liked_by_me: liked, counts: { likes: 40 } });
    if (main) card.owner.identity_kind = "main";
    const calls = [];
    let actor = "me",
        events = 0,
        failures = 0;
    let lastFailure;
    const refresh = async (id, options) => {
        calls.push(main ? "post" : "refresh");
        assert.equal(id, card.id);
        return read ? read(card, options) : { ...card, liked_by_me: !liked, counts: { likes: 46 } };
    };
    const hearts = createHearts({
        api: {
            userId: () => "viewer",
            like: async () => {
                calls.push("PUT");
                throw { status };
            },
            unlike: async () => {
                calls.push("DELETE");
                if (liked) throw { status };
            },
            post: main ? refresh : undefined,
            refreshPosts: main ? undefined : async (ids, options) => ({ posts: [await refresh(ids[0], options)] }),
        },
        selection: () => ({ identity_id: actor }),
        enabled: () => true,
        actorCheck: check,
        onChange: (_, state) => hearts.apply(card, state),
    });
    return {
        card,
        calls,
        switchActor() {
            actor = "other";
            hearts.reset();
        },
        metrics: () => [events, failures],
        error: () => lastFailure,
        toggle: like =>
            hearts.toggle(
                card,
                like,
                () => events++,
                error => {
                    lastFailure = error;
                    failures++;
                },
            ),
    };
}

for (const status of [0, 408, 503])
    for (const main of [true, false])
        for (const liked of [false, true]) {
            test(`ambiguous ${liked ? "unlike" : "like"} ${status} reads the saved ${main ? "main" : "creator"} state once`, async () => {
                const h = droppedHeart({ status, main, liked });
                await h.toggle(!liked);
                assert.deepEqual(h.calls, [liked ? "DELETE" : "PUT", main ? "post" : "refresh"]);
                assert.equal(h.card.liked_by_me, !liked);
                assert.equal(h.card.counts.likes, 46);
                assert.deepEqual(h.metrics(), [0, 0]);
            });
        }

for (const status of [400, 401, 403, 404, 429])
    test(`a definite ${status} heart refusal does not refresh`, async () => {
        const h = droppedHeart({ status });
        await h.toggle(true);
        assert.deepEqual(h.calls, ["PUT"]);
        assert.equal(h.card.liked_by_me, false);
        assert.deepEqual(h.metrics(), [0, 1]);
    });

for (const [name, read] of Object.entries({
    denied: () => {
        throw { status: 403 };
    },
    absent: () => null,
    different: card => ({ ...card, id: "other" }),
    unchanged: card => ({ ...card, liked_by_me: false }),
    missing: () => ({ id: "one" }),
}))
    test(`failed heart confirmation (${name}) never fabricates success`, async () => {
        const h = droppedHeart({ read });
        await h.toggle(true);
        assert.equal(h.card.liked_by_me, false);
        assert.equal(h.card.counts.likes, 40);
        assert.deepEqual(h.metrics(), [0, 1]);
    });

for (const switched of [true, false])
    test(`a late confirmed heart cannot override ${switched ? "a switch" : "an explicit Undo"}`, async () => {
        let resolve;
        const h = droppedHeart({
            read: card =>
                new Promise(done => {
                    resolve = () => done({ ...card, liked_by_me: true });
                }),
        });
        const initial = h.toggle(true);
        await new Promise(done => setImmediate(done));
        assert.equal(typeof resolve, "function");
        const next = switched ? h.switchActor() : h.toggle(false);
        resolve();
        await Promise.all([initial, next]);
        assert.equal(h.card.liked_by_me, false);
        assert.deepEqual(h.calls, switched ? ["PUT", "refresh"] : ["PUT", "refresh", "DELETE"]);
        assert.deepEqual(h.metrics(), [0, 0]);
    });

test("a matching heart from a different server profile is not a receipt", async () => {
    const h = droppedHeart({ check: fresh => (fresh ? Promise.resolve(false) : null) });
    await h.toggle(true);
    assert.equal(h.card.liked_by_me, false);
    assert.deepEqual(h.metrics(), [0, 1]);
});

test("an explicit parent restriction during confirmation reaches the player", async () => {
    const error = { status: 404, detail: { code: "for_you_parent_off" } };
    const h = droppedHeart({
        read: () => {
            throw error;
        },
    });
    await h.toggle(true);
    assert.equal(h.error(), error);
});

for (const reset of [false, true])
    test(`a stalled receipt read is cancelled by ${reset ? "sign-out" : "Undo"}`, async () => {
        let signal;
        const h = droppedHeart({
            read: (_, options) =>
                new Promise((_, reject) => {
                    signal = options?.signal;
                    signal?.addEventListener("abort", () => reject({ status: 0 }), { once: true });
                }),
        });
        const first = h.toggle(true);
        await new Promise(done => setImmediate(done));
        const next = reset ? h.switchActor() : h.toggle(false);
        assert.equal(signal?.aborted, true);
        await Promise.all([first, next]);
        assert.deepEqual(h.calls, reset ? ["PUT", "refresh"] : ["PUT", "refresh", "DELETE"]);
        assert.deepEqual(h.metrics(), [0, 0]);
    });

test("carousel sound lookup asks only for audio and can be cancelled without changing the sound page", async () => {
    const { createForYouAPI } = await import("../../app/for-you/api.js");
    const requests = [];
    const client = { request(path, options) { requests.push([path, options.signal]); } };
    const api = createForYouAPI({ getUserId: () => "viewer", getAPI: () => client });
    const { signal } = new AbortController();
    await api.sound("track", { audioOnly: true, signal });
    await api.sound("track");
    assert.deepEqual(requests, [["/users/viewer/sounds/track?fields=audio", signal], ["/users/viewer/sounds/track", undefined]]);
});

test("carousel sound reissues its own worker grant on recovery, not every loop", async () => {
    let count = 0;
    const keys = createMediaKeys({ serviceWorker: { controller: {
        postMessage(_, [port]) { count++; port.postMessage(true); port.close(); },
    } } });
    const url = "https://stories.validappcdn.com/example.m4a?v=1";
    const headers = { "x-valid-media-key": "fixture" };
    keys.handHeaders(url, headers);
    keys.handHeaders(url, headers);
    await keys.ready();
    assert.equal(count, 1);
    keys.handHeaders(url, headers, true);
    await keys.ready();
    assert.equal(count, 2);
});

test("Save video follows the iPhone's rule: anyone's public video, and your own unless its source says no", async () => {
    const { canSaveVideo } = await import("../../app/for-you/share.js");
    const video = (fields = {}, owner = {}) => ({ kind: "video", audience: "followers", owner: { user_id: "someone", identity_kind: "alt", is_mine: false, ...owner }, ...fields });
    const mine = { is_mine: true }, main = { user_id: "me", identity_kind: "main", is_mine: false };
    assert.equal(canSaveVideo(video({ audience: "everyone" }), "me"), true);
    assert.equal(canSaveVideo(video(), "me"), false);
    assert.equal(canSaveVideo(video({ audience: undefined }), "me"), false);
    assert.equal(canSaveVideo(video({ kind: "carousel", audience: "everyone" }), "me"), false);
    assert.equal(canSaveVideo(video({}, mine), "me"), true);
    assert.equal(canSaveVideo(video({}, main), "me"), true);
    assert.equal(canSaveVideo(video({}, main), "other"), false);
    for (const source of [{ requires_online_access: true }, { reply_to_comment: {} }, { reply_to: {} }]) {
        assert.equal(canSaveVideo(video(source, mine), "me"), false);
        assert.equal(canSaveVideo(video({ ...source, reply_source_allows_export: true }, mine), "me"), true);
    }
});
