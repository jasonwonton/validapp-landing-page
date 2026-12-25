// The camera send sheet's "Post to For You" row (six7 ios
// Views/Feed/CaptureSendSheet.swift 115-131, 296-330, 380-456;
// ForYouPostOptions.swift; ForYouCaptionField.swift): a row that toggles,
// with who it posts as on its second line ("as @handle · Change"); while it
// is on, the iPhone's notices and the post's options (caption with #tags,
// who can see this) sit under it. The send sheet's one Send posts to chats,
// the Story and For You together: `post()` hands the captured file to the
// posting queue, whose pill shows it over every tab.
//
// A photo has no sound of its own, so it gets a random one that plays here
// and can be taken off (CaptureSendSheet+Sound.swift); a video keeps its
// audio, or the sound its review laid under it.
//
// The camera's own caption never reaches For You (CaptureFlowModel.swift
// deliver(): the text overlay goes to chats and the Story only).

import { confirmSheet } from "../ui-dialogs.js";
import {
    CAPTION_LIMIT, POST_COPY, audienceTitle, clampCaption, composerState, goPublicMessage, keepAudience,
    noFollowersLine, offeredAudiences, profileReach, readIdentity, showsParentLockLine,
} from "./post-model.js";
import { EDITOR_ICONS, soundStyles } from "./post-editor-style.js";
import { AUDIENCE_ICON, POST_ICONS } from "./post-icons.js";
import { openPostSheet } from "./post-sheets.js";
import { soundFields } from "./post-sound-model.js";
import { esc } from "./view.js";

const EVERYONE_KEY = (userId) => `valid:forYou.everyoneConfirmed.${userId}`;
const RESHARE_LINE = "People can save and reshare this video, even after you delete it.";

function readList(key) {
    try { return JSON.parse(localStorage.getItem(key) || "[]").filter((item) => typeof item === "string"); } catch (_) { return []; }
}

/** CaptureSendSheet.forYouSubtitle. */
function subtitle(state) {
    switch (state.kind) {
    case "postingAs": return `as @${state.identity.username}`;
    case "loading": return "Loading your For You profile…";
    case "needsSetup": return "Set up your For You profile first";
    case "chooseProfile": return "Choose a For You profile";
    case "unavailable": return "Couldn't load your For You profile";
    default: return "Stays on your profile";
    }
}

/**
 * @param {HTMLElement} host where the row and its options go
 * @param {object} deps { api (post-api), userId, gate, enqueue(job) }
 * @param {object} options { kind: "photo" | "video", start }. `start`: the
 *   camera was opened for a challenge, `{ caption, challengeId }`, so the row
 *   starts chosen with that caption (CaptureSendSheet.forYouStart).
 */
