// ForYouFriendAskStore. "Not now" is local to this browser and profile.
// Never infer a person's permission from the absence of an API result.
import { ICONS, esc } from "./view.js";
import { forYouSetupAPI } from "./profile-gate.js";
import { uiIcon } from "../ui-icons.js";

const answered = new Set();
const key = id => "valid:forYou.friendAsk.answered:" + id;

function hasAnswered(id) {
    if (answered.has(id)) return true;
    try { return localStorage.getItem(key(id)) === "1"; } catch { return false; }
}

export function rememberFriendChoice(id) {
    answered.add(id);
    try { localStorage.setItem(key(id), "1"); } catch { /* Remember for this visit. */ }
}

export function readConsent(answer) {
    return typeof answer === "boolean" ? answer : typeof answer?.enabled === "boolean" ? answer.enabled : null;
}

export async function askFriends(header, identity, current) {
    const { id, username, is_private: privateProfile } = identity;
    if (!id || !username || typeof privateProfile !== "boolean" || hasAnswered(id)) return;
    const setup = await forYouSetupAPI();
    if (!current() || !setup) return;
    const consent = readConsent(await setup.friendSuggestionConsent(id).catch(() => null));
    if (!current() || hasAnswered(id) || consent == null) return;
    if (consent) return rememberFriendChoice(id);

    const card = document.createElement("section");
    card.className = "fy-friend-ask";
    card.dataset.fyFriendAsk = id;
    card.innerHTML = `<span class="fy-auto-avatar">${ICONS.person}</span>
        <div><h2>Let your friends find you?</h2><p>Friends on For You can ${privateProfile ? "ask to " : ""}follow @${esc(username)}. They’ll see it’s you.</p></div>
        <div class="fy-ask-actions"><button type="button" data-haptic="light" data-suggest>Suggest to friends</button><button type="button" data-haptic="light">Not now</button></div>
        <p role="alert" hidden></p>`;
    const photo = header.querySelector(".fy-header-profile-photo img");
    if (photo) card.querySelector(".fy-auto-avatar").replaceChildren(photo.cloneNode());
    header.append(card);
    const live = () => current() && card.isConnected;
    card.addEventListener("click", async event => {
        const button = event.target.closest("button");
        if (!button || !live() || button.disabled || hasAnswered(id) || header.closest("[hidden]")) return;
        if (!button.hasAttribute("data-suggest")) {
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
        let enabled = readConsent(await setup.setFriendSuggestionConsent(id, true).catch(() => null));
        if (!live()) return;
        // The write might have reached the server even if its response was lost.
        if (enabled == null) enabled = readConsent(await setup.friendSuggestionConsent(id).catch(() => null));
        if (!live()) return;
        busy(false);
        if (enabled !== true) {
            error.textContent = "Couldn't turn this on. Try again.";
            error.hidden = false;
            return;
        }
        rememberFriendChoice(id);
        card.setAttribute("role", "status");
        card.innerHTML = `${uiIcon("checkmark-circle-filled")}<span>Your friends can now find @${esc(username)}.</span>`;
        setTimeout(() => card.remove(), 2500);
    });
}
