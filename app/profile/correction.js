// "Correct profile information" (iOS InformationEditSheet): username, name,
// school, grade and gender, each on its own page, then one review. The sheet's
// God Mode and Delete account rows stay in app.js, which draws and runs them.
// Loaded on demand (app.js profileCorrection).

import { uiIcon } from "../ui-icons-more.js";
import { mediaImageMarkup } from "../media-url.js";
import { showToast } from "../toast.js";
import { confirmSheet } from "../ui-dialogs.js";
import { userMessage } from "../user-message.js";

// InformationEditSheet.swift: Boy / Girl / Non-binary, sent as male / female / non-binary.
const PROFILE_GENDER_OPTIONS = [
    { value: "male", label: "Boy" },
    { value: "female", label: "Girl" },
    { value: "non-binary", label: "Non-binary" },
];

const signupGradeCatalog = [
    { name: "6th Grade", gradeNumber: 6 },
    { name: "7th Grade", gradeNumber: 7 },
    { name: "8th Grade", gradeNumber: 8 },
    { name: "Freshman", gradeNumber: 9 },
    { name: "Sophomore", gradeNumber: 10 },
    { name: "Junior", gradeNumber: 11 },
    { name: "Senior", gradeNumber: 12 },
];

function signupGraduationYear(gradeNumber, date = new Date()) {
    const academicYearEnd = date.getFullYear() + (date.getMonth() >= 6 ? 1 : 0);
    return academicYearEnd + (12 - gradeNumber);
}

