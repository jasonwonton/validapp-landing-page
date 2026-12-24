// Parents on the web: "Sign in as a parent" on the sign-in sheet, and the
// read-only parent view (six7 ParentLoginWelcomeView, ParentAccessView). The
// child's own side, Privacy → Parent access, is link.js.
//
// app.js calls two steps: offer whenever the sign-in sheet opens, and resume
// at a start whose tab still holds a parent session, each with the functions
// they borrow from its startup modules. This file stays small; the sign-in
// and the view load when they are used.
//
// A parent session and an account never share a page: starting one ends the
// account's session on this browser (as the iPhone's loginParent does), and
// an account signing in anywhere on this browser ends the parent's.

import { showToast } from "../toast.js";
import { createParentClient } from "./client.js";
import { SIGN_IN_COPY, UNREACHABLE } from "./copy.js";
import { ACCOUNT_HINT_KEY, accountHint, createParentSession, forgetAccount, noteEnded, takeEnded } from "./session.js";

const session = createParentSession();
let client = null;
let view = null;
let ending = false;

const clientFor = (api) => (client ||= createParentClient({ api, session, onSessionOver: () => end("expired") }));

/** The worker drops any photo or media key it still holds. */
const clearWorkerMedia = () => navigator.serviceWorker?.controller?.postMessage({ type: "VALID_CLEAR_MEDIA_CACHE" });

/**
 * Ends the parent's session on this tab: the token, the page and everything
 * read go first, then the server is told, then the page starts over (which
 * drops whatever memory was left). `reason` "expired" opens the sign-in again
 * with the server's words.
 */
function end(reason) {
    if (ending) return;
    ending = true;
    const { token } = session;
    session.clear();
    view?.destroy();
    view = null;
    clearWorkerMedia();
    if (reason === "expired") noteEnded(reason);
    const told = token && reason !== "expired" ? client.revoke(token) : Promise.resolve();
    // Back from the next page must not bring this emptied one up again.
    addEventListener("pageshow", (event) => { if (event.persisted) location.reload(); });
    const start = new URL(location.href);
    start.hash = "";
    if (reason === "expired") start.searchParams.set("signin", "1");
    else start.searchParams.delete("signin");
    void Promise.race([told, new Promise((resolve) => setTimeout(resolve, 1500))]).then(() => {
        if (start.href === location.href) location.reload();
        else location.replace(start.href);
    });
}

async function openView(api, { feedVoterLine }) {
    const { openParentView } = await import("./view.js");
    if (!session.token) return;
    document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
    for (const id of ["authView", "launchSplash"]) document.getElementById(id)?.classList.add("hidden");
    clearWorkerMedia();
    addEventListener("storage", (event) => {
        if (event.key === ACCOUNT_HINT_KEY && event.newValue) end("account");
    });
    view = await openParentView({ api, client: clientFor(api), session, feedVoterLine, onSignOut: () => end("signed-out") });
}

/** "Open parent view": this browser’s account, if any, signs out first. */
async function enter(api, app, token) {
    if (api.hasSession() || accountHint()) {
        await app.withSignOutLock(async () => {
            await app.endWebSession(api);
            api.clearSession();
        });
        forgetAccount();
    }
    if (session.start(token)) await openView(api, app);
}

const borrowed = ([endWebSession, feedVoterLine, withSignOutLock, botCheck]) => ({ endWebSession, feedVoterLine, withSignOutLock, botCheck });

/** The sign-in sheet’s entry, once the server says parent sign-in is on. */
export const offer = (api, functions) => offerEntry(api, borrowed(functions)).catch(() => null);

async function offerEntry(api, app) {
    const dialog = document.getElementById("signInDialog");
    const content = dialog?.querySelector(".sign-in-content");
    if (!content) return;
    const parents = clientFor(api);
    const signIn = async (message = "") => {
        const { openParentSignIn } = await import("./sign-in.js");
        await openParentSignIn({ client: parents, botCheck: app.botCheck, message, onOpen: (token) => enter(api, app, token).catch(() => showToast(UNREACHABLE)) });
    };
    // Its files couldn't be read: say so, never a silent tap.
    const start = (message) => signIn(message).catch(() => showToast(UNREACHABLE));
    let entry = content.querySelector("[data-parent-entry]");
    if (!entry) {
        const policy = await parents.policy().catch(() => null);
        if (policy?.enabled !== true || content.querySelector("[data-parent-entry]")) return;
        entry = document.createElement("div");
        entry.className = "sign-in-or";
        entry.dataset.parentEntry = "";
        const open = document.createElement("button");
        open.type = "button";
        open.className = "text-button";
        open.textContent = SIGN_IN_COPY.entry;
        open.addEventListener("click", () => void start());
        entry.append(open);
        content.append(entry);
    }
    if (dialog.open && takeEnded() === "expired") void start(SIGN_IN_COPY.expired);
}

/** True when this tab’s parent view is showing again; false leaves the normal start to app.js. */
export async function resume(api, functions) {
    if (!session.restore()) return false;
    clientFor(api);
    if (accountHint()) {
        // An account signed in on this browser since: the newer sign-in wins.
        void client.revoke(session.token);
        session.clear();
        return false;
    }
    await openView(api, borrowed(functions));
    return Boolean(view);
}
