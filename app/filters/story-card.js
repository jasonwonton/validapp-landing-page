// A photo's story card (iPhone CameraFilterStoryShareSection): the person's
// own photo on Valid's 9:16 card with the filter's name, then the apps. As
// everywhere on the web, a browser can't open those apps itself: each button
// opens the phone's share sheet with the card, or downloads it where there is
// none. A finished share counts as the filter's.
import { badgeHandle, canvasFile, download, drawCard, loadImage } from "../memento/share.js";
import { uiIcon } from "../ui-icons-more.js";
import { shareCardFile } from "../votes-are-in/model.js";
import { make } from "./page.js";

export const storyLine = (own) => (own ? "Try my filter on Valid" : "Try this filter on Valid");
export const storyMessage = (own, link) => `${storyLine(own)} \u2728 ${link}`;
const COPY = Object.freeze({
    heading: "Share to your story", preview: "Story card preview", busy: "Getting ready",
    failed: "Your card couldn't be prepared. Try again.", noSheet: "The share sheet couldn't open. Try again.",
    // For You's own line for a card a browser could only save (for-you/share.js).
    downloaded: "Download started.",
});
// StoryCardDestinationButtons: its order, words and labels.
const APPS = [
    ["snapchat", "Snapchat", "Share, Snapchat", "snapchat-logo"],
    ["instagram", "Instagram", "Share to Instagram Stories", "instagram"],
    ["tiktok", "TikTok", "Share, TikTok", "tiktok-icon-black-square"],
    ["messages", "Messages", "Share, Messages", null],
    ["more", "More", "Share, More", null],
];

/**
 * @param {{ photo: Blob, filter: { name: string, shareURL: string }, own: () => Promise<boolean>, username?: string | null,
 *   signal: AbortSignal, onShared: () => void, haptic?: (kind: string) => void }} options
 * @returns {Element} `signal` ends with the sheet it is in
 */
export function storyCardSection({ photo, filter, own, username = null, signal, onShared, haptic = () => {} }) {
    const plate = make("span", { className: "filter-story-card" }, [make("span", { className: "play-spinner filter-spinner", "aria-hidden": "true" })]);
    const line = make("span", { className: "filter-story-line" }), note = make("span", { className: "filter-story-note", role: "status" });
    let file = null, mine = false, working = null;
    const apps = APPS.map(([key, title, label, art]) => {
        const face = make("span", { className: `filter-story-app is-${key}`, "aria-hidden": "true" }, [art && make("img", { src: `../assets/app/${art}.webp`, alt: "", decoding: "async" })]);
        if (!art) face.innerHTML = uiIcon(key === "messages" ? "message-fill" : "more");
        const button = make("button", { "aria-label": label, onclick: () => void share(key) }, [face, make("span", { text: title })]);
        button.dataset.story = key;
        return button;
    });
    const row = make("div", { className: "filter-story-apps" }, apps);
    const element = make("section", { className: "filter-story", "aria-label": COPY.heading }, [
        make("div", { className: "filter-story-top" }, [plate, make("div", {}, [make("strong", { text: COPY.heading }), line, note])]), row,
    ]);
    function draw() {
        row.classList.toggle("is-waiting", !file);
        for (const button of apps) {
            const busy = button.dataset.story === working;
            button.disabled = !file || Boolean(working);
            if (busy) button.setAttribute("aria-busy", "true"); else button.removeAttribute("aria-busy");
            button.querySelector(".play-spinner")?.remove();
            if (busy) button.firstChild.append(make("span", { className: "play-spinner" }));
        }
    }
    function say(text, failed = false) { note.textContent = text; note.classList.toggle("is-error", failed); }

    // Drawn before a tap: a share sheet opens only for a fresh one.
    async function prepare() {
        mine = await own().catch(() => false);
        if (signal.aborted) return;
        line.textContent = storyLine(mine);
        try {
            const [picture, logo] = await Promise.all([createImageBitmap(photo), loadImage(new URL("../assets/valid_logo.png", document.baseURI).href)]);
            const card = await canvasFile(drawCard(picture, { title: filter.name, detail: storyLine(mine), handle: badgeHandle(username), logo }), "filter.jpg");
            picture.close(); logo?.close();
            if (signal.aborted) return;
            file = card;
            const url = URL.createObjectURL(card);
            signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
            plate.replaceChildren(make("img", { src: url, alt: COPY.preview, decoding: "async" }));
        } catch (_) {
            if (signal.aborted) return;
            plate.replaceChildren();
            say(COPY.failed, true);
        }
        draw();
    }
    async function share(key) {
        if (!file || working) return;
        haptic("light");
        working = key;
        say(""); draw();
        try {
            const text = { messages: storyMessage(mine, filter.shareURL), more: filter.shareURL }[key];
            const result = await shareCardFile(file, { save: download, text });
            if (result === "shared") { haptic("success"); onShared(); }
            if (result === "saved" && !signal.aborted) say(COPY.downloaded);
        } catch (error) {
            haptic("error");
            if (!signal.aborted) say(error?.name === "InvalidStateError" ? COPY.noSheet : COPY.failed, true);
        }
        working = null;
        if (!signal.aborted) draw();
    }
    draw();
    void prepare();
    return element;
}
