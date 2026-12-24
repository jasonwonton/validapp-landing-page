import assert from "node:assert/strict";
import { test } from "node:test";
import { addedPics, planCardMarkup } from "../../app/chat/plan-card.js";
import { promptTimes } from "../../app/chat/plan-prompt.js";

const at = new Date(2026, 11, 24, 18, 0).toISOString();
const plan = { id: "boba", chat_id: "chat", status: "active", activity: { label: "Get boba", emoji: "🧋" }, participants: [], participant_count: 2, when: { kind: "exact", at } };
const card = (hangout, extra = {}) => planCardMarkup({ plan, ...extra }, null, hangout);
const usual = () => false;

test("the prompt runs from 30 minutes before an exact time until that day ends (PlanMementoPromptPolicy.window)", () => {
    assert.deepEqual(promptTimes(plan), [new Date(2026, 11, 24, 17, 30).getTime(), new Date(2026, 11, 25).getTime()]);
    assert.equal(promptTimes({ ...plan, status: "cancelled" }), null);
    assert.equal(promptTimes({ ...plan, when: { kind: "after_school" } }), null);
    assert.equal(promptTimes({ ...plan, when: { kind: "exact" } }), null);
    assert.equal(promptTimes(null), null);
});

test("only the person's own pics for that plan count (ChatPlanTimeline.mementoCounts)", () => {
    const pic = (sender_user_id, plan_id, status = "active") => ({ sender_user_id, status, plan_memento: { plan_id } });
    assert.equal(addedPics([pic("me", "boba"), pic("me", "boba", "deleted"), pic("noah", "boba"), pic("me", "movie"), { sender_user_id: "me", status: "active" }], "boba", "me"), 1);
});

test("the card offers the Hangout, another pic, then says it is full (ChatPlanCardView.actions)", () => {
    assert.match(card({ pics: 0, explains: usual }), /📸 Add your pic to the Hangout when you're there[\s\S]*Figure out when[\s\S]*>Add to the Hangout</);
    assert.match(card({ pics: 0, explains: () => true }), /Everyone's pics from the plan go into one Hangout\.[\s\S]*aria-label="Got it"/);
    assert.match(card({ pics: 3, explains: usual }), />Add another</);
    assert.doesNotMatch(card({ pics: 3, explains: usual }), /📸|Everyone's pics/);
    assert.match(card({ pics: 20, explains: usual }), /In the Hangout/);
    assert.doesNotMatch(card({ pics: 20, explains: usual }), /data-chat-plan-action="hangout"/);
    assert.doesNotMatch(card(null), /Hangout/);
    // A suggested time takes the tip's line; a plan that ended has no buttons.
    const proposal = { id: "p", first_name: "Noah", when: { kind: "after_school" } };
    assert.doesNotMatch(card({ pics: 0, explains: usual }, { proposal }), /📸/);
    assert.doesNotMatch(planCardMarkup({ plan: { ...plan, status: "expired" } }, null, { pics: 0, explains: usual }), /<button/);
});
