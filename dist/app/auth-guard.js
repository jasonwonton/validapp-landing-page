// A lost logout response can leave a live HttpOnly cookie. Store only the
// intent to sign out, never an account identifier or a credential.
const key = "valid:signing-out";
const cookie = "valid_signing_out=1";
let leaving = false;
let channel;

export function signOutPending() {
    try { if (localStorage.getItem(key)) return true; } catch {}
    try { return document.cookie.split(/; */).includes(cookie); } catch { return false; }
}

function markPending(pending) {
    try {
        if (pending) {
            const changed = !localStorage.getItem(key);
            localStorage.setItem(key, "1");
            if (changed) return; // Other tabs get a storage event.
        } else localStorage.removeItem(key);
    } catch {}
    try { document.cookie = cookie + "; Path=/app/; SameSite=Lax; Max-Age=" + (pending ? 31536000 : 0); } catch {}
    if (pending) {
        try { channel?.postMessage(true); } catch {}
    }
}

export function onOtherSignOut(invalidate) {
    addEventListener("storage", event => {
        if (!leaving && event.key === key && event.newValue) invalidate();
    });
    try {
        channel = new BroadcastChannel(key);
        channel.onmessage = () => { if (!leaving) invalidate(); };
    } catch { /* Cookie-only browsers recheck when returning to the page. */ }
    const resume = () => { if (!leaving && !document.hidden && signOutPending()) invalidate(true); };
    addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
}

// Only a failure to acquire the lock may fall back. Once a callback starts,
// even an ambiguous network failure must never replay a credential or logout.
export async function withSessionLock(action) {
    let entered = false;
    try {
        if (navigator.locks) return await navigator.locks.request(key, () => {
            entered = true;
            return action();
        });
    } catch (error) { if (entered) throw error; }
    return action();
}

export async function withSignOutLock(action) {
    if (leaving) return;
    leaving = true;
    try {
        // Invalidate other tabs before queuing behind any active cookie write.
        markPending(true);
        return await withSessionLock(action);
    } finally { leaving = false; }
}

export async function endWebSession(api) {
    try { await api.logout(); }
    catch (error) { if (!error.confirmedSessionInvalid) return false; }
    markPending(false);
    return true;
}

// Capture before the biometric prompt. Only the final cookie write needs the
// lock. A sign-out during the prompt or the request wins over either result.
export function authAttempt(api) {
    const revision = api.sessionRevision;
    const pending = signOutPending();
    function check() {
        if (leaving || revision !== api.sessionRevision || (!pending && signOutPending())) {
            throw Object.assign(new Error(), { code: "auth_superseded" });
        }
    }
    return action => withSessionLock(async () => {
        check();
        const login = await action();
        // Without a lock, this response can set a cookie *after* another tab
        // revoked the old one. Require a fresh explicit login even on reload.
        if (revision !== api.sessionRevision && !api.hasSession() && !signOutPending()) markPending(true);
        check();
        api.saveSession(login);
        markPending(false);
    });
}
