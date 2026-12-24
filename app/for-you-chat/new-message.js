import { avatarMarkup, esc, ICONS } from "../for-you/view.js";
import { uiIcon } from "../ui-icons-more.js";

const limit = 20;

function refusal(error, handle) {
    const code = error.detail?.code;
    if (error.status === 503) return "Chat is taking a short break. Try again soon.";
    if (code === "for_you_messaging_paused" || code === "new_people_limit") return error.detail.message || "Couldn't open this chat.";
    if (error.status === 404 || code === "chat_unavailable") return `You can’t message @${handle} right now.`;
    if (error.status === 429) return code === "rate_limited"
        ? "You’ve sent a lot of message requests today. Try again tomorrow."
        : "You’re sending a lot. Wait a minute, then try again.";
    return "Couldn't open this chat.";
}

export function newMessage({ actor, screen, host, valid, base, request, write, show, drafts }, state, username) {
    const pane = screen.querySelector(".dm-pane");
    const user = base.replace(/\/for-you-chats$/, "");
    pane.innerHTML = `<label class="dm-find">${ICONS.search}
        <input type="search" placeholder="Search For You profiles" aria-label="Search For You profiles"
            autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" enterkeyhint="search" maxlength="32">
        </label>
        <div class="dm-scroll dm-people"><small>Only For You profiles show up here, not main accounts. As @${esc(username)} you can message profiles you follow each other with, or ones that take messages from everyone.</small>
        <p role="status"></p><button type="button" class="fy-follow-button" hidden>Try again</button>
        <div data-results></div></div>`;
    const field = pane.querySelector("input");
    const rows = pane.querySelector("[data-results]");
    const status = pane.querySelector('[role="status"]');
    const retry = pane.querySelector("button");
    let timer, controller;

    function cancel() {
        clearTimeout(timer);
        controller?.abort();
    }

    async function open(person, button, signal) {
        if (!valid() || signal.aborted || button.disabled) return;
        for (const row of rows.children) row.disabled = true;
        button.setAttribute("aria-busy", "true");
        status.textContent = "Loading…";
        const key = state.requestIds.get(person.id) || crypto.randomUUID();
        state.requestIds.set(person.id, key);
        try {
            const room = await write("", { peer_identity_id: person.id, client_request_id: key }, "POST", signal);
            if (!valid() || signal.aborted) return;
            if (!room?.id || room.identity_id !== actor || room.peer_identity_id !== person.id) throw new Error("Unexpected room");
            state.requestIds.delete(person.id);
            show({ chatId: room.id, peerId: person.id, peerHandle: person.username }, room);
        } catch (error) {
            if (!valid() || signal.aborted) return;
            if (error.status === 403 || error.status === 404) drafts.forgetPeer(person.id);
            status.textContent = refusal(error, person.username);
            for (const row of rows.children) row.disabled = false;
            button.removeAttribute("aria-busy");
        }
    }

    function row(person, signal) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "dm-row";
        button.dataset.haptic = "selection";
        button.setAttribute("aria-label", `Message @${person.username}`);
        let avatar_url = person.avatar_url;
        if (avatar_url) host.mediaKeys.handHeaders(avatar_url, person.avatar_request_headers);
        else if (person.has_avatar) avatar_url = `${host.getAPI().baseURL}${user}/posting-identities/${encodeURIComponent(person.id)}/public/avatar?variant=thumb`;
        const verified = person.school_email_verified === true
            ? `<span role="img" aria-label="School email verified">${uiIcon("shield-check")}</span>` : "";
        button.innerHTML = `${avatarMarkup({ ...person, avatar_url })}
            <span><b>@${esc(person.username)}${verified}</b>${person.bio ? `<small>${esc(person.bio)}</small>` : ""}</span>
            ${uiIcon("bubble-filled")}`;
        button.onclick = () => open(person, button, signal);
        return button;
    }

    async function search(prefix, signal) {
        if (!valid() || signal.aborted) return;
        status.textContent = "Loading…";
        try {
            const query = new URLSearchParams({ q: prefix, limit });
            const { profiles } = await request(`${user}/for-you-profiles/search?${query}`, { signal });
            if (!valid() || signal.aborted) return;
            const matches = profiles.slice(0, limit).filter(p => p?.id && p.username && p.id !== actor);
            rows.replaceChildren(...matches.map(p => row(p, signal)));
            status.textContent = matches.length ? "" : `No For You profiles start with @${prefix}.`;
        } catch (_) {
            if (!valid() || signal.aborted) return;
            status.textContent = "Couldn’t search right now. Check your connection.";
            retry.hidden = false;
        }
    }

    function update() {
        cancel();
        state.query = field.value;
        const prefix = field.value.trim().replace(/^@/, "").slice(0, 31);
        rows.replaceChildren();
        status.textContent = "";
        retry.hidden = true;
        if (!prefix) return;
        controller = new AbortController();
        timer = setTimeout(() => search(prefix, controller.signal), 250);
    }

    field.oninput = update;
    field.onkeydown = event => { if (event.key === "Enter") field.blur(); };
    retry.onclick = update;
    field.value = state.query;
    update();
    field.focus();
    return cancel;
}
