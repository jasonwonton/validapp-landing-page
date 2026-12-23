import { currentForYouSelection } from "../for-you/profile-gate.js";
import { PROFILE_MORE_COPY } from "../for-you/profile-more.js";
import { avatarMarkup, esc, ICONS } from "../for-you/view.js";
import { uiIcon } from "../ui-icons.js";
import { showToast } from "../toast.js";

// A room names an alternate identity, never a main account. Only make the
// title actionable once the room has verified the peer for this visit.
export function peerTitle({ host, screen, actor, valid, back, forgetPeer }) {
    const title = screen.querySelector("header strong");
    const acting = "For You · " + title.querySelector("small").textContent;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dm-peer-title";
    button.dataset.haptic = "selection";
    let peer, child, opening = false, markup;
    const inFront = () => screen === [...document.querySelectorAll(".detail-screen:not(.hidden)")].at(-1);
    function clear() {
        peer = null;
        if (child && !child.classList.contains("hidden")) host.closeScreen(child);
        if (button.isConnected) button.replaceWith(title);
    }
    function update(room) {
        const id = room.peer_identity_id;
        if (!id || id === actor || !room.peer_username) return clear();
        peer = { user_id: id, identity_kind: "alt", username: room.peer_username, avatar_url: room.peer_avatar_url };
        const verified = room.peer_school_email_verified === true;
        const next = `${avatarMarkup(peer, { size: "row" })}<strong>
            <span><span data-title>@${esc(peer.username)}</span>${verified ? uiIcon("shield-check") : ""}${room.muted ? ICONS.muted : ""}</span>
            <small>${esc(acting)}</small></strong>`;
        if (next !== markup) {
            markup = next;
            button.innerHTML = next;
            button.setAttribute("aria-label", `View @${peer.username}’s profile`);
            button.setAttribute("aria-description", [verified && "School email verified", acting, room.muted && "Muted"].filter(Boolean).join(", "));
        }
        if (title.isConnected) title.replaceWith(button);
    }
    function intro(prompt) {
        if (!peer) return '<div class="dm-intro"></div>';
        return `<div class="dm-intro">
            <button type="button" data-do="peer" data-haptic="selection" aria-label="${esc(button.getAttribute("aria-label"))}">
                ${avatarMarkup(peer, { size: "profile" })}<strong>@${esc(peer.username)}</strong>
            </button>${prompt ? `<p>${esc(prompt)}</p>` : ""}
        </div>`;
    }
    async function open(trigger) {
        if (opening || !peer || !inFront() || !valid()) return;
        const owner = peer;
        const current = () => valid() && !document.hidden && peer?.user_id === owner.user_id && inFront();
        opening = true;
        try {
            const selection = await currentForYouSelection();
            if (!current() || selection?.for_you_mode !== "profile" || selection.identity_id !== actor) return;
            await host.openProfile(owner, {
                current,
                opened(profile) {
                    child = profile;
                    screen.inert = true;
                },
                blocked() {
                    forgetPeer(owner.user_id);
                    if (valid()) back();
                },
            });
        } catch (_) {
            if (current()) showToast(PROFILE_MORE_COPY.loadFailedTitle);
        } finally {
            child = null;
            opening = false;
            screen.inert = false;
            if (current()) (trigger.isConnected ? trigger : button).focus({ preventScroll: true });
        }
    }
    button.onclick = () => open(button);
    return { update, clear, intro, open };
}
