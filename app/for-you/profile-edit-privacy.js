import { profileDetail } from "./profile-detail.js";
import { COMMENTS_FROM, COMMENTS_FROM_DETAILS, COMMENTS_FROM_TITLES } from "./post-model.js";
import { forYouConfig, forYouUserId } from "./profile-gate.js";
import { ICONS, esc } from "./view.js";
import { noticeMarkup } from "./setup.js";
import { EDIT_COPY } from "./profile-edit-model.js";

const messageRows = [
    ["everyone", "Everyone", "Anyone on For You can send you up to 3 messages as a request."],
    ["mutuals", "Mutuals", "Only profiles you follow that follow you back can message you."],
    ["nobody", "No one", "No one can message you. Chats you have stay readable."],
];
const commentRows = COMMENTS_FROM.map(key => [key, COMMENTS_FROM_TITLES[key], COMMENTS_FROM_DETAILS[key]]);
const wordKey = word => word.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");

function options(rows, current, busy) {
    return rows.map(([key, title, detail]) => `<button type="button" class="fy-privacy-option" data-pick="${key}"
        aria-pressed="${current === key}" ${busy ? "disabled" : ""}>
        <span>${esc(title)}<small>${esc(detail)}</small></span>
        <i aria-hidden="true">${current === key ? ICONS.check : ""}</i>
    </button>`).join("");
}

