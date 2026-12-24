import { photoPipeline } from "./media.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";

// ChatRoomPhotoPasteBanner + ChatRoomComposerPhotoPreview. Only the file
// supplied by the paste event is read. Neither the clipboard nor a URL in
// its text/HTML is queried. The draft never leaves memory before Send.
export function bindPhotoPaste({ composer, scope, getConfig, preview, publish, sendText, keepText = null, showToast, claim = null }) {
    const input = composer.querySelector("textarea");
    const send = composer.querySelector(".chat-send-button");
    const slot = document.createElement("div");
    slot.className = "chat-photo-paste hidden";
    slot.setAttribute("aria-live", "polite");
    composer.prepend(slot);
    let draft = null;

    function clear() {
        if (!draft) return;
        if (draft.url) URL.revokeObjectURL(draft.url);
        draft = null;
        slot.replaceChildren();
        slot.classList.add("hidden");
        send.disabled = false;
    }

    input.addEventListener("paste", async event => {
        const clipboard = event.clipboardData;
        const source = Array.from(clipboard?.files || []).find(file => file.type.startsWith("image/"))
            || Array.from(clipboard?.items || []).find(item => item.kind === "file" && item.type.startsWith("image/"))?.getAsFile();
        if (!source) return;
        // A photo may carry a text representation. Never paste it as a link
        // instead, including into a text-only invitation.
        event.preventDefault();
        // Photos are already picked above the keyboard: this one joins them.
        if (claim?.(source)) return;
        const current = scope();
        if (!current() || draft?.sending) return;
        clear();
        const item = draft = { current, isDraft: () => draft === item };
        send.disabled = true;
        slot.classList.remove("hidden");
        slot.innerHTML = `<span>Preparing photo…</span><button type="button" aria-label="Cancel photo paste">${uiIcon("close-circle-filled")}</button>`;
        try {
            const pipeline = await photoPipeline();
            if (item !== draft || !current()) return;
            const photo = await pipeline.preparePhotoFile(source, pipeline.chatPhotoProfile(getConfig()));
            if (item !== draft || !current()) return;
            item.photo = { file: photo.file, thumbnail: photo.preview, previewHash: photo.previewHash };
            showReady(item);
        } catch (error) {
            if (item !== draft) return;
            clear();
            if (current()) showToast(userMessage(error, "Could not prepare that media."));
        } finally {
            if (item === draft && !current()) clear();
        }
    });

    function showReady(item) {
        item.url = URL.createObjectURL(item.photo.file);
        slot.classList.remove("hidden");
        slot.innerHTML = `<button type="button" class="chat-paste-preview" aria-label="Preview selected photo"><img alt=""></button>
                <span><strong>Photo ready</strong><small>Add a message or send it now</small></span>
                <button type="button" aria-label="Remove photo">${uiIcon("close-circle-filled")}</button>`;
        slot.querySelector("img").src = item.url;
        send.disabled = false;
    }

    // A photo prepared elsewhere: the last one left of several picked.
    function hold(photo, current) {
        clear();
        const item = draft = { current, isDraft: () => draft === item, photo };
        showReady(item);
    }

    slot.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button || !draft || draft.sending) return;
        if (!button.matches(".chat-paste-preview") || !draft.current()) return clear();
        const item = draft;
        void preview(item.url).catch(() => {
            if (item === draft && item.current()) showToast("That photo could not be opened.");
        });
    });

    let revision = 0;
    input.addEventListener("input", () => revision++);

    async function submit() {
        const item = draft;
        if (!item?.photo || item.sending) return;
        if (!item.current()) return clear();
        const text = input.value, submittedRevision = revision, keep = keepText?.();
        item.sending = true;
        send.disabled = true;
        slot.querySelectorAll("button").forEach(button => { button.disabled = true; });
        try {
            const delivered = await publish(item);
            // The room was left before the photo finished: its text waits there, unsent.
            if (draft !== item) return void (text.trim() && keep?.(text));
            // On a queued retry, leave accompanying text in the composer.
            // A later edit, reply, or another room must never be auto-sent.
            if (item.queued) clear();
            if (delivered && item.current() && submittedRevision === revision && text.trim() && input.value === text) await sendText();
        } finally {
            if (draft === item) {
                item.sending = false;
                send.disabled = false;
                slot.querySelectorAll("button").forEach(button => { button.disabled = false; });
            }
        }
    }

    return { clear, hold, submit, active: () => Boolean(draft), revalidate: () => { if (draft && !draft.current()) clear(); } };
}
