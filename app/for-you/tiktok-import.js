// One explicitly confirmed import. Only Valid resolves the pasted handle or links.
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

export function importTikTok({ api, identity, current }) {
    const owner = api.userId();
    const base = `/users/${encodeURIComponent(owner)}/tiktok-imports`;
    const choices = audiences(identity);
    return openSheet({
        label: title, className: "fy-import",
        html: `<div class="fy-sheet-body">
            <header><h2>${title}</h2><button class="text-button" type="button" data-import-done>Done</button></header>
            <div data-import-content></div><p role="status"></p>
        </div>`,
        onReady({ dialog, done }) {
            const host = dialog.querySelector("[data-import-content]");
            const note = dialog.querySelector("[role=status]");
            let timer, status, requestId, previewId, previousText;
            let busy = false;
            const active = () => dialog.open && owner === api.userId() && current();
            const path = () => base + "/" + encodeURIComponent(status.import_id);
            const selected = () => [...host.querySelectorAll("[data-video]:checked")].map((input) => input.value);
            const close = () => done(null);
            window.addEventListener(PROFILES_CHANGED, close);
            dialog.addEventListener("close", () => {
                clearTimeout(timer);
                window.removeEventListener(PROFILES_CHANGED, close);
            }, { once: true });

            function updateCount() {
                const start = host.querySelector('[data-import-action="start"]');
                if (!start) return;
                const count = selected().length;
                start.textContent = `Import ${videos(count)}`;
                start.disabled = busy || count < 1 || count > 10;
                for (const box of host.querySelectorAll("[data-video]")) box.disabled = !box.checked && count >= 10;
            }

            function form() {
                previousText = requestId = previewId = null;
                host.innerHTML = `<label>Type your TikTok username, or paste a profile or video link.
                    <textarea rows="2" maxlength="4000" autocapitalize="none" autocomplete="off" spellcheck="false"></textarea></label>
                    <p>Only import your own videos. You’ll choose what to post to @${esc(identity.username)}.</p>
                    ${button("preview", "Preview", "primary")}`;
            }

            function render() {
                clearTimeout(timer);
                note.textContent = "";
                if (!status) return form();
                const s = status;
                const count = s.counts?.posted || 0;
                if (s.state === "resolving" || s.state === "importing") {
                    host.innerHTML = `<p>${s.state === "resolving" ? "Finding your TikToks…" : videos(count) + " posted"}</p>
                        <p>This can take a minute. You can close this and come back.</p>${button("stop", "Stop")}`;
                    timer = setTimeout(() => void run("poll"), Math.max(1500, Number(s.poll_after_ms) || 2000));
                    return;
                }
                if (s.state === "cancelled" && !count) return form();
                if (s.state === "ready" && s.can_import) {
                    // Current is account-wide and doesn't identify the destination.
                    // Only a preview created for this profile here may start.
                    if (previewId !== s.import_id) return form();
                    const items = s.items.filter((item) => item.state === "listed" && !item.reason);
                    const keepName = ["invalid", "taken"].includes(s.profile?.handle_status);
                    const match = keepName ? "Use TikTok photo and bio" : "Use TikTok username, photo and bio";
                    const chosen = new Set((s.preselected_ids || []).slice(0, 10));
                    host.innerHTML = `<p>Post to <strong>@${esc(identity.username)}</strong> · Choose up to 10 videos</p>
                        ${items.map((item, i) => `<label class="fy-import-row"><input type="checkbox" data-video value="${esc(item.source_video_id)}" ${chosen.has(item.source_video_id) ? "checked" : ""}>
                            ${thumbnail(item.cover_url)}<span>${esc(item.caption || "Video " + (i + 1))}</span></label>`).join("")}
                        ${s.kind === "videos" ? "" : `<label class="fy-import-row"><input type="checkbox" data-match ${s.profile?.use_profile === false ? "" : "checked"}>${match}</label>
                            <p>${keepName ? "You’ll keep @" + esc(identity.username) : esc(s.profile?.handle ? "@" + s.profile.handle : s.handle)} ${esc(s.profile?.bio)}</p>`}
                        ${choices.length ? `<label>Who can see these posts<select data-audience>${choices.map((value) => `<option value="${value}" ${identity.default_post_audience === value ? "selected" : ""}>${esc(audienceTitle(value))}</option>`).join("")}</select></label>` : "<p>This profile can’t import videos right now.</p>"}
                        <p>Importing links this TikTok account to your Valid account and posts the selected videos.</p>
                        ${choices.length ? button("start", "Import", "primary") : ""}
                        ${button("another", "Try a different TikTok")}`;
                    updateCount();
                    return;
                }
                host.innerHTML = `<p>${s.removed ? "Imported posts removed" : esc(s.failure_message || videos(count) + " posted")}</p>
                    ${(s.items || []).filter((item) => item.reason_message).map((item) => `<p>${esc(item.reason_message)}</p>`).join("")}
                    ${s.can_retry && s.import_id === previewId ? button("confirm-retry", "Try again") : ""}
                    ${s.can_undo ? button("remove", "Remove imported posts") : ""}
                    ${s.can_report_holder ? button("report", "Report it") : ""}
                    ${button("another", "Try a different TikTok")}`;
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
                if (busy || !active()) return;
                clearTimeout(timer);
                note.textContent = "";
                if (action === "another") return form();
                if (action === "remove" || action === "stop" || action === "report" || action === "confirm-retry") {
                    const [message, next, label] = {
                        "confirm-retry": ["Post the failed videos again with the same settings?", "retry", "Retry failed videos"],
                        remove: ["They come off your profile. Your name, photo and bio stay as they are.", "undo", "Confirm removal"],
                        stop: ["Videos already posted stay on your profile.", "cancel", "Stop importing"],
                        report: ["Report this TikTok account as yours?", "report-holder", "Report it"],
                    }[action];
                    host.innerHTML = `<p>${message}</p>${button(next, label)}${button("back", "Cancel")}`;
                    return;
                }
                if (action === "back") return render();
                busy = true;
                host.inert = true;
                try {
                    let answer;
                    if (action === "preview") {
                        const text = host.querySelector("textarea").value.trim();
                        if (!text) { note.textContent = "Enter a TikTok username or link."; return; }
                        if (text !== previousText) requestId = crypto.randomUUID();
                        previousText = text;
                        if (!(await verifyDestination()) || !active()) return close();
                        answer = await api.request(base, { method: "POST", body: { text, client_request_id: requestId } });
                        previewId = answer.import_id;
                    } else if (action === "start") {
                        const ids = selected();
                        const audience = host.querySelector("select").value;
                        const useProfile = Boolean(host.querySelector("[data-match]")?.checked);
                        if (!status?.can_import || status.import_id !== previewId || !ids.length || ids.length > 10 || !choices.includes(audience)) return;
                        if (!(await verifyDestination(audience)) || !active()) return close();
                        answer = await api.request(path() + "/start", { method: "POST", body: { source_video_ids: ids, use_profile: useProfile, audience } });
                    } else if (action === "current") answer = await api.request(base + "/current");
                    else if (action === "poll") answer = await api.request(path());
                    else if (action === "cancel") answer = await api.request(path(), { method: "DELETE" });
                    else if (["undo", "retry", "report-holder"].includes(action)) {
                        if (action === "retry" && (previewId !== status.import_id || !(await verifyDestination()) || !active())) return close();
                        answer = await api.request(path() + "/" + action, { method: "POST" });
                        if (action === "report-holder") return close();
                    } else return;
                    if (!active()) return;
                    status = answer;
                    render();
                } catch (error) {
                    if (!active()) return;
                    note.textContent = error?.detail?.message || "Couldn’t load your import. Try again.";
                    if (action === "poll" || action === "current") host.innerHTML = button(action, "Try again");
                } finally {
                    host.inert = false;
                    busy = false;
                    updateCount();
                }
            }

            dialog.querySelector("[data-import-done]").addEventListener("click", close);
            host.addEventListener("change", updateCount);
            host.addEventListener("click", (event) => {
                const action = event.target.closest("[data-import-action]")?.dataset.importAction;
                if (action) void run(action);
            });
            void run("current");
        },
    });
}
