// The For You photo carousel (six7 ios Views/Feed/ForYou/ForYouCarouselComposer.swift,
// ForYouCarouselParts.swift, ForYouCarouselCropGestures.swift,
// ViewModels/Camera/ForYouCarouselModel.swift): the photo being edited
// fills a 9:16 frame (swipe between photos); under it the photos in order
// (tap to pick, hold and drag to reorder, "+" to add, up to 15, the first
// is the cover) and the selected photo's tools: Text (post-text.js: typed,
// then dragged, pinched and turned on the photo), Crop (Fit or Fill, on this
// photo or all, Reset, Zoom, and drag or pinch the photo), Rotate, Filter,
// Cover and Delete. The sound is the chip at the top: it plays on a loop over
// the photos, as on the posted post; photos without one start with a random
// sound, which × takes off for good. × asks before discarding; Next goes to
// the post step.

import { GENERIC_ERROR_MESSAGE } from "../user-message.js";
import { confirmSheet } from "../ui-dialogs.js";
import { addPhoto, drawPreview, LOOKS, releasePhoto } from "./post-render.js";
import { PHOTO_LIMIT, POST_COPY, allPhotosLine, failedPhotosLine, fitsByDefault, movedCrop } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";
import { actionSheet } from "./post-sheets.js";
import { esc } from "./view.js";
import { PHOTO_TEXT_LIMIT, POST_TEXT_MAX, TEXT_MAX, newText, saveText } from "./post-editor-model.js";
import { editorStyles } from "./post-editor-style.js";
import { SOUND_COPY, createSoundLoop } from "./post-sound.js";
import { createTextLayer, openTextEntry } from "./post-text.js";

const LONG_PRESS_MS = 300;

/** Scrolls `row` sideways so `item` is centred; never scrolls the screen around it (scrollIntoView would). */
function centerIn(row, item) {
    if (!row || !item) return;
    row.scrollLeft = item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2;
}

