// ForYouPostMenu and ForYouPostCommentsSetting. Read the post owner's
// policies only on demand, since the acting profile can be a different one.
import { confirmSheet } from "../ui-dialogs.js";
import { forYouEnabled } from "./contract.js";
import { isAltOwner } from "./model.js";
import { POST_ICONS } from "./post-icons.js";
import { audienceTitle, profileReach, readIdentity } from "./post-model.js";
import { forYouConfig, forYouSetupAPI } from "./profile-gate.js";
import { openSheet } from "./sheets.js";
import { errorCode } from "./setup-model.js";
import { ICONS, esc } from "./view.js";

const PIN = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="m14 3 7 7-3 1-4 4-1 5-9-9 5-1 4-4zM8 16l-5 5"/></svg>';
const BELL_OFF = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M8.6 4.7A5.5 5.5 0 0 1 17.5 9v3.6l1.7 2.8c.2.4.2.8 0 1.1M15.5 17H5.7c-.8 0-1.3-.9-.9-1.6l1.7-2.8V9l.1-.9M9.8 19.8a2.3 2.3 0 0 0 4.4 0M3.5 3.5l17 17"/></svg>';
const titles = { options: "Post options", comments: "Comments", audience: "Who can see this" };

function row(value, label, icon, detail = "", selected = null) {
    return `<button class="fy-sheet-row fy-report-reason${value === "delete" ? " is-destructive" : ""}"
        type="button" data-owner-choice="${value}" ${selected === null ? "" : `aria-pressed="${selected}"`}>
        ${icon}<span class="fy-owner-copy"><span>${esc(label)}</span>${detail ? `<small class="fy-sheet-subtitle">${esc(detail)}</small>` : ""}</span>
        ${selected ? ICONS.check : ""}<i class="fy-row-spinner" aria-hidden="true"></i></button>`;
}

const muteRow = muted => row("mute", muted ? "Unmute this post" : "Mute this post", muted ? ICONS.bell : BELL_OFF);

/** `muted`: whether this post's alerts are; null until the server says, and where it has no post alerts. */
function menu(post, muted) {
    const hidden = post.audience === "only_me";
    // The server refuses main-account audience changes while For You profiles are on.
    return [
        isAltOwner(post) && row("audience", titles.audience, ICONS.eye, post.audience ? audienceTitle(post.audience) : ""),
        !hidden && row("comments", titles.comments, ICONS.comment),
        !hidden && row("pin", post.pinned ? "Unpin" : "Pin to profile", PIN),
        muted !== null && muteRow(muted),
        row("delete", "Delete", POST_ICONS.trash),
    ].filter(Boolean).join("");
}

