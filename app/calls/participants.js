import { uiIcon } from "../ui-icons-more.js";
import { confirmSheet } from "../ui-dialogs.js";
import { confirmBlock, PERSON_SAFETY_COPY, SAFETY_FLOWS_UNAVAILABLE } from "../safety/person-safety.js";
import { COPY as FRIENDS_COPY } from "../friends/model.js";
import { callIcon, pinIcon } from "./layout.js";

// LiveKit identities are signed server user IDs. A display name, room SID
// or invitation alone must never identify the target of a safety action.
const userIdentity = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

// CallParticipantListView's signs, beside the status text.
const SIGNS = [
    ["speaking", "Speaking", callIcon("speaking")],
    ["muted", "Muted", uiIcon("mic-off")],
    ["poor", "Poor connection", callIcon("poor")],
];

export function openConnectedPeople({ api, viewer, callId, room, current, getConfig, getFriends, faces, pins, isPoor, canRemove, leave, removed, onClose }) {
    const sheet = document.createElement("dialog");
    sheet.className = "ui-sheet call-roster";
    sheet.setAttribute("aria-label", "Connected people");
    sheet.innerHTML = `<div class="ui-sheet-content">
        <header><h2>Connected people</h2><button type="button" data-done>Done</button></header>
        <div class="call-roster-list"></div>
        <p role="status" hidden></p>
        <button type="button" class="danger-button" data-leave>${uiIcon("hangup")}Leave call</button>
    </div>`;
    const list = sheet.querySelector(".call-roster-list");
    const status = sheet.querySelector("[role=status]");
    const rows = new Map();
    const open = () => sheet.open && current();
    let pending;
    const connected = person => open() && (person === room.localParticipant || room.remoteParticipants.get(person.identity) === person);
    const actionable = person => person !== room.localParticipant && userIdentity.test(person.identity)
        && person.identity.toLowerCase() !== viewer.toLowerCase();
    function close() {
        pending?.controller.abort();
        sheet.close();
        sheet.remove();
        rows.clear();
        onClose(sheet);
    }
    function message(text) {
        status.textContent = text;
        status.hidden = !text;
    }

    async function act(kind, person, name) {
        if (pending || !connected(person) || !actionable(person)) return;
        const controller = new AbortController();
        const { signal } = controller;
        pending = { controller, person };
        const valid = () => !signal.aborted && connected(person);
        const id = person.identity;
        const first = name.split(/\s+/)[0];
        message("");
        refresh();
        try {
            if (kind === "remove") {
                if (!canRemove() || !await confirmSheet({
                    signal, title: `Remove ${name}?`, message: "They'll be disconnected and won't be able to rejoin this call.",
                    confirmLabel: "Remove from call", destructive: true,
                })) return;
                if (!valid() || !canRemove()) return;
                const result = await api.removeCallParticipant(viewer, callId, id);
                // Media can drop before DELETE answers. Only the server decides
                // if the room has ended for the host as well.
                if (current()) removed(result);
            } else if (kind === "block") {
                if (!await confirmBlock(first, { signal }) || !valid()) return;
                await api.blockUser(viewer, id);
                if (current()) leave();
            } else if (kind === "unfriend") {
                // Unlike a report or a block, this stays in the call.
                const people = await getFriends?.();
                if (!people || !valid()) return;
                const result = await people.flows.unfriend({ user_id: id }, { name: first, signal });
                if (open() && result.message) message(result.message);
            } else {
                const safety = await import("../safety/index.js").catch(() => null);
                if (!valid()) return;
                if (!safety) return message(SAFETY_FLOWS_UNAVAILABLE);
                await safety.reportPerson({
                    api, signal, onReported: leave, viewerId: viewer, reportedUserId: id, firstName: first,
                    photosEnabled: getConfig()?.enable_report_photos === true,
                });
            }
        } catch {
            if (valid()) message("Couldn’t complete this request. Try again.");
        } finally {
            pending = null;
            if (open()) refresh();
        }
    }

    // PersonActionsSheet.load: Remove friend shows once they're known to be
    // one. A call says who they are but not their username, so that is read first.
    async function offerUnfriend(person, button) {
        try {
            const store = (await getFriends?.())?.store;
            if (!store) return;
            const id = person.identity;
            if (!store.relation(id)) await store.readCard({ user_id: id }, async userId => (await api.getProfile(userId))?.username);
            if (!store.relation(id)) await store.loadAllFriends();
            button.hidden = store.relation(id) !== "added";
        } catch { /* Not known: no Remove friend. */ }
    }

    function makeRow(person) {
        const row = document.createElement("div");
        row.className = "call-roster-person";
        row.innerHTML = `<b class="call-participant-avatar" aria-hidden="true"></b>
            <div><strong></strong><small></small></div>
            <span class="call-roster-signs">${SIGNS.map(([sign, label, icon]) => `<i role="img" aria-label="${label}" data-sign="${sign}" hidden>${icon}</i>`).join("")}</span>
            <button type="button" class="call-roster-pin" hidden>${pinIcon}</button>
            <button type="button" class="call-roster-more" aria-expanded="false">${uiIcon("more")}</button>
            <div class="call-roster-actions" hidden></div>`;
        const name = person === room.localParticipant ? "You" : person.name?.trim() || "Student";
        row.querySelector("strong").textContent = name;
        const more = row.querySelector(".call-roster-more"), pin = row.querySelector(".call-roster-pin");
        const item = { row, pin, state: row.querySelector("small"), face: row.querySelector("b"), name };
        item.signs = Object.fromEntries(SIGNS.map(([sign]) => [sign, row.querySelector(`[data-sign=${sign}]`)]));
        pin.addEventListener("click", () => { pins.toggle(person); refresh(); });
        if (!actionable(person)) {
            more.remove();
            return item;
        }
        more.setAttribute("aria-label", "More actions for " + name);
        const actions = row.lastElementChild;
        function expand(value) {
            actions.hidden = !value;
            more.setAttribute("aria-expanded", String(value));
        }
        more.addEventListener("click", () => {
            for (const item of rows.values()) if (item.row !== row) item.expand?.(false);
            expand(actions.hidden);
            if (!actions.hidden) void offerUnfriend(person, actions.querySelector("[data-unfriend]"));
        });
        for (const [kind, label] of [["remove", "Remove from call"], ["unfriend", FRIENDS_COPY.removeFriend], ["report", PERSON_SAFETY_COPY.report], ["block", PERSON_SAFETY_COPY.block]]) {
            if (kind === "remove" && !canRemove()) continue;
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            if (kind === "unfriend") button.hidden = button.dataset.unfriend = true;
            button.addEventListener("click", () => {
                expand(false);
                more.focus({ preventScroll: true });
                void act(kind, person, name);
            });
            actions.append(button);
        }
        return Object.assign(item, { more, expand });
    }

    function refresh() {
        if (!open()) return close();
        for (const [person, item] of rows) {
            if (connected(person)) continue;
            if (pending?.person === person) pending.controller.abort();
            item.row.remove();
            rows.delete(person);
        }
        for (const person of [room.localParticipant, ...room.remoteParticipants.values()]) {
            if (!connected(person)) continue;
            if (!rows.has(person)) {
                const item = makeRow(person);
                rows.set(person, item);
                list.append(item.row);
            }
            const item = rows.get(person);
            if (item.more) item.more.disabled = !!pending;
            faces.paint(item.face, person === room.localParticipant ? viewer : person.identity, item.name);
            const mic = person.isMicrophoneEnabled ? "Mic on" : "Muted";
            const camera = person.isCameraEnabled ? "Camera on" : "Camera off";
            const label = person.isSpeaking ? "Speaking" : mic + " · " + camera;
            if (item.state.textContent !== label) item.state.textContent = label;
            item.signs.speaking.hidden = !person.isSpeaking;
            item.signs.muted.hidden = Boolean(person.isMicrophoneEnabled);
            item.signs.poor.hidden = !isPoor(person);
            const pinned = pins.has(person);
            item.pin.hidden = person === room.localParticipant || !pins.available();
            item.pin.setAttribute("aria-label", (pinned ? "Unpin " : "Pin ") + item.name);
            item.pin.setAttribute("aria-pressed", String(pinned));
        }
    }

    sheet.addEventListener("close", close, { once: true });
    sheet.querySelector("[data-done]").addEventListener("click", close);
    sheet.querySelector("[data-leave]").addEventListener("click", leave);
    document.body.append(sheet);
    sheet.showModal();
    refresh();
    return { close, refresh, open, sheet };
}