export function createCarousel(flow, { files = [], notice = null, sound = null, onClose, model: kept = null }) {
    const model = kept || { photos: [], selectedId: null, caption: flow.caption || "", challengeId: flow.challengeId, audience: null, commentsByProfile: {}, sound: null, keepsSilent: false };
    // A sound from a video on this phone has no place on photos yet: said now, not at Post.
    if (sound && !kept) { if (sound.fromDevice) notice = SOUND_COPY.deviceOnPhotos; else model.sound = { ...sound }; }
    let root = null;
    let tool = null;
    let importing = false;
    let message = null;
    let pendingNotice = notice;
    let pageObserver = null;
    let gesture = null;
    // The texts over each page, and the one being typed.
    const layers = new Map();
    let entry = null;
    let editingId = null;
    let sheetOpen = false;
    const loop = createSoundLoop({ onChange: (on) => root?.querySelector("[data-fy-car-sound]")?.classList.toggle("is-playing", on) });

    const selectedIndex = () => Math.max(0, model.photos.findIndex((photo) => photo.id === model.selectedId));
    const selected = () => model.photos.find((photo) => photo.id === model.selectedId) || null;
    const busy = () => importing;

    // ---- markup ------------------------------------------------------------------
    function markup() {
        return `<div class="fy-car" data-fy-car>
            <div class="fy-car-top">
                <button type="button" class="fy-round" data-fy-car-close aria-label="${POST_COPY.close}">${POST_ICONS.close}</button>
                <div class="fy-car-sound" data-fy-car-sound><button type="button" data-fy-car-sound-open></button><button type="button" data-fy-car-sound-off aria-label="Remove sound" hidden>${POST_ICONS.close}</button></div>
                <button type="button" class="fy-car-next" data-fy-car-next>${POST_COPY.next}</button>
            </div>
            <div class="fy-car-frame" data-fy-car-frame>
                <div class="fy-car-pager" data-fy-car-pager></div>
                <div class="fy-car-empty" data-fy-car-empty hidden>
                    <button type="button" class="fy-car-choose" data-fy-car-add>
                        ${POST_ICONS.stack}
                        <strong>${POST_COPY.choosePhotos}</strong>
                        <span>Up to ${PHOTO_LIMIT}, in the order you pick them</span>
                    </button>
                </div>
                <div class="fy-car-busy" data-fy-car-busy hidden><span class="fy-spinner" aria-hidden="true"></span><span data-fy-car-busy-text></span></div>
                <button type="button" class="fy-car-message" data-fy-car-message hidden></button>
            </div>
            <div class="fy-car-dots" data-fy-car-dots aria-hidden="true"></div>
            <div class="fy-car-under" data-fy-car-under>
                <div class="fy-car-strip-row">
                    <div class="fy-car-strip" data-fy-car-strip role="listbox" aria-orientation="horizontal"></div>
                    <span class="fy-car-count" data-fy-car-count></span>
                </div>
                <div class="fy-car-panel" data-fy-car-panel></div>
                <div class="fy-car-tools" data-fy-car-tools role="toolbar">
                    ${toolButton("text", POST_ICONS.text, POST_COPY.text)}
                    ${toolButton("crop", POST_ICONS.crop, POST_COPY.crop)}
                    ${toolButton("rotate", POST_ICONS.rotate, POST_COPY.rotate)}
                    ${toolButton("filter", POST_ICONS.filter, POST_COPY.filter)}
                    ${toolButton("cover", POST_ICONS.star, POST_COPY.cover)}
                    ${toolButton("delete", POST_ICONS.trash, POST_COPY.delete)}
                </div>
            </div>
            <input type="file" accept="image/*" multiple hidden data-fy-car-file>
        </div>`;
    }

    function toolButton(id, icon, label) {
        return `<button type="button" class="fy-car-tool" data-fy-car-tool="${id}">${icon}<span>${label}</span></button>`;
    }

    // ---- drawing -------------------------------------------------------------------
    function pageSize(canvas) {
        const box = canvas.getBoundingClientRect();
        return { width: box.width, height: box.height };
    }

    function sizeCanvas(canvas) {
        const box = canvas.getBoundingClientRect();
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const width = Math.max(1, Math.round(box.width * ratio));
        const height = Math.round(width * 16 / 9);
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    }

    function drawPage(photo, edit = photo.edit) {
        const canvas = root?.querySelector(`[data-fy-car-page="${photo.id}"] canvas`);
        if (!canvas) return;
        sizeCanvas(canvas);
        drawPreview(canvas, photo, edit);
    }

    function renderPages() {
        const pager = root.querySelector("[data-fy-car-pager]");
        const ids = model.photos.map((photo) => photo.id);
        const existing = [...pager.children];
        if (existing.map((page) => page.dataset.fyCarPage).join() !== ids.join()) {
            for (const layer of layers.values()) layer.close();
            layers.clear();
            pager.innerHTML = model.photos.map((photo, index) => `<div class="fy-car-page" data-fy-car-page="${photo.id}" ><canvas role="img" aria-label="Photo ${index + 1} of ${model.photos.length}"></canvas></div>`).join("");
            for (const photo of model.photos) {
                layers.set(photo.id, createTextLayer(pager.querySelector(`[data-fy-car-page="${photo.id}"]`), {
                    onSave: (text) => { keepText(photo, text); drawTexts(photo); },
                    onRemove: (id) => { photo.edit.texts = photo.edit.texts.filter((text) => text.id !== id); drawTexts(photo); renderPanel(); },
                    onEdit: (text) => { select(photo.id); typeText(text); },
                }));
            }
            pageObserver?.disconnect();
            pageObserver = new IntersectionObserver((entries) => {
                if (gesture) return;
                for (const entry of entries) {
                    if (entry.isIntersecting && entry.intersectionRatio > 0.6) select(entry.target.dataset.fyCarPage, { scroll: false });
                }
            }, { root: pager, threshold: [0.6] });
            for (const page of pager.children) pageObserver.observe(page);
        }
        for (const photo of model.photos) { drawPage(photo); drawTexts(photo); }
    }

    // ---- texts ----------------------------------------------------------------------
    const textCount = () => model.photos.reduce((sum, photo) => sum + (photo.edit.texts?.length || 0), 0);
    const canAddText = () => Boolean(selected()) && (selected().edit.texts?.length || 0) < TEXT_MAX && textCount() < POST_TEXT_MAX;
    const keepText = (photo, text) => saveText(photo.edit.texts ||= [], text, { limit: PHOTO_TEXT_LIMIT, room: POST_TEXT_MAX - textCount() });
    function drawTexts(photo) { layers.get(photo.id)?.render({ texts: photo.edit.texts || [], hiddenId: editingId }); }
    /** The typing screen on `text`, over the dimmed photo with everything else put away. */
    function typeText(text) {
        const photo = selected();
        if (!photo || busy()) return;
        tool = null;
        setMessage(null);
        renderPanel();
        editingId = text.id;
        root.classList.add("is-typing");
        drawTexts(photo);
        entry = openTextEntry(root, text, {
            photo: true,
            onDone: (draft) => {
                entry = null;
                editingId = null;
                root.classList.remove("is-typing");
                keepText(photo, draft);
                drawTexts(photo);
                renderPanel();
            },
        });
    }

    // ---- the sound -------------------------------------------------------------------
    function renderSound() {
        const chip = root?.querySelector("[data-fy-car-sound]");
        if (!chip) return;
        const open = chip.querySelector("[data-fy-car-sound-open]");
        const title = model.sound?.title;
        chip.hidden = !flow.sounds;
        open.innerHTML = `${title ? `<i class="fy-sound-disc-art" aria-hidden="true">${POST_ICONS.music}</i>` : POST_ICONS.music}<span>${esc(title || SOUND_COPY.add)}</span>`;
        open.setAttribute("aria-label", title ? `Sound: ${title}` : SOUND_COPY.add);
        chip.querySelector("[data-fy-car-sound-off]").hidden = !title;
        for (const button of chip.querySelectorAll("button")) button.disabled = busy();
    }
    /** It loops while the photos show: not over the empty state or the sound's sheet. */
    async function playSound() {
        const { sound: chosen } = model;
        if (!root || !chosen || !model.photos.length || sheetOpen) return loop.stop();
        if (!chosen.playURL) {
            const again = await flow.sounds?.refresh(chosen);
            if (!root || model.sound !== chosen) return;
            if (!again) { setMessage(SOUND_COPY.download); return; }
            model.sound = again;
        }
        void loop.play(model.sound);
    }
    async function openSound() {
        if (busy() || !flow.sounds) return;
        sheetOpen = true;
        loop.stop();
        const before = model.sound;
        const next = await flow.sounds.editPhotos(before);
        sheetOpen = false;
        model.sound = next;
        if (before && !next) model.keepsSilent = true;
        if (next) model.keepsSilent = false;
        if (!root) return;
        renderSound();
        void playSound();
        void addRandomSound();
    }
    /** Photos without a sound get a random one, unless theirs was taken off. */
    async function addRandomSound() {
        const wanted = () => !model.sound && !model.keepsSilent;
        if (!wanted() || !flow.sounds) return;
        const found = await flow.sounds.autoForPhotos();
        if (!found || !root || sheetOpen || !wanted()) return;
        model.sound = { ...found };
        renderSound();
        void playSound();
    }

    function scrollToSelected(behavior = "smooth") {
        const page = root?.querySelector(`[data-fy-car-page="${model.selectedId}"]`);
        const pager = root?.querySelector("[data-fy-car-pager]");
        if (page && pager && Math.abs(pager.scrollLeft - page.offsetLeft) > 2) pager.scrollTo({ left: page.offsetLeft, behavior });
    }

    function renderStrip() {
        const strip = root.querySelector("[data-fy-car-strip]");
        strip.innerHTML = model.photos.map((photo, index) => {
            const isSelected = photo.id === model.selectedId;
            const label = `Photo ${index + 1}${index === 0 ? ", cover" : ""}`;
            return `<button type="button" class="fy-car-tile${isSelected ? " is-selected" : ""}" role="option" aria-selected="${isSelected}" data-fy-car-tile="${photo.id}" aria-label="${label}" aria-describedby="fy-car-move-hint">
                <img src="${photo.thumb}" alt="" draggable="false">
                ${index === 0 ? `<span class="fy-car-cover">${POST_COPY.cover}</span>` : ""}
            </button>`;
        }).join("") + (model.photos.length < PHOTO_LIMIT
            ? `<button type="button" class="fy-car-tile fy-car-add-tile" data-fy-car-add aria-label="${POST_COPY.addPhotos}">${POST_ICONS.plus}</button>` : "")
            + `<span id="fy-car-move-hint" hidden>Drag onto another photo to move it</span>`;
        root.querySelector("[data-fy-car-count]").textContent = `${model.photos.length}/${PHOTO_LIMIT}`;
        root.querySelector("[data-fy-car-count]").setAttribute("aria-label", `${model.photos.length} of ${PHOTO_LIMIT} photos`);
        centerIn(strip, strip.querySelector(".is-selected"));
    }

    function renderDots() {
        const dots = root.querySelector("[data-fy-car-dots]");
        const count = model.photos.length;
        if (count <= 1) { dots.innerHTML = ""; return; }
        dots.innerHTML = count > 10
            ? `<span class="fy-car-index">${selectedIndex() + 1} / ${count}</span>`
            : model.photos.map((photo) => `<i class="${photo.id === model.selectedId ? "is-on" : ""}"></i>`).join("");
    }

    function renderPanel() {
        const panel = root.querySelector("[data-fy-car-panel]");
        const photo = selected();
        const edit = photo?.edit;
        for (const button of root.querySelectorAll("[data-fy-car-tool]")) {
            const id = button.dataset.fyCarTool;
            button.classList.toggle("is-on", tool === id);
            button.setAttribute("aria-pressed", String(tool === id));
            if (id !== "crop" && id !== "filter") button.removeAttribute("aria-pressed");
            button.disabled = busy() || !photo || (id === "cover" && selectedIndex() === 0) || (id === "text" && !canAddText());
        }
        root.querySelector("[data-fy-car-frame]").classList.toggle("is-cropping", tool === "crop");
        if (tool === "crop" && edit) {
            const chip = (id, label, on) => `<button type="button" class="fy-chip${on ? " is-on" : ""}" data-fy-car-crop="${id}" aria-pressed="${on}">${label}</button>`;
            panel.innerHTML = `<div class="fy-car-chips">
                    ${chip("fit", POST_COPY.fit, edit.fits)}${chip("fill", POST_COPY.fill, !edit.fits)}
                    ${model.photos.length > 1 ? `<button type="button" class="fy-chip" data-fy-car-crop="all">${POST_COPY.allPhotos}</button>` : ""}
                    <button type="button" class="fy-chip" data-fy-car-crop="reset">${POST_COPY.reset}</button>
                </div>
                <p class="fy-car-hint">${POST_COPY.cropHint}</p>
                <label class="fy-car-zoom"><span>${POST_COPY.zoom}</span>
                    <input type="range" min="1" max="3" step="0.01" value="${edit.zoom}" data-fy-car-zoom aria-label="${POST_COPY.zoom}" aria-valuetext="${edit.zoom.toFixed(1)} times">
                    <output data-fy-car-zoom-value>${edit.zoom.toFixed(1)}×</output>
                </label>`;
        } else if (tool === "filter" && edit) {
            panel.innerHTML = `<div class="fy-car-chips fy-car-looks">${LOOKS.map((look) => `<button type="button" class="fy-chip${edit.look === look.id ? " is-on" : ""}" data-fy-car-look="${look.id}" aria-pressed="${edit.look === look.id}">${esc(look.name)}</button>`).join("")}</div>`;
            centerIn(panel.querySelector(".fy-car-chips"), panel.querySelector(".is-on"));
        } else {
            panel.innerHTML = "";
        }
    }

    function render() {
        if (!root) return;
        const empty = !model.photos.length;
        root.querySelector("[data-fy-car-empty]").hidden = !empty || importing;
        root.querySelector("[data-fy-car-under]").hidden = empty;
        const next = root.querySelector("[data-fy-car-next]");
        next.disabled = busy() || empty;
        root.querySelector("[data-fy-car-close]").disabled = busy();
        const busyBox = root.querySelector("[data-fy-car-busy]");
        busyBox.hidden = !busy();
        busyBox.querySelector("[data-fy-car-busy-text]").textContent = importing ? POST_COPY.addingPhotos : POST_COPY.preparingPhotos;
        const line = root.querySelector("[data-fy-car-message]");
        line.hidden = !message;
        line.textContent = message || "";
        renderPages();
        renderStrip();
        renderDots();
        renderPanel();
        renderSound();
    }

    // ---- the model -------------------------------------------------------------------
    function select(id, { scroll = true } = {}) {
        if (!id || id === model.selectedId) { if (scroll) scrollToSelected(); return; }
        model.selectedId = id;
        if (scroll) scrollToSelected();
        renderStrip();
        renderDots();
        renderPanel();
    }

    function edit(change) {
        const photo = selected();
        if (!photo) return;
        change(photo.edit);
        drawPage(photo);
        renderPanel();
    }

    function move(id, targetId) {
        const from = model.photos.findIndex((photo) => photo.id === id);
        const to = model.photos.findIndex((photo) => photo.id === targetId);
        if (from < 0 || to < 0 || from === to) return;
        const [photo] = model.photos.splice(from, 1);
        model.photos.splice(to, 0, photo);
        render();
        scrollToSelected("instant");
    }

    function setMessage(text) {
        message = text;
        const line = root?.querySelector("[data-fy-car-message]");
        if (line) { line.hidden = !text; line.textContent = text || ""; }
    }

    async function importFiles(list) {
        if (!list.length || importing) return;
        importing = true;
        setMessage(null);
        render();
        let failed = 0;
        let lastFailure = null;
        for (const file of list.slice(0, PHOTO_LIMIT - model.photos.length)) {
            try {
                const photo = await addPhoto(file, flow.config());
                if (!root) { releasePhoto(photo); return; }
                model.photos.push(photo);
                model.selectedId = photo.id;
            } catch (_) {
                failed += 1;
                lastFailure = POST_COPY.photoUnreadable;
            }
        }
        importing = false;
        if (failed) setMessage(failedPhotosLine(failed, lastFailure));
        else if (pendingNotice) setMessage(pendingNotice);
        pendingNotice = null;
        render();
        void playSound();
        requestAnimationFrame(() => scrollToSelected("instant"));
    }

    // ---- tools ------------------------------------------------------------------------
    async function deleteSelected() {
        const id = model.selectedId;
        if (!id) return;
        const ok = await confirmSheet({ title: POST_COPY.deleteTitle, message: POST_COPY.deleteMessage, confirmLabel: POST_COPY.deleteConfirm, cancelLabel: POST_COPY.deleteKeep, destructive: true });
        const index = model.photos.findIndex((photo) => photo.id === id);
        if (!ok || index < 0) return;
        tool = null;
        const [photo] = model.photos.splice(index, 1);
        if (!model.photos.length) loop.stop();
        releasePhoto(photo);
        model.selectedId = model.photos.length ? model.photos[Math.min(index, model.photos.length - 1)].id : null;
        render();
        requestAnimationFrame(() => scrollToSelected("instant"));
    }

    function onTool(id) {
        const photo = selected();
        if (!photo) return;
        if (id === "text") return typeText(newText());
        if (id === "crop" || id === "filter") { tool = tool === id ? null : id; return renderPanel(); }
        if (id === "rotate") {
            edit((value) => { value.quarterTurns = (value.quarterTurns + 1) % 4; });
            return;
        }
        if (id === "cover") { move(photo.id, model.photos[0].id); return; }
        if (id === "delete") void deleteSelected();
    }

    function onCrop(id) {
        const photo = selected();
        if (!photo) return;
        if (id === "fit") edit((value) => { value.fits = true; });
        if (id === "fill") edit((value) => { value.fits = false; });
        if (id === "reset") {
            const turned = photo.edit.quarterTurns % 2 !== 0;
            const fits = fitsByDefault(turned ? photo.size.height : photo.size.width, turned ? photo.size.width : photo.size.height);
            edit((value) => Object.assign(value, { fits, zoom: 1, offsetX: 0, offsetY: 0 }));
        }
        if (id === "all") {
            const fits = photo.edit.fits;
            let count = 0;
            for (const other of model.photos) if (other.edit.fits !== fits) { other.edit.fits = fits; count += 1; drawPage(other); }
            setMessage(allPhotosLine(count, fits));
        }
    }

    // ---- crop by touch: a drag moves the photo, a pinch zooms it -----------------------
    function cropDown(event) {
        if (tool !== "crop") return;
        const page = event.target.closest("[data-fy-car-page]");
        const photo = selected();
        if (!page || !photo || page.dataset.fyCarPage !== photo.id) return;
        event.preventDefault();
        page.setPointerCapture?.(event.pointerId);
        gesture ||= { pointers: new Map(), photo, start: { ...photo.edit }, page: pageSize(page.querySelector("canvas")), live: { ...photo.edit } };
        gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY });
        gesture.start = { ...gesture.live };
        for (const pointer of gesture.pointers.values()) { pointer.x0 = pointer.x; pointer.y0 = pointer.y; }
    }

    function spread(points, origin) {
        const [a, b] = points;
        return Math.hypot((origin ? a.x0 : a.x) - (origin ? b.x0 : b.x), (origin ? a.y0 : a.y) - (origin ? b.y0 : b.y));
    }

    function cropMove(event) {
        if (!gesture?.pointers.has(event.pointerId)) return;
        const pointer = gesture.pointers.get(event.pointerId);
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        const points = [...gesture.pointers.values()];
        const dx = points.reduce((sum, item) => sum + item.x - item.x0, 0) / points.length;
        const dy = points.reduce((sum, item) => sum + item.y - item.y0, 0) / points.length;
        const pinch = points.length >= 2 && spread(points, true) > 0 ? spread(points, false) / spread(points, true) : 1;
        gesture.live = movedCrop(gesture.start, gesture.photo.size, gesture.page, { dx, dy, pinch });
        drawPage(gesture.photo, gesture.live);
    }

    function cropUp(event) {
        if (!gesture?.pointers.has(event.pointerId)) return;
        gesture.pointers.delete(event.pointerId);
        if (gesture.pointers.size) {
            gesture.start = { ...gesture.live };
            for (const pointer of gesture.pointers.values()) { pointer.x0 = pointer.x; pointer.y0 = pointer.y; }
            return;
        }
        const { photo, live } = gesture;
        gesture = null;
        Object.assign(photo.edit, { zoom: live.zoom, offsetX: live.offsetX, offsetY: live.offsetY });
        drawPage(photo);
        renderPanel();
    }

    // ---- reorder: hold a tile, drag it onto another --------------------------------------
    let hold = null;
    function tileDown(event) {
        const tile = event.target.closest("[data-fy-car-tile]");
        if (!tile || busy()) return;
        const id = tile.dataset.fyCarTile;
        hold = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, timer: setTimeout(() => {
            if (!hold) return;
            hold.dragging = true;
            tile.classList.add("is-lifted");
            tile.setPointerCapture?.(hold.pointerId);
            window.ValidPreferences?.haptic?.("light");
        }, LONG_PRESS_MS) };
    }
    function tileMove(event) {
        if (!hold || event.pointerId !== hold.pointerId) return;
        if (!hold.dragging) {
            if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 8) { clearTimeout(hold.timer); hold = null; }
            return;
        }
        event.preventDefault();
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-fy-car-tile]");
        for (const tile of root.querySelectorAll(".fy-car-tile.is-target")) tile.classList.remove("is-target");
        if (target && target.dataset.fyCarTile !== hold.id) target.classList.add("is-target");
    }
    function tileUp(event) {
        if (!hold || event.pointerId !== hold.pointerId) return;
        clearTimeout(hold.timer);
        const { id, dragging } = hold;
        hold = null;
        if (!dragging) return;
        event.preventDefault();
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-fy-car-tile]");
        root.querySelector(".is-lifted")?.classList.remove("is-lifted");
        if (target && target.dataset.fyCarTile !== id) move(id, target.dataset.fyCarTile);
        else renderStrip();
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
    }
    let suppressClick = false;

    // ---- closing and Next -------------------------------------------------------------------
    async function close() {
        if (busy()) return;
        if (!model.photos.length) return onClose();
        const { DRAFT_COPY, removeDrafts, saveDraft } = await import("./post-drafts.js");
        // Edits a draft opened from Drafts are its own: Delete draft, not Discard.
        const choice = await actionSheet({
            title: POST_COPY.closeTitle,
            message: DRAFT_COPY.savedWhere,
            actions: [
                { label: DRAFT_COPY.saveDraft, value: "save" },
                { label: model.opensSaved ? DRAFT_COPY.deleteDraft : POST_COPY.discard, value: "discard", role: "destructive" },
            ],
            cancelLabel: POST_COPY.keepEditing,
        });
        if (choice === "save") {
            try { await saveDraft(flow.userId, model); } catch (error) { return setMessage(error.userMessage); }
        } else if (choice === "discard") {
            if (model.draftId) {
                try { await removeDrafts([model.draftId]); } catch (_) { return setMessage(GENERIC_ERROR_MESSAGE); }
            }
        } else {
            return;
        }
        for (const photo of model.photos) releasePhoto(photo);
        model.photos = [];
        onClose();
    }

    async function next() {
        if (busy() || !model.photos.length) return;
        tool = null;
        setMessage(null);
        const { createPostStep } = await import("./post-step.js");
        await flow.show(createPostStep(flow, {
            model,
            back: () => flow.show(createCarousel(flow, { onClose, model })),
        }));
    }

    // ---- events -----------------------------------------------------------------------------
    function onClick(event) {
        if (suppressClick) return;
        const target = event.target;
        if (target.closest("[data-fy-car-close]")) return void close();
        if (target.closest("[data-fy-car-next]")) return void next();
        if (target.closest("[data-fy-car-sound-open]")) return void openSound();
        if (target.closest("[data-fy-car-sound-off]")) { model.sound = null; model.keepsSilent = true; loop.stop(); return renderSound(); }
        if (target.closest("[data-fy-car-add]")) return root.querySelector("[data-fy-car-file]").click();
        if (target.closest("[data-fy-car-message]")) return setMessage(null);
        const tile = target.closest("[data-fy-car-tile]");
        if (tile) return select(tile.dataset.fyCarTile);
        const toolId = target.closest("[data-fy-car-tool]")?.dataset.fyCarTool;
        if (toolId) return onTool(toolId);
        const crop = target.closest("[data-fy-car-crop]")?.dataset.fyCarCrop;
        if (crop) return onCrop(crop);
        const look = target.closest("[data-fy-car-look]")?.dataset.fyCarLook;
        if (look) return edit((value) => { value.look = look; });
    }

    function onKey(event) {
        // Move earlier / Move later (the iPhone's accessibility actions): Alt + arrows on a tile.
        const tile = event.target.closest?.("[data-fy-car-tile]");
        if (!tile || !event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const index = model.photos.findIndex((photo) => photo.id === tile.dataset.fyCarTile);
        const other = model.photos[index + (event.key === "ArrowLeft" ? -1 : 1)];
        if (!other) return;
        model.selectedId = tile.dataset.fyCarTile;
        move(tile.dataset.fyCarTile, other.id);
        root.querySelector(`[data-fy-car-tile="${model.selectedId}"]`)?.focus();
    }

    const onResize = () => { if (root) for (const photo of model.photos) drawPage(photo); };

    return {
        async enter(screen) {
            await editorStyles();
            screen.innerHTML = markup();
            root = screen.querySelector("[data-fy-car]");
            root.addEventListener("click", onClick);
            root.addEventListener("keydown", onKey);
            root.querySelector("[data-fy-car-file]").addEventListener("change", (event) => {
                const list = [...event.target.files];
                event.target.value = "";
                void importFiles(list);
            });
            root.addEventListener("input", (event) => {
                if (!event.target.matches("[data-fy-car-zoom]")) return;
                const value = Number(event.target.value);
                const photo = selected();
                if (!photo) return;
                photo.edit.zoom = value;
                drawPage(photo);
                root.querySelector("[data-fy-car-zoom-value]").textContent = `${value.toFixed(1)}×`;
                event.target.setAttribute("aria-valuetext", `${value.toFixed(1)} times`);
            });
            const frame = root.querySelector("[data-fy-car-frame]");
            frame.addEventListener("pointerdown", cropDown);
            frame.addEventListener("pointermove", cropMove);
            frame.addEventListener("pointerup", cropUp);
            frame.addEventListener("pointercancel", cropUp);
            const strip = root.querySelector("[data-fy-car-strip]");
            strip.addEventListener("pointerdown", tileDown);
            strip.addEventListener("pointermove", tileMove);
            strip.addEventListener("pointerup", tileUp);
            strip.addEventListener("pointercancel", tileUp);
            strip.addEventListener("contextmenu", (event) => event.preventDefault());
            window.addEventListener("resize", onResize);
            render();
            requestAnimationFrame(() => { onResize(); scrollToSelected("instant"); });
            root.querySelector("[data-fy-car-close]").focus({ preventScroll: true });
            void addRandomSound();
            if (files.length) await importFiles(files); else void playSound();
        },
        leave() {
            loop.close();
            entry?.close();
            for (const layer of layers.values()) layer.close();
            layers.clear();
            window.removeEventListener("resize", onResize);
            pageObserver?.disconnect();
            root = null;
        },
    };
}
