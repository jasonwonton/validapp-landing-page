// An Invite that opens Messages to one person with the tracked link filled in
// (iOS InviteService: the message is just the link). The person sends it;
// nothing is ever sent from here.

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
 * the person picks who gets it in Messages.
 * @param {{ createTrackedInvite: Function, apple: boolean, demoMode?: boolean }} host
 */
export async function inviteByText(host, { phone, surface = "contact_row", godMode = false, current = () => true, signal }) {
    const invite = await host.createTrackedInvite(host.apple ? "imessage" : "other", godMode ? { godMode, surface } : { surface });
    if (!current()) return { opened: Promise.resolve(false) };
    if (!invite?.share_url) throw new Error("Couldn't create your invite link. Please try again.");
    return {
        opened: openMessages(host, phone, invite.share_url, signal).then((took) => {
            if (took) void invite.sent(phone ? [phone] : []);
            return took;
        }),
    };
}
