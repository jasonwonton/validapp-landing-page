// The Creator program inside the app (iOS CreatorProgramView.swift): the offer,
// the content pack, "Submit a post" bound to the signed-in account, "Got it",
// and "My submissions". Submissions go to the authenticated routes
// (six7 app/api/creator_program.py: POST/GET /users/{id}/creator-submissions),
// so the Valid account comes from the session and is never typed.
// Loaded on demand; its stylesheet with it.

const LIBRARY_URL = "https://drive.google.com/drive/folders/1hKS7mpdqjbTuxLGs4SoMdtq8faGVRhSU?usp=drive_link";

// Six7Core CreatorProgramModels.swift.
export const TRACKS = Object.freeze([
    { value: "face", title: "Show your face" },
    { value: "edits", title: "Edits only" },
]);
export const PLATFORMS = Object.freeze([
    { value: "instagram", title: "Instagram", hint: "instagram.com/reel/...", logo: "../assets/app/instagram.webp", appIcon: true },
    { value: "tiktok", title: "TikTok", hint: "tiktok.com/@you/video/...", logo: "../assets/app/tiktok-icon-black-square.webp", appIcon: true },
    { value: "youtube", title: "YouTube", hint: "youtube.com/shorts/...", logo: "../assets/youtube-shorts.svg", appIcon: false },
]);
const FACE_IDEAS = [
    "\"Rating everyone at my school anonymously\"",
    "\"I found out who voted for me\"",
    "\"POV: the poll says you're the funniest\"",
    "\"My school's Valid results are insane\"",
];

// SF Symbol arrow.up.forward (the library and submission links).
const ARROW_UP_FORWARD = `<svg class="creator-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>`;

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

