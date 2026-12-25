import assert from "node:assert/strict";
import test from "node:test";
import { knownTextSettings, readTextSettings, saveTextSettings } from "../../app/safety/text-settings.js";
import { due, prepare } from "../../app/play-extras/text-question.js";

const EXAMPLE = "A classmate at Lincoln High voted for you on Valid! You have 1 vote. validapp.lol/…";
const server = (settings) => ({
    settings: { available: true, pick_texts: false, texts_to_me: false, ...settings }, reads: 0,
    async getTextSettings() { this.reads += 1; return structuredClone(this.settings); },
    async setTextSettings(_userId, { pick_texts = this.settings.pick_texts, texts_to_me = this.settings.texts_to_me }) {
        Object.assign(this.settings, { pick_texts, texts_to_me });
        return { available: true, pick_texts, texts_to_me };
    },
});
const asking = { ask_pick_texts: true, pick_text_example: EXAMPLE };

test("it is asked only when the server says so and sends the example", async (t) => {
    globalThis.document = { createElement: () => ({ dataset: {} }), head: { append() {} } };
    t.after(() => { delete globalThis.document; });
    const cases = [[{}, false], [{ ask_pick_texts: false, pick_text_example: EXAMPLE }, false], [{ ask_pick_texts: true, pick_text_example: null }, false],
        [{ ...asking, available: false }, false], [asking, true]];
    for (const [index, [settings, expected]] of cases.entries()) {
        const userId = `asked-${index}`;
        assert.equal(due(userId), false, "never before the answer is here");
        await prepare({ api: server(settings), userId });
        assert.equal(due(userId), expected, JSON.stringify(settings));
    }
    // Somebody else on this browser is never asked on another account's answer.
    assert.equal(due("another"), false);
});

test("an account with nothing to ask is read once, and a choice made in Privacy is the answer", async () => {
    const quiet = server({});
    await prepare({ api: quiet, userId: "quiet" });
    await prepare({ api: quiet, userId: "quiet" });
    assert.equal(quiet.reads, 1);

    const api = server(asking);
    await readTextSettings(api, "privacy");
    await saveTextSettings(api, "privacy", { texts_to_me: true });
    assert.equal(due("privacy"), true);
    await saveTextSettings(api, "privacy", { pick_texts: true });
    assert.equal(due("privacy"), false);
    assert.equal(knownTextSettings("privacy").pick_texts, true);
});

test("a failed save changes nothing here", async () => {
    const api = server(asking);
    await readTextSettings(api, "failing");
    api.setTextSettings = async () => { throw new Error("offline"); };
    await assert.rejects(saveTextSettings(api, "failing", { pick_texts: true }));
    assert.equal(knownTextSettings("failing").pick_texts, false);
    assert.equal(due("failing"), true);
});

test("a read never brings back the value from before a save", async () => {
    const api = server(asking);
    const get = api.getTextSettings.bind(api);
    let release;
    api.getTextSettings = async () => {
        const settings = await get();
        if (api.reads === 1) await new Promise((resolve) => { release = resolve; });
        return settings;
    };
    const read = readTextSettings(api, "racing");
    await new Promise((resolve) => setImmediate(resolve));
    const save = saveTextSettings(api, "racing", { pick_texts: true });
    assert.equal(knownTextSettings("racing"), null, "not shown as saved while it is on its way");
    release();
    assert.equal((await read).pick_texts, true);
    await save;
    assert.equal(knownTextSettings("racing").pick_texts, true);
});
