// Today's tries (CameraFilterTries, CameraFilterAllowance). Only the server's
// numbers are shown, never a number of our own, and an older answer never
// replaces a later one. No page here: node tests load it.
import { userMessage } from "../user-message.js";

export const RESET_TEXT = "Tries reset at midnight Pacific.";

export const isOut = (allowance) => allowance?.requiresTry === true && allowance.remaining <= 0;
export const usedText = (allowance) => `You've used today's ${allowance.dailyLimit} tries.`;
/** Out of tries. With God Mode on offer its sheet says the rest. */
export const exhaustedText = (allowance) => allowance.upgradeAvailable ? usedText(allowance) : `${usedText(allowance)} Come back tomorrow.`;

/** The line above Create: what is left, that none are, or why it isn't known. */
export function countText({ allowance, error }) {
    if (!allowance) return error || "";
    if (!allowance.requiresTry) return "";
    if (isOut(allowance)) return exhaustedText(allowance);
    return allowance.remaining === 1 ? "1 try left today" : `${allowance.remaining} tries left today`;
}

export function createTries({ api, now = Date.now, setTimer = (action, ms) => setTimeout(action, ms), clearTimer = (timer) => clearTimeout(timer) }) {
    let allowance = null, error = null, over = null, revision = 0, timer = null, ended = false;
    const listeners = new Set();
    const tell = () => { for (const listener of [...listeners]) listener(); };
    /** The count changes by itself at the reset. */
    function waitForReset() {
        clearTimer(timer);
        if (!allowance?.requiresTry || !allowance.resetAt || ended) return;
        timer = setTimer(() => void refresh(), Math.max(1_000, allowance.resetAt * 1000 - now()));
    }
    const showOver = () => { over = allowance.upgradeAvailable && !allowance.godMode ? "upgrade" : "limit"; };

    async function refresh() {
        const mine = ++revision;
        try {
            const answer = await api.allowance();
            if (mine !== revision || ended) return false;
            allowance = answer;
            error = null;
            if (!isOut(answer)) over = null;
            waitForReset();
            tell();
            return true;
        } catch (failure) {
            if (mine !== revision || ended) return false;
            allowance = null;
            over = null;
            error = userMessage(failure);
            tell();
            return false;
        }
    }

    return {
        get allowance() { return allowance; },
        get error() { return error; },
        get text() { return countText({ allowance, error }); },
        get isOut() { return isOut(allowance); },
        /** What to show over the limit: "upgrade" (God Mode), "limit", or null. */
        get over() { return over; },
        dismissOver() { over = null; },
        refresh,
        /** A fresh count before anything is spent. */
        async canStart() {
            if (!await refresh() || !allowance) return false;
            if (!isOut(allowance)) return true;
            showOver();
            tell();
            return false;
        },
        /** The server said no more today (429): its numbers, and the way on. */
        declined(answer) {
            revision++;
            allowance = answer;
            error = null;
            showOver();
            waitForReset();
            tell();
        },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        end() { ended = true; revision++; clearTimer(timer); listeners.clear(); allowance = null; error = null; over = null; },
    };
}