export async function createSendSheetRow(host, { api, userId, gate, enqueue, config }, { kind = "photo", start = null } = {}) {
    const isVideo = kind === "video";
    let selection;
    let identities = null;
    let failed = false;
    let loading = true;
    let selected = Boolean(start);
    let chosen;
    let caption = start?.caption || "";
    let audience = null;
    let setting = null;
    let goingPublic = false;
    let goPublicFailed = false;
    // The photo's random sound: `sounds` finds it, `loop` plays it.
    let sounds = null;
    let loop = null;
    let randomSound = null;
    let randomOff = false;
    let randomPlaying = false;
    let opening = null;
    let finding = null;
    let destroyed = false;
    const followers = new Map();
    const root = document.createElement("div");
    root.className = "fy-send";

    const state = () => {
        if (loading && !failed) return { kind: "loading" };
        const id = chosen === undefined ? selection?.identity_id : chosen;
        return composerState({ selection: selection && { ...selection, identity_id: id }, identities, failed });
    };
    const identity = () => state().identity || null;

    const wantsRandomSound = () => selected && !isVideo && !randomOff && !destroyed;

    const openSounds = () => opening ||= Promise.all([import("./post-sound.js"), soundStyles()]).then(([{ createSoundLoop, createSounds }]) => {
        if (destroyed) return;
        sounds = createSounds({ api, userId });
        loop = createSoundLoop({ onChange: (on) => { randomPlaying = on; if (!destroyed) render(); } });
    }).catch(() => { opening = null; });
    /** Found once For You is ticked, and played as soon as it's here. */
    async function findRandomSound() {
        await openSounds();
        if (!sounds) return;
        const found = await sounds.autoForPhotos();
        if (!found || randomSound || !wantsRandomSound()) return;
        randomSound = found;
        render();
        void loop.play(randomSound);
    }
    /** Quiet when For You is unticked or the sound taken off. */
    function followRandomSound() {
        if (!wantsRandomSound()) return loop?.stop();
        if (randomSound) return void loop.play(randomSound);
        finding ||= findRandomSound().catch(() => null).finally(() => { finding = null; });
    }
    function randomSoundMarkup() {
        if (!randomSound || !wantsRandomSound()) return "";
        const title = esc(randomSound.title);
        return `<div class="fy-send-sound"><button type="button" class="fy-send-sound-play" data-fy-send-sound="play" aria-label="Sound: ${title}" aria-description="${randomPlaying ? "Pause the sound" : "Play the sound"}">
                <span class="fy-sound-disc-art${randomPlaying ? " is-spinning" : ""}" aria-hidden="true">${POST_ICONS.music}</span><span><strong>${title}</strong><small>Random sound for your photo</small></span>${randomPlaying ? EDITOR_ICONS.pause : POST_ICONS.play}</button>
            <button type="button" class="fy-send-sound-off" data-fy-send-sound="off" aria-label="Post without a sound">${POST_ICONS.close}</button></div>`;
    }

    async function load() {
        loading = true;
        failed = false;
        render();
        try {
            const [read, list] = await Promise.all([api.selection(), api.identities().catch(() => null)]);
            selection = read;
            identities = list?.map(readIdentity).filter(Boolean) ?? null;
            failed = !identities;
        } catch (_) { failed = true; }
        loading = false;
        const current = identity();
        if (current) {
            audience = keepAudience(current, audience);
            if (!followers.has(current.id)) {
                followers.set(current.id, null);
                api.stats(current.id).then((stats) => { if (Number.isFinite(stats?.followers)) { followers.set(current.id, stats.followers); render(); } }).catch(() => null);
            }
        }
        render();
    }

    function optionsMarkup() {
        const current = state();
        const notice = (text, action = null, label = null) => `<div class="fy-send-notice"><p>${esc(text)}</p>${action ? `<button type="button" data-fy-send-notice="${action}">${esc(label)}</button>` : ""}</div>`;
        let html = "";
        if (current.kind === "needsSetup") html += notice(POST_COPY.needsSetup, "setup", POST_COPY.createProfile);
        if (failed) html += notice(POST_COPY.profilesFailed, "retry", POST_COPY.retry);
        else if (current.kind === "unavailable") html += notice(POST_COPY.selectionGone);
        html += randomSoundMarkup();
        const profile = current.identity;
        if (!profile) return html;
        const list = offeredAudiences(profile) || [];
        const picked = keepAudience(profile, audience);
        const count = followers.get(profile.id) ?? null;
        const noFollowers = noFollowersLine(picked, { audiences: list, followers: count, handle: profile.username });
        html += `<label class="fy-send-caption"><span class="fy-send-sr">Add a caption</span>
            <textarea data-fy-send-caption rows="2" maxlength="${CAPTION_LIMIT}" placeholder="Add a caption and #tags">${esc(caption)}</textarea></label>
            <h3 class="fy-send-heading">${POST_COPY.whoCanSee}</h3>
            <div role="radiogroup" aria-label="${POST_COPY.whoCanSee}" class="fy-step-options-list">
            ${list.map((choice) => `<button type="button" role="radio" aria-checked="${choice === picked}" class="fy-step-option${choice === picked ? " is-on" : ""}" data-fy-send-audience="${choice}" ${goingPublic ? "disabled" : ""}>
                <span class="fy-step-option-mark">${choice === picked ? POST_ICONS.radioOn : POST_ICONS.radioOff}</span>
                <span class="fy-step-option-words"><strong>${audienceTitle(choice)}</strong><small>${esc(profileReach(choice, { handle: profile.username, followers: count }))}</small></span>
                ${goingPublic && choice === "everyone" ? `<span class="fy-spinner" aria-hidden="true"></span>` : ""}
                <span class="fy-step-option-icon">${AUDIENCE_ICON[choice] || ""}</span>
            </button>`).join("")}
            </div>
            ${goPublicFailed ? `<p class="fy-step-options-error">${POST_COPY.goPublicFailed}</p>` : ""}
            ${noFollowers ? `<div class="fy-send-notice"><p>${esc(noFollowers)}</p>${list.includes("everyone") ? `<button type="button" data-fy-send-audience="everyone">${POST_COPY.chooseEveryone}</button>` : ""}</div>` : ""}
            ${showsParentLockLine(list, setting) ? `<p class="fy-step-options-lock">${POST_ICONS.only_me}<span>${POST_COPY.audienceLocked}</span></p>` : ""}`;
        return html;
    }

    function render() {
        // Setup, profile choices and audience changes can finish outside the sheet.
        if (root.isConnected) root.dispatchEvent(new Event("change", { bubbles: true }));
        const current = state();
        // Watch only (under 13, a parent's off-switch): no Post to For You.
        if (current.kind === "watchOnly") { selected = false; root.innerHTML = ""; return; }
        const text = subtitle(current);
        const canChange = (current.kind === "postingAs" || current.kind === "chooseProfile") && identities;
        const focused = document.activeElement?.matches?.("[data-fy-send-caption]") && root.contains(document.activeElement);
        const caret = focused ? document.activeElement.selectionEnd : null;
        root.innerHTML = `<div class="fy-send-row${selected ? " is-on" : ""}" role="button" tabindex="0" data-haptic="selection" data-fy-send-toggle aria-label="${POST_COPY.postToForYou}" aria-pressed="${selected}">
                <span class="fy-send-icon">${POST_ICONS.forYou}</span>
                <span class="fy-send-words"><strong>${POST_COPY.postToForYou}</strong>
                ${canChange ? `<button type="button" class="fy-send-change" data-fy-send-change aria-label="Change profile" ${goingPublic ? "disabled" : ""}>${esc(text)}<b> · Change</b></button>` : `<small>${esc(text)}</small>`}</span>
                <span class="fy-send-mark">${selected ? POST_ICONS.checkOn : POST_ICONS.radioOff}</span>
            </div>
            ${selected ? `<div class="fy-send-options">${optionsMarkup()}</div>` : ""}`;
        if (focused) {
            const field = root.querySelector("[data-fy-send-caption]");
            field?.focus();
            field?.setSelectionRange(caret, caret);
        }
    }

    async function toggle() {
        if (state().kind === "needsSetup") return setup();
        selected = !selected;
        render();
        followRandomSound();
    }

    async function setup() {
        if (gate?.requireForYouProfile && await gate.requireForYouProfile("post")) { chosen = undefined; await load(); selected = true; render(); followRandomSound(); }
    }

    async function chooseAudience(choice) {
        const profile = identity();
        if (!profile || goingPublic || choice === keepAudience(profile, audience)) return;
        if (choice === "everyone" && profile.isPrivate && !profile.privateLocked) {
            const name = `@${profile.username}`;
            if (!(await confirmSheet({ title: `Make ${name} public?`, message: goPublicMessage(name, isVideo), confirmLabel: POST_COPY.makePublic, cancelLabel: POST_COPY.cancel }))) return;
            goingPublic = true;
            goPublicFailed = false;
            render();
            try {
                await api.makePublic(profile.id);
                if (profile.id !== identity()?.id) return;
                identities = identities.map((item) => (item.id === profile.id ? { ...item, isPrivate: false, allowed: ["everyone", ...item.allowed.filter((value) => value !== "everyone")] } : item));
                markEveryone(profile.id);
                audience = "everyone";
            } catch (_) { goPublicFailed = true; }
            finally { goingPublic = false; render(); }
            return;
        }
        if (choice === "everyone" && !readList(EVERYONE_KEY(userId)).includes(profile.id)) {
            const message = isVideo ? `${POST_COPY.everyoneMessage} ${RESHARE_LINE}` : POST_COPY.everyoneMessage;
            if (!(await confirmSheet({ title: POST_COPY.everyoneTitle, message, confirmLabel: POST_COPY.everyoneConfirm, cancelLabel: POST_COPY.cancel }))) return;
            markEveryone(profile.id);
        }
        audience = choice;
        render();
    }

    function markEveryone(id) {
        const list = readList(EVERYONE_KEY(userId));
        if (!list.includes(id)) try { localStorage.setItem(EVERYONE_KEY(userId), JSON.stringify([...list, id])); } catch (_) { /* memory only */ }
    }

    async function change() {
        if (!identities || goingPublic) return;
        const current = chosen === undefined ? selection?.identity_id : chosen;
        const picked = await openPostSheet({
            className: "fy-step-picker",
            label: POST_COPY.postingAs,
            html: `<div class="fy-sheet-body fy-step-picker-body">
                <div class="fy-step-sheet-bar is-sheet"><button type="button" data-fy-pick="">${POST_COPY.cancel}</button><span></span><span></span></div>
                <h2>${POST_COPY.postingAs}</h2>
                <p>${esc(POST_COPY.pickerLine)}</p>
                <div class="fy-step-picker-list">${identities.map((item) => `<button type="button" class="fy-step-picker-row${item.id === current ? " is-on" : ""}" data-fy-pick="${item.id}" aria-pressed="${item.id === current}">
                    <span class="fy-step-avatar is-empty">${POST_ICONS.person}</span>
                    <span><strong>@${esc(item.username)}</strong><small>${esc(item.bio || POST_COPY.forYouProfile)}</small></span>
                    <span class="fy-step-choice-mark">${item.id === current ? POST_ICONS.checkOn : POST_ICONS.radioOff}</span>
                </button>`).join("")}</div>
            </div>`,
            onReady: ({ dialog, done }) => dialog.addEventListener("click", (event) => {
                const pick = event.target.closest("[data-fy-pick]");
                if (pick) done(pick.dataset.fyPick || null);
            }),
        });
        if (!picked || goingPublic) return;
        chosen = picked;
        const profile = identity();
        if (profile) audience = keepAudience(profile, audience);
        render();
    }

    root.addEventListener("click", (event) => {
        if (event.target.closest("[data-fy-send-change]")) { event.stopPropagation(); return void change(); }
        const choice = event.target.closest("[data-fy-send-audience]")?.dataset.fySendAudience;
        if (choice) return void chooseAudience(choice);
        const sound = event.target.closest("[data-fy-send-sound]")?.dataset.fySendSound;
        if (sound === "off") { randomOff = true; loop.stop(); return render(); }
        if (sound) return void (randomPlaying ? loop.stop() : loop.play(randomSound));
        const notice = event.target.closest("[data-fy-send-notice]")?.dataset.fySendNotice;
        if (notice === "retry") return void load();
        if (notice === "setup") return void setup();
        if (event.target.closest("[data-fy-send-toggle]")) void toggle();
    });
    root.addEventListener("keydown", (event) => {
        if (event.target.matches("[data-fy-send-toggle]") && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); void toggle(); }
    });
    root.addEventListener("input", (event) => {
        if (event.target.matches("[data-fy-send-caption]")) caption = clampCaption(event.target.value);
    });
    await load();
    if (state().kind === "watchOnly") return null;
    host.append(root);
    followRandomSound();
    void api.contentAudience().then((value) => { setting = value; render(); });

    return {
        selected: () => selected,
        /** Post-able: on, a profile chosen and confirmed (not watch only, not loading). */
        ready: () => selected && !goingPublic && state().kind === "postingAs",
        setSelected(on) { selected = Boolean(on) && state().kind !== "watchOnly"; render(); followRandomSound(); },
        /**
         * On Send: the captured file (drawings in it) to the queue with the
         * row's caption, audience, profile and comments. `textOverlay` is
         * ignored: the camera's caption never reaches For You. `sound`: the
         * one the review laid under a video, credited when it is Valid's.
         */
        async post({ blob, kind: mediaKind = kind, durationMs = null, poster = null, cameraFilterId = null, cameraChallenge = null, sound = null } = {}) {
            const profile = identity();
            if (!selected || goingPublic || !profile || !blob) return false;
            const picked = keepAudience(profile, audience);
            const body = { caption: caption.trim(), audience: picked, text_overlays: [] };
            if (start?.challengeId) body.challenge_id = start.challengeId;
            if (cameraFilterId) body.camera_filter_id = cameraFilterId;
            // The video's Play button opens the same challenge (PostsAPI.swift camera_challenge).
            if (cameraChallenge && mediaKind === "video") body.camera_challenge = cameraChallenge;
            if (mediaKind === "video") {
                if (sound && !sound.fromDevice) Object.assign(body, soundFields(sound));
            } else {
                // One still on its way is waited for a few seconds (settledRandomSound).
                if (wantsRandomSound() && !randomSound) { await openSounds(); randomSound = await sounds?.settledAuto() || null; }
                Object.assign(body, soundFields(wantsRandomSound() ? randomSound : null, randomOff ? "removed" : sounds?.skipped || "none_found"));
            }
            let media;
            if (mediaKind === "video") {
                const { inspectMP4, directLimits, ingestAnnounced } = await import("./post-video.js");
                const direct = (await inspectMP4(blob)).direct && poster && durationMs && durationMs <= directLimits(config()).maxDurationMs && blob.size <= directLimits(config()).maxBytes;
                if (!direct && !(ingestAnnounced(config()) && api.ingestUsable())) return false;
                media = [direct
                    ? { blob, contentType: "video/mp4", requestId: crypto.randomUUID(), durationMs, poster, path: "direct" }
                    : { blob, contentType: blob.type || "video/mp4", requestId: crypto.randomUUID(), durationMs, poster, path: "ingest" }];
            } else {
                // A captured photo is already the app's JPEG; a canvas redraw keeps no metadata.
                const { renderCapturedPhoto } = await import("./post-render.js");
                media = [{ blob: await renderCapturedPhoto(blob, config()), contentType: "image/jpeg", requestId: crypto.randomUUID() }];
            }
            return enqueue({ identityId: profile.id, kind: mediaKind === "video" ? "video" : "carousel", media, body, pickedAudience: picked, setting });
        },
        destroy() { destroyed = true; loop?.close(); sounds?.close(); root.remove(); },
    };
}
