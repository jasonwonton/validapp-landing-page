// The Mementos page (OurDaysView.swift) and its full-screen viewer
// (PreservedMementoViewer.swift), opened from the chat room's Memento pill.
// The room hands in everything it owns (its rows, its send, its composer);
// this module keeps only the open page's state, which is dropped on close, so
// nothing here outlives a room, a sign-out or an account switch.

import { uiIcon } from "../ui-icons-more.js";

// The device calendar's day (camera/memento-day.js localLedgerDate), kept
// here so this lazy page does not split that startup module into a chunk.
export function localLedgerDate(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
const escapeHTML = (value) => String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);
const PULL_TO_REFRESH_PX = 70;

function ensureStylesheet() {
    const existing = document.querySelector("link[data-memento-days-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./days.css", import.meta.url).href;
    link.dataset.mementoDaysStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

const noon = (key) => new Date(`${key}T12:00:00`);
const startOfDay = (date) => { const day = new Date(date); day.setHours(12, 0, 0, 0); return day; };
const dayDiff = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / 86_400_000);

/** OurDaysView.availableDates: the last seven days, never before the chat began. */
export function availableDates(chatCreatedAt, now = new Date()) {
    const today = startOfDay(now);
    const weekStart = new Date(today); weekStart.setDate(weekStart.getDate() - 6);
    const created = chatCreatedAt ? startOfDay(new Date(chatCreatedAt)) : weekStart;
    const start = Number.isNaN(created.getTime()) || created < weekStart ? weekStart : created > today ? today : created;
    const dates = [];
    for (let day = new Date(start); day <= today; day.setDate(day.getDate() + 1)) dates.push(localLedgerDate(day));
    return dates;
}

/** OurDaysView.dayNumber: day one is the day the chat began. */
export function dayNumber(chatCreatedAt, key) {
    const created = chatCreatedAt ? new Date(chatCreatedAt) : null;
    if (!created || Number.isNaN(created.getTime())) return 1;
    return Math.max(1, dayDiff(created, noon(key)) + 1);
}

/** OurDaysView.lockedRevealText: while the viewer's own Memento is on its way, the gate opens with it. */
export function lockedRevealText(pending) {
    if (pending?.phase === "sending") return "Unlocks when yours sends";
    if (pending?.phase === "sent") return "Unlocking…";
    return "Add yours to reveal";
}

/**
 * The tile for one member on one day (OurDaysView.dayTile), as data.
 * @returns {{ kind: "photo" | "local" | "locked" | "take" | "placeholder", icon?: string, text?: string, status?: string, caption: string | null }}
 */
export function tileState(entry, { isViewer, isToday, locked, canTake, pending, hasImage }) {
    const caption = entry.has_posted ? null : isToday ? (isViewer ? "Still needs yours" : "Still needs theirs") : "Missed this one";
    if (hasImage) return { kind: "photo", caption };
    if (isViewer && pending) {
        const status = pending.phase === "sending" ? "Sending…" : pending.phase === "sent" ? "Sent" : "Didn't send. Retry in the chat.";
        return { kind: "local", status, caption };
    }
    if (entry.has_posted && locked) return { kind: "locked", icon: "lock-filled", text: lockedRevealText(pending), caption };
    if (isViewer && canTake) return { kind: "take", icon: "camera-filled", text: "Take yours", caption };
    if (isViewer && isToday) return { kind: "placeholder", icon: "clock-filled", text: "Yours isn't in yet", caption };
    return { kind: "placeholder", icon: isToday ? "clock-filled" : "photo-alert", text: isToday ? "Waiting on them" : "No Memento", caption };
}

/**
 * @param {HTMLDialogElement} dialog The room's empty Mementos dialog.
 * @param {object} room
 * @param {object} room.api
 * @param {string} room.userId
 * @param {string} room.chatId
 * @param {() => object | null} room.chat The chat summary (display_name, created_at).
 * @param {() => object | null} room.todayRow The room's row for today.
 * @param {Map<string, object>} room.rows The room's rows by ledger date (kept by the room).
 * @param {(row: object) => void} room.remember Stores a fetched row in the room.
 * @param {(ledgerDate: string) => object | null} room.localSend { phase, previewURL } of the viewer's own Memento.
 * @param {(ledgerDate: string) => boolean} room.sentHere Whether this device already sent that day's Memento here.
 * @param {(member: object) => string} room.displayName
 * @param {(value: string) => string} room.mediaURL
 * @param {() => void} room.takeMemento Opens the Memento camera for this chat.
 * @param {(entry: object, ledgerDate: string) => void} room.reply Puts the Memento in the composer.
 * @param {() => boolean} room.isCurrent False once the room changed.
 * @param {(error: unknown, fallback: string) => string} room.userMessage
 * @param {(options: object) => Promise<void>} [room.alert]
 * @param {{ enabled: boolean, username: string | null } | null} [room.share] the Memento share card (memento_share_card_enabled).
 */
