import { esc } from "../for-you/view.js";
import { warningKind } from "./safety.js";

export function composer({ form, valid, remember, send, sentCount, room, onMessage, onRefusal, onDelivery, mine }) {
    form.innerHTML = `<div data-reply hidden></div><div role="status" hidden></div>
        <div class="dm-input"><textarea aria-label="Message" placeholder="Message" rows="1" maxlength="2000"></textarea>
        <button aria-label="Send" type="submit" disabled>
            <svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button></div>`;
    const text = form.querySelector("textarea");
    const submit = form.querySelector("button");
    const reply = form.querySelector("[data-reply]");
    const status = form.querySelector("[role=status]");
    let sending = false, target, pending, warned, nudged;
    let delivery;
    function setDelivery(next) {
        if (delivery === next) return;
        delivery = next;
        onDelivery(next);
    }
    const body = () => text.value.trim();
    function update() {
        text.readOnly = sending;
        submit.disabled = sending || !body() || !status.hidden && Boolean(status.querySelector("[data-anyway]"));
    }
    function resetWarning() {
        status.hidden = true;
        status.replaceChildren();
        pending = null;
        setDelivery(null);
        if (!body()) warned = nudged = null;
        update();
    }
    function clear() {
        text.value = "";
        clearReply();
        resetWarning();
    }
    function clearReply() {
        target = null;
        reply.hidden = true;
        reply.replaceChildren();
    }
    function reconcileReply(visible) {
        if (!target || visible(target.id)) return;
        clearReply();
    }
    function replyTo(message) {
        if (sending) return;
        target = message;
        reply.hidden = !message;
        reply.innerHTML = message ? `<span>Replying to ${mine(message) ? "yourself" : "@" + esc(room().peer_username)} · ${esc(message.body)}</span><button type="button" aria-label="Cancel reply">×</button>` : "";
        if (message) reply.querySelector("button").onclick = () => replyTo(null);
        resetWarning();
        text.focus();
    }
    function warn(message, proceed) {
        status.hidden = false;
        status.innerHTML = `<p>${esc(message)}</p><button type="button">Edit</button><button type="button" data-anyway>Send anyway</button>`;
        status.querySelector("button").onclick = () => { resetWarning(); text.focus(); };
        status.querySelector("[data-anyway]").onclick = () => {
            if (!pending || sending || !valid() || form.hidden) return;
            // The quote can disappear before the nudge arrives or while it
            // is visible. Both warnings precede delivery. A transport retry
            // still needs the exact original key and quote.
            if (!target) delete pending.reply_to_message_id;
            proceed();
        };
        update();
    }

    async function deliver() {
        if (!valid() || sending || form.hidden || !pending) return;
        const payload = pending;
        // A lost acknowledgement can mean it was sent. Only the original
        // retry key may resend this body, never a restored text draft.
        remember("");
        sending = true;
        status.hidden = true;
        setDelivery({ body: payload.body, replyId: payload.reply_to_message_id,
            created_at: delivery?.created_at || new Date().toISOString(), sending: true });
        update();
        let message;
        try {
            message = await send(payload);
        } catch (error) {
            if (!valid() || !room()) return;
            const detail = error?.detail;
            const retryable = !error.status || error.status >= 500 || error.status === 408;
            if (!retryable && ![401, 403, 404].includes(error.status)) remember(text.value);
            setDelivery(retryable ? { ...delivery, sending: false } : null);
            if (error.status === 409 && detail?.code === "dm_putdown_nudge") {
                nudged = true;
                warn([detail.title, detail.message].filter(Boolean).join(" · ") || "This might be hurtful.", () => {
                    pending.nudge_response = "sent_anyway";
                    void deliver();
                });
            } else {
                status.hidden = false;
                const unavailable = error.status === 400 && detail?.code === "reply_unavailable" && payload.reply_to_message_id;
                if (unavailable) {
                    // The server refused this quote before writing. Preserve
                    // the draft's safety choices and wait for an explicit tap.
                    clearReply();
                    pending = { ...payload };
                    delete pending.reply_to_message_id;
                    status.innerHTML = "<p>That message can’t be replied to. Tap to send without the reply.</p>";
                    onRefusal(error, payload.reply_to_message_id);
                } else {
                    status.textContent = detail?.message || (retryable ? "" : "Couldn't send your message.");
                    status.hidden = !status.textContent;
                }
                if (unavailable) {
                    const retry = document.createElement("button");
                    retry.type = "button";
                    retry.textContent = "Try again";
                    retry.onclick = deliver;
                    status.append(retry);
                } else if (!retryable) {
                    pending = null;
                    if (onRefusal(error)) resetWarning();
                }
            }
            return;
        } finally { sending = false; update(); }

        // A local render failure after server acknowledgement must never
        // turn a delivered message into a second send.
        if (!valid() || !room()) return;
        delivery = null;
        clear();
        onMessage(message);
        window.ValidPreferences?.haptic?.("success");
    }

    text.oninput = () => {
        if (!valid() || form.hidden || sending) return;
        remember(text.value);
        resetWarning();
    };
    text.onkeydown = event => {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        if (!submit.disabled) form.requestSubmit();
    };
    form.onsubmit = event => {
        event.preventDefault();
        if (submit.disabled || !valid() || form.hidden) return;
        if (pending) return void deliver();
        const kind = warningKind(body(), room(), sentCount());
        if (kind) warned = kind;
        pending = {
            body: body(), client_request_id: crypto.randomUUID(), nudge: true, shows_refusal: true,
            ...(target && { reply_to_message_id: target.id }),
            ...(warned && { solicitation_warning: kind ? "sent_anyway" : "edited", warning_kind: warned }),
            ...(nudged && { nudge_response: "edited" }),
        };
        if (kind) warn("This might make someone uncomfortable. Are you sure you want to send it?", deliver);
        else void deliver();
    };
    return {
        replyTo, reconcileReply, busy: () => sending,
        restore(value) {
            if (!value || text.value) return;
            text.value = value;
            update();
        },
        clear,
        retry() { if (delivery && !delivery.sending) return deliver(); },
        discard() { if (delivery && !sending) clear(); },
    };
}