export function ownerActions({ api, owner, post, onOwnerChange }) {
    const current = () => owner && owner === api.userId() && post.owner?.is_mine === true && forYouEnabled(forYouConfig());
    if (!current() || document.querySelector("dialog[data-fy-owner][open]")) return;
    // ForYouPostOptionsSheet: this post's own alerts, asked as the sheet opens. The other rows don't wait.
    const alerts = `/notification-preferences/posts/${encodeURIComponent(post.id)}`;
    let muted = null;
    const base = `/users/${encodeURIComponent(owner)}/posts/${encodeURIComponent(post.id)}`;
    return openSheet({
        label: titles.options,
        html: `<div class="fy-sheet-body">
            <header class="fy-sheet-header">
                <button class="fy-icon-button" type="button" data-back aria-label="Back" hidden>${ICONS.back}</button>
                <span data-spacer></span><h2>Post options</h2>
                <button class="fy-icon-button" type="button" data-close aria-label="Close">${ICONS.close}</button>
            </header>
            <div class="fy-report-reasons">${menu(post, muted)}</div>
            <p class="fy-sheet-error" role="alert" hidden></p>
        </div>`,
        onReady({ dialog, done }) {
            dialog.dataset.fyOwner = "";
            const $ = selector => dialog.querySelector(selector);
            const error = $('[role="alert"]');
            let busy = false;
            void api.request(alerts).then(answer => {
                if (typeof answer?.muted !== "boolean" || !current() || !dialog.open) return;
                muted = answer.muted;
                $("[data-owner-choice=delete]")?.insertAdjacentHTML("beforebegin", muteRow(muted));
            }).catch(() => null);
            function show(page, rows) {
                if (!current() || !dialog.open) return;
                dialog.setAttribute("aria-label", titles[page]);
                $("h2").textContent = titles[page];
                $("[data-back]").hidden = page === "options";
                $("[data-spacer]").hidden = page !== "options";
                $(".fy-report-reasons").innerHTML = rows;
                dialog.focus({ preventScroll: true });
            }
            async function write(path, method, body, change) {
                if (!current() || !dialog.open) return;
                await api.request(base + path, { method, body });
                if (!current()) return;
                if (dialog.open) window.ValidPreferences?.haptic?.("success");
                done(null);
                if (change) onOwnerChange(change);
            }
            async function choose(action) {
                if (action === "delete") {
                    if (await confirmSheet({ title: "Delete this post?", message: "It's removed for everyone.", confirmLabel: "Delete", destructive: true })) {
                        await write("", "DELETE", undefined, { deleted: true });
                    }
                } else if (action === "mute") {
                    await api.request(alerts, { method: "PUT", body: { muted: !muted } });
                    done(null);
                } else if (action === "pin") {
                    await write("/pin", post.pinned ? "DELETE" : "PUT", undefined, { pinned: !post.pinned });
                } else if (action === "comments") {
                    const page = await api.comments(post);
                    if (typeof page?.comments_off !== "boolean" || !page.is_post_owner) throw new Error();
                    show(action, row("on", "On", ICONS.comment, "People can comment on this post", !page.comments_off)
                        + row("off", "Off", ICONS.lock, "Only you can comment", page.comments_off));
                } else if (action === "off" || action === "on") {
                    await write("/comments-setting", "PUT", { off: action === "off" }, null);
                } else if (action === "audience") {
                    const setup = await forYouSetupAPI();
                    if (!current() || !dialog.open) return;
                    const profiles = await setup.profiles();
                    const raw = (Array.isArray(profiles) ? profiles : profiles?.identities || []).find(profile => profile.id === post.owner.user_id);
                    const identity = readIdentity(raw);
                    if (!identity) throw new Error();
                    show(action, identity.allowed.map(value => {
                        const reach = profileReach(value, { handle: identity.username });
                        const disclosure = value === "everyone" && post.kind === "video"
                            ? ". People can save and reshare the video even after you delete it." : "";
                        return row(value, audienceTitle(value), value === "only_me" ? ICONS.lock : ICONS.eye,
                            reach + disclosure, value === post.audience);
                    }).join(""));
                } else if (isAltOwner(post) && ["everyone", "followers", "only_me"].includes(action)) {
                    if (action === "everyone" && !await confirmSheet({ title: "Share with Everyone?",
                        message: "Anyone on Valid can see this post.", confirmLabel: "Share" })) return;
                    if (action === "followers" && post.audience === "only_me" && !await confirmSheet({
                        title: "Share with followers?", message: profileReach(action, { handle: post.owner.username }), confirmLabel: "Share",
                    })) return;
                    await write("/audience", "PUT", { audience: action }, { audience: action, ...(action === "only_me" ? { pinned: false } : {}) });
                }
            }
            dialog.addEventListener("click", async event => {
                if (busy || !current()) return;
                error.hidden = true;
                if (event.target.closest("[data-close]")) return done(null);
                if (event.target.closest("[data-back]")) return show("options", menu(post, muted));
                const button = event.target.closest("[data-owner-choice]");
                if (!button) return;
                if (button.getAttribute("aria-pressed") === "true") return done(null);
                busy = true;
                dialog.setAttribute("aria-busy", "true");
                button.classList.add("is-sending");
                try {
                    await choose(button.dataset.ownerChoice);
                } catch (failure) {
                    if (!current() || !dialog.open) return;
                    error.hidden = false;
                    error.textContent = button.dataset.ownerChoice === "mute" ? "Couldn't save that. Please try again."
                        : errorCode(failure) === "pin_limit"
                            ? "You can pin up to 3 posts. Unpin one first." : "Couldn't update this post. Try again.";
                } finally {
                    dialog.removeAttribute("aria-busy");
                    button.classList.remove("is-sending");
                    busy = false;
                }
            });
        },
    });
}
