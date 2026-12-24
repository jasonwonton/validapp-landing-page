// NewChatSendSummary and NewChatSendSummaryCard. The sender includes groups
// in the results, and two people with the same name are still two outcomes.
import { COPY, resetTime } from "../friends/model.js";
import { uiIcon } from "../ui-icons-more.js";
import { escapeChatHTML as esc } from "./models.js";

let formatter;
function names(values) {
    formatter ??= new Intl.ListFormat(undefined, { type: "conjunction" });
    return formatter.format(values);
}

function summary(results = []) {
    const sent = [], requests = [], failed = [], limited = [];
    let daily;
    for (const result of results) {
        switch (result.outcome) {
        case "sent": sent.push(result.name); break;
        case "requestOnly": requests.push(result.name); break;
        case "failed": failed.push(result); break;
        case "limited":
            limited.push(result.name);
            // A daily reset takes precedence over pending-request advice.
            if (result.limit === "daily") daily = result;
            break;
        }
    }
    const parts = [];
    if (sent.length) parts.push(`Sent to ${sent.length}`);
    if (requests.length) parts.push(`${requests.length} request only`);
    if (failed.length) parts.push(`${failed.length} couldn’t be added`);
    let limitLine = "";
    if (limited.length) {
        const count = limited.length === 1 ? "1 person" : `${limited.length} people`;
        if (daily) {
            const date = daily.resetsAt && new Date(daily.resetsAt);
            const advice = date && Number.isFinite(date.getTime()) ? `Resets ${resetTime(date)}.` : "Try again tomorrow.";
            limitLine = `Daily add limit reached — ${count} not added. ${advice}`;
        } else limitLine = `${count} not added. ${COPY.tooManyPending}`;
    }
    return { line: parts.join(" · "), limitLine, sent, requests, failed, limited };
}

/** Plain text for Chats if the picker closed before delivery finished. */
export function noticeAfterClose(results) {
    const { line, limitLine, failed, requests } = summary(results);
    if (!failed.length && !requests.length && !limitLine) return "";
    const parts = line ? [line + "."] : [];
    if (limitLine) parts.push(limitLine);
    if (failed.length) parts.push(`Not sent to ${names(failed.map(row => row.name))}.`);
    if (requests.length) parts.push(`Only a friend request went to ${names(requests)}.`);
    return parts.join(" ");
}

function detailsMarkup({ sent, requests, failed, limited }) {
    const row = (title, detail) => `<div><strong>${esc(title)}: </strong>${esc(detail)}</div>`;
    const rows = [];
    if (sent.length) rows.push(row("Sent", names(sent)));
    if (requests.length) rows.push(row("Request only", names(requests) + ". They can see messages once they accept."));
    for (const { name, reason } of failed) rows.push(row(name, reason || "Couldn't send. Try again."));
    if (limited.length) rows.push(row("Not added", names(limited)));
    return `<div class="chat-create-results-names" tabindex="0">${rows.join("")}</div>`;
}

export function resultsMarkup(results, { done = false, expanded = false } = {}) {
    if (!results?.length) return "";
    const totals = summary(results);
    const { line, limitLine, failed, limited } = totals;
    const headline = line && limitLine ? `${esc(line)} <small>${esc(limitLine)}</small>` : esc(line || limitLine);
    const icon = failed.length || limited.length
        ? '<span class="chat-create-results-warning" aria-hidden="true"></span>'
        : uiIcon("checkmark-circle-filled");
    return `<div class="chat-create-results">
        <button type="button" data-create-results data-haptic="selection" aria-expanded="${expanded}" aria-description="${expanded ? "Hides the names" : "Shows the names"}">
            ${icon}
            <span>${headline}</span>
            ${uiIcon("next")}
        </button>
        ${expanded ? detailsMarkup(totals) : ""}
        ${done ? '<button type="button" data-create-results-done data-haptic="light">Done</button>' : ""}
    </div>`;
}
