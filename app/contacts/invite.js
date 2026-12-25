// An Invite that opens Messages to one person with the tracked link filled in
// (iOS InviteService). From Contacts it says who it is from first; every other
// invite is just the link. The person sends it; nothing is ever sent from here.

/**
 * InviteService.contactMessage(from:votes:), the words before the link.
 * `sender` is the signed-in person's own profile, and `votes` how many people
 * voted for who gets it: left out unless there are some. No first name: only the link goes.
 */
export function contactMessage(sender, votes = 0) {
    const [name, school] = [sender?.first_name, sender?.school_name].map((words) => String(words ?? "").trim());
    if (!name) return "";
    return `${name}${school && ` at ${school}`} invited you to Valid!${votes > 0 ? ` You have ${votes} ${votes === 1 ? "vote" : "votes"}.` : ""}`;
}

// Android's Messages decodes the whole address before it looks for the text, so
// even an encoded & in a name, a school or a plan ends the message there, without
// the link, and a % or + is decoded twice. Their full-width twins look the same and
// arrive. Only for words: a link has to stay as it is.
export const forAndroid = (words) => words.replace(/[&%+]/g, (mark) => String.fromCharCode(mark.charCodeAt(0) + 0xFEE0));

/** The one form iPhone and Android both read. */
export const messagesLink = (phone, text) => `sms:${phone ? `+1${String(phone).replace(/\D/g, "").slice(-10)}` : ""}?&body=${encodeURIComponent(text)}`;

// A page can't know what happened in Messages, only that it took over.
function messagesTookOver(stopped) {
    return new Promise((resolve) => {
        const watch = new AbortController();
        const done = (left) => { clearTimeout(timer); watch.abort(); resolve(left); };
        const timer = setTimeout(done, 30_000, false);
        const check = () => { if (document.visibilityState === "hidden") done(true); };
        document.addEventListener("visibilitychange", check, { signal: watch.signal });
        window.addEventListener("pagehide", () => done(true), { signal: watch.signal });
        stopped?.addEventListener("abort", () => done(false), { signal: watch.signal });
        check();
    });
}

/** Opens Messages to `phone` with `text` written in. Answers whether it took over (no, once `signal` aborts). */
export function openMessages({ demoMode }, phone, text, signal) {
    // The demo has no Messages to leave for.
    const left = demoMode ? Promise.resolve(true) : messagesTookOver(signal);
    const link = messagesLink(phone, text);
    if (demoMode) (window.__validOpenedMessages ||= []).push(link);
    else location.href = link;
    return left;
}

/**
 * Creates the invite and opens Messages. Answers a promise that says whether
 * Messages opened; only then is the invite recorded as sent, to that number
 * (as the iPhone does), so a friend who joins is credited. Without a number
 * the person picks who gets it in Messages. `sender` and `votes`, on an invite
 * from Contacts, are contactMessage's.
 * @param {{ createTrackedInvite: Function, apple: boolean, android?: boolean, demoMode?: boolean }} host
 */
export async function inviteByText(host, { phone, sender, votes, surface = "contact_row", godMode = false, current = () => true, signal }) {
    const invite = await host.createTrackedInvite(host.apple ? "imessage" : "other", godMode ? { godMode, surface } : { surface });
    if (!current()) return { opened: Promise.resolve(false) };
    if (!invite?.share_url) throw new Error("Couldn't create your invite link. Please try again.");
    const words = contactMessage(sender, votes);
    const text = words ? `${host.android ? forAndroid(words) : words} ${invite.share_url}` : invite.share_url;
    return {
        opened: openMessages(host, phone, text, signal).then((took) => {
            if (took) void invite.sent(phone ? [phone] : []);
            return took;
        }),
    };
}
