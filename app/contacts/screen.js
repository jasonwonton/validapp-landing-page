// Settings > Contacts (iOS ConnectionsView): who isn't on Valid yet, to pick
// and invite one after another (./picks.js) or by Valid all at once
// (./valid-texts.js), who is, with Add, the switch, and
// Choose More Friends. This tab only has the numbers picked in it, so anyone
// else, and everyone on a computer, keeps an Invite of their own. With the
// switch off the server gives a browser only the people picked in one, so
// nothing here may read as the whole list then.

import { confirmSheet } from "../ui-dialogs.js";
import { personCard } from "../chat/creation-friends.js";
import { byMutuals, COPY, countsLine, friendsOnValid, rowCounts, showsSwitch } from "./model.js";
import { createPicks } from "./picks.js";
import { ensureContactsStylesheet } from "./stylesheet.js";
import {
    buttonMarkup, emptyMarkup, friendRowMarkup, inviteBarMarkup, inviteRowMarkup, loadingMarkup, pickRowMarkup, screenFrameMarkup, sectionMarkup,
    switchMarkup, tabsMarkup,
} from "./view.js";

const PAGE = 50;

export function createContactsScreen(host, { settings, invite, text, readVotes, validTexts, isBlocked, contactCard }) {
    let screen = null, adds = null, visit = null;
    let view = fresh();
    let changes = 0; // of the switch: a list read before one is out of date

    function fresh() {
        // On Valid first when there is anyone there, until a tab is picked.
        // notTexted: Valid couldn't text them, so they are texted from Messages.
        return { tab: null, limit: PAGE, loading: true, failed: false, settings: null, switchUsed: false, saving: false, switchFailed: false, invited: new Set(), notTexted: new Set(), readFor: new Set() };
    }

    const isOpen = () => Boolean(screen && !screen.classList.contains("hidden"));
    const picks = createPicks({
        canText: (id) => Boolean((host.apple || host.android) && host.numberOf(id)),
        text(person, { signal, current }) {
            const own = visit, signedIn = host.scope();
            return text({ phone: host.numberOf(person.id), hash: person.id, signal, current: () => signedIn() && visit === own && isOpen() && current() });
        },
        invited(person) {
            view.invited.add(person.id);
            host.invited(person);
            void host.refreshInviteStatus();
        },
        failed(error) {
            if (error?.name !== "AbortError") host.showToast(host.userMessage(error, "Couldn't create your invite link. Please try again."));
        },
        changed: () => { if (isOpen()) render(); },
    });
    /** Not on Valid, as rows: the server's hash of a number is the row's id. */
    const notOnValid = () => host.invitable().sort(byMutuals).map((contact) => ({ ...contact, id: rowKey(contact) }));
    // Chrome opens the picker; another Android browser says where it works.
    const offersPicker = () => host.pickerSupported() || host.android;

    function ensureScreen() {
        if (screen) return;
        screen = document.createElement("section");
        screen.id = "contactsScreen";
        screen.className = "detail-screen contacts-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.setAttribute("aria-label", COPY.title);
        screen.innerHTML = screenFrameMarkup();
        screen.addEventListener("click", onClick);
        // Under the profile screen in the page's order, so a profile opened from here draws on top.
        document.getElementById("classmateProfileDialog").before(screen);
        window.addEventListener("valid:contacts-changed", () => {
            if (!isOpen() || view.loading) return;
            render();
            if (!view.saving) void recount();
        });
    }

    async function open() {
        const current = host.scope();
        await ensureContactsStylesheet();
        if (!current()) return;
        ensureScreen();
        visit?.abort();
        const own = visit = new AbortController();
        view = fresh();
        adds = null;
        picks.clear();
        render();
        host.openScreen(screen);
        void host.offerAdds({
            root: screen.querySelector("[data-contacts-content]"), noticesAfter: screen.querySelector(".contacts-page"),
            signal: own.signal, current: () => current() && visit === own && isOpen(), find: (id) => contactCard(onValid(), id),
        }).then((controls) => { if (visit === own) adds = controls; }, () => null);
        return load(own, current);
    }

    async function load(own = visit, current = host.scope()) {
        const live = () => current() && visit === own, since = changes;
        view.loading = true;
        view.failed = false;
        render();
        const [rows, answer] = await Promise.allSettled([host.getAPI().getAllContacts(host.userId()), settings.read(), host.loadBlocks()]);
        if (!live()) return;
        if (since !== changes) return load(own, current);
        view.loading = false;
        view.failed = rows.status === "rejected";
        // A server without the setting answers 404: no switch.
        if (answer.status === "fulfilled") view.settings = answer.value;
        else if (answer.reason?.status === 404) view.settings = null;
        if (!view.failed) host.arrived(rows.value);
        render();
    }

    /** People were just picked: the switch may have something to do now. */
    async function recount() {
        const own = visit, current = host.scope(), before = view.settings;
        if (!before) return;
        const answer = await settings.read().catch(() => null);
        // A tap on the switch meanwhile has the newer answer.
        if (!answer || !current() || visit !== own || view.settings !== before) return;
        view.settings = answer;
        render();
    }

    const onValid = () => friendsOnValid(host.contacts(), { userId: host.userId(), isBlocked });

    async function toggle() {
        if (view.saving || !view.settings) return;
        const own = visit, current = host.scope(), before = view.settings;
        const enabled = !before.enabled;
        // It also lets go of the people picked here, which can't be undone by turning it on.
        if (!enabled && !await confirmSheet({ title: COPY.offTitle, message: COPY.offMessage, confirmLabel: COPY.offConfirm, cancelLabel: COPY.cancel, signal: own.signal })) return;
        if (!current() || visit !== own) return;
        view.saving = true;
        view.switchUsed = true;
        view.switchFailed = false;
        view.settings = { ...before, enabled };
        render();
        let saved = null, failed = false;
        try { saved = await settings.write(enabled); } catch (error) {
            // Contacts on the web went off for everyone meanwhile: read what is left.
            if (error?.status === 404 && current() && visit === own) { view.saving = false; return load(); }
            failed = true;
        }
        if (!current()) return;
        if (visit === own) {
            view.settings = failed ? before : saved || view.settings;
            view.switchFailed = failed;
        }
        if (!failed) {
            changes += 1;
            // Off: everybody goes now. The server has nobody left to read.
            if (!enabled) { view.failed = false; host.forgetContacts(); }
        }
        if (visit === own) { view.saving = false; render(); }
        // Saved, whether or not the list can be read now.
        if (!failed && enabled) await load();
    }

    function onClick(event) {
        const button = event.target.closest("[data-contacts-invite]");
        if (button) {
            const id = button.dataset.contactsInvite;
            const row = notOnValid().find((contact) => contact.id === id);
            const own = view;
            return void (row && invite(button, { phone: host.numberOf(id), hash: id, row, done: () => own.invited.add(id) }));
        }
        const pick = event.target.closest("[data-contacts-pick]");
        if (pick) return void picks.toggle(pick.dataset.contactsPick);
        const person = event.target.closest("[data-contacts-profile]");
        if (person) {
            const friend = onValid().find((item) => item.id === person.dataset.contactsProfile);
            return void (friend && host.openProfile(personCard(friend)));
        }
        const target = event.target.closest("[data-contacts-action]");
        const action = target?.dataset.contactsAction;
        if (action === "back") host.closeScreen(screen);
        else if (action === "choose") host.choose();
        else if (action === "invite-friends") void host.shareInvite({ surface: "contact_row", button: target });
        else if (action === "invite-picked") void invitePicked();
        else if (action === "stop-inviting") picks.stop();
        else if (action === "switch") void toggle();
        else if (action === "reload") void load();
        else if (action === "more") { view.limit += PAGE; render(); }
        else if (action === "tab") {
            view.tab = target.dataset.tab;
            view.limit = PAGE;
            render();
            screen.querySelector(`[data-tab="${view.tab}"]`)?.focus({ preventScroll: true });
        }
    }

    /**
     * Two or more: Valid texts them, when it can. Otherwise, for one, and for
     * those it couldn't text, Messages opens for one person after another.
     */
    async function invitePicked() {
        const people = picks.waiting(notOnValid()).filter(({ id }) => !view.notTexted.has(id));
        if (picks.inviting || picks.busy || !validTexts.covers(people.map(({ id }) => id))) return picks.next(notOnValid());
        const own = visit, seen = view, signedIn = host.scope();
        const answer = await validTexts.ask(people, own.signal);
        if (!answer || !signedIn()) return;
        if (answer === "messages") {
            // A browser opens Messages only for a tap: when this one is too long ago, the next does.
            if (visit === own && navigator.userActivation?.isActive !== false) void picks.next(notOnValid());
            return;
        }
        for (const person of people) {
            if (!answer.sent.has(person.id)) seen.notTexted.add(person.id);
            else {
                seen.invited.add(person.id);
                host.invited(person);
            }
        }
        if (visit === own) picks.drop(answer.sent);
        if (answer.morning && answer.sent.size) host.showToast(COPY.morning);
        void host.refreshInviteStatus();
        void validTexts.read();
    }

    // MARK: - Drawing

    const rowKey = (contact) => String(contact.phone_number || "").toLowerCase();

    function render() {
        if (!screen) return;
        const friends = onValid(), others = notOnValid();
        const any = friends.length + others.length > 0;
        const tab = view.tab || (friends.length ? "on" : "not-on");
        const loading = view.loading && !any;
        const setting = showsSwitch(view.settings, view.switchUsed);
        put("[data-contacts-switch]", setting ? switchMarkup({ enabled: view.settings.enabled, saving: view.saving, failed: view.switchFailed }) : "");
        put("[data-contacts-tabs]", any ? tabsMarkup({ tab, notOnValid: others.length, onValid: friends.length }) : "");
        const waiting = picks.waiting(others), invites = tab === "not-on" && waiting.length > 0;
        const bar = screen.querySelector("[data-contacts-bar]");
        bar.hidden = !(invites || (any && offersPicker()));
        put("[data-contacts-bar]", bar.hidden ? "" : invites ? inviteBarMarkup({ waiting, inviting: picks.inviting, busy: picks.busy, notTexted: waiting.filter(({ id }) => view.notTexted.has(id)).length })
            // Friends chosen while everybody is being let go would go with them.
            : buttonMarkup.action("choose", "secondary-button", COPY.chooseMore, view.saving && !view.settings.enabled));
        put("[data-contacts-content]", loading ? loadingMarkup()
            : view.failed && !any ? emptyMarkup({ detail: COPY.loadFailed, buttons: buttonMarkup.action("reload", "primary-button", COPY.tryAgain) })
                : !any ? nobody()
                    : tab === "on" ? onValidTab(friends) : notOnValidTab(others));
        for (const row of screen.querySelectorAll("[data-contacts-pick]")) row.setAttribute("aria-checked", picks.has(row.dataset.contactsPick));
        adds?.fill();
        if (tab === "not-on" && !view.loading) readAhead(others);
    }

    /** Read once somebody new to text is on the tab, so no tap waits: their votes, for their text, and whether Valid may text them. */
    function readAhead(others) {
        const added = others.filter(({ id }) => picks.canText(id) && !view.readFor.has(id));
        if (!added.length) return;
        for (const { id } of added) view.readFor.add(id);
        void readVotes();
        void validTexts.read();
    }

    const drawn = new Map();
    function put(selector, markup) {
        if (drawn.get(selector) === markup) return;
        drawn.set(selector, markup);
        const place = screen.querySelector(selector);
        const focused = place.contains(document.activeElement) && document.activeElement.dataset.contactsAction;
        place.innerHTML = markup;
        // The bar's buttons take each other's place.
        if (focused) (place.querySelector(`[data-contacts-action="${focused}"]`) || place.closest("footer")?.querySelector("button"))?.focus({ preventScroll: true });
    }

    function nobody() {
        if (offersPicker()) return emptyMarkup({ detail: COPY.empty, buttons: buttonMarkup.action("choose", "primary-button", COPY.choose) });
        return emptyMarkup({ detail: COPY.noPicker, buttons: buttonMarkup.action("invite-friends", "primary-button", COPY.inviteFriends) });
    }

    function more(total) {
        return total > view.limit ? buttonMarkup.action("more", "secondary-button contacts-more", COPY.showMore) : "";
    }

    /** The whole list is here, so "All Contacts on Valid!" is true. */
    const complete = () => view.settings?.enabled && !view.loading && !view.saving && !view.failed;

    function notOnValidTab(others) {
        if (!others.length) return complete() ? emptyMarkup({ icon: "check", title: COPY.allOnValid, detail: COPY.allOnValidDetail }) : emptyMarkup({ detail: COPY.morePeople });
        return sectionMarkup("", others.slice(0, view.limit).map((contact) => {
            const { id, name } = contact, lines = [countsLine(rowCounts(contact))], invited = view.invited.has(id);
            return !invited && picks.canText(id) ? pickRowMarkup({ id, name, lines }) : inviteRowMarkup({ id, name, invited, lines });
        })) + more(others.length);
    }

    function onValidTab(friends) {
        if (!friends.length) return complete() ? emptyMarkup({ title: COPY.noneOnValid, detail: COPY.noneOnValidDetail }) : emptyMarkup({ detail: COPY.morePeople });
        return sectionMarkup("", friends.slice(0, view.limit).map((friend) => friendRowMarkup(friend, {
            avatar: host.assetURL(friend.avatar), opens: true,
        }))) + more(friends.length);
    }

    function reset() {
        visit?.abort();
        visit = null;
        adds = null;
        view = fresh();
        picks.clear();
        if (isOpen()) host.closeScreen(screen, { fromHistory: true });
        for (const selector of drawn.keys()) screen.querySelector(selector).replaceChildren();
        drawn.clear();
    }

    return { open, reset, render: () => { if (isOpen()) render(); } };
}