// Separate from Save, which writes only the handle and bio. Keep the editor
// mounted underneath a detail screen, so typing and scroll position survive.
export function createPrivacyCards(editor, identity, api) {
    const cards = document.createElement("div");
    cards.className = "fy-edit-privacy";
    const id = identity.id;
    const owner = forYouUserId();
    const enabled = () => owner && owner === forYouUserId() && forYouConfig().enable_web_for_you === true && forYouConfig().for_you_enabled === true;
    const chat = () => enabled() && forYouConfig().for_you_chat_enabled === true;
    const active = () => editor.open && enabled();
    const comments = { current: identity.comments_from, busy: false, error: null };
    const messages = { current: null, busy: false, error: null };
    let words = null, wordError = null, wordBusy = false, draft = "";
    let screen;

    // Keep independent async reads from replacing another row during a tap.
    const slots = Array.from({ length: 4 }, () => {
        const slot = document.createElement("div");
        slot.className = "fy-edit-privacy";
        cards.append(slot);
        return slot;
    });
    const rendered = [];
    function render() {
        const commentsRow = COMMENTS_FROM.includes(comments.current) ? `
            <button type="button" class="fy-setup-card fy-privacy-link" data-comments>
                <span>Who can comment<small>${COMMENTS_FROM_TITLES[comments.current]}</small></span>${ICONS.back}
            </button>` : "";
        const messageCard = chat() ? `
            <section class="fy-setup-card fy-privacy-card">
                <h3>Messages</h3>
                ${messages.current ? options(messageRows, messages.current, messages.busy)
                    : messages.busy ? '<span class="fy-setup-spinner"></span>'
                    : `<button type="button" class="fy-setup-secondary fy-edit-load" data-load>${EDIT_COPY.loadSetting}</button>`}
                ${noticeMarkup(messages.error)}
            </section>` : "";
        const wordCard = words || wordError ? `
            <section class="fy-setup-card fy-privacy-card">
                <h3>Comments</h3>
                <button type="button" data-words class="fy-privacy-link">
                    <span>Blocked words<small>Hide comments on your posts that use words or phrases you choose. Only you see your list.</small></span>
                    ${words ? `<small>${words.words.length}</small>` : ""}${ICONS.back}
                </button>
            </section>` : "";
        const history = identity.profile_view_history_available === true ? `
            <button type="button" class="fy-setup-card fy-privacy-link" data-history>
                <span>Profile views<small>See who viewed your profile, or turn it off.</small></span>${ICONS.back}
            </button>` : "";
        [commentsRow, history, messageCard, wordCard].forEach((html, i) => {
            if (rendered[i] === html) return;
            rendered[i] = html;
            slots[i].innerHTML = html;
        });
    }

    const readMessages = answer => messageRows.some(row => row[0] === answer?.messages_from) ? answer.messages_from : null;
    async function updateMessages(choice) {
        if (!active() || !chat() || messages.busy || choice === messages.current) return;
        messages.busy = true;
        messages.error = null;
        if (choice) messages.current = choice;
        render();
        try {
            const answer = await (choice ? api.setMessagesFrom(id, choice) : api.messagesFrom(id));
            messages.current = readMessages(answer);
            if (!messages.current) messages.error = EDIT_COPY.settingLoadFailed;
        } catch {
            // Reconcile a lost response before claiming a change failed.
            if (!active() || !chat()) return;
            messages.current = choice ? readMessages(await api.messagesFrom(id).catch(() => null)) : null;
            messages.error = !choice ? EDIT_COPY.settingLoadFailed : messages.current === choice ? null
                : messages.current ? EDIT_COPY.settingFailed : EDIT_COPY.settingUnconfirmed;
        } finally {
            messages.busy = false;
            if (active()) render();
        }
    }

    function detail(title) {
        screen = profileDetail(title, editor, () => comments.busy || (words && wordBusy));
        return screen.querySelector(".fy-setup-body");
    }

    function openComments() {
        const body = detail("Who can comment");
        function draw() {
            body.innerHTML = `<p class="fy-setup-detail">Who can comment on this profile's posts. You can change it for one post when you post it.</p>
                <section class="fy-setup-card fy-privacy-card">${options(commentRows, comments.current, comments.busy)}</section>
                ${noticeMarkup(comments.error)}`;
        }
        body.onclick = async event => {
            const value = event.target.closest("[data-pick]")?.dataset.pick;
            if (!active() || !COMMENTS_FROM.includes(value) || comments.busy || value === comments.current) return;
            window.ValidPreferences?.haptic?.("selection");
            comments.busy = true;
            comments.error = null;
            draw();
            try {
                const answer = await api.setCommentsFrom(id, value);
                if (answer?.id !== id || !COMMENTS_FROM.includes(answer.comments_from)) throw new Error();
                comments.current = answer.comments_from;
            } catch (error) {
                comments.error = error?.unconfirmed ? EDIT_COPY.settingUnconfirmed : EDIT_COPY.changeFailed;
            } finally {
                comments.busy = false;
                if (active()) { draw(); render(); }
            }
        };
        draw();
    }

    async function updateWords(next) {
        if (!active() || wordBusy) return;
        wordBusy = true;
        wordError = null;
        try {
            const result = await (next ? api.setBlockedWords(id, next) : api.blockedWords(id));
            if (!Array.isArray(result?.words) || !Number.isInteger(result.limit) || !Number.isInteger(result.max_chars)) throw new Error();
            words = result;
            return true;
        } catch (error) {
            if (error?.status !== 404 || next) wordError = next ? "Couldn’t save your blocked words. Try again." : "Couldn’t load your blocked words. Try again.";
            return false;
        } finally {
            wordBusy = false;
            if (active()) render();
        }
    }

    function openWords() {
        const body = detail("Blocked words");
        const trimmed = () => draft.trim().replace(/\s+/gu, " ");
        const canAdd = () => !wordBusy && words && words.words.length < words.limit && trimmed()
            && [...trimmed()].length <= words.max_chars && !words.words.some(word => wordKey(word) === wordKey(trimmed()));
        function draw() {
            const list = words?.words || [];
            body.innerHTML = `<p class="fy-setup-detail">Comments on your posts that use these words or phrases are hidden from everyone else. Only you see your list.</p>
                ${words ? `<form class="fy-word-form">
                    <input placeholder="Add a word or phrase" aria-label="Add a word or phrase" autocorrect="off" autocapitalize="none"
                        autocomplete="off" spellcheck="false" value="${esc(draft)}" ${wordBusy || list.length >= words.limit ? "disabled" : ""}>
                    <button type="submit" ${canAdd() ? "" : "disabled"}>Add</button>
                </form><p class="fy-setup-detail" role="status">${list.length} of ${words.limit}</p>`
                : '<button type="button" class="fy-setup-secondary" data-retry>Try again</button>'}
                ${noticeMarkup(wordError)}
                ${list.length ? `<div class="fy-setup-card fy-privacy-card">${list.map((word, index) => `<div class="fy-word-row">${esc(word)}
                    <button type="button" aria-label="Remove ${esc(word)}" data-remove="${index}" ${wordBusy ? "disabled" : ""}>${ICONS.close}</button></div>`).join("")}</div>` : ""}
                ${words ? `<p class="fy-setup-detail">Words match on their own, in any case. Up to ${words.max_chars} characters each. Commenters aren’t told.</p>` : ""}`;
        }
        body.oninput = event => {
            draft = event.target.value;
            body.querySelector("[type=submit]").disabled = !canAdd();
        };
        body.onsubmit = async event => {
            event.preventDefault();
            if (!canAdd() || !active()) return;
            const saved = updateWords([...words.words, trimmed()]);
            draw();
            if (await saved) draft = "";
            draw();
        };
        body.onclick = async event => {
            const button = event.target.closest("button");
            if (!button || wordBusy || !active()) return;
            if (button.hasAttribute("data-retry")) await updateWords();
            else if (button.hasAttribute("data-remove")) {
                const saved = updateWords(words.words.filter((_, index) => index !== Number(button.dataset.remove)));
                draw();
                await saved;
            } else return;
            draw();
        };
        draw();
    }

    cards.onclick = event => {
        const button = event.target.closest("button");
        if (!button || !active() || screen?.open) return;
        if (button.hasAttribute("data-history")) {
            void import("./profile-views.js").then(({ openViews }) => {
                if (active() && !screen?.open) screen = openViews(identity, api, editor);
            });
        } else if (button.hasAttribute("data-comments")) openComments();
        else if (button.hasAttribute("data-words")) openWords();
        else if (button.hasAttribute("data-load")) void updateMessages();
        else if (button.dataset.pick) {
            window.ValidPreferences?.haptic?.("selection");
            void updateMessages(button.dataset.pick);
        }
    };
    if (active()) {
        render();
        if (chat()) void updateMessages();
        void updateWords();
    }
    return cards;
}
