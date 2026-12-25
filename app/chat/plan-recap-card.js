import { uiIcon } from "../ui-icons-more.js";
import { escapeChatHTML as esc } from "./models.js";

// PlanRecapText. The legacy body lists everyone, including the viewer by name.
const did = {
    football_game: "went to the football game", basketball_game: "went to the basketball game",
    baseball_game: "went to the baseball game", sports_game: "went to the game", hang_out: "hung out",
    get_food: "got food", boba: "got boba", movie: "went to the movies", mall: "went to the mall",
    game: "played games", study: "studied",
};

export function recapAvailable(message, chatId, viewer) {
    const plan = message?.plan;
    if (!plan || !chatId || !viewer || message.plan_message_role !== "recap" || message.kind !== "system" ||
        message.status !== "active" || message.chat_id !== chatId || plan.chat_id !== chatId ||
        plan.id !== message.plan_id || !plan.id || plan.status !== "active" || !plan.activity?.label ||
        !Number.isSafeInteger(plan.memento_count) || plan.memento_count < 1 || !Array.isArray(plan.participants)) return false;
    // The card carries up to ten names. The photos endpoint checks actual
    // membership, including in larger groups where the viewer may be omitted.
    return plan.participants.some(p => p?.user_id === viewer) || (plan.participants.length === 10 && plan.participant_count > 10);
}

function headline(plan, viewer, blocked) {
    const people = plan.participants.filter(p => p?.user_id && p.user_id !== viewer && !blocked(p.user_id));
    const names = ["You", ...people.map(p => p.first_name).filter(Boolean)];
    const count = Math.max(plan.participant_count || 0, names.length);
    let who = names[0];
    if (count === 2) who += names.length === 2 ? " and " + names[1] : " & 1 other";
    else if (count === 3 && names.length === 3) who += ", " + names[1] + " & " + names[2];
    else if (count > 1) who += names.length > 1 ? ", " + names[1] + " & " + (count - 2) + " others" : " & " + (count - 1) + " others";
    const { key, text, label, emoji } = plan.activity;
    return who + (!text?.trim() && Object.hasOwn(did, key) ? " " + did[key] : ": " + label) + (emoji ? " " + emoji : "");
}

let style;
export function recapButton(message, viewer, blocked) {
    if (!style) {
        style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = new URL("./plan-recap.css", import.meta.url).href;
        style.onerror = () => { style.remove(); style = null; };
        document.head.append(style);
    }
    const plan = message.plan;
    const title = headline(plan, viewer, blocked);
    const count = plan.memento_count === 1 ? "1 pic" : plan.memento_count + " pics";
    return `<button type="button" class="chat-recap-card" data-plan-recap="${esc(message.id)}"
        aria-label="${esc(title)} · ${count}" aria-description="Opens the Hangout">
        <i aria-hidden="true">${esc(plan.activity.emoji || "✨")}</i>
        <strong>${esc(title)}</strong><small>${uiIcon("camera")}${count}</small>${uiIcon("next")}</button>`;
}
