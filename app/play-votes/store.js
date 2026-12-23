// Play votes the server hasn't confirmed, kept in this browser's own database
// (six7 ios Services/Play/PendingVoteStore.swift). A record is the account id,
// the question id, when the vote was cast and the exact request body: every
// resend must be the same request, and the server requires the names in it.
// Nothing else is kept, and nothing here is logged.
//
// app.js deletes the database when the account leaves (forgetPlayVotes), so
// its name and WAITING_KEY are in both places.

import { VOTE_LIFETIME_MS } from "./rules.js";

const DATABASE = "valid-play-votes";
const STORE = "votes";
// The account with votes waiting: all a launch reads before loading any of this.
const WAITING_KEY = "valid:playVotesWaiting";

function markWaiting(userId) {
    try {
        if (userId) localStorage.setItem(WAITING_KEY, userId);
        else localStorage.removeItem(WAITING_KEY);
    } catch (_) { /* Play still finds the votes when it opens. */ }
}

export function createVoteStore({ databases = globalThis.indexedDB, now = Date.now, mark = markWaiting } = {}) {
    let opening = null;
    // Bumped when the account leaves: work begun before writes nothing after.
    let epoch = 0;

    function close() {
        epoch += 1;
        opening?.then((database) => database.close()).catch(() => null);
        opening = null;
    }

    function open() {
        opening ||= new Promise((resolve, reject) => {
            const request = databases.open(DATABASE, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
            request.onsuccess = () => {
                // Another tab signed out and is deleting it: let it go at once.
                request.result.onversionchange = close;
                request.result.onclose = close;
                resolve(request.result);
            };
            request.onerror = () => reject(request.error);
        }).catch((error) => { opening = null; throw error; });
        return opening;
    }

    async function run(mode, work) {
        const mine = epoch;
        const database = await open();
        if (mine !== epoch) throw new Error("The account left.");
        return new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE, mode);
            const request = work(transaction.objectStore(STORE));
            transaction.oncomplete = () => resolve(request?.result);
            transaction.onabort = transaction.onerror = () => reject(transaction.error);
        });
    }

    const live = (record) => now() - record.createdAt < VOTE_LIFETIME_MS;

    async function list(userId) {
        const all = await run("readonly", (store) => store.getAll());
        const expired = all.filter((record) => !live(record));
        if (expired.length) await run("readwrite", (store) => { for (const { id } of expired) store.delete(id); });
        const mine = all.filter((record) => record.userId === userId && live(record)).sort((first, second) => first.createdAt - second.createdAt);
        mark(mine.length ? userId : null);
        return mine;
    }

    return {
        close,
        /** The account's votes, oldest first; anything a day old is dropped. */
        list,
        async has(id) {
            const record = await run("readonly", (store) => store.get(id));
            return Boolean(record && live(record));
        },
        /** Resolves once the vote is on the device; rejects when it can't be. */
        async put({ id, userId, questionId, body, createdAt }) {
            await run("readwrite", (store) => store.put({ id, userId, questionId, body, createdAt }));
            mark(userId);
        },
        async remove(id, userId) {
            await run("readwrite", (store) => { store.delete(id); });
            await list(userId);
        },
    };
}
