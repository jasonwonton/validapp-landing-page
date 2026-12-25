// Under-13 parent approval (iOS ParentApprovalView / ParentApprovalModel):
// the words and the small rules, free of the DOM so node can test them.
// Every user-facing string is the iOS app's, word for word, curly
// apostrophes and all (six7 ios/Six7/Six7/Views/Onboarding/ParentApprovalView.swift
// unless noted). This code only runs behind the web's under-13 switch, which
// is OFF (app.js UNDER_13_WEB_SIGNUP); the server has its own, also off.
//
// The order: the child hands the phone over, the parent reads the notice and
// takes the photo (and confirms a code on their own phone when the photo needs
// it), then the child confirms their own number. Last, once the account is
// made, a parent may add a number to see it.

export const COPY = Object.freeze({
    backToAge: "Back to age selection",
    // The other screens' back circle and the wait for a saved request: sign-up's own words.
    back: "Back",
    loading: "Loading…",
    tryAgain: "Try again",

    // Intro (:183-195, :340)
    introTitle: "Ask your parent\nfor a thumbs-up.",
    introSubtitle: "Because you’re under 13, we need your parent or guardian’s permission before you can create an account.",
    handTitle: "Hand them your phone",
    handBody: "They can give permission and take an approval photo right here.",
    secondsTitle: "Approved in seconds",
    secondsBody: "We check the photo right away, then delete it.",
    unavailable: "Parent approval isn’t available yet. Please try again when it’s available.",
    parentIsHere: "My parent is here",

    // Notice (:200-220, :342); the card bodies and the statement are the server's notice.
    noticeTitle: "Your child wants\nto join Valid.",
    noticeSubtitle: "Valid is where classmates send each other positive polls and make memories together.",
    faq: "Questions? Read our FAQ for parents",
    faqURL: "https://validapp.lol/parents.html",
    collectTitle: "What we collect",
    shareTitle: "What they share",
    addTitle: "Who they can add",
    privacyTitle: "Your privacy",
    controlsTitle: "Your controls",
    fullPrivacy: "Full Privacy Policy",
    agree: "Agree & continue",

    // Optional parent number (:56-74)
    monitoringTitle: "Want to see their account?",
    monitoringSubtitle: "Add your number to sign in and read their chats and feed. Optional.",
    addMyNumber: "Add my number",
    sending: "Sending…",
    monitoringNote: "You can’t post, vote or message as your child. They’ll see a parent is linked.",
    skip: "Skip",

    // The number after a photo that couldn't approve alone (:87-105)
    parentPhoneTitle: "Parent’s phone number.",
    parentPhoneSubtitle: "Use your own number, not your child’s. We’ll text a code to confirm it’s you.",
    parentPhonePlaceholder: "Parent’s number",
    textMeACode: "Text me a code",
    parentPhoneNote: "You can sign in with this number to read their chats and feed. They’ll see a parent is linked.",
    retakeInstead: "Retake photo instead",

    // PhoneNumberEntryView / PhoneVerificationCodeView pieces
    phoneLabel: "Phone number",
    phonePlaceholder: "(555) 123-4567",
    codeLabel: "Verification code",
    codePlaceholder: "123456",

    // Code (:116-118, PhoneVerificationCodeView.swift)
    codeTitle: "Check your texts.",
    codeSubtitle: "Enter the code sent to your phone.",
    confirmMyNumber: "Confirm my number",
    confirm: "Confirm",
    verifying: "Verifying...",
    attemptsRemaining: (count) => `Attempts remaining: ${count}`,
    resendCode: "Resend Code",
    resendIn: (seconds) => `Resend in ${seconds}s`,
    changePhone: "Change phone number",

    // Photo (:227-234, :266, :347-356, :399, :162, :417, :432)
    photoTitle: "One quick\nthumbs-up.",
    photoSubtitle: "Parent or guardian: take a clear photo of yourself giving a thumbs up.",
    againTitle: "Thanks — now take\nthe photo again.",
    againSubtitle: "Same as before: a clear photo of you giving a thumbs up.",
    reviewTitle: "Looking good?",
    reviewSubtitle: "Make sure your face and thumbs up are clear.",
    tapToTake: "Tap to take photo",
    photoNote: "Your child doesn’t need to be in the photo. Checked in seconds, then deleted. Not saved to your camera roll.",
    takePhoto: "Take photo",
    usePhoto: "Use this photo",
    retakePhoto: "Retake photo",
    checkingPhoto: "Checking your photo…",
    photoLabel: "Your approval photo",
    cameraUnavailable: "Camera unavailable. Please use a phone with a camera.",
    cameraOff: "Camera access is off. Enable it in Settings, then try again.",

    // A clearer photo (:306-310)
    clearerTitle: "A clearer photo,\nplease.",
    clearerFallback: "We couldn’t clearly see the face and thumbs-up in the photo. Ask your parent to retake it in good light.",
    previousDeleted: "The previous photo has been deleted.",

    // Waiting, legacy (:274-282, :360)
    pendingTitle: "You’re all set.\nWe’ll take a look.",
    pendingSubtitle: "Our team is reviewing your parent’s photo. Check here for the result.",
    photoReceivedTitle: "Photo received",
    photoReceivedBody: "We’ll delete it when the review is complete.",
    numberConfirmedTitle: "Parent number confirmed",
    numberConfirmedBody: "The parent view will become available after approval and account setup.",
    viewSkippedTitle: "Parent view skipped",
    viewSkippedBody: "Your parent can still contact us to review information or withdraw permission.",
    startOver: "Start over",

    // Approved (:289-300, :365-366)
    approvedTitle: "Approved!\nThanks, parent.",
    approvedSubtitle: "Now hand the phone back to your child so they can finish signing up with their own phone number.",
    parentSignInTitle: "Your parent sign-in",
    parentSignInBody: "Once your child finishes signup, open Valid on your own phone and sign in with your verified number to see their chats and feed. You can’t post, vote or message as your child.",
    photoGoneTitle: "Approval photo deleted",
    photoGoneBody: "We keep a record of the permission, not the photo.",
    imTheKid: "I’m the kid, let’s go",

    // Declined, withdrawn or expired (:325-330, :381)
    declinedTitle: "We couldn’t accept\nthis approval.",
    declinedFallback: "This request may have expired. Ask your parent or guardian to contact our team if they need help.",
    support: "support@validapp.lol",

    // ParentApprovalModel.swift:149,160,211,238; ParentApprovalClient.swift:649,654
    tenDigits: "Enter your 10-digit phone number.",
    enterCode: "Enter the code sent to your phone.",
    requestFailed: "Couldn’t complete this request. Try again.",
    retakeSmaller: "Please retake the photo at a smaller size.",
    unreachable: "Unable to reach Valid.",

    // The child's own number, once the phone is handed back
    childPhoneTitle: "Your phone number",
    childPhoneSubtitle: "Use your own number, not your parent’s. We’ll text you a code.",
    childPhonePlaceholder: "Your number",
    // Sign-up's code step (index.html data-signup-step="5")
    childCodeTitle: "Enter the code we sent you",
    childCodeSubtitle: (phone) => `Sent to ${phone}`,
    verifyCode: "Verify Code",
    // The child's number is the one the parent confirmed
    sameNumberTitle: "That’s the number we have for your parent.",
    sameNumberBody: "Ask your parent to approve again with their own phone. Then you can use this number.",
    differentNumber: "Use a different number",
});

