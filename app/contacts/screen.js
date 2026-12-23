// Settings > Contacts (iOS ConnectionsView): who isn't on Valid yet, with
// Invite, who is, with Add, the switch, and Choose More Friends. With the
// switch off the server gives a browser only the people picked in one, so
// nothing here may read as the whole list then.

import { confirmSheet } from "../ui-dialogs.js";
import { personCard } from "../chat/creation-friends.js";
import { connectAdds } from "./adds.js";
import { COPY, countsLine, friendsOnValid, rowCounts, showsSwitch } from "./model.js";
import { ensureContactsStylesheet } from "./stylesheet.js";
import {
    buttonMarkup, emptyMarkup, friendRowMarkup, inviteRowMarkup, loadingMarkup, screenFrameMarkup, sectionMarkup, switchMarkup, tabsMarkup,
} from "./view.js";

const PAGE = 50;

export function createContactsScreen(host, { settings, invite, isBlocked, reward, replaceTrailing }) {
    let screen = null, adds = null, visit = null;
    let view = fresh();
    let changes = 0; // of the switch: a list read before one is out of date

    function fresh() {
        return { tab: "not-on", limit: PAGE, loading: true, failed: false, settings: null, switchUsed: false, saving: false, switchFailed: false, invited: new Set() };
    }

    const isOpen = () => Boolean(screen && !screen.classList.contains("hidden"));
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
        render();
        host.openScreen(screen);
        void host.refreshInviteStatus(isOpen);
        void connectAdds(host, {
            signal: own.signal, current: () => current() && visit === own && isOpen(),
            find: (id) => onValid().find((friend) => friend.id === id), refresh: renderPills,
        }).then((controls) => { if (visit === own) { adds = controls; renderPills(); } }).catch(() => null);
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
        try { saved = await settings.write(enabled); } catch { failed = true; }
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
        const add = event.target.closest("[data-contacts-add]");
        if (add) return void adds?.act(add.dataset.personId, add.dataset.contactsAdd);
        const button = event.target.closest("[data-contacts-invite]");
        if (button) {
            const id = button.dataset.contactsInvite;
            const row = host.invitable().find((contact) => rowKey(contact) === id);
            const own = view;
            return void (row && invite(button, { phone: host.numberOf(id), row, done: () => own.invited.add(id) }));
        }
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

    // MARK: - Drawing

    const rowKey = (contact) => String(contact.phone_number || "").toLowerCase();

    function render() {
        if (!screen) return;
        const friends = onValid(), others = host.invitable();
        const any = friends.length + others.length > 0;
        const loading = view.loading && !any;
        const setting = showsSwitch(view.settings, view.switchUsed);
        put("[data-contacts-switch]", setting ? switchMarkup({ enabled: view.settings.enabled, saving: view.saving, failed: view.switchFailed }) : "");
        put("[data-contacts-tabs]", any ? tabsMarkup({ tab: view.tab, notOnValid: others.length, onValid: friends.length }) : "");
        const bar = screen.querySelector("[data-contacts-bar]");
        bar.hidden = !(any && offersPicker());
        // Friends chosen while everybody is being let go would go with them.
        put("[data-contacts-bar]", bar.hidden ? "" : buttonMarkup.action("choose", "secondary-button", COPY.chooseMore, view.saving && !view.settings.enabled));
        put("[data-contacts-content]", loading ? loadingMarkup()
            : view.failed && !any ? emptyMarkup({ detail: COPY.loadFailed, buttons: buttonMarkup.action("reload", "primary-button", COPY.tryAgain) })
                : !any ? nobody()
                    : view.tab === "on" ? onValidTab(friends) : notOnValidTab(others));
    }

    const drawn = new Map();
    function put(selector, markup) {
        if (drawn.get(selector) === markup) return;
        drawn.set(selector, markup);
        const place = screen.querySelector(selector);
        const focused = place.contains(document.activeElement) && document.activeElement.dataset.contactsAction;
        place.innerHTML = markup;
        if (focused) place.querySelector(`[data-contacts-action="${focused}"]`)?.focus({ preventScroll: true });
    }

    function nobody() {
        if (offersPicker()) return emptyMarkup({ detail: COPY.empty, extra: reward(), buttons: buttonMarkup.action("choose", "primary-button", COPY.choose) });
        return emptyMarkup({ detail: COPY.noPicker, extra: reward(), buttons: buttonMarkup.action("invite-friends", "primary-button", COPY.inviteFriends) });
    }

    function more(total) {
        return total > view.limit ? buttonMarkup.action("more", "secondary-button contacts-more", COPY.showMore) : "";
    }

    /** The whole list is here, so "All Contacts on Valid!" is true. */
    const complete = () => view.settings?.enabled && !view.loading && !view.saving && !view.failed;

    function notOnValidTab(others) {
        if (!others.length) return complete() ? emptyMarkup({ icon: "check", title: COPY.allOnValid, detail: COPY.allOnValidDetail }) : emptyMarkup({ detail: COPY.morePeople });
        return reward() + sectionMarkup("", others.slice(0, view.limit).map((contact) => inviteRowMarkup({
            id: rowKey(contact), name: contact.name, invited: view.invited.has(rowKey(contact)), lines: [countsLine(rowCounts(contact))],
        }))) + more(others.length);
    }

    function onValidTab(friends) {
        if (!friends.length) return complete() ? emptyMarkup({ title: COPY.noneOnValid, detail: COPY.noneOnValidDetail }) : emptyMarkup({ detail: COPY.morePeople });
        return sectionMarkup("", friends.slice(0, view.limit).map((friend) => friendRowMarkup(friend, {
            avatar: host.assetURL(friend.avatar), pill: adds?.markup(friend) || "", opens: true,
        }))) + more(friends.length);
    }

    function renderPills() {
        if (!isOpen() || view.tab !== "on") return;
        for (const friend of onValid().slice(0, view.limit)) {
            replaceTrailing(screen.querySelector(`[data-key="friend-${CSS.escape(friend.id)}"]`), adds?.markup(friend) || "");
        }
    }

    function reset() {
        visit?.abort();
        visit = null;
        adds = null;
        view = fresh();
        if (isOpen()) host.closeScreen(screen, { fromHistory: true });
        for (const selector of drawn.keys()) screen.querySelector(selector).replaceChildren();
        drawn.clear();
    }

    return { open, reset, render: () => { if (isOpen()) render(); } };
}