export async function open(dialog, room) {
    await ensureStylesheet();
    if (!room.isCurrent()) return;
    page?.dispose();
    page = createPage(dialog, room);
    page.show();
}

/** The room's rows or send changed: redraw the open page. */
export function refresh() { page?.roomChanged(); }

export function close() { page?.dialog.close(); }

let page = null;

function createPage(dialog, room) {
    const state = {
        selected: localLedgerDate(),
        loading: new Set(),
        failed: new Set(),
        renewed: new Set(),
        // Today's row as this page last fetched it; the room's own row wins
        // again as soon as the room reloads it.
        today: null,
        generation: 0,
        viewer: null,
    };
    const controller = new AbortController();
    const { signal } = controller;

    const chat = () => room.chat() || {};
    const isToday = (key) => key === localLedgerDate();
    const rowFor = (key) => {
        if (isToday(key)) {
            if (state.today?.ledger_date === key) return state.today;
            if (room.todayRow()?.ledger_date === key) return room.todayRow();
        }
        return room.rows.get(key) || null;
    };
    const viewerEntry = (row) => (row?.entries || []).find((entry) => String(entry.user_id) === String(room.userId));
    const pendingFor = (key) => {
        const send = room.localSend(key);
        if (!send) return null;
        // MementoPageRows: kept until a row brings the photo.
        return viewerEntry(rowFor(key))?.image_url ? null : send;
    };
    const canTake = (row) => Boolean(row)
        && isToday(state.selected) && row.ledger_date === localLedgerDate()
        && row.viewer_is_eligible !== false && row.viewer_has_shared !== true
        && !pendingFor(row.ledger_date) && !room.sentHere(row.ledger_date);

    async function load(key, { force = false, showsErrors = true } = {}) {
        if (!force && rowFor(key)) return;
        state.loading.add(key);
        render();
        try {
            const row = await room.api.getChatDailyRow(room.userId, room.chatId, key);
            if (signal.aborted || !room.isCurrent()) return;
            if (row && (row.chat_id !== room.chatId || row.ledger_date !== key)) return;
            state.failed.delete(key);
            if (row && isToday(key)) state.today = row;
            if (row) room.remember(row);
            return row;
        } catch (error) {
            if (signal.aborted) return;
            state.failed.add(key);
            if (showsErrors && key === state.selected) void (room.alert?.({ title: "Couldn't load Mementos", message: room.userMessage(error, "Try again.") }));
        } finally {
            state.loading.delete(key);
            if (!signal.aborted) render();
        }
    }

    // OurDaysView.loadWeek, then the selected day forced without errors.
    async function loadWeek() {
        const missing = availableDates(chat().created_at).filter((key) => !rowFor(key));
        await Promise.all(missing.map((key) => load(key, { showsErrors: false })));
        if (!signal.aborted) await load(state.selected, { force: true, showsErrors: false });
    }

    function headerMarkup(key) {
        const full = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(noon(key));
        return `<div class="memento-days-title"><small>${escapeHTML(String(chat().display_name || "").toUpperCase())}</small><h2>${escapeHTML(full.toUpperCase())}</h2><small>DAY ${dayNumber(chat().created_at, key)}</small></div>`;
    }

    function stripMarkup() {
        return `<div class="memento-days-strip">${availableDates(chat().created_at).map((key) => {
            const date = noon(key);
            const row = rowFor(key);
            const selected = key === state.selected;
            const count = row && Number(row.eligible_count) > 0 ? `<span>${Number(row.posted_count || 0)}/${Number(row.eligible_count)}</span>` : `<i aria-hidden="true"></i>`;
            return `<button type="button" data-memento-date="${key}" class="${selected ? "selected" : ""}" aria-pressed="${selected}" aria-label="${escapeHTML(new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(date))}"><small>${escapeHTML(new Intl.DateTimeFormat(undefined, { weekday: "narrow" }).format(date))}</small><strong>${date.getDate()}</strong>${count}</button>`;
        }).join("")}</div>`;
    }

    function avatarMarkup(entry, name) {
        const src = room.mediaURL(entry.profile_picture_url);
        const initial = escapeHTML(name.slice(0, 1).toUpperCase() || "V");
        return `<span class="memento-days-avatar${entry.has_posted ? "" : " missing"}" aria-hidden="true">${src ? `<img src="${escapeHTML(src)}" alt="" loading="lazy" decoding="async">` : initial}${entry.has_posted ? "" : `<b>${uiIcon("close")}</b>`}</span>`;
    }

    function tileMarkup(entry, row, key) {
        const isViewer = String(entry.user_id) === String(room.userId);
        const name = room.displayName(entry);
        const src = row.view_gate_locked && !isViewer ? "" : room.mediaURL(entry.image_url);
        const pending = isViewer ? pendingFor(key) : null;
        const tile = tileState(entry, { isViewer, isToday: isToday(key), locked: row.view_gate_locked === true, canTake: canTake(row), pending, hasImage: Boolean(src) });
        let media;
        if (tile.kind === "photo") {
            media = `<button type="button" class="memento-days-photo" data-memento-open="${escapeHTML(entry.user_id)}" aria-label="${escapeHTML(`Open ${name}'s Memento full screen`)}"><img src="${escapeHTML(src)}" alt="" loading="lazy" decoding="async" data-memento-image="${escapeHTML(entry.user_id)}"></button>`;
        } else if (tile.kind === "local") {
            const preview = pending.previewURL ? `<img src="${escapeHTML(pending.previewURL)}" alt="" decoding="async"${pending.phase === "failed" ? ' class="failed"' : ""}>` : `<span class="memento-days-placeholder">${uiIcon("photo")}<small>Your Memento</small></span>`;
            media = `<div class="memento-days-local" role="img" aria-label="${escapeHTML(`Your Memento. ${tile.status}`)}">${preview}<span class="memento-days-local-status" aria-hidden="true">${escapeHTML(tile.status)}</span></div>`;
        } else if (tile.kind === "take") {
            media = `<button type="button" class="memento-days-placeholder take" data-memento-take aria-label="Take your Memento">${uiIcon(tile.icon)}<small>${escapeHTML(tile.text)}</small></button>`;
        } else {
            media = `<span class="memento-days-placeholder">${uiIcon(tile.icon)}<small>${escapeHTML(tile.text)}</small></span>`;
        }
        const send = entry.has_posted && src ? `<button type="button" class="memento-days-send" data-memento-reply="${escapeHTML(entry.user_id)}" aria-label="${escapeHTML(`Send a message about ${name}'s Memento`)}">${uiIcon("paperplane")}</button>` : "";
        return `<article class="memento-days-tile${entry.has_posted ? "" : " missing"}" data-memento-tile="${escapeHTML(entry.user_id)}"><div class="memento-days-media">${media}</div><footer>${avatarMarkup(entry, name)}<span class="memento-days-name"><strong>${escapeHTML(name)}</strong>${tile.caption ? `<small>${escapeHTML(tile.caption)}</small>` : ""}</span>${send}</footer></article>`;
    }

    function contentMarkup() {
        const key = state.selected;
        const row = rowFor(key);
        if (!row && state.loading.has(key)) return `<div class="memento-days-empty" role="status"><span class="memento-days-spinner" aria-hidden="true"></span><p>Opening this page…</p></div>`;
        if (!row) return `<div class="memento-days-empty">${uiIcon("memento")}<strong>Page unavailable</strong><p>Pull down to try loading this date again.</p></div>`;
        const entries = row.entries || [];
        const lock = row.view_gate_locked === true ? `<span class="memento-days-lock">${uiIcon("lock-filled")}${escapeHTML(lockedRevealText(pendingFor(key)))}</span>` : "";
        const take = canTake(row) ? `<button type="button" class="memento-days-capture" data-memento-take aria-describedby="mementoDaysCaptureHint"><img src="../assets/app/memento-camera.webp" alt="" width="24" height="24" decoding="async"><span>Take a Memento</span></button><span class="visually-hidden" id="mementoDaysCaptureHint">Opens the camera to share a photo with this chat</span>` : "";
        const body = entries.length
            ? `<div class="memento-days-grid">${entries.map((entry) => tileMarkup(entry, row, key)).join("")}</div>`
            : `<div class="memento-days-empty">${uiIcon("calendar-clock")}<strong>No page yet</strong><p>This chat had not started on this day.</p></div>`;
        return `<section class="memento-days-page"><div class="memento-days-count"><span>${Number(row.posted_count || 0)} OF ${Number(row.eligible_count || 0)} CAPTURED</span>${lock}</div>${take}${body}</section>`;
    }

    function render() {
        if (!dialog.open || signal.aborted) return;
        if (!room.isCurrent()) { dialog.close(); return; }
        const scroller = dialog.querySelector(".memento-days-scroll");
        const top = scroller?.scrollTop || 0;
        const stripScroll = dialog.querySelector(".memento-days-strip")?.scrollLeft;
        const focused = document.activeElement && dialog.contains(document.activeElement) ? focusKey(document.activeElement) : null;
        dialog.querySelector(".memento-days-body").innerHTML = `${headerMarkup(state.selected)}${stripMarkup()}${contentMarkup()}`;
        if (scroller) scroller.scrollTop = top;
        const strip = dialog.querySelector(".memento-days-strip");
        if (stripScroll != null) strip.scrollLeft = stripScroll;
        else strip.querySelector(".selected")?.scrollIntoView({ block: "nearest", inline: "end" });
        if (focused) dialog.querySelector(focused)?.focus({ preventScroll: true });
        state.viewer?.sync();
    }

    function focusKey(node) {
        for (const attribute of ["data-memento-date", "data-memento-open", "data-memento-reply"]) {
            if (node.hasAttribute(attribute)) return `[${attribute}="${CSS.escape(node.getAttribute(attribute))}"]`;
        }
        if (node.hasAttribute("data-memento-take")) return "[data-memento-take]";
        return null;
    }

    function galleryEntries(key) {
        const row = rowFor(key);
        return (row?.entries || []).filter(entry => (!row.view_gate_locked || String(entry.user_id) === String(room.userId))
            && room.mediaURL(entry.image_url));
    }

    // Try automatic renewal once per photo. Only a tap may request another attempt.
    function renew(key, userId, manual = false) {
        const marker = `${key}:${userId}`;
        if (state.loading.has(key) || (!manual && state.renewed.has(marker))) return;
        if (signal.aborted || !room.isCurrent()) return;
        state.renewed.add(marker);
        void load(key, { force: true, showsErrors: false });
    }

    function takeMemento() {
        dialog.close();
        room.takeMemento();
    }

    function reply(userId, key) {
        const entry = (rowFor(key)?.entries || []).find((item) => String(item.user_id) === String(userId));
        if (!entry?.entry_id) return;
        dialog.close();
        room.reply(entry, key);
    }

    dialog.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (!target || !dialog.contains(target)) return;
        if (target.matches("[data-close-memento-gallery]")) return dialog.close();
        if (target.dataset.mementoDate) {
            state.selected = target.dataset.mementoDate;
            render();
            return void load(state.selected);
        }
        if (target.matches("[data-memento-take]")) return takeMemento();
        if (target.dataset.mementoReply) return reply(target.dataset.mementoReply, state.selected);
        if (target.dataset.mementoOpen) return openViewer(target.dataset.mementoOpen, state.selected);
    }, { signal });
    dialog.addEventListener("error", (event) => {
        const image = event.target;
        if (image?.dataset?.mementoImage) renew(state.selected, image.dataset.mementoImage);
    }, { capture: true, signal });
    dialog.addEventListener("close", () => dispose(), { signal });

    // .refreshable: a pull down from the top loads the selected day again.
    let pullStart = null;
    dialog.addEventListener("touchstart", (event) => {
        const scroller = dialog.querySelector(".memento-days-scroll");
        pullStart = scroller && scroller.scrollTop <= 0 && !state.viewer ? event.touches[0].clientY : null;
    }, { passive: true, signal });
    dialog.addEventListener("touchend", (event) => {
        if (pullStart == null) return;
        const distance = event.changedTouches[0].clientY - pullStart;
        pullStart = null;
        if (distance > PULL_TO_REFRESH_PX) void load(state.selected, { force: true });
    }, { passive: true, signal });

    function openViewer(userId, key) {
        state.viewer?.close();
        state.viewer = createViewer({ dialog, room, key, userId, entries: () => galleryEntries(key), chatName: chat().display_name || "", renew, reply, onClose: () => { state.viewer = null; } });
    }

    function dispose() {
        if (signal.aborted) return;
        state.viewer?.close();
        controller.abort();
        dialog.replaceChildren();
        if (page?.dialog === dialog) page = null;
    }

    return {
        dialog,
        render,
        roomChanged() { state.today = null; render(); },
        dispose: () => { if (dialog.open) dialog.close(); dispose(); },
        show() {
            dialog.innerHTML = `<div class="memento-days-sheet-inner"><header class="memento-days-bar"><button type="button" data-close-memento-gallery>Close</button><strong>Mementos</strong><span aria-hidden="true"></span></header><div class="memento-days-scroll"><div class="memento-days-body"></div></div></div>`;
            if (!dialog.open) dialog.showModal();
            render();
            void loadWeek();
        },
    };
}

