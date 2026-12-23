import assert from "node:assert/strict";
import { test } from "node:test";
import { createFlows } from "../../app/friends/flows.js";

// Block uses the shared confirmation dialog. Let it close as confirmed
// before holding the server reply, so the original request really starts.
function confirmBlockDialog(t) {
    class Element extends EventTarget {
        dataset = {};
        setAttribute() {}
        append() {}
        remove() {}
        focus() {}
        showModal() {
            this.returnValue = "confirm";
            this.dispatchEvent(new Event("close"));
        }
    }
    globalThis.HTMLElement = Element;
    globalThis.document = { createElement: () => new Element(), body: new Element() };
    t.after(() => {
        delete globalThis.document;
        delete globalThis.HTMLElement;
    });
}

for (const action of ["report", "block"]) {
    for (const session of ["unchanged", "different viewer", "same viewer signed in again"]) {
        test(`delayed ${action} only updates the initiating session (${session})`, async t => {
            if (action === "block") confirmBlockDialog(t);
            let viewer = "demo-a";
            const effects = [];
            const started = Promise.withResolvers();
            const reply = Promise.withResolvers();
            const hold = (owner, target) => {
                started.resolve([owner, target]);
                return reply.promise;
            };
            const api = { sessionRevision: 1, blockUser: hold };
            const flows = createFlows({
                getAPI: () => api,
                getUserId: () => viewer,
                getConfig: () => ({}),
                store: { relation: () => "none", forget: id => effects.push(["forget", id]) },
                onBlocked: id => effects.push(["blocked", id]),
                safety: async () => ({
                    actionSheet: async () => action,
                    reportPerson: ({ viewerId, reportedUserId }) => hold(viewerId, reportedUserId),
                }),
            });
            const result = flows.personMenu({ user_id: "peer", first_name: "Demo" });
            assert.deepEqual(await started.promise, ["demo-a", "peer"]);
            if (session === "different viewer") viewer = "demo-b";
            if (session === "same viewer signed in again") api.sessionRevision++;
            reply.resolve(true);
            const outcome = await result;
            const current = session === "unchanged";
            assert.deepEqual(effects, current ? [["forget", "peer"], ["blocked", "peer"]] : []);
            assert.equal(Boolean(outcome?.ok), current);
        });
    }
}
