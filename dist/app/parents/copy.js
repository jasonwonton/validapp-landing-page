// Parent access's words, the iPhone app's own, word for word (six7
// ios/Six7/Six7, release/1.6073-1). No DOM here (node tests).
//
//   Views/Settings/ParentAccessSection.swift       ParentAccessCopy
//   Views/Settings/ParentLinkView.swift            Link a parent
//   Views/Login/ParentLoginWelcomeView.swift       after a parent's code
//   Views/Login/LoginView.swift                    phone and code
//   Views/Onboarding/Parent*View.swift             the parent view
//   Views/Onboarding/ParentPrivacyCard.swift       ParentPrivacyCopy
//   Views/Onboarding/ParentUnlinkRequestCard.swift ParentUnlinkCopy
//   Services/Auth/ParentUsernameDiscovery.swift, Views/Settings/ForYouFeedSection.swift,
//   Services/Networking/ForYouPrivacyAPI.swift, Views/Settings/PrivacySettingsView.swift
//
// Lines marked WEB ONLY have no iPhone wording to copy.

/** UserFacingError.connectionMessage. */
export const UNREACHABLE = "Couldn't reach Valid. Check your connection, then try again.";
export const SUPPORT_MAILTO = "mailto:support@validapp.lol";

/** The child's side: Privacy → Parent access. */
export const LINK_COPY = Object.freeze({
    title: "Parent access",
    linkSubtitle: "Let a parent see your account",
    permissionSubtitle: "Your parent’s permission for your account",
    settingsSubtitle: ", parent access",
    cannot: (scope) => scope === "contacts"
        ? "They can’t post, vote or message anyone."
        : "They can’t post, vote or message anyone. They can pause your account or ask us to delete it.",
    unlinkAnytime: "You can ask to unlink anytime.",
    linkedSubtitle: (last4) => (last4 ? `Linked to ••${last4}` : "Linked to a parent"),
    unlinkRequested: "Unlink requested",
    askToUnlink: "Ask to unlink",
    askTitle: "Ask your parent to unlink?",
    askMessage: "Your parent sees this next time they open Valid. You stay linked until they approve.",
    ask: "Ask",
    waiting: "Waiting for your parent",
    cancelRequest: "Cancel request",
    items: (scope, { linking = false } = {}) => [
        { icon: "chats", title: "Chats", detail: "Text messages only. No photos, videos or voice notes." },
        { icon: "feed", title: "Your feed", detail: "Polls about you and your school’s feed." },
        { icon: "flag", title: "Reporting", detail: "They can report an account to Valid." },
        ...(scope === "contacts" ? [{
            icon: "hand", title: "Privacy",
            detail: linking
                ? "Linking sets Add me and Message me to School & contacts. Your parent can change these."
                : "They can limit who adds you, messages you or sees your posts and stories, and hide when you’re active.",
        }] : []),
    ],
    phoneSubtitle: (scope) => (scope === "contacts"
        ? "Your parent signs in with their own number to read your chats, see your feed and set your privacy."
        : "Your parent signs in with their own number to read your chats and see your feed."),
    acknowledgement: "My parent and I understand they can read my chats and see my feed.",
    whatTheySee: "What they can see from their phone",
    whatAParentSees: "What a linked parent can see",
    permission: "Parent permission",
    keepsPermission: "Unlinking doesn’t remove your parent’s permission for your account.",
    permissionHelp: "Questions about parent permission?",
    loadFailed: "Couldn’t load parent access. Try again.",
    sendFailed: "Couldn’t send the code. Try again.",
    linkFailed: "Couldn’t link your parent. Try again.",
    askFailed: "Couldn’t send your request. Try again.",
    cancelFailed: "Couldn’t cancel your request. Try again.",
    // ParentLinkView, ParentLinkExplainer
    close: "Close",
    explainerTitle: "Share your account with a parent",
    theySee: "They see",
    continue: "Continue",
    notNow: "Not now",
    phoneTitle: "Link a parent",
    phoneNote: "Use your parent’s number, not yours. Linking is optional.",
    sendCode: "Send code",
    sending: "Sending…",
    codeTitle: "Enter your parent’s code",
    codeSubtitle: (last4) => `We texted a code to ••${last4}. Ask your parent for it.`,
    linkParent: "Link parent",
    verifying: "Verifying...",
    attemptsRemaining: (count) => `Attempts remaining: ${count}`,
    resendCode: "Resend Code",
    resendIn: (seconds) => `Resend in ${seconds}s`,
    changePhone: "Change phone number",
    phonePlaceholder: "(555) 123-4567",
    codePlaceholder: "123456",
    // Field names for screen readers (iPhone reads the placeholder).
    phoneLabel: "Phone number",
    codeLabel: "Verification code",
    back: "Back to Privacy",
});

