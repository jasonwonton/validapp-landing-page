// TBHs beyond the Inbox's rows: asking for one (who, then the angle), answering a
// request, its "…" menu, and one TBH opened with its reactions and share row.
// Loaded on demand (app.js tbhScreen).

import { SAFETY_FLOWS_UNAVAILABLE } from "../safety/person-safety.js";
import { showToast } from "../toast.js";
import { userMessage } from "../user-message.js";

function classmateSearchMarkup(inputId) {
    return `<label class="feed-search classmate-picker-search"><span class="search-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg></span><input id="${inputId}" type="search" placeholder="Search classmates" autocomplete="off"></label>`;
}

function newIdempotencyKey() {
    return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const tbhUnavailable = error => error?.status === 404 && error.detail?.code === "tbh_request_unavailable";

// app.js lends its state, its page helpers and the Inbox these screens change.
export function createTbhScreen({
    $, $$, api, state, accountScope, escapeHTML, avatarMarkup, displayName, shortRelativeTime, setButtonLoading, successHaptic,
    openDetailScreen, closeDetailScreen, TBH_PROMPTS, promptForKey, tbhAuthorLine, tbhRequestsEnabled, tbhAuraCost, selectedTbhRequest,
    classmatePickerRowMarkup, openAuraSpend, friends, tbhPages, loadTbhContent, renderFeed, prepareFeedView, reactionControlMarkup,
    commentDetailButtonMarkup, detailSendButton, shareIconMarkup, shareCards, downloadShareFile,
}) {
    let tbhPicker;
    function closeTbhPicker() {
        tbhPicker?.lifetime.abort();
        tbhPicker = null;
        $("#tbhRequestBody").replaceChildren();
        state.tbhTargets = [];
        state.selectedTbhTargetId = null;
    }

    function renderTbhRequestFlow() {
        const body = $("#tbhRequestBody");
        const target = state.tbhTargets.find((item) => String(item.user_id) === String(state.selectedTbhTargetId));
        if (!target) {
            body.classList.add("classmate-picker-page");
            $("#tbhRequestTitle").textContent = "Request a TBH";
            $("#tbhRequestDialog [data-close-tbh-request] span").textContent = "Close";
            body.innerHTML = `<p class="classmate-picker-note">Who do you want an honest take from?</p>${classmateSearchMarkup("tbhTargetSearch")}<div id="tbhTargetList" class="classmate-picker-list"></div>`;
            tbhPicker?.mount?.($("#tbhTargetSearch"), $("#tbhTargetList"));
            return;
        }
        tbhPicker?.pause?.();
        body.classList.remove("classmate-picker-page");
        $("#tbhRequestTitle").textContent = "Choose an angle";
        $("#tbhRequestDialog [data-close-tbh-request] span").textContent = "Back";
        body.innerHTML = `<div class="tbh-selected-target">${avatarMarkup(target, "row-avatar")}<span><strong>Asking ${escapeHTML(target.first_name)}</strong><small>What do you want their honest take on?</small></span></div>
            <div class="tbh-prompt-list">${TBH_PROMPTS.map((prompt) => `<button class="tbh-prompt-row ${state.selectedTbhPrompt === prompt.key ? "selected" : ""}" type="button" data-tbh-prompt="${prompt.key}" aria-pressed="${state.selectedTbhPrompt === prompt.key}"><span class="tbh-prompt-check" aria-hidden="true">${state.selectedTbhPrompt === prompt.key ? "✓" : ""}</span><strong>${escapeHTML(prompt.title)}</strong></button>`).join("")}</div>
            <div class="tbh-consent-card"><span class="tbh-consent-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M16 11a4 4 0 1 0-3.6-5.7M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4 0-6 2-6 5v1h12v-1c0-3-2-5-6-5Zm8-1c3.5 0 6 1.8 6 5v2h-6"/></svg></span><span><strong>Public to your school</strong><p>If they answer, your name and their TBH will appear in School for classmates to see and react to. Their name stays private.</p></span></div>
            <button class="primary-button" type="button" data-send-tbh-request>Continue · ${tbhAuraCost().toLocaleString()} aura</button><p id="tbhRequestStatus" class="status-message" role="status"></p>`;
    }

    async function openTbhRequestPurchase(profile = null, historyMode = "push") {
        if (!tbhRequestsEnabled()) return;
        closeTbhPicker();
        const picker = tbhPicker = { lifetime: new AbortController() };
        const sameAccount = accountScope();
        const dialog = $("#tbhRequestDialog");
        const current = () => !picker.lifetime.signal.aborted && sameAccount() && !dialog.classList.contains("hidden") && tbhRequestsEnabled();
        state.selectedTbhPrompt = "anything";
        state.tbhRequestIdempotencyKey = newIdempotencyKey();
        $("#tbhRequestTitle").textContent = "Request a TBH";
        $("#tbhRequestDialog [data-close-tbh-request] span").textContent = "Close";
        $("#tbhRequestBody").classList.add("classmate-picker-page");
        $("#tbhRequestBody").innerHTML = '<div class="empty-card">Loading classmates…</div>';
        if (dialog.classList.contains("hidden")) openDetailScreen(dialog, { historyMode });
        try {
            const { createTargetPicker } = await import("../tbh-targets.js");
            if (!current()) return;
            Object.assign(picker, createTargetPicker({
                api, profile, current, signal: picker.lifetime.signal, classmatePickerRowMarkup, escapeHTML,
                onTargets: targets => { state.tbhTargets = targets; },
                onProfile: id => {
                    state.selectedTbhTargetId = id;
                    renderTbhRequestFlow();
                },
            }));
            renderTbhRequestFlow();
        } catch {
            if (!current()) return;
            $("#tbhRequestBody").innerHTML = '<div class="empty-card">Couldn\'t load classmates</div><button type="button" class="secondary-button">Try again</button>';
            $("#tbhRequestBody button").onclick = () => openTbhRequestPurchase(profile);
        }
    }

    async function submitTbhRequest(button) {
        const target = state.tbhTargets.find((item) => String(item.user_id) === String(state.selectedTbhTargetId));
        if (target?.state !== "eligible" || !tbhRequestsEnabled()) return;
        openAuraSpend("tbh", target);
    }

    function updateTbhComposer() {
        const request = selectedTbhRequest();
        if (!request) return;
        const value = $("#tbhResponseText").value.trim();
        const starterOnly = value === state.selectedTbhStarter;
        const valid = value.length >= 10 && value.length <= 300 && !starterOnly;
        $("#tbhCharacterCount").textContent = `${value.length}/300`;
        $("#tbhComposerHelper").textContent = starterOnly ? "Add your own words before sending" : value.length < 10 ? "At least 10 characters" : `${request.requester_first_name} sees your name; School sees the TBH anonymously`;
        $("#sendTbhResponse").disabled = !valid || state.tbhSending.has(request.id);
    }

    function setTbhSending(sending) {
        setButtonLoading($("#sendTbhResponse"), sending, "Sending…");
        $("#tbhResponseText").readOnly = sending;
        for (const button of $$("#tbhStarterOptions button")) button.disabled = sending;
        updateTbhComposer();
    }

    function openTbhComposer(requestId) {
        const request = state.tbhPendingRequests.find((item) => String(item.id) === String(requestId));
        if (!request) return;
        state.selectedTbhRequestId = request.id;
        // Back and reopening the same request must not start a second reply.
        const pending = state.tbhSending.get(request.id);
        state.tbhResponseIdempotencyKey = pending?.key || newIdempotencyKey();
        state.selectedTbhStarter = null;
        $("#tbhComposerHeading").innerHTML = `<h2>TBH for ${escapeHTML(request.requester_first_name)}</h2><p>${escapeHTML(promptForKey(request.prompt_key).title)}</p>`;
        $("#tbhStarterOptions").innerHTML = promptForKey(request.prompt_key).starters.map((starter) => `<button type="button" data-tbh-starter="${escapeHTML(starter)}">${escapeHTML(starter)}</button>`).join("");
        $("#tbhResponseText").value = pending?.body || "";
        $("#tbhComposerStatus").textContent = "";
        setTbhSending(Boolean(pending));
        openDetailScreen($("#tbhComposerDialog"));
        if (!request.opened_at) {
            request.opened_at = new Date().toISOString();
            renderFeed();
            const current = accountScope();
            api.openTbhRequest(api.user.id, request.id).catch(error => {
                if (!current() || !tbhRequestsEnabled()) return;
                if (tbhUnavailable(error)) retireTbhRequest(request, error);
                else request.opened_at = null;
                renderFeed();
            });
        }
    }

    function retireTbhRequest(request, error = null) {
        const index = state.tbhPendingRequests.findIndex(item => item.id === request.id);
        if (index < 0 && error) return;
        ++state.tbhGeneration;
        const removed = index < 0 ? [] : state.tbhPendingRequests.splice(index, 1);
        if (!tbhPages.removed(removed)) void loadTbhContent();
        else if (!error && state.feedType === "school") void refreshSchoolAfterTbhReply();
        if (error && state.selectedTbhRequestId === request.id && !$("#tbhComposerDialog").classList.contains("hidden")) {
            closeDetailScreen($("#tbhComposerDialog"));
            showToast(userMessage(error, "This TBH request is no longer available."));
        }
    }

    // Entering School already reloads its feed. A send completing after that
    // switch needs only the public rows for the current viewer and sort.
    async function refreshSchoolAfterTbhReply() {
        const current = accountScope(), generation = state.tbhGeneration, sort = state.schoolFeedSort;
        const result = await api.getTbhSchoolFeed(api.user.id, sort).catch(() => null);
        if (!current() || !tbhRequestsEnabled() || generation !== state.tbhGeneration
            || state.feedType !== "school" || state.schoolFeedSort !== sort || !Array.isArray(result?.items)) return;
        state.schoolTbhItems = result.items;
        renderFeed();
    }

    async function submitTbhResponse(event) {
        event.preventDefault();
        const request = selectedTbhRequest();
        const body = $("#tbhResponseText").value.trim();
        if (!request || body.length < 10 || body.length > 300 || body === state.selectedTbhStarter) return;
        const dialog = $("#tbhComposerDialog");
        const current = accountScope(), sending = state.tbhSending, key = state.tbhResponseIdempotencyKey;
        const sameSession = () => current() && state.tbhSending === sending && tbhRequestsEnabled();
        const sameComposer = () => sameSession() && state.tbhResponseIdempotencyKey === key;
        if (!sameComposer() || dialog.classList.contains("hidden") || sending.has(request.id)) return;
        sending.set(request.id, { key, body });
        $("#tbhComposerStatus").textContent = "";
        setTbhSending(true);
        let response;
        try {
            response = await api.respondToTbhRequest(api.user.id, request.id, body, key);
        } catch (error) {
            if (sameSession() && tbhUnavailable(error)) {
                retireTbhRequest(request, error);
                renderFeed();
            } else if (sameComposer()) $("#tbhComposerStatus").textContent = userMessage(error, "Couldn't send TBH.");
            return;
        } finally {
            sending.delete(request.id);
            if (sameComposer()) setTbhSending(false);
        }
        if (!sameSession()) return;
        retireTbhRequest(request);
        if (!state.tbhSentItems.some(item => item.id === response.id)) {
            const sent = { ...response,
                subject_user_id: request.requester_user_id,
                subject_first_name: request.requester_first_name,
                subject_last_name: request.requester_last_name,
                subject_profile_picture_url: request.requester_profile_picture_url,
            };
            state.tbhSentItems.unshift(sent);
            if (!sent.activity_id) void loadSentTbhActivity(sent);
        }
        if (sameComposer() && !dialog.classList.contains("hidden")) {
            closeDetailScreen(dialog);
            successHaptic();
            showToast("TBH sent ✓");
        }
        renderFeed();
    }

    // TbhRequestInboxRow's "…": the shared person sheet about who asked, with this request's own rows on top.
    async function openTbhRequestMenu(id) {
        const request = state.tbhPendingRequests.find((item) => String(item.id) === String(id));
        if (!request) return;
        const current = accountScope();
        const people = await friends().catch(() => null);
        if (!current()) return;
        if (!people) return showToast(SAFETY_FLOWS_UNAVAILABLE);
        const result = await people.flows.personMenu({
            user_id: request.requester_user_id, first_name: request.requester_first_name,
            last_name: request.requester_last_name, profile_picture_url: request.requester_profile_picture_url,
        }, { extras: [
            { value: "dismiss", label: "Dismiss request", icon: "dismiss" },
            { value: "suppress", label: `Stop requests from ${request.requester_first_name}`, icon: "mute", destructive: true },
        ] });
        if (!current()) return;
        if (!result.ok) return result.message && showToast(result.message);
        if (result.choice === "suppress") return removeTbhRequests(request.requester_user_id, true);
        // A report or block leaves their request behind too.
        if (["dismiss", "report", "block"].includes(result.choice)) return removeTbhRequests(request.id);
    }

    async function removeTbhRequests(id, suppress = false) {
        const current = accountScope(), removing = state.tbhRemoving;
        const removed = state.tbhPendingRequests.filter(item => String(suppress ? item.requester_user_id : item.id) === String(id));
        if (!current() || !tbhRequestsEnabled() || !removed.length) return;
        if (removed.some(request => state.tbhSending.has(request.id))) return showToast("Sending…");
        for (const request of removed) removing.add(request.id);
        ++state.tbhGeneration;
        state.tbhPendingRequests = state.tbhPendingRequests.filter(item => !removing.has(item.id));
        renderFeed();
        let reconcile = false;
        try {
            if (suppress) await api.suppressTbhRequester(api.user.id, id);
            else await api.dismissTbhRequest(api.user.id, id);
        } catch (error) {
            if (!current() || removing !== state.tbhRemoving || !tbhRequestsEnabled()) return;
            if (!tbhUnavailable(error)) {
                // A lost acknowledgement is ambiguous. Reconcile with the server.
                state.tbhPendingRequests.push(...removed);
                renderFeed();
                showToast(userMessage(error, suppress ? "Couldn't update requests." : "Couldn't dismiss request."));
                reconcile = true;
            }
        } finally {
            for (const request of removed) removing.delete(request.id);
            if (current()) tbhPages.sync();
        }
        if (!current() || removing !== state.tbhRemoving || !tbhRequestsEnabled()) return;
        if (reconcile || !tbhPages.removed(removed, suppress)) void loadTbhContent();
    }

    // The create response predates the activity join. Read just this sender's
    // row, never the anonymous School projection or another visit's copy.
    async function loadSentTbhActivity(item) {
        if (!item.id || !item.request_id || !item.subject_user_id) return;
        const current = accountScope();
        const result = await api.getSharedTbhDetail(api.user.id, item.id).catch(() => null);
        const sent = result?.sent;
        if (!current() || !tbhRequestsEnabled() || !state.tbhSentItems.includes(item) || item.activity_id
            || result?.viewer_context !== "sent" || !sent?.activity_id || sent.id !== item.id
            || sent.request_id !== item.request_id || sent.subject_user_id !== item.subject_user_id) return;
        Object.assign(item, {
            activity_id: sent.activity_id, can_react: sent.can_react === true,
            reaction_count: sent.reaction_count, reaction_summary: sent.reaction_summary,
            current_user_reaction: sent.current_user_reaction, comment_count: sent.comment_count,
        });
        const selected = state.selectedTbhItem;
        if (selected?.kind === "sent" && selected.id === item.id && !$("#tbhDetailDialog").classList.contains("hidden")) {
            $("#tbhDetailBody .detail-engagement-row").innerHTML = tbhEngagementMarkup(item);
        }
        renderFeed();
    }

    function tbhEngagementMarkup(item) {
        return reactionControlMarkup(item, "activity", item.activity_id)
            + commentDetailButtonMarkup(item, "activity", item.activity_id, "tbh-detail-comment-button")
            + detailSendButton("activity", item.activity_id);
    }

    async function openTbhDetail(value) {
        const current = accountScope();
        const [kind, id] = String(value).split(":");
        let item = (kind === "received" ? state.tbhInboxItems : kind === "sent" ? state.tbhSentItems : state.schoolTbhItems).find((candidate) => String(candidate.id) === String(id));
        if (!item) return;
        await prepareFeedView();
        if (!current()) return;
        state.selectedTbhItem = { kind, id };
        const received = kind === 'received';
        const profile = { first_name: received ? item.author_first_name : item.subject_first_name, last_name: received ? item.author_last_name : item.subject_last_name, profile_picture_url: received ? item.author_profile_picture_url : item.subject_profile_picture_url };
        const name = displayName(profile);
        const title = received ? `${name} sent you a TBH` : kind === 'sent' ? `You sent ${name} a TBH` : `${name} got a TBH`;
        const footer = kind === 'school' ? tbhAuthorLine(item) : kind === 'sent' ? `${profile.first_name} sees your name. School sees your TBH without your name.` : '';
        $("#tbhDetailBody").innerHTML = `<article class="tbh-detail-card"><div class="tbh-detail-hero">${avatarMarkup(profile, "row-avatar tbh-detail-avatar")}<div><div class="tbh-detail-title-row"><h2 id="tbhDetailTitle">${escapeHTML(title)}</h2><time>${escapeHTML(shortRelativeTime(item.created_at))}</time></div><p>${escapeHTML(promptForKey(item.prompt_key).title)}</p></div></div><blockquote>${escapeHTML(item.body)}</blockquote>${footer ? `<small>${escapeHTML(footer)}</small>` : ''}</article><div class="detail-engagement-row">${tbhEngagementMarkup(item)}</div><div class="share-platform-row detail-share-row tbh-share-row">${['snapchat','instagram','tiktok'].map(platform => `<button class="share-platform-button ${platform} ${platform === 'snapchat' ? 'expanded' : ''}" type="button" data-haptic="medium" data-share-tbh="${platform}" aria-label="Share TBH to ${platform === 'tiktok' ? 'TikTok' : platform[0].toUpperCase()+platform.slice(1)}">${shareIconMarkup(platform)}${platform === 'snapchat' ? '<span>Share on Snapchat</span>' : ''}</button>`).join('')}</div><p id="tbhShareStatus" class="status-message" role="status"></p>`;
        openDetailScreen($("#tbhDetailDialog"));
        if (kind === "received" && !item.opened_at) {
            try {
                const opened = await api.getTbhResponse(api.user.id, item.id);
                if (!current()) return;
                const index = state.tbhInboxItems.findIndex((candidate) => String(candidate.id) === String(item.id));
                if (index >= 0) state.tbhInboxItems[index] = { ...state.tbhInboxItems[index], ...opened };
                renderFeed();
            } catch (_) { /* Detail remains readable from the inbox payload. */ }
        }
    }

    let tbhShareBusy = false;
    async function shareTbhDetail(platform) {
        if (tbhShareBusy) return;
        const selected = state.selectedTbhItem;
        if (!selected) return;
        const { kind, id } = selected;
        const item = (kind === 'received' ? state.tbhInboxItems : kind === 'sent' ? state.tbhSentItems : state.schoolTbhItems).find(item => String(item.id) === String(id));
        if (!item) return;
        tbhShareBusy = true;
        const status = $('#tbhShareStatus');
        const buttons = $$('[data-share-tbh]');
        buttons.forEach(button => { button.disabled = true; });
        status.textContent = 'Preparing TBH image…';
        try {
            const { tbhShareContent, createTbhShareFile } = await import('../tbh-share.js');
            const content = tbhShareContent(kind, item, promptForKey(item.prompt_key).title, tbhAuthorLine(item));
            const { loadShareArtwork } = await shareCards();
            const file = await createTbhShareFile(content, { loadArtwork: loadShareArtwork, assetURL: url => api.assetURL(url) });
            if (navigator.share && navigator.canShare?.({ files: [file] })) {
                await navigator.share({ files: [file], title: 'A TBH on Valid' });
                status.textContent = '';
            } else {
                downloadShareFile(file);
                status.textContent = `TBH image saved. Add it to your ${platform === 'tiktok' ? 'TikTok' : platform[0].toUpperCase()+platform.slice(1)} story.`;
            }
        } catch (error) {
            status.textContent = error.name === 'AbortError' ? '' : 'Couldn’t share this TBH. Please try again.';
        } finally { tbhShareBusy = false; buttons.forEach(button => { button.disabled = false; }); }
    }

    $("#tbhRequestDialog").addEventListener("click", (event) => {
        if (event.target.closest("[data-close-tbh-request]")) {
            if (state.selectedTbhTargetId && !event.target.closest(".tbh-success")) {
                state.selectedTbhTargetId = null;
                renderTbhRequestFlow();
            } else closeDetailScreen($("#tbhRequestDialog"));
            return;
        }
        const target = event.target.closest("[data-tbh-target]");
        if (target && !target.disabled) {
            state.selectedTbhTargetId = target.dataset.tbhTarget;
            state.selectedTbhPrompt = "anything";
            state.tbhRequestIdempotencyKey = newIdempotencyKey();
            renderTbhRequestFlow();
        }
        const prompt = event.target.closest("[data-tbh-prompt]");
        if (prompt) { state.selectedTbhPrompt = prompt.dataset.tbhPrompt; renderTbhRequestFlow(); }
        const submit = event.target.closest("[data-send-tbh-request]");
        if (submit) submitTbhRequest(submit);
    });
    $("#tbhComposerDialog").addEventListener("click", (event) => {
        if (event.target.closest("[data-close-tbh-composer]")) closeDetailScreen($("#tbhComposerDialog"));
        const starter = event.target.closest("[data-tbh-starter]");
        if (starter) {
            state.selectedTbhStarter = starter.dataset.tbhStarter;
            $("#tbhResponseText").value = state.selectedTbhStarter;
            $("#tbhResponseText").focus();
            updateTbhComposer();
        }
    });
    $("#tbhResponseText").addEventListener("input", updateTbhComposer);
    $("#tbhComposerForm").addEventListener("submit", submitTbhResponse);
    $("#tbhDetailDialog").addEventListener("click", (event) => {
        const share = event.target.closest('[data-share-tbh]');
        if (share) void shareTbhDetail(share.dataset.shareTbh);
    });

    return {
        openRequest: openTbhRequestPurchase, openComposer: openTbhComposer, openMenu: openTbhRequestMenu, openDetail: openTbhDetail,
        closePicker: closeTbhPicker, picking: () => Boolean(tbhPicker),
    };
}
