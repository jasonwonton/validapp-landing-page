// The parent's session, in this tab only: the token lives in memory and in
// sessionStorage (gone when the tab closes), never in localStorage, a cookie
// or a URL. It is a separate capability from an account's session: it is
// only ever sent as X-Parent-Access-Token, by client.js.
//
// `revision` changes whenever a session starts or ends, so a request or a
// screen begun in one session never finishes in another (the same guard as
// ValidAPI.sessionRevision).

export const PARENT_SESSION_KEY = "valid:parent";
/** Why the last session in this tab ended; shown once by the sign-in screen. */
export const PARENT_ENDED_KEY = "valid:parent-ended";
/** app.js SESSION_HINT_KEY: an account is signed in on this browser. */
export const ACCOUNT_HINT_KEY = "valid:pwa:v1:session-hint";

const storage = (name) => { try { return globalThis[name] || null; } catch { return null; } };
const read = (area, key) => { try { return storage(area)?.getItem(key) || null; } catch { return null; } };
const write = (area, key, value) => {
    try {
        if (value === null) storage(area)?.removeItem(key);
        else storage(area)?.setItem(key, value);
    } catch { /* Memory still holds it for this page. */ }
};

const wellFormed = (token) => (/^parentv1_[\w-]{31,151}$/.test(String(token || "")) ? token : null);

export function createParentSession() {
    let token = null;
    return {
        revision: 0,
        get token() { return token; },
        /** The token this tab kept across a reload. */
        restore() {
            token = wellFormed(read("sessionStorage", PARENT_SESSION_KEY));
            if (!token) write("sessionStorage", PARENT_SESSION_KEY, null);
            this.revision += 1;
            return token;
        },
        start(value) {
            token = wellFormed(value);
            this.revision += 1;
            write("sessionStorage", PARENT_SESSION_KEY, token);
            return Boolean(token);
        },
        clear() {
            token = null;
            this.revision += 1;
            write("sessionStorage", PARENT_SESSION_KEY, null);
        },
    };
}

export const accountHint = () => read("localStorage", ACCOUNT_HINT_KEY);
/** That account was signed out for a parent: what app.js cached for it on this browser goes too. */
export function forgetAccount() {
    const id = accountHint();
    write("localStorage", ACCOUNT_HINT_KEY, null);
    if (!id) return;
    try { for (const key of Object.keys(localStorage)) if (key.startsWith(`valid:pwa:v1:${id}:`)) localStorage.removeItem(key); } catch { /* Storage unavailable. */ }
}
export const noteEnded = (reason) => write("sessionStorage", PARENT_ENDED_KEY, reason);
export function takeEnded() {
    const reason = read("sessionStorage", PARENT_ENDED_KEY);
    write("sessionStorage", PARENT_ENDED_KEY, null);
    return reason;
}