/** The parent's sign-in: LoginView's phone and code, then ParentLoginWelcomeView. */
export const SIGN_IN_COPY = Object.freeze({
    // WEB ONLY: on the iPhone a parent types their number in the ordinary Log
    // in; the web's ordinary phone sign-in refuses a number with no account.
    entry: "Sign in as a parent",
    cancel: "Cancel",
    phoneTitle: "Sign in as a parent",
    phoneSubtitle: "Enter your phone number to receive a verification code.",
    sendCode: "Send Code",
    sending: "Sending...",
    disclosure: "By tapping Send Code, you agree to receive a one-time authentication text from Valid. Message and data rates may apply. Reply STOP to opt out or HELP for help. ",
    privacyPolicy: "Privacy Policy",
    terms: "Terms",
    codeTitle: "Enter Verification Code",
    codeSubtitle: "We sent a code to your phone.",
    verify: "Verify",
    signingIn: "Signing in...",
    resendCode: "Resend Code",
    resendIn: (seconds) => `Resend in ${seconds}s`,
    changePhone: "Change phone number",
    phonePlaceholder: "(555) 123-4567",
    codePlaceholder: "123456",
    phoneLabel: "Phone number",
    codeLabel: "Verification code",
    sendFailed: "Unable to send a verification code. Please try again.",
    verifyFailed: "Unable to verify the code. Please try again.",
    welcomeTitle: "You’re signing in as a parent",
    welcomeSubtitle: "This number is linked to your child’s Valid.",
    points: [
        { icon: "eye", text: "Read their chats and see their feed" },
        { icon: "lock", text: "You can’t vote, post or message" },
        { icon: "personCheck", text: "They can see a parent is linked" },
    ],
    open: "Open parent view",
    changeNumber: "Use a different number",
    // The server's own words for an ended session.
    expired: "Parent session expired. Please log in again.",
});

/** The parent view's frame (ParentAccessView). */
export const VIEW_COPY = Object.freeze({
    title: "Parent view",
    childValid: (name) => `${name}’s Valid`,
    viewing: "Viewing",
    viewingLabel: (name) => `Viewing ${name}`,
    viewingHint: "Choose which child to view",
    options: "Parent account options",
    refresh: "Refresh",
    manage: "Manage permission",
    signOut: "Sign out",
    tabs: { chats: "Chats", feed: "Feed", profile: "Profile", settings: "Settings" },
    loadFailed: "Couldn’t load parent access. Try again.",
    empty: "No linked child accounts to show.",
    ended: (name) => `${name} is 18 now, so parent view has ended.`,
    back: "Back",
    tryAgain: "Try again",
    cancel: "Cancel",
    done: "Done",
    // Read by screen readers while something loads (iPhone draws a spinner).
    loading: "Loading…",
    updated: "Updated",
    unlinkAsked: "Unlink requested",
});

export const PERMISSION_COPY = Object.freeze({
    title: "Parent permission",
    state: (name, paused) => (paused
        ? `${name}’s account is paused.`
        : `${name} can use Valid. Pausing stops that until it’s restored.`),
    alsoDelete: (name) => `Also delete ${name}’s account and data`,
    pauseAccount: (name) => `Pause ${name}’s account`,
    confirmTitle: (name) => `Pause ${name}’s account?`,
    confirmMessage: (name, deletes) => `${name} won’t be able to use Valid until you approve again.${deletes ? ` We’ll also delete ${name}’s account and data. This can’t be undone.` : ""}`,
    pause: "Pause",
    help: "Review information or get help",
    close: "Close",
});

export const CHATS_COPY = Object.freeze({
    title: (name) => `${name}’s chats`,
    readOnly: "Text messages only. Reading here doesn’t mark anything as read.",
    empty: "No chats yet.",
    loadFailed: "Couldn’t load chats.",
    forYouTitle: "For You chats",
    forYouSubtitle: (name) => `Chats from ${name}’s For You profiles, with mutuals. Profiles show as @handles.`,
    forYouAs: (name, handle) => `${name} as @${handle}`,
    forYouFailed: "Couldn’t load For You chats.",
    earlier: "Load earlier messages",
    noMessages: "No text messages here.",
    messagesFailed: "Couldn’t load messages.",
    messageMenu: (sender) => `${sender}’s message`,
    messageOptions: (sender) => `More options for ${sender}’s message`,
    reportMessage: "Report this message",
});