// app.js lends its state, its page helpers and the profile it draws.
export function createProfileCorrection({
    $, $$, api, state, accountScope, escapeHTML, setButtonLoading, currentProfileSchoolName, normalizedProfileGender, schoolLocationLabel,
    profileRedesign, college, graduation, renderGodModeManageEntry, refreshGodModeBilling,
    renderProfileHeader, renderProfilePanel, loadProfilePanel, closeRoster,
}) {
    function profileOriginalInformation() {
        return {
            first_name: String(state.profile?.first_name || "").trim(),
            last_name: String(state.profile?.last_name || "").trim(),
            username: String(state.profile?.username || "").trim().toLowerCase(),
            school_id: state.profile?.school_id ?? null,
            school_name: currentProfileSchoolName(),
            grade: String(state.profile?.grade || "").trim(),
            gender: normalizedProfileGender(state.profile?.gender),
        };
    }

    function profileGenderLabel(value) {
        return PROFILE_GENDER_OPTIONS.find((option) => option.value === normalizedProfileGender(value))?.label || "Choose your gender";
    }

    function profileGenderIsValid(draft = state.profileDraft) {
        return PROFILE_GENDER_OPTIONS.some((option) => option.value === draft?.gender);
    }

    function renderProfileGenderOptions() {
        const selected = state.profileDraft?.gender || "";
        $$("[data-profile-gender]").forEach((option) => {
            const isSelected = option.dataset.profileGender === selected;
            option.classList.toggle("selected", isSelected);
            option.setAttribute("aria-checked", String(isSelected));
        });
        $('[data-profile-done="gender"]').disabled = !profileGenderIsValid();
    }

    function profileNameIsValid(draft = state.profileDraft) {
        const validPart = (value) => value.length >= 2 && /^[\p{L}' -]+$/u.test(value);
        return Boolean(draft && validPart(draft.first_name) && validPart(draft.last_name));
    }

    function profileUsernameIsValid(draft = state.profileDraft) {
        return /^[a-z0-9_]{3,30}$/.test(draft?.username || "");
    }

    function availableProfileGrades() {
        const school = state.profileDraft || {};
        const minGrade = Number.isFinite(Number(school.min_grade)) ? Number(school.min_grade) : 6;
        const maxGrade = Number.isFinite(Number(school.max_grade)) ? Number(school.max_grade) : 12;
        const available = signupGradeCatalog.filter(({ gradeNumber }) => gradeNumber >= minGrade && gradeNumber <= maxGrade);
        return available.length ? available : signupGradeCatalog;
    }

    function profileGradeIsValid() {
        const grade = state.profileDraft?.grade;
        const original = profileOriginalInformation();
        // The grade the account already has stays valid at its own school: a
        // college's "Class of 2029 (C/O 2029)", or "Junior (C/O 2028)" as iOS and
        // web sign-up store it, neither of which is a bare label below.
        if (grade && grade === original.grade && String(state.profileDraft?.school_id ?? "") === String(original.school_id ?? "")) return true;
        return state.profileDraft?.collegeYears?.some(y => y.value === grade) ?? availableProfileGrades().some(({ name }) => name === profileGradeLabel(grade));
    }

    // "Junior" from either shape an account may hold: the bare label (web
    // sign-ups before 2026-12-16) or "Junior (C/O 2028)" (iOS, and web since).
    function profileGradeLabel(grade) {
        return String(grade || "").split(" (C/O ")[0].trim();
    }

    function profileChangeFlags() {
        const original = profileOriginalInformation();
        const draft = state.profileDraft || original;
        return {
            username: draft.username !== original.username,
            name: draft.first_name !== original.first_name || draft.last_name !== original.last_name,
            school: String(draft.school_id ?? "") !== String(original.school_id ?? ""),
            grade: draft.grade !== original.grade,
            gender: draft.gender !== original.gender,
        };
    }

    function profileChangedFieldCount() {
        return Object.values(profileChangeFlags()).filter(Boolean).length;
    }

    function profileDraftIsValid() {
        const draft = state.profileDraft;
        const usernameChecked = !profileChangeFlags().username || state.profileCheckedUsername === draft?.username;
        return Boolean(
            state.profile?.can_change_information !== false
            && profileChangedFieldCount()
            && profileNameIsValid(draft)
            && profileUsernameIsValid(draft)
            && usernameChecked
            && draft?.school_id != null
            && profileGradeIsValid()
            && profileGenderIsValid(draft)
        );
    }

    function setProfileBadge(element, changed, needsAttention) {
        element.textContent = changed ? "Changed" : (needsAttention ? "Needs attention" : "");
        element.className = changed ? "changed" : (needsAttention ? "attention" : "");
    }

    function syncProfileDraftFromInputs() {
        if (!state.profileDraft) return;
        state.profileDraft.first_name = $("#profileFirstName").value.trim();
        state.profileDraft.last_name = $("#profileLastName").value.trim();
        state.profileDraft.username = $("#profileUsername").value.trim().toLowerCase();
    }

    function renderProfileEditorHub() {
        syncProfileDraftFromInputs();
        const draft = state.profileDraft;
        const flags = profileChangeFlags();
        const informationLocked = state.profile?.can_change_information === false;
        $("#profileUsernameValue").textContent = `@${draft.username}`;
        $("#profileNameValue").textContent = `${draft.first_name} ${draft.last_name}`.trim() || "Add your name";
        $("#profileSchoolValue").textContent = draft.school_name || "Choose your school";
        $("#profileGradeValue").textContent = draft.grade || "Choose your grade";
        $("#profileGenderValue").textContent = profileGenderLabel(draft.gender);
        setProfileBadge($("#profileUsernameBadge"), flags.username, !profileUsernameIsValid(draft) || (flags.username && state.profileCheckedUsername !== draft.username));
        setProfileBadge($("#profileNameBadge"), flags.name, !profileNameIsValid(draft));
        setProfileBadge($("#profileSchoolBadge"), flags.school, draft.school_id == null);
        setProfileBadge($("#profileGradeBadge"), flags.grade, !profileGradeIsValid());
        setProfileBadge($("#profileGenderBadge"), flags.gender, !profileGenderIsValid(draft));
        $$('[data-profile-editor]').forEach((button) => { button.disabled = informationLocked; });
        void college(profileChangedFieldCount, renderProfileGradeOptions).then(flow => flow?.hub());
        const changeCount = profileChangedFieldCount();
        $("#profileReviewButton").textContent = changeCount === 1 ? "Review 1 change" : `Review ${changeCount} changes`;
        $("#profileReviewButton").disabled = !profileDraftIsValid();
        $("#deleteAccountButton").classList.toggle("hidden", state.config?.enable_delete_account === false);
        renderGodModeManageEntry();
        // "Oct 20, 2026", as InformationEditSheet's .abbreviated date.
        const nextChange = new Date(state.profile?.next_information_change_at || "");
        const lockedMessage = Number.isNaN(nextChange.getTime())
            ? "Username, name, school, grade, and gender are currently unavailable."
            : `Username, name, school, grade, and gender will be available again ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(nextChange)}.`;
        $("#profileEditHint").innerHTML = informationLocked
            ? `<strong>Profile changes are temporarily locked</strong><span>${escapeHTML(lockedMessage)}</span>`
            : "<strong>Profile changes are available every 14 days</strong><span>Change any combination below. Nothing is saved until you review and confirm everything.</span>";
    }

    function renderProfileGradeOptions() {
        const selected = state.profileDraft?.grade || "";
        $("#profileGrade").value = selected;
        $("#profileGradeStatus").textContent = profileGradeIsValid() ? "" : "Choose a grade available at this school.";
        $('[data-profile-done="grade"]').disabled = !profileGradeIsValid();
        $("#profileGradeOptions").replaceChildren();
        if (profileRedesign() && state.profile?.school_id && (!graduation() || graduation().grades())) return;
        const grades = availableProfileGrades();
        $("#profileGradeHint").textContent = state.profileDraft?.school_name
            ? `Grades available at ${state.profileDraft.school_name}`
            : "Choose a school first.";
        // InformationEditSheet submits "Junior (C/O 2028)", as sign-up does.
        $("#profileGradeOptions").innerHTML = grades.map(({ name, gradeNumber }) => {
            const value = `${name} (C/O ${signupGraduationYear(gradeNumber)})`;
            const isSelected = profileGradeLabel(selected) === name;
            return `<button class="signup-grade-option ${isSelected ? "selected" : ""}" type="button" role="radio" aria-checked="${isSelected}" data-profile-grade="${escapeHTML(isSelected ? selected : value)}"><span><strong>${escapeHTML(name)}</strong><small>C/O ${signupGraduationYear(gradeNumber)}</small></span></button>`;
        }).join("");
    }

    function renderProfileSchoolResults() {
        const query = $("#profileSchoolSearch").value.trim().toLowerCase();
        const schools = state.profileNearbySchools.filter((school) => `${school.name} ${school.city || ""} ${school.state || ""}`.toLowerCase().includes(query));
        const container = $("#profileSchoolResults");
        if (!schools.length) {
            container.innerHTML = `<p class="signup-school-empty">No nearby schools match that search.</p>`;
            return;
        }
        container.innerHTML = schools.map((school) => {
            const selected = String(state.profileDraft?.school_id) === String(school.id);
            const logoURL = school.logo_url ? api.assetURL(school.logo_url) : "";
            const initials = String(school.name || "S").split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
            return `<button class="signup-school-result ${selected ? "selected" : ""}" type="button" role="option" aria-selected="${selected}" data-profile-school="${escapeHTML(school.id)}">
                <span class="signup-school-logo">${logoURL ? mediaImageMarkup(logoURL, { initials }) : escapeHTML(initials)}</span>
                <span><strong>${escapeHTML(school.name)}</strong><small>${escapeHTML(schoolLocationLabel(school))}${Number.isFinite(Number(school.distance_miles)) ? ` · ${Number(school.distance_miles).toFixed(1)} mi` : ""}</small></span>
                <span class="signup-school-check" aria-hidden="true">${uiIcon(selected ? "checkmark-circle-filled" : "next")}</span>
            </button>`;
        }).join("");
    }

    async function lookupProfileSchools() {
        const zipCode = $("#profileSchoolZip").value.replace(/\D/g, "").slice(0, 5);
        $("#profileSchoolZip").value = zipCode;
        if (!/^\d{5}$/.test(zipCode)) {
            $("#profileSchoolStatus").textContent = "Enter a 5-digit ZIP code.";
            return;
        }
        const generation = ++state.profileSchoolLookupGeneration;
        const button = $("#profileSchoolLookup");
        setButtonLoading(button, true, "Finding schools...");
        $("#profileSchoolStatus").textContent = "";
        try {
            const response = await api.getNearbySchools(zipCode, 50);
            if (generation !== state.profileSchoolLookupGeneration) return;
            state.profileNearbySchools = response.schools || [];
            $("#profileSchoolSearch").value = "";
            $("#profileSchoolPicker").classList.remove("hidden");
            $("#profileSchoolFallback").classList.add("hidden");
            renderProfileSchoolResults();
            $("#profileSchoolStatus").textContent = state.profileNearbySchools.length
                ? `Showing ${state.profileNearbySchools.length} schools near ${zipCode}.`
                : "No schools were found near that ZIP code.";
        } catch (error) {
            if (generation !== state.profileSchoolLookupGeneration) return;
            $("#profileSchoolStatus").textContent = userMessage(error, "Couldn't load nearby schools.");
        } finally { setButtonLoading(button, false); }
    }

    async function selectProfileSchool(school) {
        const draft = state.profileDraft;
        if (!school || !draft || !await (await college(profileChangedFieldCount, renderProfileGradeOptions))?.select(school,draft)) return;
        state.profileDraft.school_id = school.id;
        state.profileDraft.school_name = school.name || "";
        state.profileDraft.min_grade = school.min_grade;
        state.profileDraft.max_grade = school.max_grade;
        if (!profileGradeIsValid()) state.profileDraft.grade = "";
        setProfileEditor("hub");
    }

    async function requestProfileSchool() {
        const draft = state.profileDraft;
        const schoolName = $("#profileSchoolName").value.trim();
        const city = $("#profileSchoolCity").value.trim();
        const schoolState = $("#profileSchoolState").value.trim().toUpperCase();
        if (!schoolName || !city || !/^[A-Z]{2}$/.test(schoolState)) {
            $("#profileSchoolStatus").textContent = "Enter the school name, city, and 2-letter state.";
            return;
        }
        const button = $("#profileRequestSchool");
        setButtonLoading(button, true, "Checking school...");
        try {
            const response = await api.resolveSchool({ school_name: schoolName, city, state: schoolState });
            if (draft === state.profileDraft) void selectProfileSchool(response.school);
        } catch (error) {
            $("#profileSchoolStatus").textContent = userMessage(error, "Could not use that school.");
        } finally { setButtonLoading(button, false); }
    }

    function renderProfileReview() {
        syncProfileDraftFromInputs();
        const original = profileOriginalInformation();
        const draft = state.profileDraft;
        const flags = profileChangeFlags();
        const rows = [];
        const addRow = (title, oldValue, newValue) => rows.push(`<article class="profile-review-row"><small>${escapeHTML(title)}</small><span>${escapeHTML(oldValue || "Not set")}</span><i aria-hidden="true">${uiIcon("down")}</i><strong>${escapeHTML(newValue)}</strong></article>`);
        if (flags.name) addRow("Name", `${original.first_name} ${original.last_name}`.trim(), `${draft.first_name} ${draft.last_name}`.trim());
        if (flags.username) addRow("Username", `@${original.username}`, `@${draft.username}`);
        if (flags.school) addRow("School", original.school_name, draft.school_name);
        if (flags.grade) addRow("Grade", original.grade, draft.grade);
        if (flags.gender) addRow("Gender", profileGenderLabel(original.gender), profileGenderLabel(draft.gender));
        $("#profileReviewRows").innerHTML = rows.join("");
        $("#profileSchoolChangeNote").classList.toggle("hidden", !flags.school);
        $("#profileInformationConfirmStatus").textContent = "";
    }

    function setProfileEditor(editor) {
        if (!state.profileDraft) return;
        syncProfileDraftFromInputs();
        state.profileEditor = editor;
        $$('[data-profile-panel]').forEach((panel) => panel.classList.toggle("hidden", panel.dataset.profilePanel !== editor));
        const titles = { hub: "Correct profile information", username: "Username", name: "Name", school: "School", grade: "Grade", gender: "Gender", review: "Review changes" };
        $("#profileEditorTitle").textContent = titles[editor] || titles.hub;
        $("#profileEditorBack").classList.toggle("hidden", editor === "hub");
        $("#profileEditorCancel").classList.toggle("hidden", editor !== "hub");
        if (editor === "hub") renderProfileEditorHub();
        if (editor === "grade") renderProfileGradeOptions();
        if (editor === "gender") renderProfileGenderOptions();
        if (editor === "review") renderProfileReview();
        const focusByEditor = { username: "#profileUsername", name: "#profileFirstName", school: "#profileSchoolZip" };
        requestAnimationFrame(() => $(focusByEditor[editor])?.focus({ preventScroll: true }));
    }

    function openProfileDialog() {
        setButtonLoading($("#confirmProfileInformationSave"), false);
        const original = profileOriginalInformation();
        state.profileDraft = { ...original, min_grade: null, max_grade: null };
        state.profileNearbySchools = [];
        state.profileCheckedUsername = original.username;
        state.pendingProfileInformation = null;
        $("#profileFirstName").value = original.first_name;
        $("#profileLastName").value = original.last_name;
        $("#profileUsername").value = original.username;
        $("#profileGrade").value = original.grade;
        $("#profileSchoolZip").value = "";
        $("#profileSchoolSearch").value = "";
        $("#profileSchoolPicker").classList.add("hidden");
        $("#profileSchoolFallback").classList.add("hidden");
        $("#profileEditStatus").textContent = "";
        $(".profile-name-hint").classList.remove("invalid");
        $("#profileGodModeStatus").textContent = "";
        $("#profileGodModeStatus").classList.remove("is-neutral");
        setProfileEditor("hub");
        $("#profileDialog").showModal();
        void refreshGodModeBilling();
    }

    async function cancelProfileEditor() {
        if (profileChangedFieldCount() && !await confirmSheet({
            title: "Discard your changes?",
            message: "Your profile has not been changed yet.",
            confirmLabel: "Discard",
            cancelLabel: "Keep editing",
            confirmIcon: "trash",
            cancelIcon: "edit",
            destructive: true,
        })) return;
        state.profileDraft = null;
        state.pendingProfileInformation = null;
        $("#profileDialog").close();
    }

    async function finishProfileUsername() {
        syncProfileDraftFromInputs();
        const username = state.profileDraft.username;
        if (!profileUsernameIsValid()) {
            $("#profileUsernameStatus").textContent = "Use 3–30 lowercase letters, numbers, or underscores.";
            return;
        }
        if (!profileChangeFlags().username) {
            state.profileCheckedUsername = username;
            setProfileEditor("hub");
            return;
        }
        const button = $("#profileUsernameDone");
        setButtonLoading(button, true, "Checking...");
        $("#profileUsernameStatus").textContent = "";
        try {
            const result = await api.checkUsernameAvailability(username);
            if (!result.available) {
                $("#profileUsernameStatus").textContent = `@${username} is already taken.`;
                return;
            }
            state.profileCheckedUsername = username;
            setProfileEditor("hub");
        } catch (error) {
            $("#profileUsernameStatus").textContent = userMessage(error, "Couldn't check availability. Please try again.");
        } finally { setButtonLoading(button, false); }
    }

    async function saveProfile(event) {
        event.preventDefault();
        if (!state.profileDraft || !$("#profileDialog").open) return;
        const current = accountScope();
        syncProfileDraftFromInputs();
        if (!profileDraftIsValid()) {
            setProfileEditor("hub");
            $("#profileEditStatus").textContent = "Finish each highlighted field before reviewing.";
            return;
        }
        const flags = profileChangeFlags();
        const draft = state.profileDraft;
        const nextInfo = {
            first_name: draft.first_name,
            last_name: draft.last_name,
            username: draft.username,
            grade: draft.grade,
            school_id: draft.school_id,
            gender: draft.gender,
        };
        state.pendingProfileInformation = { payload: nextInfo, schoolName: draft.school_name, schoolChanged: flags.school };
        const button = $("#confirmProfileInformationSave");
        setButtonLoading(button, true, "Saving...");
        $("#profileInformationConfirmStatus").textContent = "";
        try {
            const updated = await api.updateInformation(api.user.id, nextInfo);
            if (!current() || draft !== state.profileDraft) return;
            state.profile = { ...updated, school_name: updated.school_name || draft.school_name };
            if (flags.school) {
                state.classmateDirectory = null;
                state.classmates = [];
                state.activeClassmatesThisWeek = null;
                closeRoster();
            }
            state.pendingProfileInformation = null;
            state.profileDraft = null;
            renderProfileHeader();
            renderProfilePanel();
            $("#profileForm").reset();
            $("#profileDialog").close();
            showToast("Profile updated");
            if (flags.school) await loadProfilePanel({ force: true });
        } catch (error) {
            if (current() && draft === state.profileDraft) $("#profileInformationConfirmStatus").textContent = userMessage(error, "Could not save all profile changes.");
        } finally { if (current() && draft === state.profileDraft) setButtonLoading(button, false); }
    }

    $("#profileForm").addEventListener("submit", saveProfile);
    $("#profileEditorBack").addEventListener("click", () => setProfileEditor("hub"));
    $("#profileEditorCancel").addEventListener("click", cancelProfileEditor);
    $("#profileReviewButton").addEventListener("click", () => setProfileEditor("review"));
    $("#profileSchoolLookup").addEventListener("click", lookupProfileSchools);
    $("#profileSchoolSearch").addEventListener("input", renderProfileSchoolResults);
    $("#profileShowSchoolFallback").addEventListener("click", () => {
        $("#profileSchoolPicker").classList.add("hidden");
        $("#profileSchoolFallback").classList.remove("hidden");
        $("#profileSchoolStatus").textContent = "Enter the school exactly as it should appear.";
        $("#profileSchoolName").focus();
    });
    $("#profileBackToNearby").addEventListener("click", () => {
        $("#profileSchoolFallback").classList.add("hidden");
        $("#profileSchoolPicker").classList.toggle("hidden", !state.profileNearbySchools.length);
        $("#profileSchoolStatus").textContent = state.profileNearbySchools.length ? "Choose a nearby school." : "Enter a ZIP code to find nearby schools.";
    });
    $("#profileRequestSchool").addEventListener("click", requestProfileSchool);
    $("#profileForm").addEventListener("click", (event) => {
        const editor = event.target.closest("[data-profile-editor]");
        if (editor) setProfileEditor(editor.dataset.profileEditor);
        const school = event.target.closest("[data-profile-school]");
        if (school) selectProfileSchool(state.profileNearbySchools.find((candidate) => String(candidate.id) === String(school.dataset.profileSchool)));
        const grade = event.target.closest("[data-profile-grade]");
        if (grade && state.profileDraft) {
            state.profileDraft.grade = grade.dataset.profileGrade;
            renderProfileGradeOptions();
        }
        const done = event.target.closest("[data-profile-done]");
        if (done?.dataset.profileDone === "username") finishProfileUsername();
        if (done?.dataset.profileDone === "name") {
            syncProfileDraftFromInputs();
            $(".profile-name-hint").classList.toggle("invalid", !profileNameIsValid());
            if (profileNameIsValid()) setProfileEditor("hub");
        }
        if (done?.dataset.profileDone === "grade" && profileGradeIsValid()) setProfileEditor("hub");
        const gender = event.target.closest("[data-profile-gender]");
        if (gender && state.profileDraft) {
            state.profileDraft.gender = gender.dataset.profileGender;
            renderProfileGenderOptions();
        }
        if (done?.dataset.profileDone === "gender" && profileGenderIsValid()) setProfileEditor("hub");
    });
    $("#profileFirstName").addEventListener("input", (event) => {
        event.target.value = event.target.value.replace(/[^\p{L}' -]/gu, "");
        syncProfileDraftFromInputs();
        $(".profile-name-hint").classList.toggle("invalid", !profileNameIsValid());
    });
    $("#profileLastName").addEventListener("input", (event) => {
        event.target.value = event.target.value.replace(/[^\p{L}' -]/gu, "");
        syncProfileDraftFromInputs();
        $(".profile-name-hint").classList.toggle("invalid", !profileNameIsValid());
    });
    $("#profileUsername").addEventListener("input", (event) => {
        event.target.value = event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "");
        syncProfileDraftFromInputs();
        state.profileCheckedUsername = state.profileDraft.username === profileOriginalInformation().username ? state.profileDraft.username : null;
        $("#profileUsernameStatus").textContent = profileUsernameIsValid() ? "" : "Use 3–30 lowercase letters, numbers, or underscores.";
    });
    $("#profileDialog").addEventListener("cancel", (event) => {
        event.preventDefault();
        cancelProfileEditor();
    });

    return { open: openProfileDialog, renderHub: renderProfileEditorHub, changedFieldCount: profileChangedFieldCount };
}
