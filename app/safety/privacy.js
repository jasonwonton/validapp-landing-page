// Settings > Privacy (iOS PrivacySettingsView): the "Who can…" card (Add
// me, Message me, See my posts and stories, Comment on my posts, each where
// the server offers it, each opening its sheet), then Appear in polls, Show
// when I'm active (with chats on), Blocked and Devices, then what always holds.
// A setting a linked parent holds is shown, can't change, and says so.

import { confirmSheet, alertSheet } from "../ui-dialogs.js";
import {
    LOCKED_BY_PARENT, POLL_PARTICIPATION_COPY, PRIVACY_COPY, PROFILE_PRIVACY_COPY, TEXT_SETTINGS_COPY, WHO_CAN, audienceDetail, loadPollParticipation,
    rowSubtitle, saveWhoCan, savePollParticipation, whoCanFooters,
} from "./privacy-model.js";
import { DEVICES_COPY } from "./devices-model.js";
import { ensureSafetyStylesheet } from "./report.js";
import { audienceSheetMarkup, infoSheetMarkup, privacyScreenMarkup } from "./privacy-view.js";
import {
    SCHOOL_DETAILS_COPY, SCHOOL_DETAILS_ROW_ICON, loadSchoolDetails, onSchoolDetailsChange, openSchoolDetailsSheet,
    schoolDetailsState, schoolDetailsSubtitle,
} from "../settings/school-details.js";
import { knownTextSettings, readTextSettings, saveTextSettings } from "./text-settings.js";
import { usernameDiscovery } from "./username-discovery.js";
import { parentAccessRow } from "../parents/link.js";

const KINDS = ["add", "message", "posts", "comments"];

/**
 * @param {{ api: object, userId: string, showsActivityStatus?: boolean, presence?: { invalidate(): void }, openBlocked: () => void, parentCodeCheck?: (slot: Element) => Promise<string|null> }} options
 */
