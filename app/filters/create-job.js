// Make a Filter's screen while a filter is being made, can't be reached, was
// refused or didn't finish (CameraFilterWaitingView): what it says, then its
// buttons right under it, the main one first.
import { action, el, quiet } from "./create-sheet.js";
import { isPictureRefused, isRefused, isUndrawable, NOT_BUILT } from "./job.js";

/** CameraFilterCutoutPrompt.refusal: what a refused picture says, here and on the picture's card. */
export const pictureRefusal = (reason) => reason === "real_person"
    ? { title: "We can only use its colors", message: "We can't put real people in filters. Add words like “cat ears” or “glitter” and we'll make it with your photo's colors." }
    : { title: "We can't use that picture", message: "We couldn't put what's in your picture in a filter. You can still make one from its colors." };
export const COLORS_ONLY = "Make a filter from its colors";

const STAGES = ["Design", "Glow", "Pieces"];

function words(job) {
    if (isPictureRefused(job)) return pictureRefusal(job.refusalReason);
    if (job.phase === "offline") return { title: "Can't connect", message: "Check your connection, then retry." };
    if (isUndrawable(job)) return { title: job.failure, message: null };
    if (job.phase === "failed") return {
        title: isRefused(job) ? "Give it a new twist" : "Your filter didn’t finish",
        message: job.failure === NOT_BUILT && job.jobId ? "Your idea is still here, and you have your try back." : job.failure,
    };
    const { progress } = job, stalled = job.phase === "stalled";
    return {
        title: stalled ? "Still drawing" : !progress ? "Sketching your filter" : progress.approved === 0 ? "The glow is on" : "The first piece is on",
        message: progress?.approved === 0 && !stalled ? null
            : !progress ? "Keep using your camera while we sketch your idea."
            : stalled ? "You can use your camera while the last piece finishes." : "Turn your head to see how it fits.",
        stage: !progress ? 0 : progress.approved === 0 ? 1 : 2,
    };
}

/** Changes only when the screen does, so a button keeps its focus while the seconds pass. */
export const jobKey = (job) => [job.phase, job.failure, job.refusalReason, job.progress?.approved, job.progress?.total].join("|");

/**
 * @param {object} job
 * @param {{ count: string, back(): void, check(): void, retry(): void, colors(): void, edit(): void, starter(): void, stop(): void }} does
 * @returns {Node[]}
 */
export function jobScreen(job, does) {
    const { title, message, stage } = words(job), hasIdea = Boolean(job.idea?.trim()), failed = job.phase === "failed";
    const said = el("div", { class: "maker-said", role: "status" }, el("h3", { class: "maker-title", text: title }), message && el("p", { text: message }));
    if (stage !== undefined) said.append(el("div", { class: "maker-stages" }, STAGES.map((name, index) => el("div", { class: index <= stage ? "is-on" : "" },
        el("i", { "aria-hidden": "true" }), el("span", { text: name }), index === 2 && job.progress && el("span", { text: `${job.progress.approved}/${job.progress.total}` })))));
    const back = (main = false) => (main ? action : quiet)("Back to camera", does.back), stop = quiet("Stop making", does.stop);
    let buttons;
    if (failed && isPictureRefused(job)) buttons = [action(COLORS_ONLY, does.colors), hasIdea && quiet("Edit my idea", does.edit), back()];
    else if (failed && (isRefused(job) || isUndrawable(job))) buttons = [...(hasIdea ? [action("Edit my idea", does.edit), quiet("Try Tiny crown", does.starter)] : [action("Try Tiny crown", does.starter)]), back()];
    else if (failed) buttons = [does.count && el("p", { class: "maker-count", text: does.count }), action("Try again", does.retry), quiet("Edit idea", does.edit), back()];
    else if (job.phase === "offline") buttons = [action("Retry", does.check), back(), stop];
    else buttons = [job.phase === "stalled" && quiet("Check again", does.check), back(true), stop];
    return [said, el("div", { class: "maker-choices" }, buttons)];
}

/** Made, and it couldn't be put on (CameraFilterCreateView.resultView). */
export const notWornScreen = (filter, { retry, back }) => [
    el("div", { class: "maker-said", role: "status" }, el("h3", { class: "maker-title", text: filter.name }), el("p", { text: "Couldn't load your filter." })),
    el("div", { class: "maker-choices" }, action("Retry", retry), quiet("Back to camera", back)),
];
