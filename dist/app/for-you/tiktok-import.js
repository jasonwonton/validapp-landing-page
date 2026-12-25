// One explicitly confirmed import. Only Valid resolves the pasted handle or links.
import { uiIcon } from "../ui-icons-more.js";
import { openSheet } from "./sheets.js";
import { esc } from "./view.js";
import { readIdentity, audienceTitle } from "./post-model.js";
import { PROFILES_CHANGED } from "./profile-gate.js";

const title = "Import from TikTok";
const button = (action, label, kind = "secondary") =>
    `<button type="button" class="${kind}-button" data-import-action="${action}">${esc(label)}</button>`;
const videos = (n) => `${n} ${n === 1 ? "video" : "videos"}`;
function audiences(identity) {
    if (!Array.isArray(identity?.allowed_post_audiences)) return [];
    return readIdentity(identity)?.allowed.filter(value => value === "followers" || value === "everyone") || [];
}

function thumbnail(value) {
    // The API returns signed Valid thumbnails. Never contact a pasted origin.
    if (!/^https:\/\/(?:[\w.-]+\.)?(?:validappcdn\.com|six7\.lol|r2\.cloudflarestorage\.com)\//i.test(value || "")) return "";
    return `<img src="${esc(value)}" referrerpolicy="no-referrer" decoding="async" loading="lazy" alt="">`;
}

// /current is account-wide and has no destination. Keep only this tab's last
// preview binding and choices in memory, never pasted text or signed media.
let lastPreview;
const maxPicked = 10;
const ownNote = "<small>Only import your own TikTok.</small>";
const spinner = '<span class="fy-spinner fy-spinner-dark" aria-hidden="true"></span>';

function account(s) {
    const { name, photo_url: photo } = s.profile || {};
    const handle = s.handle || s.profile?.handle;
    const initials = (name || handle || "?").split(/[ ._]+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
    return `<div class="fy-import-account">
        <span aria-hidden="true">${esc(initials)}${thumbnail(photo)}</span>
        <div><strong>${handle ? "@" + esc(handle) : "TikTok"}</strong>
        <p>${name ? esc(name) + " · " : ""}${videos(s.items.length)} found</p></div></div>`;
}

function handleLine(s, current, match) {
    if (!match) return `You stay @${current}, and your photo and bio stay too.`;
    const handle = s.profile?.handle || s.handle || "";
    switch (s.profile?.handle_status) {
    case "available": return `You’ll be @${handle}.`;
    case "yours": return `You’re already @${handle}. Your photo and bio will match.`;
    case "taken": return `@${handle} is taken on Valid, so you stay @${current}. Photo and bio still match.`;
    case "invalid": return `Your TikTok name doesn’t fit Valid’s rules, so you stay @${current}.`;
    default: return handle ? `You’ll be @${handle} if it’s free.` : "";
    }
}

// TikTokImportCopy.profileNote. A preview can say a handle is available
// and lose it before the actual import. Never infer a match from post counts.
function profileNote(status, current) {
    const reason = status.profile?.notes?.name;
    const handle = status.profile?.handle || status.handle;
    if (reason === "taken" && handle) return `@${handle} was taken on Valid, so you’re still @${current}.`;
    if (["invalid", "refused", "taken"].includes(reason)) return `Your handle didn’t change, so you’re still @${current}.`;
    return "";
}

function cover(item, chosen) {
    const enabled = item.state === "listed" && !item.reason;
    const seconds = Math.round(item.duration_ms / 1000);
    const duration = seconds > 0 ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") : "";
    const caption = esc(item.caption || "Video");
    return `<label class="fy-import-cover">
        ${thumbnail(item.cover_url)}
        ${enabled ? `<input type="checkbox" data-video aria-label="${caption}" value="${esc(item.source_video_id)}" ${chosen.has(item.source_video_id) ? "checked" : ""}><i aria-hidden="true">${uiIcon("check")}</i>` : ""}
        <span class="fy-import-caption">${caption}</span>
        <small>${!enabled ? esc(item.reason_message || "Skipped") : duration}</small>
    </label>`;
}

function rows(items) {
    const labels = { posted: uiIcon("check", "fy-icon"), posting: "Importing", queued: "Waiting", removed: "Removed", failed: "Failed" };
    return items.map(item => `<div class="fy-import-result"><span>${esc(item.caption || "Video")}
        ${item.reason_message ? `<small>${esc(item.reason_message)}</small>` : ""}</span>
        <strong>${labels[item.state] || "Skipped"}</strong></div>`).join("");
}

export async function importTikTok({ api, identity, current }) {
    const owner = api.userId();
    const base = `/users/${encodeURIComponent(owner)}/tiktok-imports`;
    const choices = audiences(identity);
    // Opening a preview does not invalidate the selected profile grid. Remember
    // writes even when the sheet is swiped away while a request is in flight.
    let changed = false;
    await openSheet({
        label: title, className: "fy-import",
        html: `<div class="fy-sheet-body">
            <header><button class="fy-sheet-text-button" type="button" data-import-done>Cancel</button><h2>${title}</h2></header>
            <div data-import-content>${spinner}</div><p role="status"></p><footer></footer>
        </div>`,
        onReady({ dialog, done }) {
            const host = dialog.querySelector("[data-import-content]");
            const footer = dialog.querySelector("footer");
            const dismiss = dialog.querySelector("[data-import-done]");
            const bound = () => Boolean(previewId && previewId === status?.import_id && lastPreview?.id === previewId
                && lastPreview.owner === owner && lastPreview.identity === identity.id);
            // /current is account-wide. Keep another known profile's jobs read-only.
            // After a restart only allow stop/undo for an explicitly named source.
            const otherProfile = () => lastPreview?.owner === owner && lastPreview.id === status?.import_id
                && lastPreview.identity !== identity.id;
            const sourceHandle = () => status?.handle;
            const canManage = () => bound() || (!otherProfile() && Boolean(sourceHandle()));
            const scope = () => {
                if (bound()) return "";
                if (otherProfile()) return "Switch to the For You profile that started this import to manage it.";
                const source = sourceHandle() ? ` from @${sourceHandle()}` : "";
                return `This import${source} may belong to another For You profile on your account.`;
            };
            const note = dialog.querySelector("[role=status]");
            let timer, status, requestId, previewId, previousText;
            let busy = false;
            let failedPolls = 0, pollAt = 0;
            function schedulePoll() {
                const delay = Math.max(1500, Number(status.poll_after_ms) || 2000);
                pollAt = Date.now() + delay * 2 ** failedPolls;
                syncPoll();
            }
            // Preserve the server's delay and the transient backoff across a
            // background trip. Only a pending read can resume on return.
            function syncPoll() {
                clearTimeout(timer);
                if (document.hidden) return;
                if (!active()) return close();
                if (pollAt) timer = setTimeout(() => void run("poll"), Math.max(0, pollAt - Date.now()));
            }
            const active = () => dialog.open && owner === api.userId() && current();
            const path = () => base + "/" + encodeURIComponent(status.import_id);
            const selected = () => [...host.querySelectorAll("[data-video]:checked")].map((input) => input.value);
            const close = () => done(null);
            const checkAccess = () => { if (!active()) close(); };
            document.addEventListener("visibilitychange", syncPoll);
            window.addEventListener("valid:config-refreshed", checkAccess);
            window.addEventListener(PROFILES_CHANGED, close);
            dialog.addEventListener("close", () => {
                clearTimeout(timer);
                document.removeEventListener("visibilitychange", syncPoll);
                window.removeEventListener("valid:config-refreshed", checkAccess);
                window.removeEventListener(PROFILES_CHANGED, close);
            }, { once: true });

            function updateCount() {
                const entry = host.querySelector("[data-import-text]");
                if (entry) footer.querySelector("button").disabled = busy || !entry.value.trim();
                const start = footer.querySelector('[data-import-action="start"]');
                if (!start) return;
                const ids = selected();
                const count = ids.length;
                const useProfile = Boolean(host.querySelector("[data-match]")?.checked);
                if (host.querySelector("[data-handle]")) host.querySelector("[data-handle]").textContent = handleLine(status, identity.username, useProfile);
                host.querySelector("[data-picked]").textContent = count >= maxPicked
                    ? `${count} picked, the most at once` : `${count} picked · up to ${maxPicked}`;
                start.textContent = `Import ${videos(count)}`;
                start.disabled = busy || !status?.can_import || !count || count > maxPicked || !choices.length;
                for (const box of host.querySelectorAll("[data-video]")) box.disabled = !box.checked && count >= maxPicked;
                if (bound()) lastPreview.choice = { ids, useProfile, audience: host.querySelector("select")?.value };
            }

            function form() {
                previousText = requestId = previewId = status = null;
                dismiss.textContent = "Cancel";
                host.scrollTop = 0;
                host.innerHTML = `<h3>What’s your TikTok?</h3>
                    <p class="fy-import-intro">Your videos, name, photo and bio come over in one step.</p>
                    <div class="fy-import-field"><span aria-hidden="true">@</span>
                    <input data-import-text type="text" placeholder="username or link" aria-label="username or link" maxlength="4000"
                        autocorrect="off" autocapitalize="none" autocomplete="off" enterkeyhint="go" spellcheck="false">
                    ${navigator.clipboard?.readText ? button("paste", "Paste") : ""}</div>
                    <p>Type your TikTok username, or paste a profile or video link.</p>`;
                footer.innerHTML = ownNote + button("preview", "Find my TikToks", "primary");
                updateCount();
            }

            function preview(s) {
                const choice = lastPreview.choice;
                const chosen = new Set((choice?.ids || s.preselected_ids || []).slice(0, maxPicked));
                const match = choice?.useProfile ?? s.profile?.use_profile ?? true;
                const wanted = choice?.audience || identity.default_post_audience;
                host.innerHTML = `${account(s)}
                    ${s.kind === "videos" ? "" : `<label class="fy-import-match fy-import-card">
                        <span>Match my name, photo and bio<small data-handle></small></span>
                        <input type="checkbox" data-match aria-label="Match my name, photo and bio" ${match ? "checked" : ""}></label>`}
                    <div class="fy-import-controls"><p data-picked></p>
                    ${choices.length ? `<select aria-label="Who sees these videos" data-audience ${choices.length === 1 ? "disabled" : ""}>
                        ${choices.map(value => `<option value="${value}" ${wanted === value ? "selected" : ""}>Posts to: ${esc(audienceTitle(value))}</option>`).join("")}</select>${choices.length > 1 ? uiIcon("chevron-down") : ""}` : "<p>This profile can’t import videos right now.</p>"}</div>
                    <div class="fy-import-videos">${s.items.map(item => cover(item, chosen)).join("")}</div>
                    <p>Importing links this TikTok account to your Valid account and posts the selected videos.</p>
                    ${s.failure_message ? `<p>${esc(s.failure_message)}</p>` : ""}
                    ${button("another", "Try a different TikTok")}`;
                footer.innerHTML = `<small>Post to @${esc(identity.username)} · Only import your own TikTok.</small>` + button("start", "Import", "primary");
                updateCount();
            }

            function render() {
                clearTimeout(timer);
                note.textContent = footer.textContent = "";
                dismiss.textContent = "Close";
                if (!status) return form();
                const s = status;
                const count = Number(s.counts?.posted) || 0;
                const items = s.items || [];
                if (s.state !== "importing") host.scrollTop = 0;
                if (s.state === "resolving" || s.state === "importing") {
                    if (s.state === "resolving") {
                        host.innerHTML = `<div class="fy-import-card fy-import-center">${spinner}<h3>Finding your TikToks…</h3>
                            ${s.handle ? `<p>@${esc(s.handle)}</p>` : ""}</div>
                            <div aria-hidden="true" class="fy-import-videos">${'<div class="fy-import-cover"></div>'.repeat(6)}</div>
                            <p>This can take a minute. You can close this and come back.</p>`;
                    } else {
                        if (!otherProfile()) changed = true;
                        const chosen = items.filter(item => item.state !== "listed");
                        const profileState = s.profile?.state;
                        const profile = ["applied", "partial"].includes(profileState) ? `Profile updated to match your TikTok${uiIcon("check")}`
                            : profileState === "failed" ? "Your profile couldn’t be updated" : "Updating your profile…";
                        host.innerHTML = `<div class="fy-import-card">${s.profile?.use_profile ? `<p>${profile}</p>` : ""}
                            <h3>${count} of ${chosen.length} posted</h3>
                            <progress aria-label="Importing" max="${chosen.length || 1}" value="${count + Number(s.counts?.skipped || 0) + Number(s.counts?.failed || 0)}"></progress>
                            ${rows(chosen)}</div><p>You can close this. We’ll keep going.</p>`;
                    }
                    if (!bound()) host.insertAdjacentHTML("beforeend", `<p>${esc(scope())}</p>`);
                    if (canManage()) footer.innerHTML = button("stop", s.state === "resolving" ? "Stop" : "Stop importing");
                    schedulePoll();
                    return;
                }
                if (s.failure_code === "tiktok_handle_taken") {
                    host.innerHTML = `<div class="fy-import-card"><h3>This TikTok is linked to another Valid account.</h3>
                        <p${s.reported_holder ? ' class="is-reported"' : ""}>${s.reported_holder ? uiIcon("checkmark-circle-filled") + "Reported. We’ll check it and move it to you if it’s yours." : "If it’s yours, report it. We’ll check, then move it to you and take down what they imported."}</p>
                        ${s.can_report_holder ? button("report", "Report it", "primary") : ""}</div>${button("another", "Try a different TikTok")}`;
                    return;
                }
                if (s.state === "ready") return bound() ? preview(s) : form();
                const removed = Number(s.removed || s.counts?.removed) || 0;
                if (!count && !removed && s.state !== "done") {
                    host.innerHTML = `<div class="fy-import-card fy-import-center">${uiIcon(s.state === "cancelled" ? "stop-circle" : "alert-circle")}<h3>${s.state === "cancelled" ? "Import stopped." : esc(s.failure_message || "That didn’t work. Try again in a bit.")}</h3></div>
                        ${button("another", "Try again")}`;
                    return;
                }
                const nameNote = bound() && count && s.profile?.use_profile ? profileNote(s, identity.username) : "";
                const summary = [count + " posted"];
                if (s.counts?.skipped) summary.push(s.counts.skipped + " skipped");
                if (s.counts?.failed) summary.push(s.counts.failed + " failed");
                const failed = items.filter(item => item.state === "failed" || (item.state === "skipped" && item.reason !== "cancelled"));
                host.innerHTML = `<div class="fy-import-card fy-import-center">
                    ${removed && !count ? `<h3>Removed ${removed} ${removed === 1 ? "post" : "posts"}</h3><p>Your imported TikToks are off your profile.</p>`
                        : `${uiIcon("checkmark-circle-filled")}<h3>${esc(summary.join(" · "))}</h3>${count ? `<p>${esc(scope() || "They’re on your For You profile now.")}</p>` : ""}`}
                    ${nameNote ? `<p>${esc(nameNote)}</p>` : ""}</div>
                    ${failed.length ? `<div class="fy-import-card">${rows(failed)}</div>` : ""}
                    ${s.can_retry && bound() ? button("confirm-retry", "Try again") : ""}`;
                footer.innerHTML = button("done", "Done", "primary") + (s.can_undo && canManage() ? button("remove", "Remove imported posts") : button("another", "Import more"));
            }

            async function verifyDestination(audience) {
                const selected = await api.profileSelection();
                if (!active() || selected?.identity_id !== identity.id || selected?.for_you_mode !== "profile") return false;
                if (!audience) return true;
                const answer = await api.request(`/users/${encodeURIComponent(owner)}/posting-identities`);
                const fresh = (Array.isArray(answer) ? answer : answer?.identities || []).find((item) => item.id === identity.id);
                return active() && audiences(fresh).includes(audience);
            }

            async function run(action) {
                if (!active()) return close();
                if (busy || (action === "poll" && document.hidden)) return;
                clearTimeout(timer);
                pollAt = 0;
                note.textContent = "";
                if (action === "done") return close();
                if (action === "another") {
                    if (bound()) lastPreview = null;
                    return form();
                }
                if (action === "paste") {
                    const field = host.querySelector("[data-import-text]");
                    try {
                        const text = await navigator.clipboard.readText();
                        if (!active() || busy || !field.isConnected) return;
                        field.value = text.slice(0, field.maxLength);
                        updateCount();
                    } catch {
                        if (active() && field.isConnected) note.textContent = "Tap and hold the field to paste.";
                    }
                    field.focus();
                    return;
                }
                if (action === "remove" || action === "stop" || action === "report" || action === "confirm-retry") {
                    const destructive = action === "remove" || action === "stop";
                    if (destructive && !canManage()) return;
                    const posted = status.counts?.posted || 0;
                    const [message, next, label] = {
                        "confirm-retry": ["Post the failed videos again with the same settings?", "retry", "Retry failed videos"],
                        remove: ["Only the imported posts will be removed. The profile’s name, photo and bio stay the same.", "undo", `Remove ${posted} ${posted === 1 ? "post" : "posts"}`],
                        stop: ["Videos already posted stay on your profile.", "cancel", "Stop"],
                        report: ["Report this TikTok account as yours?", "report-holder", "Report it"],
                    }[action];
                    const heading = action === "remove" ? "Remove imported posts?" : action === "stop" ? "Stop importing?" : "";
                    host.innerHTML = `<div class="fy-import-card">${heading ? `<h3>${heading}</h3>` : ""}${destructive && !bound() ? `<p>${esc(scope())}</p>` : ""}<p>${message}</p></div>`;
                    footer.innerHTML = button(next, label) + button("back", "Cancel");
                    return;
                }
                if (action === "back") return render();
                busy = true;
                host.inert = footer.inert = true;
                if (action !== "poll") host.setAttribute("aria-busy", "true");
                try {
                    let answer;
                    if (action === "preview") {
                        const text = host.querySelector("[data-import-text]").value.trim();
                        if (!text) { note.textContent = "Enter a TikTok username or link."; return; }
                        if (text !== previousText) requestId = crypto.randomUUID();
                        previousText = text;
                        if (!(await verifyDestination()) || !active()) return close();
                        try {
                            answer = await api.request(base, { method: "POST", body: { text, client_request_id: requestId } });
                            if (owner !== api.userId() || !current()) return;
                            previewId = answer.import_id;
                            lastPreview = { owner, identity: identity.id, id: previewId };
                        } catch (error) {
                            if (error?.detail?.code !== "tiktok_import_busy" || !active()) throw error;
                            // Another tab may have started it. Never bind that job to this profile.
                            answer = await api.request(base + "/current");
                            if (!answer || answer.import_id !== error.detail.import_id) throw error;
                            previewId = lastPreview?.id;
                        }
                    } else if (action === "start") {
                        const ids = selected();
                        const audience = host.querySelector("select").value;
                        const useProfile = Boolean(host.querySelector("[data-match]")?.checked);
                        if (!status?.can_import || !bound() || !ids.length || ids.length > maxPicked || !choices.includes(audience)) return;
                        if (!(await verifyDestination(audience)) || !active()) return close();
                        changed = true;
                        answer = await api.request(path() + "/start", { method: "POST", body: { source_video_ids: ids, use_profile: useProfile, audience } });
                    } else if (action === "current") answer = await api.request(base + "/current");
                    else if (action === "poll") answer = await api.request(path());
                    else if (action === "cancel" || action === "undo") {
                        if (!canManage() || !(await verifyDestination()) || !active()) return close();
                        changed = true;
                        answer = action === "cancel" ? await api.request(path(), { method: "DELETE" })
                            : await api.request(path() + "/undo", { method: "POST" });
                    } else if (action === "retry" || action === "report-holder") {
                        if (action === "retry" && (!bound() || !(await verifyDestination(lastPreview.choice?.audience)) || !active())) return close();
                        if (action === "retry") changed = true;
                        answer = await api.request(path() + "/" + action, { method: "POST" });
                        if (action === "report-holder") answer = { ...status, reported_holder: true, can_report_holder: false };
                    } else return;
                    if (!active()) return close();
                    if (action === "current") {
                        previewId = lastPreview?.id;
                        if (answer?.state === "cancelled") answer = null;
                    }
                    failedPolls = 0;
                    status = answer;
                    render();
                } catch (error) {
                    if (!active()) return close();
                    const transient = error?.status === 0 || error?.status === 408 || error?.status >= 500;
                    // A lost Stop reply leaves the job's state unknown. Resume
                    // status reads, never the DELETE or its confirmation.
                    if (action === "cancel" && transient) render();
                    if (action === "poll" && failedPolls < 2 && transient) {
                        failedPolls++;
                        schedulePoll();
                        return;
                    }
                    note.textContent = error?.detail?.message || "Couldn’t load your import. Try again.";
                    if (action === "poll" || action === "current") {
                        footer.textContent = "";
                        host.innerHTML = button(action, "Try again");
                    }
                } finally {
                    host.inert = footer.inert = false;
                    host.removeAttribute("aria-busy");
                    busy = false;
                    updateCount();
                }
            }

            dismiss.addEventListener("click", close);
            host.addEventListener("input", updateCount);
            host.addEventListener("keydown", event => {
                if (event.key === "Enter" && !event.isComposing && event.target.matches("[data-import-text]")) {
                    event.preventDefault();
                    void run("preview");
                }
            });
            host.addEventListener("change", updateCount);
            host.addEventListener("error", event => {
                if (event.target.matches("img")) event.target.remove();
            }, true);
            dialog.addEventListener("click", (event) => {
                const action = event.target.closest("[data-import-action]")?.dataset.importAction;
                if (action) void run(action);
            });
            void run("current");
        },
    });
    return changed;
}
