// Make a Filter (CameraFilterCreateView, CaptureFilterCreator): the sheet over
// the live camera, the filter on its way once the sheet steps aside, and the
// finished one put on. One maker for each account outlives the sheet and the
// camera, so a filter keeps its place while either is closed.
//
//   openCreate(context, { worn, onMade, onExplore })   Make a Filter; with `worn`, that own filter's menu
//   resumeMaking(context, { onMade })                  a camera opened and create-store.js's hasMaking(userId) is true
//   tookPicture()                                      a photo or video was taken: "Take a pic with it" goes
import { userMessage } from "../user-message.js";
import { askConsent, askMatches, sayLimit } from "./create-asks.js";
import { askToStop, createBar } from "./create-bar.js";
import { blankDraft, createEditor, detailOf } from "./create-editor.js";
import { jobKey, jobScreen, notWornScreen } from "./create-job.js";
import { createIdeaMatches } from "./create-matches.js";
import { ownFilterMenu, shareOptions } from "./create-own.js";
import { cropSheet, examplePicture, knownKind, pickPicture, preparePicture } from "./create-picture.js";
import { cameraSheet, ensureStyles } from "./create-sheet.js";
import { filterStore, hasConfirmed, markConfirmed } from "./create-store.js";
import { createFilterJob, instruction, isMaking, makingProgress } from "./job.js";
import { openPicture } from "./picture.js";
import { createTries, exhaustedText, RESET_TEXT } from "./tries.js";

/** The words "Creating your filter…" show only for a wait someone would notice. */
const NOTICED_MS = 400;

/** While the page or the camera is away nothing is asked; this resolves once both are back. */
async function whenShown(hidden) {
    while (hidden()) {
        await new Promise((resolve) => {
            const done = () => { clearTimeout(timer); document.removeEventListener("visibilitychange", done); resolve(); };
            const timer = document.hidden ? 0 : setTimeout(done, 1_000);
            document.addEventListener("visibilitychange", done);
        });
    }
}

