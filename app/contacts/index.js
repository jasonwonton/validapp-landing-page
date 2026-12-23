// Contacts on the web: one flow behind every Choose Friends button (Play, a
// round's end, Friends, New Chat, Send To, Settings), and the Contacts screen
// (./screen.js). Chrome on Android has the only contact picker that works, and
// opens it only straight from a tap: app.js calls it there and hands the
// answer over, so this module may load beside it.
//
//   ask      once per account: why, the upload note, Choose Friends
//   picks    their names at once, then who is on Valid (Add) and everyone else (Invite)
//
// Closing the picker says nothing. Numbers stay in memory for this tab and
// account; nothing here stores, logs or shows one.

import { createFeatureRequest } from "../feature-request.js";
import { connectAdds } from "./adds.js";
import { inviteByText } from "./invite.js";
import { COPY, addPicks, pendingRows, phoneKey, readSettings, sortPicks } from "./model.js";
import { createContactsScreen } from "./screen.js";
import { ensureContactsStylesheet } from "./stylesheet.js";
import { uploadContacts } from "./upload.js";
import {
    askMarkup, escapeHTML, friendRowMarkup, invitePillMarkup, inviteRowMarkup, noPickerMarkup, picksFrameMarkup, rewardMarkup,
    sectionMarkup, statusMarkup,
} from "./view.js";

/** Past this many the server finishes an upload after it has answered. */
const ANSWERED_AT_ONCE = 250;

/**
 * @param {object} host app.js's side (contactsHost)
 * @param {() => object} host.getAPI
 * @param {boolean} host.demoMode
 * @param {() => string|null} host.userId
 * @param {() => (() => boolean)} host.scope whether the same account is still signed in
 * @param {() => object} host.config
 * @param {() => boolean} host.pickerSupported
 * @param {() => Promise<{ contacts?: object[], error?: Error }>} host.pick opens the picker; call it inside the tap
 * @param {(selected: object[]) => object} host.payload play-choices contactUploadPayload
 * @param {(rows: object[]) => void} host.arrived the account's contacts as the server has them now
 * @param {(numbers: [string, string][]) => void} host.rememberNumbers [hash, number] picked in this tab
 */
