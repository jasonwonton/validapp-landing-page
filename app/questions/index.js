// School Questions (iOS SubmitQuestionView, QuestionSubmissionHistoryViews): writing
// a question, cropping its square artwork, spending the aura, and "My questions"
// with their review states and results. Loaded on demand (app.js questionScreen).

import { uiIcon } from "../ui-icons-more.js";
import { mediaImageMarkup } from "../media-url.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { showToast } from "../toast.js";
import { userMessage } from "../user-message.js";

const BADGE_ICONS = { pending: "clock-filled", approved: "checkmark-circle-filled", rejected: "close-circle-filled", inactive: "pause-circle-filled" };

function readFileDataURL(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => resolve(reader.result), { once: true });
        reader.addEventListener("error", () => reject(reader.error || new Error("Could not preview image.")), { once: true });
        reader.readAsDataURL(file);
    });
}

async function loadLocalImage(file) {
    const sourceURL = await readFileDataURL(file);
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.addEventListener("load", () => resolve({ image, sourceURL }), { once: true });
        image.addEventListener("error", () => reject(new Error("decode-failed")), { once: true });
        image.src = sourceURL;
    });
}

// app.js lends its state, its page helpers and the profile it refreshes.
export function createQuestionScreen({
    $, $$, api, state, escapeHTML, canvasBlob, setButtonLoading, openDetailScreen, closeDetailScreen,
    questionSubmissionCost, clearOptimisticEarnedProfile, refreshProfile, feedbackCheckIn,
}) {
    function questionDraftFingerprint() {
        const image = state.questionArtworkFile || $("#questionImage").files[0];
        return JSON.stringify({
            text: $("#questionText").value.trim(),
            identity: $("input[name=questionIdentity]:checked")?.value,
            image: image ? [image.name, image.size, image.lastModified] : null,
        });
    }

    function updateQuestionSubmissionUI() {
        const cost = questionSubmissionCost();
        const aura = Math.max(0, Number(state.profile?.aura_points || 0));
        $("#questionAuraCost").textContent = cost.toLocaleString("en-US");
        $("#questionCurrentAura").textContent = aura.toLocaleString("en-US");
        $("#questionConfirmCost").textContent = cost.toLocaleString("en-US");
        $("#questionConfirmRemaining").textContent = Math.max(0, aura - cost).toLocaleString("en-US");
        $("#confirmQuestionSubmit").textContent = `Spend ${cost.toLocaleString("en-US")} aura`;
        const submitButton = $("#questionSubmitButton");
        submitButton.textContent = state.pendingQuestionSubmissionKey ? "Check submission" : "Submit for review";
        submitButton.disabled = !state.pendingQuestionSubmissionKey && (
            $("#questionText").value.trim().length < 3
            || !state.questionArtworkFile
            || state.questionArtworkProcessing
            || !$("#questionPermission").checked
            || aura < cost
        );
    }

    function resetQuestionSubmissionIfDraftChanged() {
        if (state.pendingQuestionSubmissionKey && questionDraftFingerprint() !== state.pendingQuestionDraft) {
            state.pendingQuestionSubmissionKey = null;
            state.pendingQuestionDraft = null;
            $("#questionStatus").textContent = "";
        }
        updateQuestionSubmissionUI();
    }

    function resetQuestionArtworkPreview() {
        if (state.questionArtworkPreviewURL?.startsWith("blob:")) URL.revokeObjectURL(state.questionArtworkPreviewURL);
        state.questionArtworkPreviewURL = null;
        state.questionArtworkFile = null;
        state.questionArtworkSourceFile = null;
        state.questionArtworkProcessing = false;
        $("#questionImagePreview").innerHTML = `<span class="question-image-placeholder">${uiIcon("photo")}<strong>Tap to add an image</strong><small>Square artwork works best.</small></span>`;
        $("#adjustQuestionCrop").classList.add("hidden");
        $(".question-image-change").textContent = "Choose image";
    }

    function clearQuestionCrop() {
        state.questionCrop = null;
        $("#questionCropImage").removeAttribute("src");
        const dialog = $("#questionCropDialog");
        if (dialog.open) dialog.close();
    }

    function questionCropLayout() {
        const crop = state.questionCrop;
        const viewportSize = $("#questionCropViewport").clientWidth;
        if (!crop || !viewportSize) return null;
        const aspect = crop.sourceWidth / crop.sourceHeight;
        const baseWidth = aspect >= 1 ? viewportSize * aspect : viewportSize;
        const baseHeight = aspect >= 1 ? viewportSize : viewportSize / aspect;
        const zoom = Math.max(1, Math.min(4, crop.zoom));
        const maxOffsetX = Math.max(0, (baseWidth * zoom - viewportSize) / 2);
        const maxOffsetY = Math.max(0, (baseHeight * zoom - viewportSize) / 2);
        crop.offsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, crop.offsetX));
        crop.offsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, crop.offsetY));
        return { viewportSize, baseWidth, baseHeight, zoom };
    }

    function renderQuestionCrop() {
        const crop = state.questionCrop;
        const layout = questionCropLayout();
        if (!crop || !layout) return;
        const image = $("#questionCropImage");
        setRuntimeStyles(image, {
            width: `${layout.baseWidth}px`,
            height: `${layout.baseHeight}px`,
            transform: `translate(-50%, -50%) translate(${crop.offsetX}px, ${crop.offsetY}px) scale(${layout.zoom})`,
        });
    }

    async function openQuestionArtworkCrop(file) {
        if (!file) return;
        clearQuestionCrop();
        state.questionArtworkProcessing = true;
        $("#questionStatus").textContent = "";
        updateQuestionSubmissionUI();
        let loaded = null;
        try {
            loaded = await loadLocalImage(file);
            if (!loaded.image.naturalWidth || !loaded.image.naturalHeight) throw new Error("decode-failed");
            state.questionCrop = {
                file,
                image: loaded.image,
                sourceWidth: loaded.image.naturalWidth,
                sourceHeight: loaded.image.naturalHeight,
                zoom: 1,
                offsetX: 0,
                offsetY: 0,
                pointerId: null,
                lastPointerX: 0,
                lastPointerY: 0,
                hadArtwork: Boolean(state.questionArtworkFile),
            };
            $("#questionCropImage").src = loaded.sourceURL;
            $("#questionCropZoom").value = "1";
            $("#questionCropDialog").showModal();
            requestAnimationFrame(renderQuestionCrop);
        } catch (_) {
            state.questionArtworkProcessing = false;
            if (!state.questionArtworkFile) {
                $("#questionImage").value = "";
                resetQuestionArtworkPreview();
            }
            $("#questionStatus").textContent = /hei[cf]/i.test(`${file.type} ${file.name}`)
                ? "This photo is HEIC; choose a JPEG/PNG or change the camera format."
                : "That photo format could not be decoded by this browser. Choose a JPEG or PNG, or export the photo as Most Compatible.";
            updateQuestionSubmissionUI();
        }
    }

    function cancelQuestionArtworkCrop() {
        const hadArtwork = state.questionCrop?.hadArtwork;
        clearQuestionCrop();
        state.questionArtworkProcessing = false;
        if (!hadArtwork) {
            $("#questionImage").value = "";
            resetQuestionArtworkPreview();
        }
        updateQuestionSubmissionUI();
    }

    async function applyQuestionArtworkCrop() {
        const crop = state.questionCrop;
        const layout = questionCropLayout();
        if (!crop || !layout) return;
        const button = $("#applyQuestionCrop");
        setButtonLoading(button, true, "Working...");
        try {
            const sourceCropSize = Math.min(crop.sourceWidth, crop.sourceHeight) / layout.zoom;
            const sourcePixelsPerViewportPixel = sourceCropSize / layout.viewportSize;
            const sourceX = Math.max(0, Math.min(
                crop.sourceWidth - sourceCropSize,
                (crop.sourceWidth - sourceCropSize) / 2 - crop.offsetX * sourcePixelsPerViewportPixel,
            ));
            const sourceY = Math.max(0, Math.min(
                crop.sourceHeight - sourceCropSize,
                (crop.sourceHeight - sourceCropSize) / 2 - crop.offsetY * sourcePixelsPerViewportPixel,
            ));
            const outputSize = Math.min(1024, Math.max(1, Math.round(sourceCropSize)));
            const canvas = document.createElement("canvas");
            canvas.width = outputSize;
            canvas.height = outputSize;
            canvas.getContext("2d").drawImage(
                crop.image,
                sourceX,
                sourceY,
                sourceCropSize,
                sourceCropSize,
                0,
                0,
                outputSize,
                outputSize,
            );
            const blob = await canvasBlob(canvas, "image/jpeg", 0.9);
            const baseName = String(crop.file.name || "question-artwork").replace(/\.[^.]+$/, "");
            const croppedFile = new File([blob], `${baseName}-square.jpg`, { type: "image/jpeg", lastModified: Date.now() });
            if (state.questionArtworkPreviewURL?.startsWith("blob:")) URL.revokeObjectURL(state.questionArtworkPreviewURL);
            state.questionArtworkFile = croppedFile;
            state.questionArtworkSourceFile = crop.file;
            state.questionArtworkPreviewURL = await readFileDataURL(croppedFile);
            $("#questionImagePreview").innerHTML = `<img loading="lazy" decoding="async" src="${escapeHTML(state.questionArtworkPreviewURL)}" alt="Square crop preview">`;
            $("#adjustQuestionCrop").classList.remove("hidden");
            $(".question-image-change").textContent = "Choose another";
            clearQuestionCrop();
            resetQuestionSubmissionIfDraftChanged();
        } catch (_) {
            $("#questionStatus").textContent = "Could not crop that photo. Try another image.";
        } finally {
            state.questionArtworkProcessing = false;
            setButtonLoading(button, false);
            updateQuestionSubmissionUI();
        }
    }

    async function previewQuestionArtwork() {
        const input = $("#questionImage");
        const file = input.files[0];
        if (!file) {
            resetQuestionArtworkPreview();
            updateQuestionSubmissionUI();
            return;
        }
        if (file.size > 20 * 1024 * 1024) {
            input.value = "";
            resetQuestionArtworkPreview();
            $("#questionStatus").textContent = "Question artwork must be 20 MB or smaller before cropping.";
            updateQuestionSubmissionUI();
            return;
        }
        await openQuestionArtworkCrop(file);
    }

    function beginQuestionCropDrag(event) {
        const crop = state.questionCrop;
        if (!crop || event.button > 0) return;
        crop.pointerId = event.pointerId;
        crop.lastPointerX = event.clientX;
        crop.lastPointerY = event.clientY;
        event.currentTarget.setPointerCapture(event.pointerId);
    }

    function moveQuestionCrop(event) {
        const crop = state.questionCrop;
        if (!crop || crop.pointerId !== event.pointerId) return;
        crop.offsetX += event.clientX - crop.lastPointerX;
        crop.offsetY += event.clientY - crop.lastPointerY;
        crop.lastPointerX = event.clientX;
        crop.lastPointerY = event.clientY;
        renderQuestionCrop();
    }

    function endQuestionCropDrag(event) {
        const crop = state.questionCrop;
        if (!crop || crop.pointerId !== event.pointerId) return;
        crop.pointerId = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }

    function reviewQuestionSubmission(event) {
        event.preventDefault();
        const image = state.questionArtworkFile;
        if (!image) {
            $("#questionStatus").textContent = "Please attach artwork before submitting.";
            return;
        }
        if (image.size > 5 * 1024 * 1024) {
            $("#questionStatus").textContent = "Question artwork must be 5 MB or smaller.";
            return;
        }
        const cost = questionSubmissionCost();
        const aura = Math.max(0, Number(state.profile?.aura_points || 0));
        if (!state.pendingQuestionSubmissionKey && aura < cost) {
            $("#questionStatus").textContent = `You need ${cost.toLocaleString("en-US")} aura to submit this question.`;
            return;
        }
        if (state.pendingQuestionSubmissionKey) return confirmQuestionSubmission();
        updateQuestionSubmissionUI();
        $("#questionConfirmDialog").showModal();
    }

    async function confirmQuestionSubmission() {
        const form = $("#questionForm");
        const image = state.questionArtworkFile;
        if (!image) return;
        const fingerprint = questionDraftFingerprint();
        if (!state.pendingQuestionSubmissionKey || state.pendingQuestionDraft !== fingerprint) {
            state.pendingQuestionSubmissionKey = crypto.randomUUID();
            state.pendingQuestionDraft = fingerprint;
        }
        const formData = new FormData();
        formData.set("question_text", $("#questionText").value.trim());
        formData.set("include_name", String($("input[name=questionIdentity]:checked").value === "named"));
        formData.set("idempotency_key", state.pendingQuestionSubmissionKey);
        formData.set("image", image);
        $("#questionConfirmDialog").close();
        const button = $("#questionSubmitButton");
        setButtonLoading(button, true, "Submitting...");
        $("#questionStatus").textContent = "";
        try {
            const result = await api.submitQuestion(api.user.id, formData);
            clearOptimisticEarnedProfile();
            state.pendingQuestionSubmissionKey = null;
            state.pendingQuestionDraft = null;
            form.reset();
            resetQuestionArtworkPreview();
            closeDetailScreen($("#questionDialog"));
            await refreshProfile();
            showToast(result.is_duplicate ? "Already submitted · waiting for review" : "Question sent for review");
            if (!result.is_duplicate) feedbackCheckIn();
        } catch (error) {
            const definitive = error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
            if (definitive) {
                state.pendingQuestionSubmissionKey = null;
                state.pendingQuestionDraft = null;
                $("#questionStatus").textContent = userMessage(error, "Could not submit your question.");
            } else {
                $("#questionStatus").textContent = error.status === 429
                    ? userMessage(error)
                    : "We couldn't confirm the result. Tap “Check submission” — you won't be charged twice.";
            }
        } finally {
            setButtonLoading(button, false);
            updateQuestionSubmissionUI();
        }
    }

    function questionSubmissionDisplayStatus(question) {
        if (question.status === "pending") return { label: "Awaiting review", kind: "pending" };
        if (question.status === "approved" && question.question_is_active === false) return { label: "Deactivated", kind: "inactive" };
        if (question.status === "approved") return { label: "Published", kind: "approved" };
        if (question.status === "rejected") return { label: "Not approved", kind: "rejected" };
        return { label: String(question.status || "Unknown"), kind: "inactive" };
    }

    function clearQuestionSubmissionState() {
        state.questionSubmissionsGeneration += 1;
        state.questionSubmissions = [];
        state.questionSubmissionToRemove = null;
        state.highlightedQuestionSubmissionId = null;
        state.pendingQuestionSubmissionKey = null;
        state.pendingQuestionDraft = null;
        $("#questionHistoryList").replaceChildren();
        $("#questionHistoryStatus").textContent = "";
        $("#questionForm").reset();
        resetQuestionArtworkPreview();
        if ($("#questionRemovalDialog").open) $("#questionRemovalDialog").close();
    }

    function questionSubmissionDate(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
        });
    }

    function questionResultsProgress(voteCount, minimumVotes) {
        const needed = Math.max(0, minimumVotes - voteCount);
        if (!voteCount) return `Results become visible after this question receives ${minimumVotes} votes.`;
        if (needed === 1) return `${voteCount} of ${minimumVotes} votes received. One more vote will reveal the results.`;
        return `${voteCount} of ${minimumVotes} votes received. ${needed} more votes will reveal the results.`;
    }

    // QuestionSubmissionHistoryViews: the same three states and words as iOS.
    function questionSubmissionStateMarkup(question) {
        if (question.status === "pending") {
            return `<div class="question-history-state pending">${uiIcon("clock-filled")}<strong>Waiting for review</strong><span>Valid's moderation team is reviewing your question.</span></div>`;
        }
        if (question.status === "rejected") {
            const reason = String(question.rejection_reason || "").trim();
            return `<div class="question-history-state rejected">${uiIcon("close-circle-filled")}<strong>Not approved</strong><span>${escapeHTML(reason || "This question wasn’t approved for your school. It stays here so you can review the decision.")}</span></div>`;
        }
        if (question.status === "approved" && question.question_is_active === false) {
            return `<div class="question-history-state inactive">${uiIcon("pause-circle-filled")}<strong>Question deactivated</strong><span>It won’t appear in future school polls. Existing votes and results are kept.</span></div>`;
        }
        return "";
    }

    function questionPollActivityMarkup(question) {
        if (question.status !== "approved") return "";
        const voteCount = Math.max(0, Number(question.vote_count) || 0);
        const minimumVotes = Math.max(1, Number(question.results_minimum_votes) || 5);
        const visibleResults = Array.isArray(question.vote_results) ? question.vote_results.slice(0, 5) : [];
        let content = "";
        if (question.results_visible === true) {
            content = visibleResults.length
                ? `<div class="question-result-list">${visibleResults.map((result) => `<div><span>${escapeHTML(result.name || "Classmate")}</span><strong>${Math.max(0, Number(result.vote_count) || 0).toLocaleString("en-US")} ${Number(result.vote_count) === 1 ? "vote" : "votes"}</strong></div>`).join("")}</div>`
                : `<p>Results are being prepared. Refresh to check again.</p>`;
        } else {
            content = `<progress value="${Math.min(voteCount, minimumVotes)}" max="${minimumVotes}"></progress><p>${escapeHTML(questionResultsProgress(voteCount, minimumVotes))}</p>`;
        }
        return `<section class="question-poll-activity"><div><strong>Poll activity</strong><span>${voteCount.toLocaleString("en-US")} ${voteCount === 1 ? "vote" : "votes"}</span></div>${content}</section>`;
    }

    function renderQuestionSubmissions({ loading = false } = {}) {
        const list = $("#questionHistoryList");
        if (loading && !state.questionSubmissions.length) {
            list.innerHTML = `<div class="question-history-empty" role="status">Loading your questions…</div>`;
            return;
        }
        if (!state.questionSubmissions.length) {
            list.innerHTML = `<div class="question-history-empty">${uiIcon("chat")}<strong>No questions yet</strong><p>Questions you submit will appear here with their review status and results.</p><button class="mini-button" type="button" data-question-submit-empty>Submit a question</button></div>`;
            return;
        }
        list.innerHTML = state.questionSubmissions.map((question) => {
            const status = questionSubmissionDisplayStatus(question);
            const imageURL = question.image_url ? api.assetURL(question.image_url) : null;
            const canRemove = question.status === "pending" || (question.status === "approved" && question.question_is_active !== false);
            const removalLabel = question.status === "approved" ? "Deactivate question" : "Delete submission";
            return `<article class="question-history-card" data-question-submission="${escapeHTML(question.id)}" tabindex="-1">
                <header><span class="question-history-badge ${status.kind}">${uiIcon(BADGE_ICONS[status.kind])}${escapeHTML(status.label)}</span><time datetime="${escapeHTML(question.submitted_at || "")}">Submitted ${escapeHTML(questionSubmissionDate(question.submitted_at))}</time></header>
                <div class="question-history-summary">${imageURL ? mediaImageMarkup(imageURL) : `<span class="question-history-image-placeholder" aria-hidden="true">${uiIcon("photo")}</span>`}<div><strong>${escapeHTML(question.question_text || "Question")}</strong><small>${uiIcon(question.is_anonymous ? "eye-slash-filled" : "person-filled")}${question.is_anonymous ? "Posted anonymously" : "Posted with your name"}</small></div></div>
                ${questionSubmissionStateMarkup(question)}
                ${questionPollActivityMarkup(question)}
                ${canRemove ? `<button class="question-history-remove" type="button" data-remove-question-submission="${escapeHTML(question.id)}">${uiIcon(question.status === "approved" ? "pause-circle" : "trash")}${escapeHTML(removalLabel)}</button>` : ""}
            </article>`;
        }).join("");
    }

    function focusQuestionSubmission(submissionId) {
        if (!submissionId) return;
        const card = [...$$("[data-question-submission]")].find((item) => item.dataset.questionSubmission === String(submissionId));
        if (!card) return;
        card.classList.add("notification-target");
        card.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        card.focus({ preventScroll: true });
    }

    async function loadQuestionSubmissions({ submissionId = state.highlightedQuestionSubmissionId } = {}) {
        const generation = ++state.questionSubmissionsGeneration;
        state.highlightedQuestionSubmissionId = submissionId || null;
        $("#questionHistoryStatus").textContent = "";
        renderQuestionSubmissions({ loading: true });
        try {
            const result = await api.getQuestionSubmissions(api.user.id, 100);
            if (generation !== state.questionSubmissionsGeneration) return;
            state.questionSubmissions = Array.isArray(result) ? result.slice(0, 100) : [];
            renderQuestionSubmissions();
            requestAnimationFrame(() => focusQuestionSubmission(state.highlightedQuestionSubmissionId));
        } catch (error) {
            if (generation !== state.questionSubmissionsGeneration) return;
            if (!state.questionSubmissions.length) renderQuestionSubmissions();
            $("#questionHistoryStatus").textContent = userMessage(error, "Could not load your questions. Try again.");
        }
    }

    function setQuestionSection(section, { submissionId = null, refresh = false } = {}) {
        const historySelected = section === "history";
        $("#questionSubmitTab").classList.toggle("active", !historySelected);
        $("#questionSubmitTab").setAttribute("aria-selected", String(!historySelected));
        $("#questionHistoryTab").classList.toggle("active", historySelected);
        $("#questionHistoryTab").setAttribute("aria-selected", String(historySelected));
        $("#questionForm").classList.toggle("hidden", historySelected);
        $("#questionHistoryPanel").classList.toggle("hidden", !historySelected);
        if (historySelected) {
            state.highlightedQuestionSubmissionId = submissionId || null;
            if (refresh || !state.questionSubmissions.length || submissionId) void loadQuestionSubmissions({ submissionId });
            else requestAnimationFrame(() => focusQuestionSubmission(submissionId));
        }
    }

    function openQuestionRemoval(submissionId) {
        const question = state.questionSubmissions.find((item) => String(item.id) === String(submissionId));
        if (!question) return;
        const approved = question.status === "approved";
        state.questionSubmissionToRemove = question;
        $("#questionRemovalTitle").textContent = approved ? "Deactivate question?" : "Delete submission?";
        $("#questionRemovalMessage").textContent = approved
            ? "This stops the question from appearing in future school polls. Existing polls, votes, and results will stay."
            : "This removes the submission from review and refunds the aura you spent.";
        $("#confirmQuestionRemoval").textContent = approved ? "Deactivate question" : "Delete submission";
        $("#questionRemovalStatus").textContent = "";
        $("#questionRemovalDialog").showModal();
    }

    async function confirmQuestionRemoval() {
        const question = state.questionSubmissionToRemove;
        if (!question) return;
        const button = $("#confirmQuestionRemoval");
        const approved = question.status === "approved";
        setButtonLoading(button, true, approved ? "Deactivating…" : "Deleting…");
        $("#questionRemovalStatus").textContent = "";
        try {
            const result = await api.deleteQuestionSubmission(api.user.id, question.id);
            if (result.question_removed_from_school) await loadQuestionSubmissions({ submissionId: question.id });
            else {
                state.questionSubmissions = state.questionSubmissions.filter((item) => String(item.id) !== String(question.id));
                renderQuestionSubmissions();
            }
            if (Number(result.aura_refunded) > 0) await refreshProfile();
            $("#questionRemovalDialog").close();
            $("#questionHistoryStatus").textContent = `${result.message || (approved ? "Question deactivated." : "Submission deleted.")}${Number(result.aura_refunded) > 0 ? ` ${Number(result.aura_refunded).toLocaleString("en-US")} aura refunded.` : ""}`;
            state.questionSubmissionToRemove = null;
        } catch (error) {
            $("#questionRemovalStatus").textContent = userMessage(error, approved ? "Could not deactivate that question." : "Could not delete that submission.");
        } finally {
            setButtonLoading(button, false);
            button.textContent = approved ? "Deactivate question" : "Delete submission";
        }
    }

    function openQuestionDialog({ section = "submit", submissionId = null } = {}) {
        $("#questionStatus").textContent = "";
        const maxLength = Math.max(3, Number(state.config?.max_custom_question_length ?? 280));
        $("#questionText").maxLength = maxLength;
        if (!state.questionArtworkFile) resetQuestionArtworkPreview();
        updateQuestionSubmissionUI();
        setQuestionSection(section, { submissionId, refresh: section === "history" });
        $("#questionDialog .question-submission-scroll").scrollTop = 0;
        openDetailScreen($("#questionDialog"));
    }

    $("#questionForm").addEventListener("submit", reviewQuestionSubmission);
    $("#questionForm").addEventListener("input", resetQuestionSubmissionIfDraftChanged);
    $("#questionForm").addEventListener("change", resetQuestionSubmissionIfDraftChanged);
    $("#questionSubmitTab").addEventListener("click", () => setQuestionSection("submit"));
    $("#questionHistoryTab").addEventListener("click", () => setQuestionSection("history", { refresh: true }));
    $("#refreshQuestionHistory").addEventListener("click", () => loadQuestionSubmissions());
    $("#questionHistoryList").addEventListener("click", (event) => {
        if (event.target.closest("[data-question-submit-empty]")) setQuestionSection("submit");
        const removal = event.target.closest("[data-remove-question-submission]");
        if (removal) openQuestionRemoval(removal.dataset.removeQuestionSubmission);
    });
    $("#confirmQuestionRemoval").addEventListener("click", confirmQuestionRemoval);
    $("#questionRemovalDialog").addEventListener("close", () => {
        state.questionSubmissionToRemove = null;
        $("#questionRemovalStatus").textContent = "";
    });
    $("#questionImage").addEventListener("change", previewQuestionArtwork);
    $("#adjustQuestionCrop").addEventListener("click", () => openQuestionArtworkCrop(state.questionArtworkSourceFile));
    $("#cancelQuestionCrop").addEventListener("click", cancelQuestionArtworkCrop);
    $("#applyQuestionCrop").addEventListener("click", applyQuestionArtworkCrop);
    $("#questionCropDialog").addEventListener("cancel", (event) => {
        event.preventDefault();
        cancelQuestionArtworkCrop();
    });
    $("#questionCropZoom").addEventListener("input", (event) => {
        if (!state.questionCrop) return;
        state.questionCrop.zoom = Number(event.currentTarget.value);
        renderQuestionCrop();
    });
    $("#questionCropViewport").addEventListener("pointerdown", beginQuestionCropDrag);
    $("#questionCropViewport").addEventListener("pointermove", moveQuestionCrop);
    $("#questionCropViewport").addEventListener("pointerup", endQuestionCropDrag);
    $("#questionCropViewport").addEventListener("pointercancel", endQuestionCropDrag);
    window.addEventListener("resize", renderQuestionCrop);
    $("#confirmQuestionSubmit").addEventListener("click", confirmQuestionSubmission);
    $("#closeQuestionPage").addEventListener("click", () => closeDetailScreen($("#questionDialog")));

    return { open: openQuestionDialog, clear: clearQuestionSubmissionState };
}
