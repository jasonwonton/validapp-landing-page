import { safeMediaURL } from "../chat/models.js";
import { schoolChoice } from "../plans/model.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";

let styles;
function ensureStyles() {
    return styles ||= new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./school-offer.css", import.meta.url).href;
        link.onload = resolve;
        link.onerror = () => { styles = null; link.remove(); reject(); };
        document.head.append(link);
    });
}

// A daily Memento in a plan chat is still private to the chat until the
// viewer separately previews and posts it. Never derive the source from a bubble.
export async function openSchoolOffer({ api, owner, row, latest, current, controller, feedback }) {
    const { signal } = controller;
    const close = () => controller.abort();
    const mine = source => source?.entries?.find(e => e.user_id === owner && e.has_posted === true);
    const entry = mine(row);
    const key = "plans.schoolOffer." + owner;
    // DailyParticipantResponse returns explicit null for a single shot. Missing
    // or unreadable photo metadata is unsafe: the server always posts both shots.
    const sources = [entry?.image_url];
    if (entry?.swapped_image_url !== null) sources.push(entry?.swapped_image_url);
    if (!entry?.entry_id || sources.some(value => !safeMediaURL(value, api))) return close();
    function valid() {
        const next = latest();
        const own = mine(next);
        return !signal.aborted && current() && next?.ledger_date === row.ledger_date && next.chat_id === row.chat_id &&
            next.viewer_has_posted_today === true && next.viewer_has_shared === true && own?.entry_id === entry.entry_id &&
            Boolean(own.image_url) && (sources.length === 2 ? Boolean(own.swapped_image_url) : own.swapped_image_url === null);
    }
    if (!valid() || localStorage.getItem(key) === row.ledger_date) return close();
    await ensureStyles();
    if (!valid() || document.querySelector("dialog[open]") || localStorage.getItem(key) === row.ledger_date) return close();

    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet school-offer";
    dialog.setAttribute("aria-labelledby", "schoolOfferTitle");
    dialog.innerHTML = `<section class="ui-sheet-content">
        <h2 id="schoolOfferTitle">Your Memento is in the chat</h2>
        <div class="school-offer-body">
            <p>Want to share it with your school too? Only you decide, and only your own Memento.</p>
            <button type="button" class="primary-button">Preview post for School</button>
        </div>
        <button type="button" class="school-offer-done">Done</button>
    </section>`;
    const body = dialog.querySelector(".school-offer-body");
    const title = dialog.querySelector("h2");
    const done = dialog.querySelector(".school-offer-done");
    function active() {
        if (valid() && dialog.open) return true;
        close();
        return false;
    }
    const path = "/users/" + encodeURIComponent(owner) + "/memento-school-posts";
    const postId = crypto.randomUUID();
    function finish(heading, detail) {
        title.textContent = heading;
        body.textContent = detail;
        done.className = "primary-button";
        done.focus();
    }
    function denied(answer) {
        finish(schoolChoice({ ...answer, available: false }).detail, "Your Memento stays in the chat.");
    }

    async function preview() {
        if (!active()) return;
        title.textContent = "Post to School";
        body.innerHTML = '<p role="status">Checking…</p>';
        const photos = document.createElement("div");
        photos.className = "school-offer-photos";
        try {
            const loading = sources.map(source => {
                const img = new Image();
                img.src = safeMediaURL(source, api);
                img.alt = "Your Memento";
                photos.append(img);
                return img.decode();
            });
            const [answer] = await Promise.all([
                api.request(path + "/eligibility?daily_entry_id=" + encodeURIComponent(entry.entry_id), { method: "GET", signal }),
                ...loading,
            ]);
            if (!active()) return;
            if (answer?.available === false) return denied(answer);
            if (answer?.available !== true) throw new Error();
        } catch {
            if (!active()) return;
            body.innerHTML = '<p role="alert">Couldn’t load the preview.</p><button type="button" class="secondary-button">Try again</button>';
            body.querySelector("button").onclick = preview;
            return;
        }

        body.innerHTML = `<textarea aria-label="Caption" rows="2" placeholder="Write a caption"></textarea>
            <p class="school-offer-audience">${uiIcon("memento")} <span>Your school, your friends and your contacts can see ${sources.length > 1 ? "both photos" : "this photo"}.</span></p>
            <p role="alert"></p>
            <button type="button" class="primary-button">Post to School</button>`;
        body.prepend(photos);
        const field = body.querySelector("textarea");
        const post = body.querySelector("button");
        const error = body.querySelector("[role=alert]");
        const caption = () => field.value.trim();
        field.oninput = () => {
            const long = Array.from(caption()).length > 300;
            post.disabled = long || field.disabled;
            error.textContent = long ? "Keep the caption under 300 characters." : "";
        };
        post.onclick = async () => {
            if (!active() || post.disabled || Array.from(caption()).length > 300) return;
            post.disabled = field.disabled = done.disabled = true;
            post.textContent = "Posting…";
            error.textContent = "";
            try {
                const result = await api.request(path, { method: "POST", signal, body: JSON.stringify({
                    post_id: postId, daily_entry_id: entry.entry_id, caption: caption(), include_second_photo: sources.length > 1,
                }) });
                if (!active()) return;
                if (result?.post?.id !== postId || result.daily_entry_id !== entry.entry_id) throw new Error();
            } catch (failure) {
                if (!active()) return;
                post.disabled = field.disabled = done.disabled = false;
                post.textContent = "Post to School";
                const code = failure?.detail?.code;
                if (String(code).startsWith("school_post_")) return denied(failure.detail);
                error.textContent = code === "post_daily_limit" ? "You've posted a lot today. Try again tomorrow."
                    : userMessage(failure, "Couldn’t confirm your post. Try again.");
                return;
            }
            done.disabled = false;
            finish("Posted to School", "You can remove it anytime from the post's menu.");
            feedback("success");
        };
    }

    signal.addEventListener("abort", () => { dialog.close(); dialog.remove(); }, { once: true });
    window.addEventListener("valid:signed-out", close, { signal });
    window.addEventListener("valid:config-refreshed", () => { if (!valid()) close(); }, { signal });
    dialog.onclose = done.onclick = close;
    body.querySelector("button").onclick = preview;
    localStorage.setItem(key, row.ledger_date);
    document.body.append(dialog);
    dialog.showModal();
}