function createMaker(userId, api) {
    let context = null, then = {}, sheet = null, editor = null, view = "editor", drawnJob = null;
    let working = false, landing = false, ended = false, missed = null, made = null, checks = 0, unwatch = () => {};
    const state = { draft: blankDraft(), look: null, preparing: false, creating: false, error: null, get count() { return tries.text; }, get out() { return tries.isOut; } };
    /** Not closed, and not behind a photo being looked at. */
    const cameraShown = () => Boolean(context?.host.isConnected) && context.host.checkVisibility();
    const hidden = () => document.hidden || !cameraShown();
    const tries = createTries({ api }), matches = createIdeaMatches({ api });
    const job = createFilterJob({
        api, store: filterStore(userId), page: { hidden, shown: () => whenShown(() => !ended && hidden()) },
        onLimit: (allowance) => { tries.declined(allowance); void showOver(); }, onAnswer: () => void tries.refresh(),
    });
    const bar = createBar({
        onRetry: () => job.check(), onStop: () => void stop(), onOpen: () => open(), onShare: () => made && share(made),
        onMakeAnother: () => { made = null; bar.clear(); open("editor"); },
    });
    const haptic = (kind) => context?.haptic?.(kind);

    // MARK: The sheet

    function draw() {
        if (!sheet || ended) return;
        const showsJob = view === "job" && (missed || job.current);
        sheet.dialog.classList.toggle("is-fitted", Boolean(showsJob));
        if (!showsJob) {
            if (drawnJob !== null || !editor) {
                drawnJob = null;
                editor ||= createEditor(state, does);
                sheet.body.replaceChildren(...editor.nodes);
                sheet.footer.replaceChildren(editor.footer);
            }
            sheet.footer.hidden = Boolean(state.draft.picture);
            return editor.draw();
        }
        sheet.footer.hidden = true;
        const key = missed ? `missed|${missed.id}` : `${jobKey(job.current)}|${state.count}`;
        if (key === drawnJob) return;
        const focused = sheet.body.contains(document.activeElement);
        drawnJob = key;
        sheet.body.replaceChildren(...(missed ? notWornScreen(missed, { retry: () => void land(job.current), back: closeSheet }) : jobScreen(job.current, jobDoes)).filter(Boolean));
        if (focused) sheet.heading.focus({ preventScroll: true });
    }
    const closeSheet = () => sheet?.close();
    function open(asked = null) {
        if (ended) return null;
        view = asked || (missed || (job.current && job.current.phase !== "ready") ? "job" : "editor");
        if (sheet) { draw(); return sheet; }
        drawnJob = editor = null;
        state.error = null;
        const mine = cameraSheet(context.host, { title: "Make a Filter", onClose: () => {
            sheet = editor = null;
            checks++;
            state.look = null;
            document.removeEventListener("visibilitychange", refresh);
            bar.cover(false);
            if (job.current?.phase === "failed") bar.failed();
        } });
        sheet = mine;
        bar.cover(true);
        document.addEventListener("visibilitychange", refresh);
        followTyping(mine);
        draw();
        void tries.refresh();
        return mine;
    }
    const refresh = () => { if (!document.hidden) void tries.refresh(); };
    /** Full height while words are typed, back to its resting height after, but never under a finger. */
    function followTyping({ dialog }) {
        let pressed = false;
        const field = (node) => Boolean(node?.matches?.("textarea, input[type=text]")) && dialog.contains(node);
        const settle = () => { if (!pressed && dialog.isConnected) dialog.classList.toggle("is-typing", field(document.activeElement)); };
        const released = () => { pressed = false; setTimeout(settle, 60); };
        dialog.addEventListener("pointerdown", () => {
            pressed = true;
            for (const name of ["pointerup", "pointercancel"]) addEventListener(name, released, { once: true });
        });
        dialog.addEventListener("focusin", ({ target }) => { if (field(target)) dialog.classList.add("is-typing"); });
        dialog.addEventListener("focusout", () => setTimeout(settle, 0));
    }

    // MARK: Starting one

    const confirmed = () => hasConfirmed(userId);
    /** One start at a time, however fast the taps come. */
    async function once(work) {
        if (working || ended) return false;
        working = true;
        state.error = null;
        const slow = setTimeout(() => { state.creating = true; draw(); }, NOTICED_MS);
        const noticed = () => { clearTimeout(slow); if (state.creating) { state.creating = false; draw(); } };
        document.activeElement?.matches?.(".maker-create textarea, .maker-create input") && document.activeElement.blur();
        try { return await work(noticed) === true; } finally { working = false; noticed(); draw(); }
    }
    /** The tries, the first-time question, then the request; true once it is on its way. */
    async function build(noticed, { cutout = false, look = null } = {}) {
        const { draft } = state, idea = draft.idea.trim(), blob = draft.picture?.blob || null;
        const can = await tries.canStart();
        noticed();
        if (ended) return false;
        if (!can) { await showOver(); return false; }
        if (!cutout && !confirmed()) {
            if (!await askConsent({ count: state.count, hasPicture: Boolean(blob), hasIdea: Boolean(idea) }) || ended) return false;
            markConfirmed(userId);
        }
        haptic("light");
        missed = null;
        if (!job.begin({ idea, detail: idea ? detailOf(draft) : null, picture: blob, cutout, look })) { open("job"); return false; }
        closeSheet();
        return true;
    }
    async function showOver() {
        const { over, allowance } = tries;
        tries.dismissOver();
        draw();
        if (!over || ended) return;
        if (over === "upgrade" && context.onUpgrade) {
            await context.onUpgrade({ message: exhaustedText(allowance), detail: RESET_TEXT, freeTries: allowance?.dailyLimit });
            void tries.refresh();
        } else await sayLimit(allowance);
    }
    const fromWords = () => once(async (noticed) => {
        const { draft } = state;
        const found = await matches.find(instruction(draft.idea, detailOf(draft)));
        if (ended) return false;
        if (found.length) {
            noticed();
            const answer = await askMatches(found);
            if (!answer || ended) return false;
            if (answer !== "keep") return wearMatch(answer);
        }
        return build(noticed);
    });
    async function wearMatch({ filter, mine }) {
        await closeSheet();
        if (!await wear(filter)) return void context.toast?.("Couldn't load your filter.");
        if (!mine) void api.countWear(filter.id).catch(() => {});
    }
    const wear = async (filter) => { try { return await context.camera.filters.wear(filter) === true; } catch (_) { return false; } };

    // MARK: The picture

    function setPicture(picture) {
        if (state.draft.picture) URL.revokeObjectURL(state.draft.picture.url);
        state.draft.picture = picture;
        resetLook();
    }
    function resetLook() { checks++; state.look = null; draw(); }
    async function take(read) {
        if (state.preparing) return;
        state.preparing = true;
        state.error = null;
        draw();
        try {
            const picture = await preparePicture(await read());
            if (ended) URL.revokeObjectURL(picture.url); else setPicture(picture);
        } catch (error) { state.error = error.message; }
        state.preparing = false;
        draw();
    }
    /** One tap makes the filter: the picture is checked, then made as what the check found. */
    async function usePicture() {
        if (working || state.look) return;
        if (tries.isOut) return void once((noticed) => build(noticed, { cutout: true }));
        markConfirmed(userId);
        haptic("light");
        const mine = ++checks, still = () => mine === checks && !ended;
        state.look = { phase: "checking" };
        draw();
        const answer = await api.pictureLook(state.draft.picture.blob).catch(() => null);
        if (!still()) return;
        if (answer?.kind === "refused") {
            state.look = { phase: "refused", reason: answer.refusal_reason };
            return draw();
        }
        if (answer) state.look = { phase: "ready", making: true, lookId: answer.look_id, kind: knownKind(answer.kind), noun: answer.noun, choices: (answer.choices || []).filter((kind) => knownKind(kind) === kind) };
        draw();
        const started = await makeLook();
        if (started || !still()) return;
        state.look = state.look?.phase === "ready" ? { ...state.look, making: false } : null;
        draw();
    }
    const makeLook = () => once((noticed) => {
        const { look } = state;
        return build(noticed, { cutout: true, look: look?.lookId ? { lookId: look.lookId, kind: look.kind } : null });
    });
    const useColors = () => { resetLook(); return once((noticed) => build(noticed)); };

    const does = {
        changed: () => { state.error = null; },
        create: () => void fromWords(), starter: (lens) => void starter(lens),
        pick: async () => { const file = await pickPicture(); if (file) void take(() => openPicture(file)); },
        example: () => void take(examplePicture),
        use: () => void usePicture(), colors: () => void useColors(), makeIt: () => void makeLook(), cancelLook: resetLook,
        choose: (kind) => { haptic("light"); state.look = { ...state.look, kind }; draw(); },
        remove: () => setPicture(null),
        crop: async () => { const picture = await cropSheet(state.draft.picture); if (picture) setPicture(picture); },
    };
    /** A lens the camera already has: on at once, no try (the iPhone then opens its editor, which the web doesn't have). */
    async function starter(lens) {
        if (job.current && !isMaking(job.current)) job.clear();
        const { host } = context;
        await closeSheet();
        void (host.closest("dialog") || host).querySelector(".live-camera-stage")?.cameraLenses?.engine.setLens(lens);
    }

    // MARK: The filter on its way

    /** Its words and picture back on the sheet, to change them. */
    async function editIdea() {
        const { current } = job;
        if (current && !state.draft.idea && !state.draft.picture) await restore(current);
        missed = null;
        job.clear();
        open("editor");
    }
    async function restore(current) {
        const blob = await job.loadPicture();
        Object.assign(state.draft, { idea: current.idea || "", detail: current.detail || null });
        if (blob && !state.draft.picture) state.draft.picture = { source: null, crop: null, blob, url: URL.createObjectURL(blob) };
    }
    async function stop() {
        if (!await askToStop() || ended) return;
        view = "editor";
        try { await job.cancel(); } catch (error) { view = "job"; context.toast?.(userMessage(error)); }
        draw();
    }
    const jobDoes = {
        get count() { return state.count; },
        back: () => void closeSheet(), check: () => job.check(), stop: () => void stop(), edit: () => void editIdea(), starter: () => void starter("crown"),
        // A picture's request asks "Use your picture?" again on its card.
        retry: () => state.draft.picture || job.current?.hasPicture ? void editIdea() : void once(async (noticed) => { if (!state.draft.idea) await restore(job.current); return build(noticed); }),
        colors: async () => { if (!state.draft.picture) await restore(job.current); void once((noticed) => build(noticed)); },
    };

    /** Finished: on the face, never left as still drawing. */
    async function land(current) {
        if (landing || !current?.filter) return;
        landing = true;
        await whenShown(() => !ended && hidden());
        const { filter, jobId, startedAt } = current, on = !ended && await wear(filter);
        landing = false;
        if (ended || job.current?.jobId !== jobId) return;
        if (!on) {
            missed = filter;
            bar.clear();
            return void open("job");
        }
        void Promise.resolve(api.recordTryOn(jobId, Math.max(0, Date.now() - startedAt))).catch(() => {});
        missed = null;
        made = filter;
        setPicture(null);
        state.draft = blankDraft();
        bar.over(context.host);
        bar.ready();
        haptic("success");
        job.clear();
        void closeSheet();
        then.onMade?.(filter);
    }
    let circle = null;
    /** Its circle in the lens row, right after Original: the picture it is made from, or its colors, with the line's progress as a ring. */
    function drawCircle(current) {
        const id = isMaking(current) ? current.requestId : null;
        if (circle && circle.id !== id) {
            if (circle.url) URL.revokeObjectURL(circle.url);
            circle = null;
        }
        if (id && !circle) {
            const mine = circle = { id, url: null };
            if (current.hasPicture) void job.loadPicture().then((picture) => {
                if (!picture || circle !== mine) return;
                mine.url = URL.createObjectURL(picture);
                drawCircle(job.current);
            });
        }
        context?.camera?.filters?.setMaking?.(circle && { progress: makingProgress(current), name: current.idea.trim() || "Photo idea", thumbnail: circle.url, colors: current.colors || null });
    }
    job.subscribe((current) => {
        if (ended) return;
        drawCircle(current);
        if (!current) { if (bar.shown === "making" || bar.shown === "failed") bar.clear(); }
        else if (current.phase === "ready") return void land(current);
        else if (current.phase === "failed") {
            bar.over(context.host);
            bar.failed();
            // It says so by itself, over the camera; away from it, on the way back.
            if (cameraShown()) open("job");
        } else { made = null; bar.over(context.host); bar.job(current); }
        draw();
    });
    tries.subscribe(draw);

    // Only a filter just made has "Show in Explore" beside its share; one held in the row has it in its menu.
    const share = (filter, just = { made: true }) => (context.onShare || ((...asked) => shareOptions(context, ...asked)))(filter, just);
    const maker = {
        userId,
        /** The camera open now, and who to tell. */
        attach(next, callbacks = {}) {
            context = next;
            then = { ...then, ...callbacks };
            bar.over(next.host);
            drawCircle(job.current);
            unwatch();
            // Another filter on, or none: the prompt was about the one just made.
            unwatch = next.camera.filters.subscribe?.(() => {
                if (["prompt", "ready"].includes(bar.shown) && made && next.camera.filters.worn?.id !== made.id) { made = null; bar.clear(); }
            }) || (() => {});
        },
        open, share,
        async wear(filter) { if (!await wear(filter)) context.toast?.("Couldn't load your filter."); },
        async resume() {
            const current = job.resume();
            if (current && !state.draft.idea && !state.draft.picture) await restore(current);
            if (current?.phase === "ready") void land(current);
        },
        tookPicture() { if (["prompt", "ready"].includes(bar.shown)) { made = null; bar.clear(); } },
        end() {
            ended = true;
            drawCircle(null);
            checks++;
            unwatch();
            job.signOut();
            tries.end();
            bar.remove();
            if (state.draft.picture) URL.revokeObjectURL(state.draft.picture.url);
            void closeSheet();
        },
    };
    return maker;
}