/** "< 13" is sent as age 12 (AgeWheelPicker), to /parent-approvals/request and in the date of birth. */
export const UNDER_THIRTEEN_AGE = 12;

/** "pa_" + 64 hex made on the device (ParentApprovalModel.token). */
export function newApprovalToken(random = (bytes) => crypto.getRandomValues(bytes)) {
    const bytes = random(new Uint8Array(32));
    return `pa_${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function phoneDigits(value) {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
    return digits.slice(0, 10);
}

/** "(415) 555-0123", also while it is typed. */
export function formatPhone(value) {
    const digits = phoneDigits(value);
    if (digits.length < 4) return digits;
    if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** What an upload's answer leads to (ParentApprovalModel.photoOutcome). */
export function photoOutcome(result) {
    if (result?.check !== "retake") return "status";
    return result.needs_parent_code === true ? "parentCode" : "retake";
}

/**
 * Where the back circle leads; null leaves for the age step. The request is
 * kept either way, so choosing "< 13" again comes back to it.
 */
export function previousStep(step) {
    return {
        notice: "intro", photo: "notice", needsPhoto: "photo", parentPhone: "photo", parentCode: "parentPhone",
        childPhone: "approved", childCode: "childPhone", sameNumber: "childPhone",
        monitoringCode: "monitoring",
    }[step] || null;
}

/** Which screen a server status shows (ParentApprovalModel.apply). */
export function stepForStatus(status) {
    switch (status) {
    case "approved": return "approved";
    case "needs_photo": return "needsPhoto";
    case "declined": case "withdrawn": case "expired": return "declined";
    case "draft": return "photo";
    default: return "pending";
    }
}

/** The screen a request's own status shows while it is still good for `step`: the photo until a parent approves, then the approval. */
export function statusStepFor(step) {
    return ["approved", "childPhone", "childCode", "sameNumber"].includes(step) ? "approved" : "photo";
}

/** The photo's size for upload: its longest side at most 1200 px (ApprovalPhoto.encoded). */
export function uploadSize(width, height, longest = 1200) {
    const scale = Math.min(1, longest / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const JPEG_QUALITY = 0.8;

/** A refusal in the words iOS shows (UserFacingError.message with the action's fallback). */
export function errorMessage(error, fallback = COPY.requestFailed) {
    const status = Number(error?.status);
    if (status === 0 || status === 408) return COPY.unreachable;
    const detail = typeof error?.detail === "string" ? error.detail : typeof error?.detail?.message === "string" ? error.detail.message : null;
    if (detail && status >= 400 && status < 500) return detail;
    if (detail && status === 503) return detail;
    return fallback;
}

/** The server takes under-13 sign-ups from the web: parent approval is on, and the web's own switch. */
export function isOpen(policy) {
    return policy?.enabled === true && policy?.web_signup_enabled === true;
}

/** The number the child typed is the one the parent confirmed (six7 PARENT_NUMBER_AS_CHILD_NUMBER). */
export function isSameNumberRefusal(error) {
    return Number(error?.status) === 400 && /not your parent.s\./.test(String(error?.detail || ""));
}

/**
 * A refusal no code on this number can change (six7 OTHER_NUMBER_CONFIRMED,
 * PARENT_ALREADY_LINKED), or null. "otherNumber": the approval was confirmed
 * for another number, so a parent approves again or the child uses that one.
 */
export function numberRefusal(error) {
    if (Number(error?.status) !== 400) return null;
    const detail = String(error?.detail || "");
    if (detail === "Use the number you confirmed.") return "otherNumber";
    return detail === "A parent is already linked to this account" ? "alreadyLinked" : null;
}

/** A refusal after which the request may have moved on: the screen re-reads its status. */
export function isSettledRefusal(error) {
    return [400, 409].includes(Number(error?.status));
}

/** The notice's cards, in iOS's order; optional ones only when the server sends them. */
export function noticeCards(policy) {
    if (!policy) return [];
    return [
        { title: COPY.collectTitle, body: policy.account, icon: "person" },
        { title: COPY.shareTitle, body: policy.sharing, icon: "chat" },
        policy.connections ? { title: COPY.addTitle, body: policy.connections, icon: "group" } : null,
        policy.privacy ? { title: COPY.privacyTitle, body: policy.privacy, icon: "lock" } : null,
        { title: COPY.controlsTitle, body: policy.choices, icon: "edit" },
    ].filter((card) => card && card.body);
}
