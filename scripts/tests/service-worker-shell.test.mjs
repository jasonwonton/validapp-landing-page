import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// The installed app starts offline only when every module in its static import
// graph is in the service-worker APP_SHELL: one missing file (for example a chat
// helper imported by chat/index.js) fails the whole module graph.
//
// Policy for dynamic import(): a lazily loaded module either joins APP_SHELL
// (route modules, comments, chat outbox...) or is listed below as deliberately
// network-only. The worker never runtime-caches unlisted responses.
const NETWORK_ONLY_DYNAMIC_IMPORTS = new Map([
    ["profile/page.js", "Profile's New, Known for and checklist cards need live Inbox, poll and TBH reads"],
    ["profile/photo.js", "a classmate's enlarged photo comes with their live profile"],
    ["profile/invite-suggestions.js", "the God Mode card's suggested friends come from the live contacts list; offline the slots stay open"],
    ["settings/school-email-badge.js", "the badge draws only what a live profile or chat answer says"],
    ["memento/school-feed.js", "School Memento cards need a fresh audience-filtered feed response"],
    ["memento/school-offer.js", "Sharing a daily Memento to School requires a live eligibility check"],
    ["chat/request-preview.js", "Request conversation previews require a live pending request and must never be cached"],
    ["settings/screen.js", "only dresses Settings as the iPhone's; offline the plain rows, switches and Sign out still work"],
    ["settings/graduation.js", "school moves and grade choices need a live school kind check and authenticated profile"],
    ["repeat-picks/play.js", "the offer requires a live vote receipt and an eligible chat recipient"],
    ["school-quiz.js", "live Smartest School questions, clocks and rankings require the API"],
    ["filters/index.js", "filters people make are listed, drawn and made by the server"],
    ["filters/explore.js", "filters people make are listed, drawn and made by the server"],
    ["filters/page.js", "filters people make are listed, drawn and made by the server"],
    ["filters/share.js", "filters people make are listed, drawn and made by the server"],
    ["filters/link.js", "filters people make are listed, drawn and made by the server"],
    ["filters/create.js", "filters people make are listed, drawn and made by the server"],
    ["filters/create-own.js", "filters people make are listed, drawn and made by the server"],
    ["filters/create-store.js", "filters people make are listed, drawn and made by the server"],
    ["filters/model.js", "filters people make are listed, drawn and made by the server"],
    ["filters/photo-actions.js", "filters people make are listed, drawn and made by the server"],
    ["filters/demo.js", "localhost-only demo filters; never used in production"],
    ["weekly-game/bests.js", "the challenges row in Explore's filters comes from the server"],
    ["demo-api.js", "localhost-only demo fixtures; never used in production"],
    ["race/link.js", "a race link opens the race game, which needs the network"],
    ["weekly-game/index.js", "the weekly game needs the live release, CDN package and camera"],
    ["weekly-game/compat.js", "checked only after the live weekly release was fetched"],
    ["weekly-game/web-game.js", "loaded by the weekly game"],
    ["weekly-game/camera.js", "loaded by the weekly game"],
    ["weekly-game/home.js", "the game home (Best, Rank, Play, leaderboard) reads the live leaderboard"],
    ["weekly-game/seen.js", "only starts ahead.js, which needs the network"],
    ["weekly-game/ahead.js", "fetches the camera reader itself, on a good line only"],
    ["weekly-game/challenges.js", "opened from the camera; its games and pictures are downloaded"],
    ["weekly-game/demo-release.js", "demo fixture"],
    ["chat/active-call.js", "Joining an ongoing call requires fresh server permission and a live media session"],
    ["chat/pending-call.js", "asked right before a call to a group, which needs the network; without it the call simply starts"],
    ["calls/livekit.bundle.js", "built at package time and loaded only when a call starts"],
    ["calls/index.js", "the call controller loads when a call starts or rings; calls need the network"],
    ["vault/index.js", "Memories and Vault read signed media from the API"],
    ["chat/valid-link.js", "In-chat shares require live viewer permissions. Offline, anchors keep their browser fallback."],
    ["chat/social.js", "For You messages, invitations and repeat matches require a live account and current server permissions"],
    ["classmate-roster.js", "the expanded school list requires fresh unlock and blocked-account checks"],
    ["chat/creation-delivery.js", "New Chat loads separate delivery with the live recipient picker"],
    ["chat/creation-friends.js", "New Chat friend actions need current permissions and relationships"],
    ["chat/creation-people.js", "Chat invitations need current school eligibility and block lists"],
    ["tbh-targets.js", "a TBH request requires current server eligibility and aura confirmation"],
    ["chat/group-friends.js", "only shown after reading the full live graph; requires a server request"],
    ["chat/requests.js", "Requests (the Friends page's top, or their own screen) reads and answers the live list"],
    ["memento/days.js", "the Mementos page reads each day's row and signed photos from the API before it shows anything"],
    ["chat/row-menu.js", "a Chats row's long-press menu: every action (read, mute, report, block, leave) needs the network"],
    ["chat/row-menu.js", "a Chats row's long-press menu: every action (read, mute, report, block, leave) needs the network"],
    ["chat/sticker-subject.js", "the models it finds the person with are never precached; without them a sticker is drawn around"],
    ["memento/camera-prompt.js", "the Memento camera's header is drawn from GET memento-widget-feed; without it the title stays"],
    ["memento/day-one.js", "the day-one step starts only after GET first-memento-friends answers, right after sign-up"],
    ["memento/days.js", "the Mementos page reads each day's row and signed photos from the API before it shows anything"],
    ["memento/share.js", "the Memento share card mints its link (POST /memento-shares) before anything is drawn"],
    ["chat/block-sheet.js", "Block runs only online: the sheet blocks in place and says a failure there"],
    ["friends/rows.js", "Add beside a list's people needs the live friends, requests and block lists"],
    ["friends/model.js", "a friend request's card (warning, first message) is read from the live requests list"],
    ["chat/draft.js", "a draft chat asks the server what messaging someone does and sends the first message with the request"],
    ["settings/school-details.js", "Privacy's School and grade reads the server's choice; until it answers (or offline) the profile shows school and grade, as on the iPhone"],
    ["chat/phone-warning.js", "the phone-number warning's sheet opens only after the server's 409 answer, which needs the network"],
    ["share-cards.js", "share images are drawn only when sharing, which needs the network"],
    ["votes-are-in/index.js", "the year-end recap reads the server's recap before it shows anything"],
    ["push-recipient.js", "checks a tapped push's recipient before For You's open= destinations, which all read the server"],
    ["activity/index.js", "the bell's count and Notifications list read the server's Activity before they show anything"],
    ["asks/index.js", "Ask Me Received / Sent and Hidden askers load with the inbox, which needs the network"],
    ["asks/prompt-model.js", "the one-time Ask Me prompt's due check runs after sign-in reads /config and the profile from the server"],
    ["asks/prompt.js", "the one-time Ask Me prompt reads the link and sender access and turns the link on through the server; offline it waits for the next open"],
    ["routes/push-links.js", "where a tapped push's open= goes: every one of those screens reads the server first; offline the tap leaves the person on the link's tab"],
    ["routes/deep-links.js", "a shared link (poll, TBH, profile, post, filter) is resolved through the server before it opens anything; offline it waits for the next start"],
    ["search/index.js", "searching all inbox history is a server search (POST /users/{id}/search); offline the loaded results stay and Enter says the search didn’t finish"],
    ["creator/index.js", "the Creator program reads and sends the account's submissions through the server"],
    ["snap-aura.js", "it reacts to a chat response that paid snap aura, which only comes from the network"],
    ["target-back/index.js", "the secret-admirer sheet decides from the account's aura and buys the boost through the server; offline the push opens nothing to act on"],
    ["for-you/index.js", "For You plays network media from the server's feed; it loads only while /config turns it on"],
    ["for-you/follow-suggest.js", "People to follow reads its card from the server; it loads only while /config offers it"],
    ["for-you/post-queue.js", "the sign-out sheet asks it about unsent posts only once For You, which loads it, is on"],
    ["for-you/boosts.js", "what is on sale, and a running boost's count, come from the server; offline the owner's post has no Boost button"],
    ["for-you/boost-sheet.js", "opens from the Boost button, which only the server's answer draws"],
    ["for-you/save-video.js", "Save video fetches the server's badged copy, so it runs only online"],
    ["camera/review-sound.js", "Add sound lists Valid's sounds, and a clip with one is converted by the server before it is sent"],
    ["for-you/post-editor-sources.js", "a clip's No sound label; a file it can't look into offline says nothing"],
    ["for-you/post.js", "Post to For You in Send To posts to the server; the row loads only while /config turns For You on"],
    ["avatar-crop.js", "the crop step precedes an upload"],
    ["settings/school-email.js", "School email sends and checks a code on the server; its rows wait for the server's switch or badge, and offline neither shows"],
    ["settings/god-mode-benefits.js", "Memify's God Mode line waits for the server's /ai-photo-edits/policy yes; offline the card shows the other four"],
    ["notification-soft-prompt.js", "the notification ask ends in a Web Push subscription, which needs the network"],
    ["notification-help.js", "the steps end in a Web Push subscription, which needs the network"],
    ["media-delivery.js", "delivers queued media; runs only online"],
    ["settings/notification-controls.js", "the fine notification controls load with the server's /notification-preferences answer and save through it; offline the sheet keeps the switches it last drew"],
    ["chat/link-cards.js", "a shared link's picture and words come from the server; offline the plain link row stays"],
    ["chat/save-to-phone.js", "saving a chat photo or video downloads it first"],
    ["chat/details.js", "Chat details reads the members and saves every change on the server"],
    ["play-extras/end-card.js", "the end of a round shows the school's own For You posts, which play from the network"],
    ["play-extras/text-question.js", "the question about texting friends is asked only when the server says so, and saves its answer there"],
    ["play-extras/midround-invite.js", "the mid-round invite reads the account's invite progress from the server"],
    ["feedback/index.js", "the feedback card sends to the server"],
    ["feedback/notice.js", "the team's replies come from the server; offline the next return asks again"],
    ["chat/plan-recap.js", "Hangout photos require fresh server authorization for the current member"],
    ["chat/room-tools.js", "reporting and voice playback in an open chat need the network"],
    ["chat/people-search.js", "People results require current eligibility and block status"],
    ["chat/photo-pager.js", "the photo pager shows network media"],
    ["chat/viewer-gestures.js", "the media viewer shows network media"],
    ["stories/viewer.js", "Stories are network media"],
    ["stories/sequence.js", "a chat's Story opens in its person's run from the live Stories feed"],
    ["lenses/index.js", "face lenses need the MediaPipe model download"],
    ["safety/index.js", "report sheets and Privacy send to the API; they open only online"],
    ["safety/devices.js", "Privacy's Devices page reads and ends logins on the server"],
    ["friends/index.js", "Friends and Add read and write people links on the server; nothing shows offline"],
    ["contacts/index.js", "Contacts on the web uploads the picked friends and asks the server who is on Valid; offline there is nothing to choose for"],
    ["contacts/row.js", "the Friends page's way into contacts/index.js"],
    ["contacts/upload.js", "sign-up's upload of the friends picked there, which only the server can keep"],
    ["contacts/invite.js", "an Invite needs a link the server makes"],
    ["contacts/chrome.js", "Open in Chrome leaves for a page that needs a connection"],
    ["contacts/demo.js", "localhost demo only"],
    ["add-link/index.js", "Add me links resolve the person a link names, and read the account's own link, on the server; nothing shows offline"],
    ["play-friends/index.js", "Friends in Play reads GET /play/friends; offline, Play goes on without friends"],
    ["pokes/index.js", "Poke on a profile and the Pokes list read the server's pokes before they show anything"],
    ["signup/post-auth.js", "only explicit online sign-in and signup launch Friends and Classmates with a live roster"],
    ["signup/index.js", "the grade step asks the server for the school's kind and the majors list before it shows anything"],
    ["parents/index.js", "the parent's sign-in and read-only view read the server at every step, and nothing of a child's is kept offline"],
    ["signup/parent-approval/index.js", "under-13 parent approval (off: localhost demo only) talks to the approval routes at every step"],
]);