// PreservedMementoViewer: the day's photos one at a time, paged sideways.
function createViewer({ dialog, room, key, userId, entries, chatName, renew, reply, onClose }) {
    const viewer = document.createElement("dialog");
    viewer.className = "memento-days-viewer";
    viewer.setAttribute("aria-label", "Memento");
    let selected = String(userId);
    const controller = new AbortController();
    const { signal } = controller;
    const dateLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(noon(key));

    function list() { return entries(); }
    function index() { return Math.max(0, list().findIndex((entry) => String(entry.user_id) === selected)); }

    function render() {
        const items = list();
        if (!items.length) return;
        if (!items.some((entry) => String(entry.user_id) === selected)) selected = String(items[0].user_id);
        const current = items[index()];
        const name = room.displayName(current);
        const avatar = room.mediaURL(current.profile_picture_url);
        shareRow?.then(row => row?.destroy());
        viewer.innerHTML = `<header>${items.length > 1 ? `<span class="memento-days-viewer-count">${index() + 1} of ${items.length}</span>` : "<span></span>"}<button type="button" data-viewer-close aria-label="Close full-screen Memento">${uiIcon("close")}</button></header><div class="memento-days-pager" tabindex="0" aria-roledescription="carousel">${items.map((entry) => {
            const src = room.mediaURL(entry.image_url);
            return `<figure data-viewer-page="${escapeHTML(entry.user_id)}" aria-label="${escapeHTML(room.displayName(entry))}">${src ? `<img src="${escapeHTML(src)}" alt="${escapeHTML(`${room.displayName(entry)}'s Memento`)}" decoding="async" data-viewer-image="${escapeHTML(entry.user_id)}">` : `<div class="memento-days-viewer-missing">${uiIcon("photo")}<strong>Photo unavailable</strong><p>Close and reopen this Memento to try again.</p></div>`}</figure>`;
        }).join("")}</div><footer><span class="memento-days-viewer-avatar" aria-hidden="true">${avatar ? `<img src="${escapeHTML(avatar)}" alt="">` : escapeHTML(name.slice(0, 1).toUpperCase())}</span><span class="memento-days-viewer-name"><strong>${escapeHTML(name)}</strong><small>${escapeHTML(`${chatName} · ${dateLabel}`)}</small></span><button type="button" class="memento-days-viewer-send" data-viewer-send aria-label="${escapeHTML(`Send a message about ${name}'s Memento`)}">${uiIcon("paperplane")}<span>Send</span></button></footer><div class="memento-days-viewer-share" data-viewer-share></div>`;
        shareRow = null;
        mountShare();
        scrollToSelected("instant");
    }

    // ViewerMementoShareBar: scoped to the photo on screen, remade on a page change.
    let shareRow = null;
    let shareFor = null;
    function mountShare() {
        const host = viewer.querySelector("[data-viewer-share]");
        const entry = list()[index()];
        if (!host || !room.share?.enabled || !entry?.has_posted || !room.mediaURL(entry.image_url)
            || !viewer.querySelector(`[data-viewer-image="${CSS.escape(selected)}"]`)) {
            shareRow?.then((row) => row?.destroy());
            shareRow = null; shareFor = null;
            if (host) host.innerHTML = "";
            return;
        }
        if (shareFor === String(entry.user_id) && shareRow) return;
        shareRow?.then((row) => row?.destroy());
        shareFor = String(entry.user_id);
        const mounting = import("./share.js").then(({ mountShareRow }) => (signal.aborted || shareRow !== mounting ? null : mountShareRow({
            host, api: room.api, userId: room.userId, username: room.share.username,
            isCurrent: () => !signal.aborted && dialog.open && viewer.open && room.isCurrent() && shareRow === mounting,
            source: {
                ownerId: String(entry.user_id), ledgerDate: key,
                primaryURL: room.mediaURL(entry.image_url), swappedURL: room.mediaURL(entry.swapped_image_url) || null,
                postedAt: entry.published_at || null, tag: entry.memento_time || null,
            },
        }))).catch(() => null);
        shareRow = mounting;
    }

    function scrollToSelected(behavior = "smooth") {
        const page = viewer.querySelector(`[data-viewer-page="${CSS.escape(selected)}"]`);
        const pager = viewer.querySelector(".memento-days-pager");
        if (page && pager) pager.scrollTo({ left: page.offsetLeft, behavior });
    }

    function updateChrome() {
        const items = list();
        const current = items[index()];
        if (!current) return;
        const name = room.displayName(current);
        const avatar = room.mediaURL(current.profile_picture_url);
        const count = viewer.querySelector(".memento-days-viewer-count");
        if (count) count.textContent = `${index() + 1} of ${items.length}`;
        viewer.querySelector(".memento-days-viewer-name strong").textContent = name;
        viewer.querySelector(".memento-days-viewer-avatar").innerHTML = avatar ? `<img src="${escapeHTML(avatar)}" alt="">` : escapeHTML(name.slice(0, 1).toUpperCase());
        viewer.querySelector("[data-viewer-send]").setAttribute("aria-label", `Send a message about ${name}'s Memento`);
        mountShare();
    }

    function step(delta) {
        const items = list();
        const next = items[index() + delta];
        if (!next) return;
        selected = String(next.user_id);
        scrollToSelected();
        updateChrome();
    }

    viewer.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (!target) return;
        if (target.matches("[data-viewer-close]")) return viewer.close();
        if (target.dataset.retryMemento) return renew(key, target.dataset.retryMemento, true);
        if (target.matches("[data-viewer-send]")) { const id = selected; viewer.close(); return reply(id, key); }
    }, { signal });
    viewer.addEventListener("keydown", (event) => {
        if (event.key === "ArrowRight") { event.preventDefault(); step(1); }
        if (event.key === "ArrowLeft") { event.preventDefault(); step(-1); }
    }, { signal });
    viewer.addEventListener("scroll", (event) => {
        const pager = event.target;
        if (!pager.classList?.contains("memento-days-pager") || !pager.clientWidth) return;
        const page = list()[Math.round(pager.scrollLeft / pager.clientWidth)];
        if (page && String(page.user_id) !== selected) { selected = String(page.user_id); updateChrome(); }
    }, { capture: true, passive: true, signal });
    viewer.addEventListener("error", (event) => {
        const id = event.target?.dataset?.viewerImage;
        if (!id || !viewer.open) return;
        const figure = event.target.closest("figure");
        figure.innerHTML = `<div class="memento-days-viewer-missing" role="status">${uiIcon("photo-alert")}<strong>Photo unavailable</strong>
            <button type="button" data-retry-memento="${escapeHTML(id)}">Retry</button></div>`;
        if (selected === id) mountShare();
        renew(key, id);
    }, { capture: true, signal });
    // .mediaSwipeDownToClose: a drag down closes; sideways stays the pager's.
    let drag = null;
    viewer.addEventListener("pointerdown", (event) => {
        if (event.target.closest("button")) return;
        drag = { x: event.clientX, y: event.clientY };
    }, { signal });
    viewer.addEventListener("pointerup", (event) => {
        if (!drag) return;
        const dy = event.clientY - drag.y;
        const dx = Math.abs(event.clientX - drag.x);
        drag = null;
        if (dy > 90 && dy > dx * 1.5) viewer.close();
    }, { signal });
    viewer.addEventListener("pointercancel", () => { drag = null; }, { signal });
    viewer.addEventListener("close", () => {
        controller.abort();
        shareRow?.then((row) => row?.destroy());
        shareRow = null;
        viewer.remove();
        onClose();
        dialog.querySelector(`[data-memento-open="${CSS.escape(String(userId))}"]`)?.focus({ preventScroll: true });
    }, { signal });

    dialog.append(viewer);
    render();
    viewer.showModal();
    scrollToSelected("instant");
    viewer.querySelector(".memento-days-pager")?.focus({ preventScroll: true });

    return {
        close: () => { if (viewer.open) viewer.close(); },
        // A refreshed row (signed URLs renewed) redraws the pages it still has.
        sync() {
            if (signal.aborted) return;
            if (!list().some(entry => String(entry.user_id) === selected)) return viewer.close();
            render();
        },
    };
}
