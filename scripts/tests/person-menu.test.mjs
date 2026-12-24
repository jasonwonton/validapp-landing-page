import assert from "node:assert/strict";
import test from "node:test";
import { createFlows } from "../../app/friends/flows.js";
import { actionSheetMarkup } from "../../app/safety/action-sheet-view.js";

// PersonActionsRequest.extras: a surface's own rows sit above the shared Report and Block.
const person = { user_id: "p1", first_name: "Maya", last_name: "Chen" };
const extras = [{ value: "dismiss", label: "Dismiss request", icon: "dismiss" }, { value: "suppress", label: "Stop requests from Maya", icon: "mute", destructive: true }];

function menu(choice, { relation = null, reported = true } = {}) {
    const shown = [], forgotten = [], api = { sessionRevision: 1 };
    const flows = createFlows({
        store: { relation: () => relation, forget: (id) => forgotten.push(id) },
        getAPI: () => api, getUserId: () => "me", getConfig: () => ({}), userMessage: (_error, fallback) => fallback,
        safety: async () => ({ actionSheet: async (sheet) => { shown.push(sheet); return choice; }, reportPerson: async () => reported }),
    });
    return { flows, shown, forgotten };
}

test("the surface's rows come first, then a line, then Report and Block", async () => {
    const { flows, shown } = menu(null);
    assert.deepEqual(await flows.personMenu(person, { extras }), { ok: false, cancelled: true });
    assert.deepEqual(shown[0].actions.map(({ value, divider = false }) => [value, divider]), [["dismiss", false], ["suppress", false], ["report", true], ["block", false]]);
    const html = actionSheetMarkup({ ...shown[0], cancelLabel: "Cancel" });
    assert.equal(html.match(/safety-action-divided/g).length, 1);
    assert.equal(html.match(/class="safety-action-icon"/g).length, 4);
});

test("a friend's Remove friend is the first row under the line; no extras, no line", async () => {
    const friend = menu(null, { relation: "added" });
    await friend.flows.personMenu(person, { extras });
    assert.deepEqual(friend.shown[0].actions.filter(({ divider }) => divider).map(({ value }) => value), ["unfriend"]);
    const plain = menu(null);
    await plain.flows.personMenu(person);
    assert.deepEqual(plain.shown[0].actions.map(({ value, divider = false }) => [value, divider]), [["report", false], ["block", false]]);
});

test("the result says which row went through", async () => {
    assert.deepEqual(await menu("dismiss").flows.personMenu(person, { extras }), { ok: true, choice: "dismiss" });
    const report = menu("report");
    assert.deepEqual(await report.flows.personMenu(person, { extras }), { ok: true, choice: "report" });
    assert.deepEqual(report.forgotten, ["p1"]);
    assert.equal((await menu("report", { reported: false }).flows.personMenu(person, { extras })).ok, false);
});
