import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
    COPY, STORAGE_KEY, THEMES, askMeCardShown, canShareTurningOn, headlineSize, isDue, isRestricted, isShown,
    markShown, mayBeDue, nextTheme, promptPercent, rolloutPercentile,
} from "../../app/asks/prompt-model.js";

function memoryStorage() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}

/** AccountRolloutBucket.percentile, written out from the Swift. */
function swiftPercentile(userId, namespace) {
    const digest = createHash("sha256").update(`${namespace}:${userId.toLowerCase()}`).digest();
    return digest.readUInt32BE(0) % 100;
}

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 17, 10, 0).getTime();

test("the iPhone's words", () => {
    assert.equal(COPY.title, "What would people ask you?");
    assert.equal(COPY.detail, "Post your link to your Story. Friends send you anonymous messages.");
    assert.equal(COPY.storyTitle("instagram"), "Instagram Story");
    assert.equal(COPY.storyTitle("snapchat"), "Snapchat Story");
    assert.equal(COPY.switchPrompt("3 words to describe me"), "3 words to describe me. Switch prompt");
    assert.equal(COPY.updateFailedTitle, "Couldn't update Ask Me");
});

test("the prompts switch in AskPromptTheme order and wrap; long ones draw smaller", () => {
    assert.deepEqual(THEMES.map((theme) => theme.headline), [
        "send me anonymous messages", "be honest, first impression of me?", "3 words to describe me",
        "who do u ship me with?", "say something u never told me",
    ]);
    assert.equal(nextTheme(0), 1);
    assert.equal(nextTheme(4), 0);
    assert.equal(headlineSize("send me anonymous messages"), 34);
    assert.equal(headlineSize("be honest, first impression of me?"), 28);
});

test("the rollout bucket is AccountRolloutBucket's (SHA-256 prefix, big-endian, mod 100)", async () => {
    for (const id of ["0b7f1a8e-3c2d-4e5f-8a9b-1c2d3e4f5a6b", "FFFFFFFF-0000-4000-8000-000000000001", "demo-user"]) {
        assert.equal(await rolloutPercentile(id), swiftPercentile(id, "ask-me-prompt"));
        assert.equal(await rolloutPercentile(id.toUpperCase()), await rolloutPercentile(id.toLowerCase()));
    }
});

test("due: the card shows, the account is in the share, signed up before today, not shown here", async () => {
    const storage = memoryStorage();
    const base = { userId: "0b7f1a8e-3c2d-4e5f-8a9b-1c2d3e4f5a6b", now: NOW, config: {}, storage };
    assert.equal(await isDue({ ...base, createdAt: new Date(NOW - DAY).toISOString() }), true);
    // Earlier the same day (this device's calendar): not yet.
    assert.equal(await isDue({ ...base, createdAt: new Date(new Date(NOW).setHours(0, 5)).toISOString() }), false);
    assert.equal(await isDue({ ...base, createdAt: null }), false);
    assert.equal(await isDue({ ...base, createdAt: new Date(NOW - DAY).toISOString(), config: { enable_ngl_link: false } }), false);
    assert.equal(await isDue({ ...base, createdAt: new Date(NOW - DAY).toISOString(), config: { for_you_enabled: false } }), false);
    assert.equal(await isDue({ ...base, createdAt: new Date(NOW - DAY).toISOString(), config: { ask_me_prompt_percent: 0 } }), false);
    const bucket = await rolloutPercentile(base.userId);
    assert.equal(await isDue({ ...base, createdAt: new Date(NOW - DAY).toISOString(), config: { ask_me_prompt_percent: bucket } }), false);
    assert.equal(await isDue({ ...base, createdAt: new Date(NOW - DAY).toISOString(), config: { ask_me_prompt_percent: bucket + 1 } }), true);
    markShown(storage, base.userId.toUpperCase());
    assert.equal(isShown(storage, base.userId), true);
    assert.equal(mayBeDue({ ...base, createdAt: new Date(NOW - DAY).toISOString() }), false);
    markShown(storage, base.userId);
    assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)), [base.userId]);
});

test("config defaults: the card shows unless a switch is off; the share is 100 unless set", () => {
    assert.equal(askMeCardShown({}), true);
    assert.equal(askMeCardShown({ enable_ngl_link: true, for_you_enabled: true }), true);
    assert.equal(promptPercent({}), 100);
    assert.equal(promptPercent({ ask_me_prompt_percent: 25 }), 25);
    // A null value falls back to 100, as AppConfigValues does (`?? 100`).
    assert.equal(promptPercent({ ask_me_prompt_percent: null }), 100);
    assert.equal(promptPercent({ ask_me_prompt_percent: 0 }), 0);
});

test("Story buttons need the link and access loaded, unrestricted, and nothing in flight", () => {
    const link = { is_active: false };
    const allowed = { status: "allowed" };
    assert.equal(canShareTurningOn({ link, access: allowed, busy: null }), true);
    assert.equal(canShareTurningOn({ link: null, access: allowed, busy: null }), false);
    assert.equal(canShareTurningOn({ link, access: null, busy: null }), false);
    assert.equal(canShareTurningOn({ link, access: { status: "timed_out" }, busy: null }), false);
    assert.equal(canShareTurningOn({ link, access: allowed, busy: "instagram" }), false);
    assert.equal(isRestricted({ status: "warned" }), true);
    assert.equal(isRestricted(null), false);
});

test("a storage that throws or holds junk is treated as empty", () => {
    const broken = { getItem: () => "{not json", setItem: () => { throw new Error("quota"); } };
    assert.equal(isShown(broken, "a"), false);
    assert.doesNotThrow(() => markShown(broken, "a"));
    assert.equal(isShown(null, "a"), false);
});
