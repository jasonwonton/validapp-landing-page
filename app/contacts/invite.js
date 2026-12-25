// An Invite that opens Messages to one person with the tracked link filled in
// (iOS InviteService). From Contacts it says who it is from first; every other
// invite is just the link. The person sends it; nothing is ever sent from here.

/** InviteService.contactMessage(from:), the words before the link. No first name: only the link goes. */
export const contactMessage = (firstName) => {
    const name = String(firstName ?? "").trim();
    return name && `It's ${name}! Join me on Valid:`;
};

// Android's Messages decodes the whole address before it looks for the text, so
// even an encoded & in a name ends the message there, without the link, and a %
// or + is decoded twice. Their full-width twins look the same and arrive.
const forAndroid = (words) => words.replace(/[&%+]/g, (mark) => String.fromCharCode(mark.charCodeAt(0) + 0xFEE0));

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
 * the person picks who gets it in Messages. `from`, on an invite from Contacts,
 * is the signed-in person's own first name.
 * @param {{ createTrackedInvite: Function, apple: boolean, android?: boolean, demoMode?: boolean }} host
 */
export async function inviteByText(host, { phone, from, surface = "contact_row", godMode = false, current = () => true, signal }) {
    const invite = await host.createTrackedInvite(host.apple ? "imessage" : "other", godMode ? { godMode, surface } : { surface });
    if (!current()) return { opened: Promise.resolve(false) };
    if (!invite?.share_url) throw new Error("Couldn't create your invite link. Please try again.");
    const words = contactMessage(from);
    const text = words ? `${host.android ? forAndroid(words) : words} ${invite.share_url}` : invite.share_url;
    return {
        opened: openMessages(host, phone, text, signal).then((took) => {
            if (took) void invite.sent(phone ? [phone] : []);
            return took;
        }),
    };
}
