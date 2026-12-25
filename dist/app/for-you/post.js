// Posting to For You from the web, as on the iPhone: the feed's + opens the
// recorder (six7 ios Views/Feed/ForYou/ForYouRecorderView.swift); Upload
// picks photos for the carousel composer (ForYouCarouselComposer.swift);
// Next goes to the post step (ForYouCarouselPostScreen.swift,
// ForYouPostStep.swift); Post hands the post to the queue
// (post-queue.js), whose pill shows it over every tab, and the recorder
// closes, back to the feed.
//
// The flow is one detail screen whose stage changes in place (recorder,
// composer, post step), so the app's Back closes it as the iPhone's swipe
// down does. index.js loads this file on the first tap of +.

import { createPostAPI } from "./post-api.js";
import { connectPostQueue, enqueuePost, postQueueDebug, resetPostQueue } from "./post-queue.js";
import { POST_COPY } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";
import { GENERIC_ERROR_MESSAGE } from "../user-message.js";

// ForYouPostQueue+Job.swift:121: the post couldn't be kept on the device.
const SAVE_FAILED = "Your post couldn't be saved on this phone. Free up some space and try again.";
// ForYouSoundLauncher.swift tryIt.
const SOUND_NOT_READY = "This sound isn't ready to use. Try again in a moment.";
let screenSerial = 0;
let flow = null;
let postAPI = null;
let startedFor = null;

