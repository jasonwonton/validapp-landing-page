// The parent view (ParentAccessView.swift): the child’s photo and name, the
// options, and four tabs, Chats, Feed, Profile and Settings. Read only:
// nothing here writes as the child, marks anything read or shows a composer.
// The only writes are the parent’s own (reports, privacy, unlink, permission).
//
// It is its own page over the signed-out app, not a dialog, so Back moves
// inside it: each opened screen adds one history entry.

import { confirmSheet } from "../ui-dialogs.js";
import { actionSheet } from "../safety/action-sheet.js";
import { PERMISSION_COPY, VIEW_COPY as COPY } from "./copy.js";
import { avatar, button, closesOnBackdrop, ensureStyles, errorLine, h, icon, present, spinner } from "./dom.js";
import { createFamily } from "./family.js";
import { createMedia } from "./media.js";
import { asksToUnlink, isPaused, managesPermission } from "./model.js";
import { chooseSheet } from "./sheets.js";
import { chatsTab } from "./chats.js";
import { feedTab } from "./feed.js";
import { profileTab } from "./profile.js";
import { settingsTab } from "./settings.js";

const TABS = [["chats", chatsTab], ["feed", feedTab], ["profile", profileTab], ["settings", settingsTab]];

/** Shows the page and starts reading. Null when the session ended first. @returns {Promise<{ destroy: () => void } | null>} */
export async function openParentView({ api, client, session, feedVoterLine, onSignOut }) {
    const { revision } = session;
    await ensureStyles();
    if (session.revision !== revision) return null;
    const alive = () => session.revision === revision && root.isConnected;
    const media = createMedia({ api, client });
    const state = { childId: null, drawnFor: null, tab: "chats", tabs: new Map(), profilesOn: false, trail: [], skipPops: 0 };
    const family = createFamily({ client, changed: () => { if (alive()) draw(); } });
    const child = () => family.child(state.childId) || family.children[0] || null;

    const header = h("header", { class: "parents-header" });
    const notices = h("div", { class: "parents-notices" });
    const stage = h("div", { class: "parents-stage" });
    const nav = h("nav", { class: "bottom-nav parents-nav", "aria-label": COPY.title }, TABS.map(([name]) => button({
        class: "nav-item", data: { parentTab: name }, on: { click: () => select(name) },
    }, h("span", { class: "nav-icon-wrap", data: { tabIcon: name } }, ...tabIcons(name), name === "settings" && h("span", { class: "parents-dot", hidden: true })))));
    const spoken = h("p", { class: "visually-hidden", role: "status" });
    const root = h("main", { class: "parents-view", id: "parentView", "aria-label": COPY.title }, header, notices, stage, nav, spoken);

    /** Outlined, and filled while selected (styles.css tells them apart by data-ui-icon). */
    function tabIcons(name) {
        const outline = icon(name === "settings" ? "settings" : `tab-${name}`);
        const filled = icon(`tab-${name}-filled`);
        outline.dataset.uiIcon = `tab-${name}`;
        filled.dataset.uiIcon = `tab-${name}-filled`;
        return [outline, filled];
    }

    // Tabs and their screens ------------------------------------------------------

    /** What each tab gets: the child as listed now, this session’s client, and a way to open a screen over it. */
    function context(name) {
        const childId = state.childId;
        return {
            api, client, media, family, childId, feedVoterLine, profilesOn: () => state.profilesOn, alive,
            child: () => family.child(childId),
            push: (screen) => push(name, screen),
            onSignOut,
            /** A read was refused because this child isn’t theirs any more: the list says who is. */
            lost: () => void family.reload(),
        };
    }

    function buildTabs() {
        state.tabs.forEach((tab) => tab.destroy?.());
        state.tabs.clear();
        unwind();
        for (const [name, create] of TABS) {
            const stack = h("section", { class: "parents-tab", "aria-label": COPY.tabs[name], data: { parentPanel: name }, hidden: true });
            const tab = create(context(name));
            stack.append(screenElement({ title: tab.title, body: tab.body, refresh: tab.refresh }));
            state.tabs.set(name, { ...tab, stack, screens: [] });
        }
        stage.replaceChildren(...[...state.tabs.values()].map((tab) => tab.stack));
    }

    function screenElement({ title, body, refresh, onBack = null }) {
        const heading = h("h2", { tabindex: -1, text: title });
        const scroller = h("div", { class: "parents-screen-body" }, body);
        const screen = h("div", { class: "parents-screen" },
            h("div", { class: "privacy-screen-header parents-screen-header" },
                onBack ? button({ class: "privacy-back", "aria-label": COPY.back, data: { parentBack: "" }, on: { click: onBack } }, icon("back")) : h("span"),
                heading, h("span")),
            scroller);
        if (refresh) pullToRefresh(scroller, refresh);
        return screen;
    }

    /** A screen over the tab’s last one. `screen.build(close)` returns its body. */
    function push(name, { title, build, onClose }) {
        const tab = state.tabs.get(name);
        const under = tab.stack.lastElementChild;
        const returnFocus = document.activeElement;
        const element = screenElement({ title, body: build(() => back(name)), onBack: () => back(name) });
        under.hidden = true;
        tab.stack.append(element);
        tab.screens.push({ element, under, returnFocus, onClose });
        state.trail.push(name);
        history.pushState({ validParent: state.trail.length }, "", location.href);
        element.querySelector("h2").focus({ preventScroll: true });
    }

    function pop(name) {
        const screen = state.tabs.get(name)?.screens.pop();
        if (!screen) return;
        screen.element.remove();
        screen.under.hidden = false;
        screen.onClose?.();
        if (screen.returnFocus?.isConnected) screen.returnFocus.focus({ preventScroll: true });
    }

    /** The Back button on a screen: that tab’s own, wherever its history entry is. */
    function back(name) {
        const at = state.trail.lastIndexOf(name);
        if (at < 0) return;
        state.trail.splice(at, 1);
        state.skipPops += 1;
        history.back();
        pop(name);
    }

    function unwind() {
        if (!state.trail.length) return;
        state.skipPops += 1;
        history.go(-state.trail.length);
        state.trail = [];
    }

    function onPopState() {
        if (state.skipPops) {
            state.skipPops -= 1;
            return;
        }
        const name = state.trail.pop();
        if (!name) return;
        if (name !== state.tab) select(name);
        pop(name);
    }
    addEventListener("popstate", onPopState);

    function onKeyDown(event) {
        if (event.key === "Escape" && !document.querySelector("dialog[open]") && state.tabs.get(state.tab)?.screens.length) back(state.tab);
    }
    addEventListener("keydown", onKeyDown);

    function select(name) {
        state.tab = name;
        drawTabs();
        state.tabs.get(name)?.shown?.();
    }

    function drawTabs() {
        for (const [name, tab] of state.tabs) tab.stack.hidden = name !== state.tab;
        const asks = asksToUnlink(child());
        for (const item of nav.querySelectorAll("[data-parent-tab]")) {
            const { parentTab: name } = item.dataset;
            item.classList.toggle("active", name === state.tab);
            if (name === state.tab) item.setAttribute("aria-current", "page");
            else item.removeAttribute("aria-current");
            const marked = name === "settings" && asks;
            item.setAttribute("aria-label", marked ? `${COPY.tabs[name]}, ${COPY.unlinkAsked}` : COPY.tabs[name]);
            const dot = item.querySelector(".parents-dot");
            if (dot) dot.hidden = !marked;
        }
    }

    // The frame -----------------------------------------------------------------

    function draw() {
        const shown = child();
        state.childId = shown?.user_id || null;
        drawHeader(shown);
        notices.replaceChildren(...[
            family.error && errorLine(family.error),
            shown && family.ended.length > 0 && h("p", { class: "parents-ended", text: endedText() }),
        ].filter(Boolean));
        nav.hidden = !shown;
        if (!shown) {
            state.tabs.forEach((tab) => tab.destroy?.());
            state.tabs.clear();
            state.drawnFor = null;
            unwind();
            media.forget();
            stage.replaceChildren(family.busy || !family.loaded && !family.error
                ? spinner(COPY.loading)
                : family.error ? button({ class: "secondary-button parents-retry", text: COPY.tryAgain, on: { click: () => void refresh() } })
                    : h("p", { class: "parents-empty", data: { parentsEmpty: "" }, text: family.ended.length ? endedText() : COPY.empty }));
            return;
        }
        // Another child, or a refresh: everything read for the last one goes.
        if (state.drawnFor !== shown.user_id) {
            state.drawnFor = shown.user_id;
            media.forget();
            buildTabs();
            state.tabs.get(state.tab)?.shown?.();
        } else state.tabs.forEach((tab) => tab.redraw?.());
        drawTabs();
    }

    const endedText = () => family.ended.map((gone) => gone.message || COPY.ended(gone.first_name)).join("\n");

    function drawHeader(shown) {
        const key = JSON.stringify([shown?.user_id, shown?.first_name, shown?.profile_picture_url, family.children.length > 1]);
        if (header.dataset.key === key) return;
        header.dataset.key = key;
        const name = shown && COPY.childValid(shown.first_name);
        header.replaceChildren(...[
            shown && avatar({ api, url: shown.profile_picture_url, title: shown.first_name, size: "header" }),
            h("div", { class: "parents-header-copy" },
                h("small", { text: COPY.title }),
                shown && (family.children.length > 1
                    ? h("h1", {}, button({ class: "parents-child-button", "aria-label": COPY.viewingLabel(shown.first_name), "aria-description": COPY.viewingHint, "aria-haspopup": "dialog", on: { click: chooseChild } }, h("span", { text: name }), icon("chevron")))
                    : h("h1", { tabindex: -1, text: name }))),
            button({ class: "parents-options", "aria-label": COPY.options, "aria-haspopup": "dialog", on: { click: openOptions } }, icon("more")),
        ].filter(Boolean));
    }

    async function chooseChild() {
        const choice = await chooseSheet({ title: COPY.viewing, options: family.children.map((row) => ({ value: row.user_id, label: row.first_name, selected: row.user_id === state.childId })) });
        if (!alive() || !choice || choice === state.childId || !family.child(choice)) return;
        state.childId = choice;
        draw();
        header.querySelector(".parents-child-button")?.focus({ preventScroll: true });
    }

    async function openOptions() {
        const shown = child();
        const choice = await actionSheet({
            title: COPY.title, message: shown ? COPY.childValid(shown.first_name) : "", cancelLabel: COPY.cancel,
            actions: [
                { value: "refresh", label: COPY.refresh, icon: "refresh" },
                ...(managesPermission(shown) ? [{ value: "manage", label: COPY.manage, icon: "block-line" }] : []),
                { value: "sign-out", label: COPY.signOut, icon: "leave", destructive: true },
            ],
        });
        if (!alive()) return;
        if (choice === "refresh") await refresh();
        if (choice === "manage") await openPermission(shown.user_id);
        if (choice === "sign-out") onSignOut();
    }

    /** Refresh: the list, then every tab from the start. */
    async function refresh() {
        if (!await family.load() || !alive()) return;
        state.drawnFor = null;
        void readConfig();
        draw();
    }

    // Manage permission (an under-13 account’s own permission).
    function openPermission(childId) {
        const { first_name: name } = family.child(childId) || {};
        if (!name) return null;
        const content = h("div", { class: "report-flow-step" });
        const dialog = h("dialog", { class: "ui-sheet report-flow parents-permission", "aria-labelledby": "parentPermissionTitle" }, content);
        const deletes = h("input", { type: "checkbox" });
        let error = "";
        const render = () => {
            const paused = isPaused(family.child(childId));
            content.replaceChildren(...[
                h("header", { class: "report-flow-header" }, h("h2", { id: "parentPermissionTitle", tabindex: -1, "data-first-focus": true, text: PERMISSION_COPY.title }),
                    button({ class: "report-flow-icon-button", "aria-label": PERMISSION_COPY.close, on: { click: () => dialog.close() } }, icon("close"))),
                h("p", { class: "report-flow-subtitle", text: PERMISSION_COPY.state(name, paused) }),
                !paused && h("label", { class: "parents-check" }, deletes, h("span", { text: PERMISSION_COPY.alsoDelete(name) })),
                error && h("p", { class: "report-flow-error", role: "alert", text: error }),
                !paused && button({ class: "danger-button report-flow-submit", disabled: family.busy, text: PERMISSION_COPY.pauseAccount(name), on: { click: pause } }),
                h("a", { class: "parents-link parents-centered", href: "mailto:support@validapp.lol", text: PERMISSION_COPY.help }),
            ].filter(Boolean));
        };
        const pause = async () => {
            const requestDeletion = deletes.checked;
            const confirmed = await confirmSheet({
                title: PERMISSION_COPY.confirmTitle(name), card: true, message: PERMISSION_COPY.confirmMessage(name, requestDeletion),
                confirmLabel: PERMISSION_COPY.pause, destructive: true,
            });
            if (!confirmed || !alive() || !dialog.open) return;
            const saving = family.withdraw(childId, requestDeletion);
            render();
            error = await saving;
            if (!alive() || !dialog.open) return;
            if (error === null) return dialog.close();
            render();
        };
        render();
        closesOnBackdrop(dialog, () => !family.busy);
        return present(dialog);
    }

    // Pull down at the top of a list to read it again (.refreshable).
    function pullToRefresh(scroller, run) {
        const mark = h("div", { class: "parents-pull", "aria-hidden": "true" }, h("span", { class: "feed-load-more-spinner" }));
        scroller.prepend(mark);
        let startY = null;
        let far = false;
        let running = false;
        scroller.addEventListener("touchstart", (event) => { startY = !running && scroller.scrollTop <= 0 && event.touches.length === 1 ? event.touches[0].clientY : null; }, { passive: true });
        scroller.addEventListener("touchmove", (event) => {
            if (startY === null) return;
            const distance = event.touches[0].clientY - startY;
            far = distance > 110;
            mark.classList.toggle("is-pulled", distance > 24);
            mark.classList.toggle("is-ready", far);
        }, { passive: true });
        const release = async () => {
            if (startY === null) return;
            startY = null;
            if (far) {
                running = true;
                mark.classList.add("is-running");
                spoken.textContent = "";
                await Promise.resolve(run()).catch(() => null);
                running = false;
                spoken.textContent = COPY.updated;
            }
            far = false;
            mark.classList.remove("is-pulled", "is-ready", "is-running");
        };
        scroller.addEventListener("touchend", release, { passive: true });
        scroller.addEventListener("touchcancel", () => { far = false; void release(); }, { passive: true });
    }

    // For You profiles on for everyone (serverConfig.postingIdentitiesEnabled):
    // the main profile has no posts then, and Privacy explains the two.
    async function readConfig() {
        const config = await client.config().catch(() => null);
        if (!config || !alive()) return;
        state.profilesOn = config.for_you_enabled === true && config.posting_identities_enabled === true;
        state.tabs.forEach((tab) => tab.redraw?.());
    }

    document.body.append(root);
    document.documentElement.classList.add("parents-open");
    draw();
    void readConfig();
    void family.load().then(() => {
        if (alive()) (header.querySelector(".parents-child-button") || header.querySelector("h1") || header.querySelector(".parents-options"))?.focus({ preventScroll: true });
    });

    return {
        destroy() {
            removeEventListener("popstate", onPopState);
            removeEventListener("keydown", onKeyDown);
            document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
            document.documentElement.classList.remove("parents-open");
            state.tabs.forEach((tab) => tab.destroy?.());
            family.forget();
            media.forget();
            root.replaceChildren();
            root.remove();
        },
    };
}
