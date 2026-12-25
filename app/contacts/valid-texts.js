// "Invite 3 people?": Valid texts the people picked on Contacts, two or more
// at once, while the server says it can. The sheet shows who gets it and the
// exact words, and Send works only once those are on it. Any doubt ends in the
// other way, Messages for one person after another (./picks.js), but not once
// a Send may have arrived: the same request is repeated then, which sends once.

import { presentSheet } from "../ui-dialogs.js";
import { COPY, phoneKey } from "./model.js";
import { whoGetsItMarkup } from "./view.js";

// The second tap of a double tap on Invite may land on Send, or beside the sheet.
const SETTLE_MS = 400;
// Each person gets a link of their own, so many people take the server a while.
const SEND_TIMEOUT_MS = 30_000;

/** GET contact-invites: whether they'd get it in the morning. Null: Valid can't text them now. */
export function readOffer(answer) {
    return answer?.can_send === true ? { morning: answer.arrives === "morning" } : null;
}

/** The preview's words for these numbers, in their order. Null when anybody's are missing. */
export function readTexts(answer, phones) {
    const rows = Array.isArray(answer?.texts) ? answer.texts : [];
    const texts = phones.map((phone, index) => (phoneKey(rows[index]?.recipient_phone_number) === phoneKey(phone) ? String(rows[index].text ?? "") : ""));
    return texts.length && texts.every((text) => text.trim()) ? texts : null;
}

/** No answer, or none that says what happened: it may have been sent. */
const lost = (error) => !error?.status || error.status === 408 || error.status >= 500;

/**
 * @param {object} options
 * @param {object} options.host app.js's side (contactsHost)
 * @param {(path: string, options?: object) => Promise<any>} options.request
 * @param {Map<string, { ids: string[], body: object }>} options.unsure the Sends that may have arrived, by who they were
 *   for: asked again, each is the same request, word for word. One map for every screen.
 * @param {string} [options.screen] a screen the server answers for, and counts, by itself
 */