let maker = null;
function endMaker() {
    maker?.end();
    maker = null;
}
for (const name of ["valid:signed-out", "valid:session-expired"]) window.addEventListener(name, endMaker);

function makerFor(context, callbacks) {
    if (maker && maker.userId !== context.userId) endMaker();
    maker ||= createMaker(context.userId, context.api);
    maker.attach(context, callbacks);
    return maker;
}

/**
 * @param {{ host: Element, api: object, camera: object, userId: string, getConfig?: () => object, toast?: Function, haptic?: Function,
 *   onUpgrade?: (said: { message: string, detail: string, freeTries?: number }) => Promise<void>|void, onShare?: (filter: object, how: { made: boolean }) => void }} context
 *   onUpgrade opens God Mode's offer; onShare another share sheet than the plain one here
 * @returns {{ close(): void }}
 */
export function openCreate(context, { worn = null, onMade, onChanged, onDeleted } = {}) {
    let closed = false, sheet = null;
    void (async () => {
        await ensureStyles();
        if (closed || !context.host.isConnected) return;
        const mine = makerFor(context, { onMade });
        if (worn) return void ownFilterMenu(context, worn, { onWear: mine.wear, onShare: (filter) => mine.share(filter, { made: false }), onChanged, onDeleted });
        await mine.resume();
        if (!closed) sheet = mine.open();
    })();
    return { close() { closed = true; void sheet?.close(); } };
}

/** The filter this account left on its way: its line is over the camera again. */
export async function resumeMaking(context, { onMade } = {}) {
    await ensureStyles();
    if (context.host.isConnected) await makerFor(context, { onMade }).resume();
}

export const tookPicture = () => maker?.tookPicture();