export function createContacts(host) {
    const request = createFeatureRequest({ getAPI: host.getAPI, demoMode: host.demoMode, loadDemo: () => import("./demo.js") });
    let sheet = null; // { dialog, step, controls, adds, closed }
    let picks = noPicks();

    function noPicks() {
        // hashes: number → the server's hash ("" for one it didn't keep). sorted: null until the server answers.
        // sending: the upload request on its way.
        return { people: [], hashes: new Map(), sorted: null, placed: new Set(), invited: new Set(), running: false, sending: null, error: null };
    }

    const isBlocked = (id) => host.blockedIds().includes(String(id));
    const reward = () => rewardMarkup(host.inviteStatus());

    // MARK: - The sheet

    function openSheet() {
        if (sheet) return sheet;
        const dialog = document.createElement("dialog");
        dialog.id = "contactsSheet";
        dialog.className = "ui-sheet contacts-sheet";
        dialog.setAttribute("aria-labelledby", "contactsSheetTitle");
        let closed;
        const current = host.scope();
        const own = sheet = { dialog, step: null, controls: new AbortController(), adds: null, closed: new Promise((resolve) => { closed = resolve; }) };
        dialog.addEventListener("click", onClick);
        dialog.addEventListener("close", () => {
            own.controls.abort();
            if (sheet === own) sheet = null;
            dialog.remove();
            // Still uploading, or it failed: the picks stay for the next Choose Friends.
            if (!picks.running && !picks.error) picks = noPicks();
            closed();
            if (current()) host.closed();
        }, { once: true });
        document.body.append(dialog);
        return own;
    }

    function show(step, markup) {
        const own = openSheet();
        const changed = own.step !== step;
        own.step = step;
        own.dialog.dataset.step = step;
        if (changed) own.dialog.innerHTML = markup();
        if (!own.dialog.open) own.dialog.showModal();
        if (changed) own.dialog.querySelector("h2").focus({ preventScroll: true });
        return own;
    }

    const showAsk = () => show("ask", () => askMarkup({ note: host.config()?.contacts_upload_disclosure_text }));

    async function showNoPicker(current) {
        const chromeHref = await host.chromeHref();
        if (!current()) return;
        show("no-picker", () => noPickerMarkup({ chromeHref, reward: chromeHref ? "" : reward() }));
        if (!chromeHref) void host.refreshInviteStatus(() => sheet?.step === "no-picker");
    }

    function onClick(event) {
        if (event.target === sheet?.dialog) {
            // The dimmed backdrop is the dialog itself, outside its box.
            const box = sheet.dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) sheet.dialog.close();
            return;
        }
        const add = event.target.closest("[data-contacts-add]");
        if (add) return void sheet.adds?.act(add.dataset.personId, add.dataset.contactsAdd);
        const invite = event.target.closest("[data-contacts-invite]");
        if (invite) return void invitePick(invite);
        const action = event.target.closest("[data-contacts-action]")?.dataset.contactsAction;
        if (action === "choose") {
            const current = host.scope();
            host.explained();
            void take(host.pick(), current);
        } else if (action === "retry") void upload();
        else if (action === "invite-friends") void shareInvite(event.target.closest("button"));
        else if (action === "done" || action === "not-now") sheet.dialog.close();
    }

    async function shareInvite(button) {
        if (await host.shareInvite({ surface: "contact_row", button })) sheet?.dialog.close();
    }

    // MARK: - Choose Friends

    /**
     * Every Choose Friends button; answers when its sheet has closed.
     * `picking`: the picker already open from that tap (explained before).
     */
    async function open({ picking = null } = {}) {
        const current = host.scope();
        const styles = ensureContactsStylesheet();
        if (picking) await take(picking, current);
        else {
            await styles;
            if (!current()) return;
            if (host.pickerSupported()) showAsk(); else await showNoPicker(current);
        }
        return sheet?.closed;
    }

    async function take(picking, current) {
        const { contacts = [], error } = await picking;
        if (!current()) return;
        await ensureContactsStylesheet();
        if (!current()) return;
        if (error) {
            // Closed, or a second tap while it is open: nothing to say.
            if (["AbortError", "InvalidStateError"].includes(error.name)) return;
            return showNoPicker(current);
        }
        const payload = host.payload(contacts);
        if (!payload.contacts.length) {
            if (payload.unusableNumbers) host.showToast(COPY.noNumbers);
            return;
        }
        picks.people = addPicks(picks.people, payload);
        show("picks", picksFrameMarkup);
        connectFriends();
        void upload();
    }

    function connectFriends() {
        const own = sheet, current = host.scope();
        if (own.connecting) return;
        own.connecting = true;
        void connectAdds(host, {
            signal: own.controls.signal, current: () => current() && sheet === own,
            find: (id) => picks.sorted?.onValid.find((friend) => friend.id === id), refresh: renderPills,
        }).then((adds) => { own.adds = adds; renderPills(); }).catch(() => null);
    }

    /** Uploads whatever the server doesn't have yet (picks made meanwhile too), then asks it who is on Valid. */
    async function upload() {
        const mine = picks, userId = host.userId(), signedIn = host.scope(), api = host.getAPI();
        // Over, too, once these picks are let go: the switch went off.
        const current = () => signedIn() && mine === picks;
        if (mine.running) return render();
        mine.running = true;
        mine.error = null;
        render();
        try {
            let sent = 0;
            for (let rows; (rows = pendingRows(mine.people, mine.hashes)).length;) {
                mine.sending = uploadContacts(api, userId, rows, { current, wait: host.demoMode ? 0 : 1000 });
                const { hashes, error } = await mine.sending;
                if (!current()) return;
                for (const [phone, hash] of hashes) mine.hashes.set(phone, hash);
                host.rememberNumbers(hashes.map(([phone, hash]) => [hash, phone]));
                if (error) throw error;
                sent = Math.max(sent, rows.length);
                for (const row of rows) if (!mine.hashes.has(phoneKey(row.phone_number))) mine.hashes.set(phoneKey(row.phone_number), "");
            }
            if (sent > ANSWERED_AT_ONCE) await new Promise((resolve) => setTimeout(resolve, 1200));
            const [rows] = await Promise.all([api.getAllContacts(userId), host.loadBlocks()]);
            if (!current()) return;
            host.arrived(rows);
            mine.sorted = sortPicks({ people: mine.people, hashes: mine.hashes, rows, userId, isBlocked });
            mine.placed = new Set(mine.people.map((person) => person.id));
        } catch (error) {
            if (current()) mine.error = error;
        } finally {
            mine.running = false;
            if (current()) {
                render();
                // Picked while the list was being read.
                if (!mine.error && pendingRows(mine.people, mine.hashes).length) void upload();
                else if (!sheet) {
                    if (mine.error) host.showToast(COPY.failed);
                    else picks = noPicks();
                }
            }
        }
    }

    // MARK: - Drawing the picks

    function friendRow(friend) {
        return friendRowMarkup(friend, { avatar: host.assetURL(friend.avatar), pill: sheet?.adds?.markup(friend) || "" });
    }

    function inviteRow(person, invites = true) {
        return inviteRowMarkup({ id: person.id, name: person.name, invited: picks.invited.has(person.id), invites });
    }

    function render() {
        if (sheet?.step !== "picks") return;
        const { dialog } = sheet;
        const phase = picks.running ? "checking" : picks.error ? "failed" : "done";
        const status = dialog.querySelector("[data-contacts-status]");
        const limited = picks.error?.detail?.code === "contacts_rate_limited" && picks.error.detail.message;
        status.innerHTML = statusMarkup({ phase, message: limited || "" });
        dialog.dataset.phase = phase;
        const sorted = picks.sorted || { onValid: [], others: [] };
        const waiting = picks.people.filter((person) => !picks.placed.has(person.id));
        const list = dialog.querySelector("[data-contacts-list]");
        const top = list.scrollTop;
        // Past the daily limit nobody more is checked: they join the others, with Invite.
        list.innerHTML = sectionMarkup("", limited ? [] : waiting.map((person) => inviteRow(person, false)))
            + sectionMarkup(sorted.onValid.length ? `${COPY.onValid} (${sorted.onValid.length})` : "", sorted.onValid.map(friendRow))
            + sectionMarkup(COPY.inviteFriends, [...(limited ? waiting : []), ...sorted.others].map((person) => inviteRow(person)));
        list.scrollTop = top;
        if (phase === "done" && sorted.onValid.length) {
            status.innerHTML = `<span class="visually-hidden">${escapeHTML(`${COPY.onValid} (${sorted.onValid.length})`)}</span>`;
        }
    }

    /** Only the pills change after an Add, so nothing being read or tapped is redrawn. */
    function renderPills() {
        if (sheet?.step !== "picks" || !picks.sorted) return;
        for (const friend of picks.sorted.onValid) {
            replaceTrailing(sheet.dialog.querySelector(`[data-key="friend-${CSS.escape(friend.id)}"]`), sheet.adds?.markup(friend) || "");
        }
    }

    // MARK: - Invite

    async function invitePick(button) {
        const person = [...(picks.sorted?.others || []), ...picks.people].find((item) => item.id === button.dataset.contactsInvite);
        if (!person) return;
        const mine = picks;
        await invite(button, { phone: person.phones[0], row: person.row, done: () => mine.invited.add(person.id) });
    }

    /** One Invite: Messages to that person when this tab holds the number and the device has Messages, else the invite share. */
    async function invite(button, { phone, row = null, done }) {
        const current = host.scope();
        const name = button.getAttribute("aria-label").slice(COPY.invite.length + 1);
        const invited = () => {
            if (!current()) return;
            done();
            if (row) host.invited(row);
            void host.refreshInviteStatus();
            if (button.isConnected) replaceTrailing(button.closest("li"), invitePillMarkup({ invited: true, name }));
        };
        if (!phone || !(host.apple || host.android)) {
            if (await host.shareInvite({ surface: "contact_row", button })) invited();
            return;
        }
        button.disabled = true;
        try {
            const { opened } = await inviteByText(host, { phone, current });
            button.disabled = false;
            if (await opened) invited();
        } catch (error) {
            if (current() && error?.name !== "AbortError") host.showToast(host.userMessage(error, "Couldn't create your invite link. Please try again."));
        } finally {
            button.disabled = false;
        }
    }

    // MARK: - Settings > Contacts

    const settings = {
        async read() { return readSettings(await request(`/users/${encodeURIComponent(host.userId())}/contact-settings`)); },
        async write(enabled) {
            const save = async () => readSettings(await request(`/users/${encodeURIComponent(host.userId())}/contact-settings`, {
                method: "PUT", body: JSON.stringify({ web_contacts_enabled: enabled }),
            }));
            return enabled ? save() : letGo(save);
        },
    };

    /**
     * The switch goes off. Nothing more is uploaded, and the request already on
     * its way ends first: the server marks its people as picked, so it has to
     * hear "off" after them.
     */
    async function letGo(save) {
        const before = picks, running = before.running, current = host.scope();
        picks = noPicks();
        await before.sending;
        try {
            return await save();
        } catch (error) {
            // Still on: what was uploading goes on.
            if (current() && !picks.people.length) {
                picks = before;
                if (running) void upload();
            }
            throw error;
        }
    }

    const screen = createContactsScreen(host, { settings, invite, isBlocked, reward, replaceTrailing });

    /** The account left (signed out or switched): nothing of it stays. */
    function reset() {
        picks = noPicks();
        sheet?.dialog.close();
        screen.reset();
    }

    return {
        open, reset, openScreen: screen.open,
        /** app.js read the invite status again. */
        renderReward() {
            const markup = reward();
            for (const card of document.querySelectorAll(":is(#contactsSheet, #contactsScreen) .invite-reward-card")) card.outerHTML = markup;
            screen.render();
        },
    };
}

function replaceTrailing(row, markup) {
    if (!row) return;
    const now = row.children[1];
    const next = document.createElement("template");
    next.innerHTML = markup;
    if (now && next.content.firstElementChild?.isEqualNode(now)) return;
    now?.remove();
    row.append(next.content);
}
