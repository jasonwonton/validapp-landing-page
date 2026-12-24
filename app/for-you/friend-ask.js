// ForYouFriendAskStore. "Not now" is local to this browser and profile.
// Never infer a person's permission from the absence of an API result.
import { ICONS, esc } from "./view.js";
import { PROFILES_CHANGED, forYouScreens, forYouSetupAPI, forYouUserId } from "./profile-gate.js";
import { EDIT_COPY } from "./profile-edit-model.js";
import { uiIcon } from "../ui-icons-more.js";

const answered = new Set();
const choices = new Map();
globalThis.addEventListener?.(PROFILES_CHANGED, event => {
    if (event.detail?.reset) {
        choices.clear();
        answered.clear();
    }
});
const key = id => "valid:forYou.friendAsk.answered:" + id;

function hasAnswered(id) {
    if (answered.has(id)) return true;
    try { return localStorage.getItem(key(id)) === "1"; } catch { return false; }
}

export function rememberFriendChoice(id) {
    if (answered.has(id)) return;
    answered.add(id);
    try { localStorage.setItem(key(id), "1"); } catch { /* Remember for this visit. */ }
}

function readConsent(answer) {
    return typeof answer === "boolean" ? answer : typeof answer?.enabled === "boolean" ? answer.enabled : null;
}

// The banner, Edit profile and Find friends all operate on this one setting.
// A reader arriving during a write waits for its confirmed answer. An older
// GET cannot overwrite a newer choice, even if it lands after the PUT.
export function friendConsent(id, setup) {
    const prior = choices.get(id);
    if (prior?.current()) return prior;
    const sameSession = forYouScreens().api.shareSession(forYouUserId());
    const current = () => sameSession() && choices.get(id) === choice;
    const read = async () => readConsent(await setup.friendSuggestionConsent(id).catch(() => null));
    let writing = null, latestWrite = null;

    const choice = {
        current,
        async load() {
            if (!current()) return null;
            if (writing) return writing;
            const before = latestWrite;
            const enabled = await read();
            if (!current()) return null;
            return before === latestWrite ? enabled : latestWrite;
        },
        async save(value) {
            if (!current()) return null;
            if (writing) return writing;
            const put = async () => {
                const enabled = readConsent(await setup.setFriendSuggestionConsent(id, value).catch(() => null));
                // The server may have committed a write whose response was lost.
                if (enabled == null && current()) return read();
                return enabled;
            };
            latestWrite = writing = put().finally(() => { writing = null; });
            const confirmed = await latestWrite;
            if (!current()) return null;
            if (confirmed === value) rememberFriendChoice(id);
            return confirmed;
        },
    };
    choices.set(id, choice);
    return choice;
}

export async function askFriends(header, identity, current) {
    const { id, username, is_private: privateProfile } = identity;
    if (!id || !username || typeof privateProfile !== "boolean" || hasAnswered(id)) return;
    const setup = await forYouSetupAPI();
    if (!current() || !setup) return;
    const choice = friendConsent(id, setup);
    const consent = await choice.load();
    if (!current() || !choice.current() || hasAnswered(id) || consent == null) return;
    if (consent) return rememberFriendChoice(id);

    const card = document.createElement("section");
    card.className = "fy-friend-ask";
    card.dataset.fyFriendAsk = id;
    card.innerHTML = `<span class="fy-auto-avatar">${ICONS.person}</span>
        <div><h2>Let your friends find you?</h2><p>Friends on For You can ${privateProfile ? "ask to " : ""}follow @${esc(username)}. They’ll see it’s you.</p></div>
        <div class="fy-ask-actions"><button type="button" data-haptic="light" data-suggest>Suggest to friends</button><button type="button" data-haptic="light" data-decline>Not now</button></div>
        <p role="alert" hidden></p>`;
    const photo = header.querySelector(".fy-header-profile-photo img");
    if (photo) card.querySelector(".fy-auto-avatar").replaceChildren(photo.cloneNode());
    header.append(card);
    const live = () => {
        if (!current() || !choice.current()) card.remove();
        return card.isConnected;
    };
    card.addEventListener("click", async event => {
        const button = event.target.closest("button");
        if (!button || !live() || button.disabled || button.hidden || hasAnswered(id) || header.closest("[hidden]")) return;
        if (button.hasAttribute("data-decline")) {
            rememberFriendChoice(id);
            card.remove();
            return;
        }
        function busy(value) {
            card.setAttribute("aria-busy", String(value));
            for (const b of card.querySelectorAll("button")) b.disabled = value;
        }
        busy(true);
        const error = card.querySelector('[role="alert"]');
        error.hidden = true;
        const enabled = button.hasAttribute("data-suggest") ? await choice.save(true) : await choice.load();
        if (!live()) return;
        busy(false);
        if (enabled !== true) {
            // Until we know it is off, neither dismissal nor repeating the
            // opt-in is safe. The only action here checks without writing.
            const unknown = enabled == null;
            const primary = card.querySelector(".fy-ask-actions button");
            primary.toggleAttribute("data-suggest", !unknown);
            primary.textContent = unknown ? EDIT_COPY.loadSetting : "Suggest to friends";
            card.querySelector("[data-decline]").hidden = unknown;
            error.textContent = unknown ? EDIT_COPY.settingUnconfirmed : "Couldn't turn this on. Try again.";
            error.hidden = false;
            return;
        }
        rememberFriendChoice(id);
        card.setAttribute("role", "status");
        card.innerHTML = `${uiIcon("checkmark-circle-filled")}<span>Your friends can now find @${esc(username)}.</span>`;
        setTimeout(() => card.remove(), 2500);
    });
}
