// What this browser keeps of an approval, so a reload or a closed tab comes
// back to it (iOS ParentApprovalReceipt, there in the Keychain). In
// localStorage: the request's token and age, until the account exists, the
// request is over, or someone signs in or out. In this tab only: the number
// the child confirmed for that request, so a reload doesn't ask for it again.
// Never the parent's number, a code or the photo.

const REQUEST_KEY = "valid:parent-approval";
const CHILD_KEY = "valid:parent-approval-child";

const isToken = (value) => /^pa_[0-9a-f]{64}$/.test(value);

function read(storage, key) {
    try { return JSON.parse(storage().getItem(key) || "null"); } catch (_) { return null; }
}

function write(storage, key, value) {
    // Storage blocked: this page keeps it in memory.
    try { storage().setItem(key, JSON.stringify(value)); } catch (_) { /* Not kept. */ }
}

function remove(storage, key) {
    try { storage().removeItem(key); } catch (_) { /* Nothing kept. */ }
}

export function createReceipt({ local = () => localStorage, session = () => sessionStorage } = {}) {
    return {
        /** { token, age, childPhone } of a request opened here before, or null. */
        read() {
            const saved = read(local, REQUEST_KEY);
            if (!isToken(saved?.token) || !(saved.age >= 1 && saved.age <= 12)) return null;
            const child = read(session, CHILD_KEY);
            const childPhone = child?.token === saved.token && /^\d{10}$/.test(child.phone) ? child.phone : null;
            return { token: saved.token, age: saved.age, childPhone };
        },
        save({ token, age }) { write(local, REQUEST_KEY, { token, age }); },
        saveChildPhone(token, phone) { write(session, CHILD_KEY, { token, phone }); },
        forget() {
            remove(local, REQUEST_KEY);
            remove(session, CHILD_KEY);
        },
    };
}
