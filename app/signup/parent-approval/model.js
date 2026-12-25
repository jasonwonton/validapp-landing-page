// Under-13 parent approval (iOS ParentApprovalView / ParentApprovalModel):
// the words and the small rules, free of the DOM so node can test them.
// Every user-facing string is the iOS app's, word for word, curly
// apostrophes and all (six7 ios/Six7/Six7/Views/Onboarding/ParentApprovalView.swift
// unless noted). This code only runs behind the web's under-13 switch, which
// is OFF (app.js UNDER_13_WEB_SIGNUP); the server has its own, also off.
//
// The order: the child hands the phone over, the parent reads the notice and
// takes a photo that clearly shows them, and sign-up goes on as for everyone,
// with the child's own number. Last, once the account is made, a parent may
// add their number to see it.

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

    // Optional parent number, once the account is made (ParentViewOfferView.swift, ParentViewOfferModel.childNumberMessage)
    monitoringTitle: "Want to see\ntheir account?",
    monitoringSubtitle: "Add your number to sign in and read their chats and feed. Optional.",
    addMyNumber: "Add my number",
    sending: "Sending…",
    monitoringNote: "You can’t post, vote or message as your child. They’ll see a parent is linked.",
    skip: "Skip",
    childNumber: "Use your own number, not your child’s.",

    // PhoneNumberEntryView / PhoneVerificationCodeView pieces
    phoneLabel: "Phone number",
    phonePlaceholder: "(555) 123-4567",
    codeLabel: "Verification code",
    codePlaceholder: "123456",

    // Code (ParentViewOfferView.swift, PhoneVerificationCodeView.swift)
    codeTitle: "Check your texts.",
    codeSubtitle: "Enter the code sent to your phone.",
    confirmMyNumber: "Confirm my number",
    verifying: "Verifying...",
    attemptsRemaining: (count) => `Attempts remaining: ${count}`,
    resendCode: "Resend Code",
    resendIn: (seconds) => `Resend in ${seconds}s`,
    changePhone: "Change phone number",

    // Photo (:227-234, :266, :347-356, :399, :162, :417, :432)
    photoTitle: "One quick\nthumbs-up.",
    photoSubtitle: "Parent or guardian: take a clear photo of yourself giving a thumbs up.",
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

    // A clearer photo (:306-310); what was unclear comes from the server
    // (six7 parent_photo_check.py NOT_SURE_HINT, RETAKE_AGAIN_HINT and the rest)
    clearerTitle: "A clearer photo,\nplease.",
    clearerFallback: "We couldn’t clearly see the face and thumbs-up in the photo. Ask your parent to retake it in good light.",
    previousDeleted: "The previous photo has been deleted.",

    // Waiting, legacy (:274-282, :360)
    pendingTitle: "You’re all set.\nWe’ll take a look.",
    pendingSubtitle: "Our team is reviewing your parent’s photo. Check here for the result.",
    photoReceivedTitle: "Photo received",
    photoReceivedBody: "We’ll delete it when the review is complete.",
    viewSkippedTitle: "Parent view skipped",
    viewSkippedBody: "Your parent can still contact us to review information or withdraw permission.",
    startOver: "Start over",

    // Approved (:289-300, :365-366)
    approvedTitle: "Approved!\nThanks, parent.",
    approvedSubtitle: "Now hand the phone back to your child so they can finish signing up with their own phone number.",
    photoGoneTitle: "Approval photo deleted",
    photoGoneBody: "We keep a record of the permission, not the photo.",
    imTheKid: "I’m the kid, let’s go",

    // Declined, withdrawn or expired (:325-330, :381)
    declinedTitle: "We couldn’t accept\nthis approval.",
    declinedFallback: "This request may have expired. Ask your parent or guardian to contact our team if they need help.",
    support: "support@validapp.lol",

    // ParentApprovalModel.swift, ParentApprovalClient.swift
    requestFailed: "Couldn’t complete this request. Try again.",
    retakeSmaller: "Please retake the photo at a smaller size.",
    unreachable: "Unable to reach Valid.",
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

/** Ten digits: "Add my number" can go. */
export const isWholeNumber = (state) => state.phone.length === 10;
/** Four to ten digits: "Confirm my number" can go. */
export const isWholeCode = (state) => state.code.length >= 4;

/** "(415) 555-0123", also while it is typed. */
export function formatPhone(value) {
    const digits = phoneDigits(value);
    if (digits.length < 4) return digits;
    if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/**
 * Where the back circle leads; null leaves for the age step. The request is
 * kept either way, so choosing "< 13" again comes back to it.
 */
export function previousStep(step) {
    return { notice: "intro", photo: "notice", needsPhoto: "photo", monitoringCode: "monitoring" }[step] || null;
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

/**
 * The server takes under-13 sign-ups from the web: parent approval is on, the
 * web's own switch is on, and it has the one order these screens follow.
 */
export function isOpen(policy) {
    return policy?.enabled === true && policy?.web_signup_enabled === true && policy?.parent_view_last === true;
}

/** A refusal after which the request may be over: the screen re-reads its status. */
export function isSettledRefusal(error) {
    return [400, 409].includes(Number(error?.status));
}

/** The notice's cards, in iOS's order; optional ones only when the server sends them. */
export function noticeCards(policy) {
    if (!policy) return [];
    return [
        { title: COPY.collectTitle, body: policy.account, icon: "account" },
        { title: COPY.shareTitle, body: policy.sharing, icon: "chats" },
        policy.connections ? { title: COPY.addTitle, body: policy.connections, icon: "friends" } : null,
        policy.privacy ? { title: COPY.privacyTitle, body: policy.privacy, icon: "shield" } : null,
        { title: COPY.controlsTitle, body: policy.choices, icon: "controls" },
    ].filter((card) => card && card.body);
}