export async function openPrivacy({ api, userId, showsActivityStatus = false, presence, openBlocked, openForYouBlocks = null, parentCodeCheck }) {
    const existing = document.querySelector("dialog.privacy-screen");
    if (existing) return void existing.focus();
    const revision = api.sessionRevision;
    await ensureSafetyStylesheet();
    if (api.user?.id !== userId || api.sessionRevision !== revision || document.querySelector("dialog.privacy-screen[open]")) return;
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "privacy-screen";
    dialog.setAttribute("aria-labelledby", "privacyScreenTitle");
    const current = () => dialog.open && dialog.isConnected && api.user?.id === userId && api.sessionRevision === revision;

    const state = {
        whoCan: Object.fromEntries(KINDS.map((kind) => [kind, { settings: null, answered: false, saving: false, error: "" }])),
        polls: { settings: null, saving: false, error: "" },
        texts: { settings: knownTextSettings(userId), saving: false, error: "" },
        activity: showsActivityStatus ? { settings: null, saving: false, error: "", failed: false } : null,
    };
    const profilesOn = () => api.config?.posting_identities_enabled === true;
    // The card waits for Add me, posts and comments (iOS FriendRequestsCardLayout), so it never grows a row at a time.
    const cardReady = () => ["add", "posts", "comments"].every((kind) => state.whoCan[kind].answered);
    const reach = () => state.whoCan.posts.settings || {};

    const rows = () => KINDS.filter((kind) => cardReady() && WHO_CAN[kind].shows(state.whoCan[kind].settings)).map((kind) => {
        const entry = state.whoCan[kind];
        const spec = WHO_CAN[kind];
        return {
            kind,
            title: PRIVACY_COPY[`${kind}Title`],
            audience: spec.audience(entry.settings),
            subtitle: rowSubtitle(spec.audience(entry.settings), {
                lockedByParent: spec.lockedByParent(entry.settings) || (kind !== "add" && spec.isLocked(entry.settings)),
                under13: spec.under13(entry.settings), saving: entry.saving,
            }),
            locked: spec.lockedByParent(entry.settings) || spec.under13(entry.settings),
            error: entry.error,
        };
    });

    const draw = () => {
        if (!dialog.isConnected && dialog.childElementCount) return;
        const scroll = dialog.querySelector(".privacy-screen-body")?.scrollTop || 0;
        dialog.innerHTML = privacyScreenMarkup({
            copy: PRIVACY_COPY, pollsCopy: POLL_PARTICIPATION_COPY, lockedText: LOCKED_BY_PARENT,
            username: discovery.row(), discoveryError: discovery.error,
            profiles: profilesOn() ? PROFILE_PRIVACY_COPY : null,
            rows: rows(), polls: state.polls, activity: state.activity, forYouBlocks: typeof openForYouBlocks === "function",
            texts: state.texts, textsCopy: TEXT_SETTINGS_COPY, parentAccess: parentAccess.row(),
            devices: api.config?.devices_page_enabled === true ? DEVICES_COPY : null,
            // SchoolDetailsRow: only once the server has the setting.
            school: schoolDetailsState(userId).settings
                ? { title: SCHOOL_DETAILS_COPY.title, subtitle: schoolDetailsSubtitle(userId), icon: SCHOOL_DETAILS_ROW_ICON } : null,
        });
        const body = dialog.querySelector(".privacy-screen-body");
        if (body) body.scrollTop = scroll;
    };

    const discovery = usernameDiscovery({ api, userId, current, draw });
    const parentAccess = parentAccessRow({ api, userId, current, draw, botCheck: parentCodeCheck, linked: () => void loadWhoCan() });

    async function loadWhoCan() {
        await Promise.all(KINDS.map(async (kind) => {
            const entry = state.whoCan[kind];
            entry.settings = await api[WHO_CAN[kind].get](userId).catch(() => null);
            entry.answered = true;
            if (current()) draw();
        }));
    }
    async function loadPolls() {
        state.polls.settings = await loadPollParticipation(api, userId);
        if (current()) draw();
    }
    async function loadActivity() {
        if (!state.activity) return;
        state.activity.failed = false;
        try {
            const settings = await api.getActivityStatus(userId);
            if (typeof settings?.enabled !== "boolean") throw new Error("activity");
            state.activity.settings = settings;
            state.activity.error = "";
        } catch {
            state.activity.failed = true;
            state.activity.error = PRIVACY_COPY.activityLoadFailed;
        }
        if (current()) draw();
    }

    async function loadTexts() {
        // An older server has no such setting: the section stays hidden.
        state.texts.settings = await readTextSettings(api, userId).catch(() => knownTextSettings(userId));
        if (current()) draw();
    }

    // A change shows at once; a failed save puts the switch back (iOS TextSettingsModel).
    async function setTexts(changes) {
        const texts = state.texts;
        if (texts.saving || !texts.settings?.available) return;
        const before = texts.settings;
        texts.settings = { ...before, ...changes };
        texts.saving = true;
        texts.error = "";
        draw();
        try {
            texts.settings = await saveTextSettings(api, userId, changes);
        } catch {
            texts.settings = before;
            texts.error = TEXT_SETTINGS_COPY.saveFailed;
        }
        texts.saving = false;
        if (current()) draw();
    }

    async function setPolls(inPolls) {
        const polls = state.polls;
        if (polls.saving || polls.settings?.locked_by_parent) return;
        if (!inPolls && !await confirmSheet({
            title: POLL_PARTICIPATION_COPY.confirmTitle, message: POLL_PARTICIPATION_COPY.confirmMessage,
            confirmLabel: POLL_PARTICIPATION_COPY.confirmAction, destructive: true, className: "privacy-confirm",
        })) return void draw();
        // Signed out (or another account) while it was open: send nothing.
        if (!current()) return;
        polls.saving = true;
        polls.error = "";
        draw();
        const outcome = await savePollParticipation(api, userId, inPolls);
        if (!current()) return;
        polls.saving = false;
        if (outcome.settings) polls.settings = outcome.settings;
        polls.error = outcome.error;
        draw();
    }

    async function setActivity(enabled) {
        const activity = state.activity;
        if (!activity || activity.saving || activity.settings?.locked_by_parent) return;
        activity.saving = true;
        activity.error = "";
        draw();
        try {
            activity.settings = await api.setActivityStatus(userId, enabled);
        } catch (failure) {
            const locked = failure?.detail?.code === "activity_status_locked_by_parent";
            // Reconcile a lost response instead of guessing; a parent's lock shows as the lock.
            activity.settings = await api.getActivityStatus(userId).catch(() => activity.settings);
            if (locked && activity.settings) activity.settings = { ...activity.settings, locked_by_parent: true };
            // A lost response whose change the re-read shows saved is no error.
            activity.error = locked || activity.settings?.enabled === enabled ? "" : PRIVACY_COPY.saveFailed;
        }
        presence?.invalidate?.();
        if (!current()) return;
        activity.saving = false;
        draw();
    }

    async function openSheet(kind) {
        const spec = WHO_CAN[kind];
        const entry = state.whoCan[kind];
        const render = () => ({
            title: PRIVACY_COPY[`${kind}SheetTitle`], kind,
            choices: spec.choices(entry.settings).map((audience) => ({
                audience,
                detail: kind === "comments" && audience === "everyone" ? PRIVACY_COPY.commentsEveryoneDetail : audienceDetail(audience, reach()),
            })),
            selected: spec.audience(entry.settings),
            locked: spec.isLocked(entry.settings), lockedByParent: spec.lockedByParent(entry.settings) || (kind !== "add" && spec.isLocked(entry.settings)),
            lockedText: LOCKED_BY_PARENT, saving: entry.saving, error: entry.error,
            footers: [...whoCanFooters(kind, entry.settings), ...(profilesOn() && kind !== "add" ? [PROFILE_PRIVACY_COPY.audienceNote] : [])], doneLabel: PRIVACY_COPY.done,
        });
        const pick = async (audience) => {
            if (audience === spec.audience(entry.settings) || spec.isLocked(entry.settings) || entry.saving) return;
            // Everyone is the opt-in to followers, so it asks first (WhoCanSeePostsSheet).
            if (kind === "posts" && audience === "everyone" && !await confirmSheet({
                title: PRIVACY_COPY.everyoneConfirmTitle, message: PRIVACY_COPY.everyoneConfirmMessage,
                confirmLabel: PRIVACY_COPY.everyoneConfirmAction, className: "privacy-confirm",
            })) return;
            if (!current()) return;
            entry.saving = true;
            entry.error = "";
            sheet.redraw();
            draw();
            const outcome = await saveWhoCan(api, userId, kind, audience);
            entry.saving = false;
            if (outcome.settings) entry.settings = outcome.settings;
            entry.error = outcome.error;
            sheet.redraw();
            if (current()) draw();
        };
        const sheet = showSheet(`[data-who-can="${kind}"]`, render, pick);
    }

    // SettingsInfoSheet: short paragraphs under a title, then Done, as this app's other Privacy sheets.
    function openProfilesInfo() {
        const sheet = document.createElement("dialog");
        sheet.className = "ui-sheet privacy-audience-sheet";
        sheet.setAttribute("aria-labelledby", "privacyInfoTitle");
        sheet.innerHTML = infoSheetMarkup({ ...PROFILE_PRIVACY_COPY, doneLabel: PRIVACY_COPY.done });
        sheet.addEventListener("click", (event) => { if (event.target === sheet || event.target.closest("[data-sheet-done]")) sheet.close(); });
        sheet.addEventListener("close", () => {
            sheet.remove();
            dialog.querySelector("[data-privacy-profiles]")?.focus({ preventScroll: true });
        }, { once: true });
        document.body.append(sheet);
        sheet.showModal();
        sheet.querySelector("#privacyInfoTitle").focus({ preventScroll: true });
    }

    async function openDevicesPage() {
        try {
            const { openDevices } = await import("./devices.js");
            if (current()) openDevices({ api, userId, returnFocus: () => dialog.querySelector("[data-privacy-devices]")?.focus({ preventScroll: true }) });
        } catch {
            if (current()) void alertSheet({ title: DEVICES_COPY.loadFailed });
        }
    }

    function showSheet(returnSelector, render, pick) {
        const sheet = document.createElement("dialog");
        sheet.className = "ui-sheet privacy-audience-sheet";
        sheet.setAttribute("aria-labelledby", "privacyAudienceTitle");
        const drawSheet = () => { sheet.innerHTML = audienceSheetMarkup(render()); };
        sheet.addEventListener("click", (event) => {
            const choice = event.target.closest("[data-audience]");
            if (choice) return void pick(choice.dataset.audience);
            if (event.target.closest("[data-sheet-done]")) return void sheet.close();
            if (event.target === sheet) {
                const box = sheet.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) sheet.close();
            }
        });
        sheet.addEventListener("close", () => {
            sheet.remove();
            dialog.querySelector(returnSelector)?.focus({ preventScroll: true });
        }, { once: true });
        drawSheet();
        document.body.append(sheet);
        sheet.showModal();
        sheet.querySelector("#privacyAudienceTitle")?.focus({ preventScroll: true });
        return {
            close: () => sheet.close(),
            redraw() {
                if (!sheet.open || !current()) return;
                const scroll = sheet.querySelector(".privacy-audience-body").scrollTop;
                const focused = sheet.contains(document.activeElement) ? document.activeElement : null;
                drawSheet();
                sheet.querySelector(".privacy-audience-body").scrollTop = scroll;
                if (focused) {
                    const target = focused.matches("[data-sheet-done]") ? "[data-sheet-done]" : "#privacyAudienceTitle";
                    sheet.querySelector(target)?.focus({ preventScroll: true });
                }
            },
        };
    }

    dialog.addEventListener("click", (event) => {
        const target = event.target;
        if (target.closest("[data-privacy-back]")) return void dialog.close();
        if (target.closest("[data-privacy-profiles]")) return void openProfilesInfo();
        const row = target.closest("[data-who-can]");
        if (row) return void openSheet(row.dataset.whoCan);
        const info = target.closest("[data-privacy-info]");
        if (info) {
            const polls = info.dataset.privacyInfo === "polls";
            return void alertSheet({
                title: polls ? POLL_PARTICIPATION_COPY.title : PRIVACY_COPY.activityInfoTitle,
                message: polls ? POLL_PARTICIPATION_COPY.info : PRIVACY_COPY.activityInfo,
                confirmLabel: PRIVACY_COPY.done,
            });
        }
        const toggle = target.closest("[data-privacy-toggle]");
        if (toggle && !toggle.disabled) {
            const on = toggle.getAttribute("aria-checked") !== "true";
            const id = toggle.dataset.privacyToggle;
            if (id === "picks") return void setTexts({ pick_texts: on });
            if (id === "reminders") return void setTexts({ texts_to_me: on });
            return void (id === "polls" ? setPolls(on) : setActivity(on));
        }
        if (target.closest("[data-activity-retry]")) return void loadActivity();
        if (target.closest("[data-privacy-blocked]")) return void openBlocked?.();
        if (target.closest("[data-privacy-for-you-blocks]")) return void openForYouBlocks?.();
        if (target.closest("[data-privacy-devices]")) return void openDevicesPage();
        if (target.closest("[data-privacy-username]")) return void discovery.open(showSheet);
        if (target.closest("[data-privacy-parent]")) return void parentAccess.open(() => dialog.querySelector("[data-privacy-parent]")?.focus({ preventScroll: true }));
        if (target.closest("[data-privacy-school]")) {
            return void openSchoolDetailsSheet({ api, userId, returnFocus: () => dialog.querySelector("[data-privacy-school]")?.focus({ preventScroll: true }) });
        }
    });
    dialog.addEventListener("close", () => {
        // Its sheets and confirmations go with it.
        document.querySelectorAll("dialog.privacy-audience-sheet, dialog.privacy-confirm").forEach((open) => open.close());
        stopSchool();
        dialog.remove();
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    }, { once: true });

    const stopSchool = onSchoolDetailsChange(() => { if (current()) draw(); });
    draw();
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector("#privacyScreenTitle")?.focus({ preventScroll: true });
    await Promise.all([discovery.load(), loadWhoCan(), loadPolls(), loadActivity(), loadTexts(), loadSchoolDetails(api, userId), parentAccess.load()]);
}
