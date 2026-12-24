// ActivityLiveEvent.category + ActivityStore.bannerDuration. The event's
// family groups the bell, but its kind determines the push switch.
import { uiIcon } from "../ui-icons-more.js";

const DURATION = 4_000;
function category(kind) {
    switch (kind) {
    case "vote_received": case "identity_revealed": case "question_submitter_identity_revealed":
    case "targeted_by_boost": case "target_voted": case "free_week_reveal": return "votes";
    case "boost_expired": return "reminders";
    default: return "activity";
    }
}

export function needsActivityBanner(kind, reach) {
    return reach.permission !== "allowed" || reach.categories[category(kind)] === false;
}

function symbol(kind) {
    switch (kind) {
    case "targeted_by_boost": return "💘";
    case "vote_received": return "🗳️";
    case "identity_revealed": case "question_submitter_identity_revealed": case "free_week_reveal": return "👀";
    case "poll_commented": case "tbh_commented": return "💬";
    case "story_tagged": case "story_capture": return "📸";
    case "aura_gifted": return "🔥";
    default: return "✨";
    }
}

// The web camera and calls are dialogs. A chat push has priority over
// Activity. Never leave a queued banner to appear after a surface closes.
function overTabs() {
    return !document.hidden && document.body.classList.contains("authenticated")
        && !document.querySelector("dialog[open], .detail-screen:not(.hidden), .app-banner, #inAppPushBanner.visible, body.call-minimized, #chatsPanel.chat-room-open:not(.hidden)");
}

export function createActivityBanner({ notificationReach, allowed, open }) {
    let displayed, tap;
    function dismiss() {
        if (!displayed) return;
        clearTimeout(displayed.timer);
        displayed.observer.disconnect();
        displayed.root.remove();
        displayed = null;
    }

    function reset() {
        tap = null;
        dismiss();
    }

    function receive(event, current) {
        const activity = event?.activity;
        if (event?.type !== "activity_changed" || !activity) return;
        const { kind, destination } = activity;
        const title = typeof activity.title === "string" ? activity.title.trim().slice(0, 120) : "";
        const body = typeof activity.body === "string" ? activity.body.trim().slice(0, 240) : "";
        const eligible = () => current() && allowed(destination) && overTabs();
        if ((!title && !body) || !eligible() || !needsActivityBanner(kind, notificationReach())) return;

        dismiss();
        const root = document.createElement("aside");
        root.className = "activity-live-banner";
        root.setAttribute("role", "status");
        root.innerHTML = `<button type="button" class="activity-live-open">
            <span class="activity-live-icon" aria-hidden="true"></span>
            <span class="activity-live-copy"><strong></strong><small></small></span>
        </button><button type="button" class="activity-live-close" aria-label="Dismiss">${uiIcon("close")}</button>`;
        const icon = root.querySelector(".activity-live-icon");
        icon.classList.toggle("is-pink", kind === "targeted_by_boost");
        icon.textContent = symbol(kind);
        root.querySelector("strong").textContent = title;
        root.querySelector("small").textContent = body;
        const button = root.querySelector(".activity-live-open");
        button.setAttribute("aria-label", [title, body].filter(Boolean).join(". "));
        button.onclick = () => {
            if (displayed?.root !== root) return;
            dismiss();
            if (!eligible()) return;
            const token = tap = {};
            open(destination, () => tap === token && current() && allowed(destination) && !document.hidden);
        };
        root.querySelector(".activity-live-close").onclick = () => {
            if (displayed?.root === root) dismiss();
        };
        document.body.append(root);

        // Watch only while showing. Camera and call sheets set open, the
        // navigation stack and room toggle classes on their containers.
        const observer = new MutationObserver(() => {
            if (displayed?.root === root && !eligible()) dismiss();
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["open"], subtree: true });
        for (const node of document.querySelectorAll("body, #chatsPanel, #inAppPushBanner")) {
            observer.observe(node, { attributes: true, attributeFilter: ["class"], childList: node === document.body });
        }
        displayed = { root, observer, timer: setTimeout(dismiss, DURATION) };
    }

    return { receive, reset };
}