function ensureStylesheet() {
    if (document.querySelector("link[data-for-you-post-styles]")) return Promise.resolve();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./post.css", import.meta.url).href;
    link.dataset.forYouPostStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

/** The profile gate (profile-gate.js, setup's), when this build has it. */
async function profileGate() {
    try { return await import("./profile-gate.js"); } catch (_) { return null; }
}

/**
 * Starts posting's queue for the signed-in account: the pill over every tab,
 * and posts kept from before a reload resumed. Called as For You starts.
 */
export async function startPosting({ getAPI, getUserId, getConfig }) {
    const owner = getUserId();
    if (!owner || startedFor === owner) return;
    startedFor = owner;
    await ensureStylesheet();
    postAPI = createPostAPI({ getAPI, getUserId, getConfig });
    await connectPostQueue({ postAPI, getUserId, getConfig, fastPauses: postAPI.isDemo() && /[?&]fypostfast=1/.test(location.search) });
    if (postAPI.isDemo()) {
        window.__validForYouPost = {
            debug: postQueueDebug,
            demo: () => import("./post-demo.js").then((module) => module.postDemoState()),
            // As another feature calls it: a caller's own object, not the app's context.
            open: (entry) => openPostFlow({ api: {}, mediaKeys: null, selection: () => null, hooks: {} }, { entry }),
            canReply: () => canReplyWithVideo({ api: {}, mediaKeys: null, selection: () => null, hooks: {} }),
            // The camera send sheet's row, mounted in a test host.
            mountSend: async (kind = "photo") => {
                const host = Object.assign(document.createElement("div"), { id: "fy-send-test" });
                host.style.cssText = "position:fixed;z-index:80;inset:auto 0 0;max-height:80vh;overflow:auto;padding:12px;background:var(--aqua)";
                document.body.append(host);
                window.__fySend = await mountSendSheetForYou(host, null, { kind });
                return Boolean(window.__fySend);
            },
        };
    }
}

/** Sign-out: the flow closes and every kept post goes. */
export async function resetPosting() {
    startedFor = null;
    postAPI = null;
    flow?.close();
    flow = null;
    await resetPostQueue();
}

/** The app's context (getAPI, getUserId, getConfig, openScreen, closeScreen), kept as For You starts. */
let appContext = null;

/**
 * The recorder over everything: the feed's + ("Post to For You"), and the
 * other places the iPhone opens it from (a profile's empty Posts, Reply
 * with video, Use this sound). Resolves `{ posted }` when its screen closes
 * (posted, cancelled or failed).
 * @param {object} [context] the app's context, or any caller's object (the
 *   comments' `{ api, mediaKeys, selection, hooks }`): the app's own is used
 *   when it has no `openScreen`.
 * @param {object} [options] `entry`: where it was opened from. An entry this
 *   build doesn't know opens the plain recorder.
 */
export async function openPostFlow(context, { entry = null } = {}) {
    const app = typeof context?.openScreen === "function" ? context : appContext;
    if (flow || !app) return { posted: false };
    const owner = app.getUserId();
    if (!owner || (entry?.kind === "draft" && entry.userId !== owner)) return { posted: false };
    // A reply needs the server's conversion; without it nothing opens.
    if (entry?.kind === "reply" && (!replyEntry(entry) || !conversionAvailable(app))) return { posted: false };
    // Posting needs a For You profile: with none, setup first, then the
    // recorder (FeedModeContainer.swift:451-453 ForYouProfileGate.act).
    const gate = await profileGate();
    if (gate?.requireForYouProfile && !(await gate.requireForYouProfile("post"))) return { posted: false };
    if (flow) return { posted: false };
    await ensureStylesheet();
    if (flow || app.getUserId() !== owner) return { posted: false };
    postAPI ||= createPostAPI(app);
    const screen = document.createElement("section");
    screen.id = `forYouPostScreen${++screenSerial}`;
    screen.className = "detail-screen fy-post-screen hidden";
    screen.setAttribute("role", "dialog");
    screen.setAttribute("aria-modal", "true");
    screen.setAttribute("aria-label", POST_COPY.postToForYou);
    document.body.append(screen);
    let stage = null;
    let closing = false;
    let posted = false;
    let finished;
    const closers = [];
    const closed = new Promise((resolve) => { finished = resolve; });

    const current = {
        screen,
        userId: owner,
        api: postAPI,
        entry: replyEntry(entry),
        /** Use this sound, or a challenge example's: ready before the camera opens. */
        sound: entry?.kind === "sound" || entry?.kind === "challenge" ? entry.sound : null,
        /** A challenge's Try it: its tag already in the caption, and the challenge the post answers. */
        caption: entry?.kind === "challenge" ? entry.caption : "",
        challengeId: entry?.kind === "challenge" ? entry.challengeId : null,
        sounds: null,
        config: () => app.getConfig?.() || {},
        /** The shutter shows only while the server converts browser recordings. */
        recordingAvailable: () => conversionAvailable(app),
        gate: profileGate,
        getAPI: app.getAPI,
        /** Replaces the stage on the screen (the old one is torn down). */
        async show(next) {
            if (flow !== current || closing || app.getUserId() !== owner) return;
            const previous = stage;
            stage = next;
            await previous?.leave?.();
            screen.replaceChildren();
            await next.enter(screen);
        },
        /** Shows `next` and waits for its `result`. */
        async showResult(next) { await current.show(next); return next.result; },
        /** `run` once when the flow closes, however it does. */
        onClose(run) { closers.push(run); },
        /** Hands a post to the queue; the flow closes. */
        async post(job) {
            if (!(await enqueuePost({ ...job, userId: owner }))) {
                throw Object.assign(new Error("not kept"), { userMessage: SAVE_FAILED });
            }
            posted = true;
            current.close();
        },
        close() {
            if (closing) return;
            closing = true;
            app.closeScreen(screen);
        },
    };
    flow = current;

    // Hidden by us, Back or a history step: tear down.
    const observer = new MutationObserver(() => {
        if (!screen.classList.contains("hidden")) return;
        observer.disconnect();
        void stage?.leave?.();
        stage = null;
        for (const run of closers.splice(0)) run();
        if (flow === current) flow = null;
        setTimeout(() => screen.remove(), 250);
        finished({ posted });
    });

    app.openScreen(screen);
    observer.observe(screen, { attributes: true, attributeFilter: ["class"] });
    const { createSounds } = await import("./post-sound.js");
    if (flow !== current) return closed;
    current.sounds = createSounds({ api: postAPI, userId: owner });
    current.onClose(current.sounds.close);
    if (entry?.kind === "draft") {
        const { editDraft, openDraft, DRAFT_COPY } = await import("./post-drafts.js");
        const model = await openDraft(owner, entry.id, current.config());
        if (flow !== current || app.getUserId() !== owner) return closed;
        if (model && (!model.reply || (replyEntry(model.reply) && conversionAvailable(app)))) {
            await editDraft(current, model, current.close);
        } else {
            const { alertSheet } = await import("../ui-dialogs.js");
            await alertSheet({ title: DRAFT_COPY.cantOpen });
            current.close();
        }
        return closed;
    }
    const { createRecorder } = await import("./post-recorder.js");
    if (flow === current && app.getUserId() === owner) await current.show(createRecorder(current, { entry: current.entry }));
    else current.close();
    return closed;
}

/**
 * Use this sound (SoundPageScreen.swift use): the sound got ready, then the
 * camera with it. `sound` is its page's answer. Resolves the line to show
 * when it can't be used, else null.
 */
export function useThisSound(sound, { startSeconds = 0 } = {}) {
    return withSounds(async (sounds) => ({ kind: "sound", sound: await sounds.prepare(sound, { pick: { source: "sound_page" }, startSeconds }) }));
}

/**
 * A challenge's Try it (ForYouSoundLauncher.swift tryChallenge): the camera
 * with `#tag ` already in the caption and the example video's sound. A sound
 * this person can't reuse stays behind. Resolves the line to show when it
 * can't open, else null.
 * @param {{ caption: string, challengeId: string }} challenge
 */
export function tryChallenge(challenge, example = null) {
    return withSounds(async (sounds) => {
        let sound = null;
        if (example?.sound) {
            try {
                const detail = await postAPI.sound(example.sound.id);
                if (detail?.reusable !== false) sound = await sounds.prepare(detail, { pick: { source: "try_it" }, startSeconds: (example.sound.start_ms || 0) / 1000 });
            } catch (_) { throw Object.assign(new Error("sound"), { userMessage: SOUND_NOT_READY }); }
        }
        return { kind: "challenge", ...challenge, sound };
    });
}

async function withSounds(entryWith) {
    const app = appContext;
    const owner = app?.getUserId();
    if (!owner || flow) return null;
    postAPI ||= createPostAPI(app);
    const { createSounds } = await import("./post-sound.js");
    const sounds = createSounds({ api: postAPI, userId: owner });
    try {
        await openPostFlow(app, { entry: await entryWith(sounds) });
        return null;
    } catch (error) {
        return error?.userMessage || GENERIC_ERROR_MESSAGE;
    } finally {
        sounds.close();
    }
}

/** The server converts browser videos for posts: announced, and not refused this session. */
function conversionAvailable(app) {
    return Boolean(app?.getConfig?.()?.enable_web_media_ingest === true && (postAPI ||= createPostAPI(app)).ingestUsable());
}

/**
 * Whether the comments can offer Reply with video (`postContext` is the
 * comments' `{ api, mediaKeys, selection, hooks }`): a browser's reply is a
 * recording or a library video the server converts (the ingest), so only
 * while the server announces it, and only for a viewer with a For You
 * profile (never watch only). It does not read the comment or post itself:
 * whether that one takes a video reply (its `can_video_reply`, the iPhone's
 * post-level conditions) is the caller's check before it offers the entry.
 */
export async function canReplyWithVideo(postContext) {
    if (!conversionAvailable(appContext)) return false;
    let selection = null;
    try { selection = typeof postContext?.selection === "function" ? await postContext.selection() : null; } catch (_) { selection = null; }
    selection ??= await postAPI.selection().catch(() => null);
    return Boolean(selection?.identity_id) && (!selection.for_you_mode || selection.for_you_mode === "profile");
}

/** A reply entry the comments hand over (target comment or post), or null. */
function replyEntry(entry) {
    if (entry?.kind !== "reply") return null;
    if (entry.target === "comment" && entry.comment_id && entry.post_id) return entry;
    if (entry.target === "post" && entry.post_id) return entry;
    return null;
}

/**
 * index.js's one seam: the + in the header's start slot
 * (`data-fy-header-start`, FeedModeSwitch.swift's leading overlay), never
 * offered to watch only (`showsPost`); the queue starts as For You shows and
 * ends at sign-out.
 */
export function connectPosting({ layer, context, ensureSelection }) {
    appContext = context;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fy-post-plus";
    button.dataset.fyPost = "";
    button.hidden = true;
    button.setAttribute("aria-label", POST_COPY.postToForYou);
    button.innerHTML = POST_ICONS.plus;
    button.addEventListener("click", () => void openPostFlow(context));
    // Until the header has its slots, the + sits at the header's start.
    const slot = layer.querySelector("[data-fy-header-start]");
    if (slot) slot.append(button); else layer.querySelector(".fy-header")?.prepend(button);
    return {
        shown() {
            void startPosting(context);
            void ensureSelection().then((read) => {
                button.hidden = !read || (Boolean(read.for_you_mode) && read.for_you_mode !== "profile");
            });
        },
        reset() {
            button.hidden = true;
            return resetPosting();
        },
    };
}

/**
 * The camera send sheet's "Post to For You" row (CaptureSendSheet.swift):
 * `const row = await mountSendSheetForYou(host, context, { kind, start })`
 * draws the row and its options into `host` (already chosen with `start`, a
 * challenge's `{ caption, challengeId }`) and returns
 * `{ selected(), ready(), setSelected(on), post({ blob, kind, durationMs, poster, cameraFilterId, cameraChallenge, sound }), destroy() }`,
 * or null when For You isn't on for this account (the caller hides the row).
 */
export async function mountSendSheetForYou(host, context, { kind = "photo", start = null } = {}) {
    // The app's context, else the camera's own `{ api, userId, config }`.
    const app = typeof context?.openScreen === "function" ? context : appContext || (context?.api ? {
        getAPI: () => context.api,
        getUserId: () => context.api?.user?.id || context.userId || null,
        getConfig: () => context.config || {},
    } : null);
    if (!app || !host || !app.getUserId?.()) return null;
    const owner = app.getUserId();
    await startPosting(app);
    const { createSendSheetRow } = await import("./post-send-sheet.js");
    if (startedFor !== owner || app.getUserId() !== owner || !postAPI) return null;
    return createSendSheetRow(host, {
        api: postAPI,
        userId: owner,
        gate: await profileGate(),
        config: () => app.getConfig?.() || {},
        enqueue: (job) => startedFor === owner && app.getUserId() === owner && enqueuePost({ ...job, userId: owner }),
    }, { kind, start });
}