export const FEED_COPY = Object.freeze({
    title: (name) => `${name}’s feed`,
    tabs: [["personal", "Inbox"], ["school", "School"]],
    loading: (scope, name) => (scope === "personal" ? `Loading ${name}’s Inbox…` : "Loading school feed…"),
    loadingMore: "Loading more...",
    empty: (scope, name) => (scope === "personal"
        ? { title: `Nothing in ${name}’s Inbox yet`, message: `Votes and nominations ${name} receives will show up here.` }
        : { title: "No school activity yet", message: `As students at ${name}’s school answer questions, activity will appear here.` }),
    failed: "Unable to load the feed.",
    voted: " got voted",
    nominated: " got nominated",
    someone: "Someone",
    optionsTitle: "This poll",
    optionsHint: "Shows options to report this poll",
    reportPoll: "Report this poll",
    reactions: (count) => (count === 0 ? "No reactions" : count === 1 ? "1 reaction" : `${count} reactions`),
});

export const REPORT_COPY = Object.freeze({
    title: "Report this",
    subtitle: "What’s wrong?",
    reporting: (summary) => `Reporting: ${summary}`,
    note: "Add a note (optional)",
    send: "Send report",
    fine: "Only the Valid team sees reports.",
    failed: "We couldn’t send your report. Please try again.",
    thanks: "Thanks — our team will review this.",
    done: "Done",
    cancel: "Cancel",
    // ParentReportReason: the server's keys, each with ReportCategory's symbol.
    reasons: [
        { value: "bullying", label: "Bullying or harassment", icon: "harassment" },
        { value: "sexual_content", label: "Sexual content", icon: "sexual" },
        { value: "self_harm", label: "Self-harm or safety", icon: "self_harm" },
        { value: "hate", label: "Hate", icon: "hate" },
        { value: "spam", label: "Spam", icon: "spam" },
        { value: "other", label: "Something else", icon: "other" },
    ],
});

export const PROFILE_COPY = Object.freeze({
    title: (name) => `${name}’s profile`,
    loadFailed: (name) => `Couldn’t load ${name}’s profile.`,
    friends: (count) => (count === 1 ? "1 friend" : `${count.toLocaleString("en-US")} friends`),
    underThirteen: "Can watch For You. Shares with friends through Stories and Mementos.",
    audience: (name, what, audience) => ({
        everyone: `${name}’s ${what} can be seen by anyone on Valid.`,
        school_contacts: `${name}’s ${what} can be seen by their school, friends and contacts.`,
        friends: `${name}’s ${what} can be seen by their friends only.`,
    })[audience] || null,
    noPosts: "No posts yet",
    noPostsMessage: (name) => `${name}’s videos and photo posts show up here.`,
    postsFailed: "Couldn't load posts",
    postsFailedDetail: "Check your connection, then try again.",
    loadMore: "Load more",
    pinned: "Pinned",
    onlyMe: "Only you can see this",
    several: "Several photos",
    sharedWith: (audience) => ({
        everyone: "Shared with: Everyone", school_contacts: "Shared with: School & contacts", friends: "Shared with: Friends",
        only_me: "Shared with: Only me", followers: "Shared with: Followers",
    })[audience] || null,
    postLabel: (name) => `${name}’s post`,
    views: (count) => `${count} views`,
    likes: (count) => `${count} likes`,
    page: (index, total) => `${index} of ${total}`,
    forYouTitle: "For You profiles",
    forYouSubtitle: (name) => `${name} posts and follows on For You as these. They share ${name}’s login.`,
    forYouFailed: (name) => `Couldn’t load ${name}’s For You profiles.`,
    forYouProfile: (name) => `${name}’s For You profile`,
    forYouNoPosts: (handle) => `Posts from @${handle} show up here.`,
});

export const SETTINGS_COPY = Object.freeze({
    title: "Settings",
    sharing: "Parent link",
    shares: (name) => `Linked to ${name}’s account`,
    signOut: "Sign out of parent view",
});

export const UNLINK_COPY = Object.freeze({
    title: (name) => `${name} asked to unlink`,
    stop: "Unlink",
    keep: "Stay linked",
    confirmTitle: (name) => `Unlink from ${name}?`,
    confirmMessage: (name, scope) => (scope === "contacts"
        ? `You’ll stop seeing ${name}’s account, and ${name} can change the privacy choices you made.`
        : `You’ll stop seeing ${name}’s account.`),
    answerFailed: "Couldn’t save your answer. Try again.",
    unlinkFailed: "Couldn’t unlink. Try again.",
});

const TIERS = Object.freeze({ friends: "Friends", school_contacts: "School & contacts", everyone: "Everyone" });