const appRoot = fileURLToPath(new URL("../../app/", import.meta.url));
const worker = readFileSync(path.join(appRoot, "service-worker.js"), "utf8");
const shell = new Set([...worker.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)]
    .map(([, entry]) => entry === "./" ? "index.html" : path.posix.normalize(entry.replace(/^\.\//, ""))));

const relative = (from, specifier) => path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
const STATIC_IMPORT = /(?:^|[\s;}])(?:import|export)\s*(?:[\w$*{}\s,]+?\s*from\s*)?["']([^"']+)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"']+)["']\s*\)/g;

function imports(file, pattern) {
    const source = readFileSync(path.join(appRoot, file), "utf8");
    return [...source.matchAll(pattern)].map(([, specifier]) => specifier)
        .filter((specifier) => specifier.startsWith("."))
        .map((specifier) => relative(file, specifier));
}

function entryPoints() {
    const html = readFileSync(path.join(appRoot, "index.html"), "utf8");
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(([, src]) => src);
    const styles = [...html.matchAll(/<link\b[^>]*rel="(?:stylesheet|manifest)"[^>]*href="([^"]+)"/g)].map(([, href]) => href);
    return [...scripts, ...styles]
        .filter((url) => !/^[a-z]+:/i.test(url) && url !== "local-config.js")
        .map((url) => path.posix.normalize(url));
}

test("index.html loads only precached scripts and styles", () => {
    const missing = entryPoints().filter((file) => !shell.has(file));
    assert.deepEqual(missing, [], `Add these startup files to APP_SHELL: ${missing.join(", ")}`);
});

test("every precached module's static imports are precached too", () => {
    const missing = [];
    const seen = new Set();
    const queue = [...shell].filter((file) => file.endsWith(".js"));
    while (queue.length) {
        const file = queue.shift();
        if (seen.has(file)) continue;
        seen.add(file);
        assert.ok(existsSync(path.join(appRoot, file)), `APP_SHELL lists a missing file: ${file}`);
        for (const dependency of imports(file, STATIC_IMPORT)) {
            if (!shell.has(dependency)) missing.push(`${dependency} (imported by ${file})`);
            queue.push(dependency);
        }
    }
    assert.deepEqual([...new Set(missing)], [], "Statically imported modules missing from APP_SHELL");
});

test("every dynamic import is either precached or deliberately network-only", () => {
    const undecided = [];
    const files = [...shell].filter((file) => file.endsWith(".js"));
    for (const file of files) {
        for (const dependency of imports(file, DYNAMIC_IMPORT)) {
            if (!shell.has(dependency) && !NETWORK_ONLY_DYNAMIC_IMPORTS.has(dependency)) undecided.push(`${dependency} (from ${file})`);
        }
    }
    assert.deepEqual(undecided, [], "Precache these lazy modules or add them to NETWORK_ONLY_DYNAMIC_IMPORTS with a reason");
});

test("the graph walker sees multi-line and side-effect imports", () => {
    const sample = `import {\n  a,\n  b\n} from "./x.js";\nimport "./y.js";\nexport { c } from './z.js';\nconst lazy = () => import("./lazy.js");`;
    assert.deepEqual([...sample.matchAll(STATIC_IMPORT)].map(([, s]) => s), ["./x.js", "./y.js", "./z.js"]);
    assert.deepEqual([...sample.matchAll(DYNAMIC_IMPORT)].map(([, s]) => s), ["./lazy.js"]);
});