export function createValidTexts({ host, request, unsure, screen, wait = host.demoMode ? 0 : 1000 }) {
    let offer = null, reads = 0;
    const keyOf = (ids) => [...ids].sort().join();

    const path = (end = "") => `/users/${encodeURIComponent(host.userId())}/contact-invites${end}`;
    const post = (end, body, options) => request(path(end), { ...options, method: "POST", body: JSON.stringify(body) });

    /** Ahead of any tap, so none waits for it. */
    async function read() {
        const own = ++reads, current = host.scope();
        const answer = await request(path(screen && `?screen=${screen}`)).then(readOffer, () => null);
        if (own === reads && current()) offer = answer;
        return answer;
    }

    /** Valid can text these people: two or more, and none of them in a different Send that may have arrived. */
    function covers(ids) {
        if (!offer || ids.length < 2) return false;
        const key = keyOf(ids);
        return [...unsure.keys()].every((other) => other === key || !other.split(",").some((id) => ids.includes(id)));
    }

    /**
     * The sheet for `people` (rows of Contacts' "Not on Valid").
     * @returns {Promise<{ sent: Set<string>, morning: boolean } | "messages" | null>}
     *   who was texted, by row, and whether that is news about the morning; "messages": Valid can't, nobody was texted; null: closed
     */
    async function ask(people, signal) {
        const current = host.scope();
        const ids = people.map(({ id }) => id), phones = ids.map((id) => host.numberOf(id)), key = keyOf(ids);
        let morning = offer?.morning === true;
        let texts = null, body = null, shown = 0, sending = null, outcome = null, dialog, send, cancel;

        const element = (tag, className, text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
        const who = element("div", "contacts-who");
        // Read out together: whose words, and the words.
        const card = element("div", "contacts-send-words"), whose = element("p", "contacts-send-line"), words = element("p", "contacts-text");
        card.setAttribute("aria-live", "polite");
        card.setAttribute("aria-atomic", "true");
        card.append(whose, words);
        const night = element("p", "contacts-send-line", COPY.morning);
        const problem = element("p", "contacts-inline-error");
        problem.setAttribute("role", "status");

        function drawText() {
            whose.textContent = COPY.willText(new Set(texts).size > 1 ? people[shown].name : "");
            if (texts) words.textContent = texts[shown];
            else words.innerHTML = '<span class="contacts-spinner" aria-hidden="true"></span>';
            for (const name of who.querySelectorAll("button")) name.setAttribute("aria-pressed", String(Number(name.dataset.contactsText) === shown));
        }
        function drawButtons() {
            send.disabled = !texts || Boolean(sending);
            send.setAttribute("aria-busy", String(Boolean(sending)));
            cancel.disabled = Boolean(sending);
        }
        function draw() {
            who.innerHTML = whoGetsItMarkup(people, texts);
            // More names than fit: the last line fades, and they scroll.
            who.toggleAttribute("data-scrolls", who.scrollHeight > who.clientHeight + 1);
            night.hidden = !morning;
            drawText();
            drawButtons();
        }
        function finish(value) {
            if (value === "messages") offer = null;
            // Nothing opens by itself once the sheet has been closed.
            outcome = value === "messages" && !dialog.open ? null : value;
            if (dialog.open) dialog.close("confirm");
        }

        async function load() {
            texts = null;
            draw();
            // The words that may have gone out already, or the ones they'd get now.
            const before = unsure.get(key);
            const [answer, now] = await Promise.all([before ? null : post("/preview", { recipient_phone_numbers: phones }), read()]).catch(() => []);
            if (!dialog.open) return;
            const ready = before ? ids.map((id) => before.body.texts[before.ids.indexOf(id)]) : readTexts(answer, phones);
            if (!ready || !now) return finish("messages");
            texts = ready;
            body = before?.body || { recipient_phone_numbers: phones, client_request_id: crypto.randomUUID(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", texts, ...(screen && { screen }) };
            morning = now.morning;
            draw();
        }

        /** What is left to do on the sheet once it is no longer sending. */
        async function sendThem() {
            for (let attempt = 0; attempt < 2; attempt += 1) {
                if (attempt) await new Promise((resolve) => setTimeout(resolve, wait));
                if (!current()) return null;
                try {
                    const answer = await post("", body, { timeoutMs: SEND_TIMEOUT_MS });
                    unsure.delete(key);
                    const texted = new Set((Array.isArray(answer?.sent_to) ? answer.sent_to : []).map(phoneKey));
                    finish({ sent: new Set(people.filter((_, index) => texted.has(phoneKey(phones[index]))).map(({ id }) => id)), morning: answer?.arrives === "morning" && !morning });
                    return null;
                } catch (error) {
                    if (lost(error)) unsure.set(key, unsure.get(key) || { ids, body });
                    else if (error.status === 409) {
                        // The words would be others now, so nobody was texted: they are read again before the next Send.
                        unsure.delete(key);
                        return load;
                    } else if (!unsure.has(key)) {
                        finish("messages");
                        return null;
                    } else break;
                }
            }
            return () => { problem.textContent = COPY.notSent; };
        }

        async function press() {
            if (!texts || sending) return;
            problem.textContent = "";
            sending = sendThem();
            drawButtons();
            const then = await sending;
            sending = null;
            drawButtons();
            if (dialog.open) void then?.();
            else if (then && current()) host.showToast(COPY.notSent);
        }

        await presentSheet({
            signal, title: COPY.inviteMany(people.length), body: [who, card, night, problem],
            confirmLabel: COPY.send, cancelLabel: COPY.cancel, className: "contacts-send", card: false, result: () => null, cancelled: null,
            prepare(sheet) {
                dialog = sheet.dialog;
                send = sheet.confirm;
                cancel = sheet.form.querySelector(".ui-sheet-cancel");
                // The sheet stays while it sends, so Send isn't the form's own submit.
                send.type = "button";
                send.addEventListener("click", () => void press());
                who.addEventListener("click", (event) => {
                    const name = event.target.closest("[data-contacts-text]");
                    if (!name) return;
                    shown = Number(name.dataset.contactsText);
                    drawText();
                });
                const opened = performance.now();
                dialog.addEventListener("click", (event) => {
                    if (performance.now() - opened >= SETTLE_MS) return;
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }, { capture: true });
                const heading = sheet.form.querySelector("h2");
                heading.tabIndex = -1;
                drawButtons();
                queueMicrotask(() => {
                    heading.focus({ preventScroll: true });
                    void load();
                });
            },
        });
        // Closed while it was sending: what was sent still counts.
        await sending;
        return outcome;
    }

    return {
        read, ask, covers,
        reset() { offer = null; reads += 1; },
    };
}
