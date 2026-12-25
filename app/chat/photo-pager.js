import { canSaveMessage, historyVisible } from "./history.js";
import { safeMediaURL } from "./models.js";
import { clipsOf, isGroupVideo } from "./photo-groups.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { uiIcon } from "../ui-icons-more.js";

// A page is a kept photo, or a video sent in a block with photos: a long one is
// one page, once every clip can play (ChatPhotoPagerSequence). A video sent
// alone is not one.
const pageURL = (message) => (message.kind === "video" ? message.video_thumbnail_url : message.photo_image_url);
const canShow = (message, room) => (message.kind === "photo" ? safeMediaURL(message.photo_image_url, room.api)
    : isGroupVideo(message) && clipsOf(room.messages, message.id).every(clip => safeMediaURL(clip.video_url, room.api)));

// store.messages() already has one row per ID in room-sequence order. Never
// request another page of history, reveal a snap, or preload the entire room.
function windowFor(room) {
    if (!room) return null;
    const allowed = new Map();
    const photos = room.messages.filter(message => {
        if (!["photo", "video"].includes(message.kind) || message.chat_id !== room.chatId || message.deleted_at
            || !canSaveMessage(message) || !historyVisible(message) || !message.sender_user_id
            || !canShow(message, room)) return false;
        const id = message.sender_user_id;
        if (!allowed.has(id)) allowed.set(id, !room.blocked(id));
        return allowed.get(id);
    });
    const index = photos.findIndex(photo => photo.id === room.id);
    if (index < 0 || photos.length < 2) return null;
    return { index, count: photos.length, kind: photos[index].kind, previous: photos[index - 1], next: photos[index + 1] };
}

const CONTROLS_HEIGHT = 96;

export function bindPhotoPager({ dialog, stage, readRoom, openPhoto, showOverlay, canTurn, reduceMotion }) {
    const track = stage.querySelector(".chat-photo-track");
    const navigation = document.createElement("div");
    navigation.className = "chat-photo-nav";
    navigation.hidden = true;
    navigation.innerHTML = `<button type="button" aria-label="Previous photo">${uiIcon("arrow-right")}</button>
        <output></output><button type="button" aria-label="Next photo">${uiIcon("arrow-right")}</button>`;
    const [previous, next] = navigation.querySelectorAll("button");
    const position = navigation.querySelector("output");
    dialog.append(navigation);
    let pages = null, animation = null, drag = null, landing = null, scrubbing = false;
    // A finger on a video's own controls moves through the video, not the pages.
    stage.addEventListener("pointerdown", event => {
        const video = event.target.closest("video");
        scrubbing = Boolean(video?.controls) && event.clientY > video.getBoundingClientRect().bottom - CONTROLS_HEIGHT;
    }, true);

    function neighbour(side) {
        const node = document.createElement("div");
        node.className = "chat-photo-neighbour " + side;
        node.setAttribute("aria-hidden", "true");
        const image = new Image();
        image.alt = "";
        const overlay = document.createElement("div");
        overlay.className = "chat-viewer-overlay";
        // A failed preview is never shown on its own. The normal viewer
        // gets its single signed-URL refresh only on an intentional turn.
        image.onload = () => { if (image.naturalWidth) node.hidden = false; };
        node.append(image, overlay);
        return (photo, api) => {
            if (!photo) {
                image.removeAttribute("src");
                overlay.textContent = "";
                node.remove();
                return;
            }
            const url = safeMediaURL(pageURL(photo), api) || "";
            node.classList.toggle("chat-cover-page", photo.kind === "video");
            if (image.src !== url) {
                node.hidden = true;
                image.src = url;
            }
            showOverlay(overlay, photo.media_text_overlay);
            if (!node.isConnected) track.append(node);
        };
    }
    const left = neighbour("previous"), right = neighbour("next");

    function offset(dx) {
        setRuntimeStyles(track, { transform: dx ? `translateX(${dx}px)` : null });
    }

    function settle(dx) {
        animation?.cancel();
        offset(0);
        if (dx && !reduceMotion()) {
            animation = track.animate([{ transform: `translateX(${dx}px)` }, { transform: "translateX(0)" }],
                { duration: 260, easing: "cubic-bezier(.18,.85,.32,1)" });
        }
    }

    function sync(reset = false) {
        const room = readRoom();
        const updated = windowFor(room);
        // A live unsend, expiry or block must not substitute a different photo
        // under the finger. Drop the drag along with either obsolete neighbour.
        const changed = pages?.previous?.id !== updated?.previous?.id || pages?.next?.id !== updated?.next?.id;
        if (reset || changed) {
            settle(reset && room && landing?.id === room.id ? landing.offset : 0);
            drag = landing = null;
        }
        pages = updated;
        left(pages?.previous, room?.api);
        right(pages?.next, room?.api);
        // At the first/last photo, disabling the focused button would send
        // keyboard focus outside the modal and swallow the next arrow key.
        if ((!pages?.previous && document.activeElement === previous) || (!pages?.next && document.activeElement === next)) {
            dialog.focus({ preventScroll: true });
        }
        navigation.hidden = !pages;
        previous.disabled = !pages?.previous;
        next.disabled = !pages?.next;
        const label = pages ? `${pages.kind === "video" ? "Video" : "Photo"} ${pages.index + 1} of ${pages.count}` : "";
        if (position.textContent !== label) position.textContent = label;
        return !changed;
    }

    function move(dx) {
        if (!drag) return;
        const { width, previous, next } = drag;
        const edge = dx > 0 ? !previous : !next;
        drag.offset = edge ? Math.sign(dx) * width * (1 - 1 / (Math.abs(dx) * .55 / width + 1)) : dx;
        offset(drag.offset);
    }

    function begin() {
        sync();
        if (!pages || scrubbing) return false;
        settle(0);
        drag = { width: stage.clientWidth, previous: pages.previous, next: pages.next, offset: 0 };
        return true;
    }

    function change(step) {
        if (!sync() || !pages) return;
        const target = step < 0 ? pages.previous : pages.next;
        const from = drag?.offset || 0;
        drag = null;
        if (!step || !target) return settle(from);
        // Reuse the single viewer immediately, so captions, save state and
        // retry all belong to the selected ID even during a fast second swipe.
        landing = { id: target.id, offset: from + step * (stage.clientWidth + 16) };
        openPhoto(target.id);
    }

    function finish(dx, predicted) {
        if (!drag) return;
        const committed = Math.abs(dx) > drag.width * .22 || Math.abs(predicted) > drag.width * .5;
        change(committed && predicted * dx >= 0 ? -Math.sign(dx) : 0);
    }

    previous.addEventListener("click", () => { if (canTurn()) change(-1); });
    next.addEventListener("click", () => { if (canTurn()) change(1); });
    dialog.addEventListener("keydown", event => {
        if (!pages || !canTurn() || event.altKey || event.ctrlKey || event.metaKey
            || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        change(event.key === "ArrowLeft" ? -1 : 1);
    });
    return { begin, move, finish, sync };
}
