// What this browser keeps of an approval, so a reload or a closed tab comes
// back to it (iOS ParentApprovalReceipt, there in the Keychain): the request's
// token and age, in localStorage, until the account exists, the request is
// over, or someone signs in or out. Never a number, a code or the photo.

const KEY = "valid:parent-approval";

export function createReceipt(storage = () => localStorage) {
    return {
        /** { token, age } of a request opened here before, or null. */
        read() {
            try {
                const { token, age } = JSON.parse(storage().getItem(KEY));
                return /^pa_[0-9a-f]{64}$/.test(token) && age >= 1 && age <= 12 ? { token, age } : null;
            } catch (_) { return null; }
        },
        save({ token, age }) {
            // Storage blocked: this page keeps it in memory.
            try { storage().setItem(KEY, JSON.stringify({ token, age })); } catch (_) { /* Not kept. */ }
        },
        forget() {
            try { storage().removeItem(KEY); } catch (_) { /* Nothing kept. */ }
        },
    };
}