/** The parent's words for a 13–17 account's Privacy: "they", not "you". */
export const PRIVACY_COPY = Object.freeze({
    heading: (name) => `${name}’s privacy`,
    footer: (name) => `If you pick the safer choice, ${name} can’t change it while you’re linked.`,
    accountGone: "This account isn’t shared with you anymore.",
    saving: "Saving…",
    saveFailed: "Couldn’t save your change. Try again.",
    tier: (audience) => TIERS[audience],
    titles: {
        friendReach: "Add them", messageRequests: "Message them", contentAudience: "See their posts and stories",
        commentAudience: "Comment on their posts", pollParticipation: "Appear in polls",
        activityStatus: "Show when they’re active", forYouFeed: "For You",
    },
    screens: {
        friendReach: "Who can add them", messageRequests: "Who can message them",
        contentAudience: "Who can see their posts and stories", commentAudience: "Who can comment on their posts",
    },
    switchSubtitle: (setting, on) => ({
        pollParticipation: on ? "Classmates and friends can pick them in polls" : "They’re not in polls, and they don’t answer them",
        activityStatus: on ? "People in their chats can see when they’re active" : "No one can see when they’re active",
        forYouFeed: on ? "They can watch and post on For You" : "Off: no For You at all",
    })[setting],
    choiceDetail(setting, audience, name) {
        if (setting === "friendReach") {
            return audience === "everyone"
                ? `Anyone with ${name}’s username can add them.`
                : `Only people at their school, people in their contacts, and people who have ${name}’s number can find and add them.`;
        }
        if (setting === "commentAudience" && audience === "everyone") return "Anyone who can see the post";
        return { friends: `Only ${name}’s friends`, school_contacts: `${name}’s school, friends and contacts`, everyone: "Anyone on Valid" }[audience];
    },
    notes(setting, name, picked) {
        switch (setting) {
        case "friendReach": return [
            ...(picked === "school_contacts" ? [
                `This includes anyone who has ${name}’s number saved, at any age.`,
                `${name} can only add people at their school, in their contacts, or who have their number, too.`,
            ] : []),
            "Changing this won’t remove any friends.",
        ];
        case "messageRequests": return [
            {
                friends: `Anyone who isn’t ${name}’s friend waits until ${name} accepts their friend request.`,
                school_contacts: `Everyone else waits until ${name} accepts their friend request. School & contacts also counts people who share a friend with them or have chatted with them.`,
                everyone: `Anyone who adds ${name} can send a message with their friend request.`,
            }[picked],
            "Blocked people can’t message them.",
        ];
        case "contentAudience": return [`${name}’s Story follows this, and every post is capped at it. Friends keeps every post friends-only, old ones too.`];
        case "commentAudience": return [`Everyone means anyone who can see the post, adults included. Comments already posted stay, and ${name} can delete or report any on their posts.`];
        default: return [];
        }
    },
    mainFriendsNote: (name) => `Friends here means ${name}’s main-profile friends. Mutuals on For You are separate.`,
    // ProfilePrivacyExplanation, in the parent's words.
    aboutTitle: "Friends and For You",
    aboutSubtitle: "How profiles and followers work",
    about: (name) => [
        `${name}’s main profile is for people they know, school, polls and Aura. These settings control who can add or message them and see their posts.`,
        `Each For You profile has its own handle, posts and followers. Following helps people see that profile’s available posts in For You; ${name} chooses whom to follow.`,
        "When two For You profiles follow each other, they’re mutuals. This doesn’t make their main profiles friends, add anyone to polls or give access to friends-only main-profile content.",
        "For people under 18, school and grade aren’t shown on profiles or people lists. Others may still infer their school from classmates and school-based features.",
    ],
    forYouOffNote: (name) => `${name} can’t watch, post, like, comment or message on For You, and ${name}’s For You profiles are hidden. Turn it back on any time.`,
    forYouChildOffNote: (name) => `${name} turned the For You feed off on their own.`,
    profilesTitle: "For You profiles",
    profilesSubtitle: (on) => (on ? "They can post and follow as For You profiles" : "Off: watch only on For You"),
    profilesOffNote: (name) => `${name} can watch For You, but not post, like, comment or follow. ${name}’s For You profiles are hidden until you turn this back on.`,
    privateTitle: "Keep For You profiles private",
    privateSubtitle: (on) => (on ? "On" : "Off: they choose"),
    privateDetail: "Their For You profiles stay private: new followers need their approval. People who already follow them keep access unless removed.",
    usernameTitle: "Find them by username",
    usernameChoice: { anyone: "Anyone with their username", known: "People who know them" },
    usernameDetail: (value, name) => (value === "anyone"
        ? `Anyone on Valid who types ${name}’s username can find their main profile.`
        : `Only people at their school, in their contacts or already their friends can find ${name} by username.`),
    usernameNotes: (name) => [
        `If you pick People who know them, ${name} can’t change it while you’re linked.`,
        `${name}’s For You profiles can always be found by their handles.`,
    ],
    // The lock badge, for screen readers (SettingsRowBadge.locked).
    locked: "Locked",
});
