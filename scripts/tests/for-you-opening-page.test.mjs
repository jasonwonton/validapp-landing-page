import assert from "node:assert/strict";
import test from "node:test";
import { COUNT_WAIT_MS, RETURN_AFTER_MS, createOpeningPage, nextShown } from "../../app/for-you/opening-page.js";

function setup(t) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const saved = new Map();
    const world = { unread: 0, atRest: true, time: 0, opened: 0 };
    const page = createOpeningPage({
        unread: () => world.unread, userId: () => "me", atRest: () => world.atRest, now: () => world.time,
        openFeed: () => { world.opened += 1; world.atRest = false; },
        storage: () => ({ getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }),
    });
    return { page, world, count(value) { world.unread = value; page.unreadChanged(); } };
}

test("the launch turns to the Feed when something new arrives, and not again for what it showed", (t) => {
    const { page, world, count } = setup(t);
    page.launched();
    assert.equal(world.opened, 0);
    count(3);
    assert.equal(world.opened, 1);
    page.feedShown(true);
    page.feedShown(false);
    world.atRest = true;
    page.launched();
    count(3);
    assert.equal(world.opened, 1, "an unread count already shown never turns the tab again");
    count(4);
    assert.equal(world.opened, 2);
});

test("a post on screen, the wait running out, or another screen keeps For You", (t) => {
    const { page, world, count } = setup(t);
    page.launched();
    page.postShown();
    count(1);
    count(0);
    page.launched();
    world.atRest = false;
    count(1);
    world.atRest = true;
    count(2);
    assert.equal(world.opened, 0);
    count(0);
    page.launched();
    t.mock.timers.tick(COUNT_WAIT_MS);
    count(2);
    assert.equal(world.opened, 0);
});

test("only a return after ten minutes opens again", (t) => {
    const { page, world, count } = setup(t);
    count(2);
    page.left();
    world.time = RETURN_AFTER_MS - 1;
    page.returned();
    assert.equal(world.opened, 0);
    page.left();
    world.time += RETURN_AFTER_MS;
    page.returned();
    assert.equal(world.opened, 1);
});

test("off the Feed the shown count only falls", () => {
    assert.equal(nextShown({ shown: 5, unread: 7, previous: 5, feedOnScreen: false }), 5);
    assert.equal(nextShown({ shown: 5, unread: 2, previous: 5, feedOnScreen: false }), 2);
    assert.equal(nextShown({ shown: 5, unread: 0, previous: null, feedOnScreen: false }), 5);
    assert.equal(nextShown({ shown: 5, unread: 7, previous: 5, feedOnScreen: true }), 7);
});