function ensureStylesheet() {
    if (document.querySelector("link[data-creator-styles]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.creatorStyles = "";
    document.head.append(link);
}

/** CreatorSubmissionsStore.submit's handle: trimmed, without @. */
export function cleanHandle(handle) {
    return String(handle ?? "").trim().replaceAll("@", "");
}

/** The last handle used on a platform (lastHandle(for:)), newest submission first. */
export function lastHandle(submissions, platform) {
    return submissions.find((submission) => submission.platform === platform)?.handle || null;
}

/** CreatorSubmissionRow.destination: creators paste bare hosts as often as full URLs. */
export function submissionLink(postURL) {
    const trimmed = String(postURL ?? "").trim();
    if (!trimmed) return null;
    const href = /^http/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try { return /^https?:$/.test(new URL(href).protocol) ? href : null; } catch (_) { return null; }
}

/** RelativeTimeText.abbreviated: "now", "5m", "3h", "2d", "4w". */
export function abbreviated(date, now = Date.now()) {
    const seconds = Math.max(0, (now - Date.parse(date)) / 1000);
    if (!Number.isFinite(seconds) || seconds < 60) return "now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
    if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
    if (seconds < 604_800) return `${Math.floor(seconds / 86_400)}d`;
    return `${Math.floor(seconds / 604_800)}w`;
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI (getCreatorSubmissions, submitCreatorPost)
 * @param {() => string|null} options.getUserId
 * @param {(error: unknown, fallback: string) => string} options.serverMessage UserFacingError.serverMessage
 */
export function createCreatorProgram({ getAPI, getUserId, serverMessage }) {
    let dialog = null;
    let session = 0;
    let view = null;

    const platformOf = (value) => PLATFORMS.find((platform) => platform.value === value) || PLATFORMS[0];
    const logo = (platform, size) => `<img class="creator-logo ${platform.appIcon ? "app-icon" : ""}" src="${platform.logo}" alt="" width="${size}" height="${size}" decoding="async">`;
    const segmented = (name, selected) => `<div class="creator-segmented" role="radiogroup">${TRACKS.map((track) => `<button type="button" role="radio" aria-checked="${track.value === selected}" data-creator-${name}="${track.value}">${escapeHTML(track.title)}</button>`).join("")}</div>`;
    const card = (title, body) => `<section class="creator-card"><h3>${escapeHTML(title)}</h3>${body}</section>`;
    const bullet = (text) => `<p class="creator-bullet"><span aria-hidden="true">•</span><span>${escapeHTML(text)}</span></p>`;
    const libraryLink = (title) => `<a class="creator-library-link" href="${LIBRARY_URL}" target="_blank" rel="noopener"><span><strong>${escapeHTML(title)}</strong><small>Opens our Drive folder</small></span>${ARROW_UP_FORWARD}</a>`;

    function screen() {
        const top = view.path.at(-1) || { route: "offer" };
        switch (top.route) {
            case "pack": return { title: "Content pack", html: packMarkup(top) };
            case "submit": return { title: "Submit your post", html: submitMarkup(top) };
            case "submitted": return { title: "Submitted", html: submittedMarkup(), noBack: true };
            case "submissions": return { title: "My submissions", html: submissionsMarkup() };
            default: return { title: "", html: offerMarkup() };
        }
    }

    function offerMarkup() {
        const count = view.submissions.length;
        return `<div class="creator-offer">
            <img src="../assets/app/crown.webp" alt="" width="64" height="64" decoding="async">
            <h2>Creator program</h2>
            <p class="creator-pitch">Post a reel about Valid.<br>Hit 10k views, get a week of God Mode.</p>
            <p class="creator-fine">Every reel that hits 10k adds another week.</p>
            <div class="creator-actions">
                <button class="primary-button" type="button" data-creator-go="submit">Submit a post</button>
                <button class="secondary-button" type="button" data-creator-go="pack">Get the content pack</button>
            </div>
            ${count ? `<button class="creator-text-link" type="button" data-creator-go="submissions">My submissions (${count})</button>` : ""}
        </div>`;
    }

    function packMarkup(top) {
        const body = top.track === "face"
            ? card("Hooks that work", `${FACE_IDEAS.map(bullet).join("")}${libraryLink("Watch example reels")}`)
            : card("Content library", `${bullet("Ready-to-post videos. Grab one, post it, submit the link.")}${bullet("Recut or recaption it if you can — identical reposts get throttled.")}${libraryLink("Open the content library")}`);
        return `<div class="creator-stack">${segmented("pack-track", top.track)}${body}${card("Rules", [
            "Post it public — we can't see private accounts.",
            "Tag @play_valid and use #validapp in the caption.",
            "Leave it up for 7 days.",
        ].map(bullet).join(""))}<button class="primary-button" type="button" data-creator-posted>I posted it</button></div>`;
    }

    function submitMarkup(top) {
        const platform = platformOf(top.platform);
        const claimed = lastHandle(view.submissions, platform.value);
        const locked = claimed && !top.editingHandle;
        return `<form class="creator-stack creator-form" novalidate>
            <div class="creator-field"><span class="creator-label">What kind of reel is it?</span>${segmented("submit-track", top.track)}</div>
            <div class="creator-field"><span class="creator-label">Where did you post it?</span>
                <div class="creator-platforms" role="radiogroup">${PLATFORMS.map((option) => `<button type="button" role="radio" aria-checked="${option.value === platform.value}" data-creator-platform="${option.value}">${logo(option, 32)}<span>${escapeHTML(option.title)}</span></button>`).join("")}</div>
            </div>
            <div class="creator-field"><label class="creator-label" for="creatorHandle">Your ${escapeHTML(platform.title)} handle</label>
                ${locked
                    ? `<div class="creator-locked-handle"><span>@${escapeHTML(claimed)}</span><button type="button" data-creator-change-handle>Change</button></div>`
                    : `<input id="creatorHandle" class="creator-input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@yourhandle" value="${escapeHTML(top.handle || "")}">`}
                <small class="creator-note">Locked to your Valid account so one handle earns once.</small>
            </div>
            <div class="creator-field"><label class="creator-label" for="creatorPostURL">Link to the post</label>
                <input id="creatorPostURL" class="creator-input" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${escapeHTML(platform.hint)}" value="${escapeHTML(top.postURL || "")}">
            </div>
            ${top.error ? `<p class="creator-error" role="alert">${escapeHTML(top.error)}</p>` : ""}
            <button class="primary-button" type="submit" ${top.submitting ? "disabled" : ""}>${top.submitting ? "Sending…" : "Submit"}</button>
            <p class="creator-note centered">We check your views by hand and reply within 48 hours.</p>
        </form>`;
    }

    function submittedMarkup() {
        return `<div class="creator-offer">
            <span class="creator-check" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11"/><path d="m7 12.5 3.2 3.2L17 9"/></svg></span>
            <h2>Got it</h2>
            <p class="creator-pitch small">We'll check your views and reply within 48 hours. Hit 10k and your week of God Mode turns on by itself — nothing else to do.</p>
            <button class="primary-button" type="button" data-creator-see-submissions>See my submissions</button>
        </div>`;
    }

    function submissionsMarkup() {
        const rows = view.submissions.map((submission) => {
            const href = submissionLink(submission.post_url);
            const platform = platformOf(submission.platform);
            return `<article class="creator-submission">
                <div class="creator-submission-head">${logo(platform, 24)}<span>@${escapeHTML(submission.handle)}</span><time>${escapeHTML(abbreviated(submission.created_at))}</time></div>
                ${href ? `<a class="creator-submission-link" href="${escapeHTML(href)}" target="_blank" rel="noopener"><span>${escapeHTML(submission.post_url)}</span>${ARROW_UP_FORWARD}</a>` : `<span class="creator-submission-link">${escapeHTML(submission.post_url)}</span>`}
            </article>`;
        }).join("");
        const empty = view.submissions.length ? "" : `<p class="creator-empty">${view.loading ? "Loading…" : "Nothing submitted yet."}</p>`;
        return `<div class="creator-stack">${empty}${rows}${view.loadError ? `<p class="creator-error">${escapeHTML(view.loadError)}</p>` : ""}</div>`;
    }

    function render() {
        if (!dialog) return;
        const shown = screen();
        const canGoBack = view.path.length > 0 && !shown.noBack;
        dialog.innerHTML = `<div class="creator-shell">
            <header class="creator-header">
                ${canGoBack ? `<button class="creator-header-button" type="button" data-creator-back aria-label="Back">‹ Back</button>` : `<span></span>`}
                <h1 id="creatorProgramTitle">${escapeHTML(shown.title)}</h1>
                <button class="creator-header-button" type="button" data-creator-done>Done</button>
            </header>
            <div class="creator-body">${shown.html}</div>
        </div>`;
        if (!shown.title) dialog.setAttribute("aria-label", "Creator program");
        else dialog.removeAttribute("aria-label");
    }

    async function load() {
        const userId = getUserId();
        const started = session;
        if (!userId) return;
        view.loading = true;
        render();
        try {
            const response = await getAPI().getCreatorSubmissions(userId);
            if (started !== session || getUserId() !== userId) return;
            view.submissions = Array.isArray(response?.submissions) ? response.submissions : [];
            view.loadError = null;
        } catch (error) {
            if (started !== session) return;
            view.loadError = serverMessage(error, "Couldn't load your submissions.");
        } finally {
            if (started === session) {
                view.loading = false;
                render();
            }
        }
    }

    // Keeps what is typed when the screen redraws (a platform or track tap).
    function captureFields(top) {
        const handle = dialog.querySelector("#creatorHandle");
        const postURL = dialog.querySelector("#creatorPostURL");
        if (handle) top.handle = handle.value;
        if (postURL) top.postURL = postURL.value;
    }

    async function submit(top) {
        captureFields(top);
        const platform = platformOf(top.platform);
        const claimed = lastHandle(view.submissions, platform.value);
        const handle = top.editingHandle || !claimed ? top.handle || "" : claimed;
        if (top.submitting) return;
        if (!cleanHandle(handle) || !String(top.postURL || "").trim()) {
            top.error = "Add your handle and the link to your post.";
            return render();
        }
        const userId = getUserId();
        const started = session;
        top.submitting = true;
        top.error = null;
        render();
        try {
            await getAPI().submitCreatorPost(userId, {
                platform: platform.value, handle: cleanHandle(handle), post_url: String(top.postURL).trim(), track: top.track,
            });
            if (started !== session || getUserId() !== userId) return;
            top.submitting = false;
            view.path.push({ route: "submitted" });
            render();
            await load();
        } catch (error) {
            if (started !== session) return;
            top.submitting = false;
            // A 422 carries a sentence written for the person pasting the link.
            top.error = serverMessage(error, "Couldn't send that. Please try again.");
            render();
        }
    }

    function onClick(event) {
        const top = view.path.at(-1);
        if (event.target.closest("[data-creator-done]")) return dialog.close();
        if (event.target.closest("[data-creator-back]")) { if (top?.route === "submit") captureFields(top); view.path.pop(); return render(); }
        const go = event.target.closest("[data-creator-go]");
        if (go) {
            view.path.push(go.dataset.creatorGo === "submissions" ? { route: "submissions" } : { route: go.dataset.creatorGo, track: "face", platform: "instagram" });
            return render();
        }
        const packTrack = event.target.closest("[data-creator-pack-track]");
        if (packTrack && top) { top.track = packTrack.dataset.creatorPackTrack; return render(); }
        if (event.target.closest("[data-creator-posted]") && top) { view.path.push({ route: "submit", track: top.track, platform: "instagram" }); return render(); }
        const submitTrack = event.target.closest("[data-creator-submit-track]");
        if (submitTrack && top) { captureFields(top); top.track = submitTrack.dataset.creatorSubmitTrack; return render(); }
        const platform = event.target.closest("[data-creator-platform]");
        if (platform && top) { captureFields(top); top.platform = platform.dataset.creatorPlatform; top.editingHandle = false; top.handle = ""; return render(); }
        if (event.target.closest("[data-creator-change-handle]") && top) {
            captureFields(top);
            top.editingHandle = true;
            top.handle = lastHandle(view.submissions, platformOf(top.platform).value) || "";
            render();
            return dialog.querySelector("#creatorHandle")?.focus();
        }
        if (event.target.closest("[data-creator-see-submissions]")) { view.path = [{ route: "submissions" }]; return render(); }
    }

    /** Opens on the offer, for the signed-in account. */
    async function open() {
        ensureStylesheet();
        session += 1;
        view = { path: [], submissions: [], loading: false, loadError: null };
        dialog?.remove();
        dialog = document.createElement("dialog");
        dialog.className = "creator-sheet";
        dialog.setAttribute("aria-labelledby", "creatorProgramTitle");
        dialog.addEventListener("click", onClick);
        dialog.addEventListener("submit", (event) => {
            event.preventDefault();
            const top = view.path.at(-1);
            if (top?.route === "submit") void submit(top);
        });
        dialog.addEventListener("close", () => { session += 1; dialog?.remove(); dialog = null; }, { once: true });
        document.body.append(dialog);
        render();
        dialog.showModal();
        await load();
    }

    /** The account left: nothing of it stays on screen. */
    function reset() {
        session += 1;
        dialog?.close();
    }

    return { open, reset };
}
