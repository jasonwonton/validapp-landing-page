// The server alone knows the age default, parent lock and rollout state.
// This choice applies to exact username lookup of the main account only.
import { PRIVACY_COPY } from "./privacy-model.js";

const title = "Find me by username";
const choices = [
    { audience: "anyone", icon: "everyone", label: "Anyone with my username",
        detail: "Anyone on Valid who types your username can find your main profile." },
    { audience: "known", icon: "friends", label: "People who know me",
        detail: "Only people at your school, in your contacts or already your friends can find you by username." },
];
const validChoice = value => choices.some(item => item.audience === value);
function available(data) {
    return data?.available === true && validChoice(data.setting) && validChoice(data.default)
        && typeof data.locked_by_age === "boolean" && typeof data.locked_by_parent === "boolean"
        && (!data.locked_by_age || data.setting === "known");
}

export function usernameDiscovery({ api, userId, current, draw }) {
    const path = `/users/${encodeURIComponent(userId)}/username-discovery`;
    let settings = null;
    let busy = false;
    let error = "";
    const locked = () => settings.locked_by_age || settings.locked_by_parent;

    async function load() {
        if (!current() || busy) return;
        busy = true;
        const data = await api.request(path).catch(failure => {
            if (settings && failure?.status !== 404) error = "Couldn’t load this. Try again.";
            return null;
        });
        busy = false;
        if (!current()) return;
        settings = available(data) ? data : null;
        draw();
    }

    function row() {
        if (!settings) return null;
        return { title, subtitle: choices.find(c => c.audience === settings.setting).label, locked: locked(), busy };
    }

    async function open(showSheet) {
        if (!current() || busy || !settings) return;
        // A linked parent may have changed this while Privacy was open.
        error = "";
        const render = () => ({
            kind: "username", title, selected: settings.setting,
            choices: choices.map(c => ({ ...c, note: c.audience === settings.default ? "Default for your age" : "" })),
            locked: locked(), lockedByParent: settings.locked_by_parent && !settings.locked_by_age,
            lockedByAge: settings.locked_by_age, lockedText: settings.locked_by_age
                ? "At your age, only people who know you can find you by username. This can’t be changed."
                : "A parent set this. Only they can change it.",
            saving: busy, error, doneLabel: PRIVACY_COPY.done,
            footers: api.config?.posting_identities_enabled === true
                ? ["For You profiles can always be found by their handles. This is about your main profile."] : [],
        });
        async function pick(value) {
            if (!current() || busy || !settings || locked() || !validChoice(value) || value === settings.setting) return;
            window.ValidPreferences?.haptic?.("selection");
            busy = true;
            error = "";
            settings = { ...settings, setting: value };
            refresh();
            draw();
            let result;
            try {
                result = await api.request(path, { method: "PUT", body: JSON.stringify({ setting: value }) });
            } catch (failure) {
                // A lost write response may already have landed. Never replay it.
                if (!current()) return;
                if (failure?.status !== 404) result = await api.request(path).catch(() => null);
                // A refused lock and an older, unlocked replica must never
                // combine to re-enable an action the server just forbade.
                if (failure?.detail?.code === "username_discovery_locked" && !result?.locked_by_age && !result?.locked_by_parent) result = null;
            }
            if (!current()) return;
            busy = false;
            settings = available(result) ? result : null;
            if (!settings || (!locked() && settings.setting !== value)) error = PRIVACY_COPY.saveFailed;
            draw();
            refresh();
        }
        const loading = load();
        const sheet = showSheet("[data-privacy-username]", render, pick);
        function refresh() {
            if (settings) sheet.redraw();
            else sheet.close();
        }
        await loading;
        if (current()) refresh();
    }
    return { load, row, open, get error() { return error; } };
}
