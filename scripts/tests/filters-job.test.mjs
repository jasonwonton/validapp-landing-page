import test from "node:test";
import assert from "node:assert/strict";
import { DailyLimitReached } from "../../app/filters/api.js";
import { createFilterJob, FAILED_ASKS, instruction, isMaking, isPictureRefused, makingProgress, NOT_CREATED, POLL_MS, WAIT_LIMIT_MS } from "../../app/filters/job.js";

globalThis.location ||= new URL("https://validapp.lol/app/");
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const FILTER = { id: "f1", name: "Moon moths", minimumRenderer: 1, artURL: null, recipe: { render_mode: "live_recipe", schema_version: 6, renderer_kind: "generic", asset_parts: [], asset_status: "none" } };
const failure = (status, message = "no") => Object.assign(new Error(message), { name: "APIError", status });
const running = { status: "running", filter: null, progress: null, error: null, refusalKind: null, refusalReason: null };

/** The disk of one browser: kept across "reloads", which are new jobs over the same one. */
function disk() {
    const kept = { job: null, picture: null };
    return {
        kept,
        read: () => kept.job && { ...JSON.parse(kept.job), filter: null, progress: null },
        write: (job) => { const { filter, progress, resumed, ...rest } = job; kept.job = JSON.stringify(rest); },
        clear() { kept.job = null; kept.picture = null; },
        readPicture: async () => kept.picture,
        writePicture: async (picture) => { kept.picture = picture; },
    };
}
/** A server that keeps requests by their id, as the real one does. */
function server({ answers = [running] } = {}) {
    const state = { requests: new Map(), sent: [], asked: 0, cancelled: [], tries: 3, answers, lose: 0, createError: null, jobError: null, cancelState: "failed" };
    return {
        state,
        async create(request) {
            state.sent.push(request);
            if (state.createError) throw state.createError;
            if (!state.requests.has(request.requestId)) { state.tries -= 1; state.requests.set(request.requestId, `job-${state.requests.size + 1}`); }
            if (state.lose-- > 0) throw failure(0, "Could not reach Valid.");
            return { jobId: state.requests.get(request.requestId), preview: null, remaining: state.tries };
        },
        async job() {
            state.asked += 1;
            if (state.jobError) throw state.jobError;
            return state.answers.length > 1 ? state.answers.shift() : state.answers[0];
        },
        async cancelJob(jobId) { state.cancelled.push(jobId); return state.cancelState; },
    };
}
function setup({ api = server(), store = disk(), page } = {}) {
    const clock = { now: 1_000_000, waits: [] };
    let ids = 0;
    const limits = [], job = createFilterJob({
        api, store, page, now: () => clock.now, newId: () => `request-${++ids}-${Math.random()}`,
        sleep: (ms) => new Promise((resolve) => clock.waits.push({ ms, resolve })), onLimit: (allowance) => limits.push(allowance),
    });
    const tick = async (ms) => { clock.now += ms ?? POLL_MS; const waits = clock.waits.splice(0); waits.forEach((wait) => wait.resolve()); await settle(); };
    return { api, store, clock, job, tick, limits };
}
const ready = { ...running, status: "ready", filter: FILTER };

test("words go out once and the filter comes back", async () => {
    const { api, job, tick, clock } = setup({ api: server({ answers: [{ ...running, status: "queued" }, running, ready] }) });
    const phases = [];
    job.subscribe((now) => phases.push(now && `${now.phase}:${now.status}`));
    assert.equal(job.begin({ idea: " Moon moths ", detail: "Open your mouth to spread the wings." }), true);
    await settle();
    assert.equal(api.state.sent[0].prompt, "Moon moths. Open your mouth to spread the wings.");
    assert.equal(clock.waits[0].ms, 3000, "asks every 3 seconds");
    assert.equal(makingProgress(job.current), 0.12);
    await tick();
    assert.equal(makingProgress(job.current), 0.30);
    await tick();
    assert.equal(job.current.phase, "ready");
    assert.equal(job.current.filter.id, "f1");
    assert.equal(api.state.sent.length, 1);
    assert.deepEqual([...new Set(phases)], ["making:null", "making:queued", "making:running", "ready:running"]);
});

test("a double tap starts one job", async () => {
    const { api, job } = setup();
    assert.equal(job.begin({ idea: "Tiny stars" }), true);
    assert.equal(job.begin({ idea: "Tiny stars" }), false);
    await settle();
    assert.equal(job.begin({ idea: "Another" }), false);
    assert.equal(api.state.sent.length, 1);
    assert.equal(api.state.tries, 2);
});

test("a lost answer is asked for again under the same id and spends one try", async () => {
    const api = server();
    api.state.lose = 1;
    const { job } = setup({ api });
    job.begin({ idea: "Tiny stars" });
    await settle();
    assert.equal(job.current.phase, "offline");
    assert.equal(job.current.jobId, null);
    assert.equal(makingProgress(job.current), 0.04);
    job.check();
    job.check();
    await settle();
    assert.equal(job.current.phase, "making");
    assert.equal(job.current.jobId, "job-1");
    assert.equal(new Set(api.state.sent.map((request) => request.requestId)).size, 1);
    assert.equal(api.state.tries, 2);
});

test("the request is kept before it is sent, so a reload after a lost answer uses the same id", async () => {
    const api = server(), store = disk();
    api.state.lose = 1;
    const first = setup({ api, store });
    first.job.begin({ idea: "Tiny stars" });
    assert.ok(JSON.parse(store.kept.job).requestId, "kept in the same moment as the tap");
    await settle();
    const second = setup({ api, store });
    assert.equal(second.job.resume().idea, "Tiny stars");
    await settle();
    assert.equal(second.job.current.jobId, "job-1");
    assert.equal(api.state.sent[1].requestId, api.state.sent[0].requestId);
    assert.equal(api.state.tries, 2);
});

test("a reload while it draws picks the same job up and sends nothing", async () => {
    const api = server(), store = disk(), first = setup({ api, store });
    first.job.begin({ idea: "Tiny stars" });
    await settle();
    api.state.answers = [ready];
    const second = setup({ api, store });
    second.job.resume();
    await settle();
    assert.equal(second.job.current.phase, "ready");
    assert.equal(api.state.sent.length, 1);
    second.job.clear();
    assert.equal(store.kept.job, null);
    assert.equal(setup({ api, store }).job.resume(), null);
});

test("a picture is kept with its request and goes again byte for byte", async () => {
    const api = server(), store = disk(), picture = new Blob(["jpeg"], { type: "image/jpeg" });
    api.state.lose = 1;
    setup({ api, store }).job.begin({ picture, cutout: true, look: { lookId: "l1", kind: "wear" } });
    await settle();
    const second = setup({ api, store });
    second.job.resume();
    await settle();
    assert.equal(api.state.sent[1].picture, picture);
    assert.deepEqual(api.state.sent[1].look, { lookId: "l1", kind: "wear" });
    assert.equal(api.state.sent[1].cutout, true);
    assert.equal(api.state.tries, 2);
});

test("only its colors carries neither the yes nor the look", async () => {
    const { api, job } = setup();
    job.begin({ picture: new Blob(["jpeg"]), cutout: false, look: { lookId: "l1", kind: "wear" } });
    await settle();
    assert.equal(api.state.sent[0].cutout, false);
    assert.equal(api.state.sent[0].look, null);
});

test("a picture that is gone after a reload is said, never sent without it", async () => {
    const api = server(), store = disk();
    api.state.lose = 1;
    setup({ api, store }).job.begin({ picture: new Blob(["jpeg"]), cutout: true });
    await settle();
    store.kept.picture = null;
    const second = setup({ api, store });
    second.job.resume();
    await settle();
    assert.equal(second.job.current.phase, "failed");
    assert.equal(second.job.current.failure, "That picture couldn’t open. Choose another.");
    assert.equal(api.state.sent.length, 1);
});

test("signing out during a job stops asking and leaves nothing", async () => {
    const { api, store, job, tick } = setup();
    job.begin({ idea: "Tiny stars", picture: new Blob(["jpeg"]) });
    await settle();
    const asked = api.state.asked;
    job.signOut();
    assert.equal(job.current, null);
    assert.equal(store.kept.job, null);
    assert.equal(store.kept.picture, null);
    await tick();
    await tick();
    assert.equal(api.state.asked, asked);
});

test("signing out while the request is out keeps nothing of its answer", async () => {
    const api = server(), create = api.create.bind(api);
    let answer;
    api.create = (request) => new Promise((resolve) => { answer = () => resolve(create(request)); });
    const { store, job } = setup({ api });
    job.begin({ idea: "Tiny stars" });
    await settle();
    job.signOut();
    answer();
    await settle();
    assert.equal(job.current, null);
    assert.equal(store.kept.job, null);
    assert.equal(api.state.asked, 0);
});

test("after 6 minutes it is still drawing, and checking again waits afresh", async () => {
    const { api, job, tick } = setup();
    job.begin({ idea: "Tiny stars" });
    await settle();
    await tick(WAIT_LIMIT_MS - 1);
    assert.equal(job.current.phase, "making");
    await tick(1);
    assert.equal(job.current.phase, "stalled");
    assert.equal(isMaking(job.current), true);
    assert.equal(job.begin({ idea: "Another" }), false);
    api.state.answers = [ready];
    job.check();
    await settle();
    assert.equal(job.current.phase, "ready");
    assert.equal(api.state.sent.length, 1);
});

test("stop ends it on the server, and one that had finished goes on instead", async () => {
    const one = setup();
    one.job.begin({ idea: "Tiny stars" });
    await settle();
    const [first, second] = await Promise.all([one.job.cancel(), one.job.cancel()]);
    assert.deepEqual([first, second], [true, true]);
    assert.deepEqual(one.api.state.cancelled, ["job-1"]);
    assert.equal(one.job.current, null);
    assert.equal(one.store.kept.job, null);

    const two = setup();
    two.job.begin({ idea: "Tiny stars" });
    await settle();
    two.api.state.cancelState = "ready";
    two.api.state.answers = [ready];
    assert.equal(await two.job.cancel(), false);
    await settle();
    assert.equal(two.job.current.phase, "ready");
});

test("stop while the request is out ends its job once the server names it", async () => {
    const api = server(), create = api.create.bind(api);
    let answer;
    api.create = (request) => new Promise((resolve) => { answer = () => resolve(create(request)); });
    const { job } = setup({ api });
    job.begin({ idea: "Tiny stars" });
    await settle();
    assert.equal(await job.cancel(), true);
    assert.equal(job.current, null);
    answer();
    await settle();
    assert.deepEqual(api.state.cancelled, ["job-1"]);
    assert.equal(job.current, null);
});

test("a stop the server couldn't take leaves the job drawing", async () => {
    const { api, job } = setup();
    job.begin({ idea: "Tiny stars" });
    await settle();
    api.cancelJob = async () => { throw failure(0); };
    await assert.rejects(job.cancel());
    assert.equal(job.current.phase, "making");
});

test("a few lost questions don't end the wait; a run of them can't connect", async () => {
    const { api, job, tick } = setup();
    job.begin({ idea: "Tiny stars" });
    await settle();
    api.state.jobError = failure(0);
    for (let i = 1; i < FAILED_ASKS; i++) await tick();
    assert.equal(job.current.phase, "making");
    api.state.jobError = null;
    await tick();
    api.state.jobError = failure(503);
    for (let i = 0; i < FAILED_ASKS; i++) await tick();
    assert.equal(job.current.phase, "offline");
    api.state.jobError = null;
    job.check();
    await settle();
    assert.equal(job.current.phase, "making");
    assert.equal(api.state.sent.length, 1);
});

test("a hidden page asks nothing and asks at once when it is back", async () => {
    let hidden = false, show;
    const { api, job, tick } = setup({ page: { hidden: () => hidden, shown: () => new Promise((resolve) => { show = resolve; }) } });
    job.begin({ idea: "Tiny stars" });
    await settle();
    hidden = true;
    const asked = api.state.asked;
    await tick();
    await tick(WAIT_LIMIT_MS * 2);
    assert.equal(api.state.asked, asked);
    hidden = false;
    show();
    await settle();
    assert.equal(api.state.asked, asked + 1);
    assert.equal(job.current.phase, "making", "time away doesn't count toward the 6 minutes");
});

test("each refusal of a start says the server's words and keeps no try waiting", async () => {
    for (const [status, words] of [[422, "That filter isn't available. Try different words."], [404, "Not found here."], [422, "Leave contact info out of your filter. Try a color, a shape or something that moves."]]) {
        const { api, job } = setup();
        api.state.createError = failure(status, words);
        job.begin({ idea: "Tiny stars" });
        await settle();
        assert.equal(job.current.phase, "failed");
        assert.equal(job.current.failure, words);
        assert.equal(isPictureRefused(job.current), false);
        api.state.createError = null;
        assert.equal(job.begin({ idea: "Other words" }), true);
        await settle();
        assert.notEqual(api.state.sent[1].requestId, api.state.sent[0].requestId, "a new try is a new request");
    }
});

test("no tries left: nothing is kept and the limit is told", async () => {
    const { api, job, limits, store } = setup();
    api.state.createError = new DailyLimitReached({ requiresTry: true, dailyLimit: 3, remaining: 0 });
    job.begin({ idea: "Tiny stars" });
    await settle();
    assert.equal(job.current, null);
    assert.equal(store.kept.job, null);
    assert.equal(limits[0].dailyLimit, 3);
});

test("a server in trouble while starting may have the request: still drawing, and the same id again", async () => {
    const { api, job } = setup();
    api.state.createError = failure(503);
    job.begin({ idea: "Tiny stars" });
    await settle();
    assert.equal(job.current.phase, "stalled");
    api.state.createError = null;
    job.check();
    await settle();
    assert.equal(api.state.sent[1].requestId, api.state.sent[0].requestId);
});

test("a refused picture is the picture's refusal, with its reason", async () => {
    const refused = { ...running, status: "failed", error: "That filter isn't available. Try different words." };
    for (const [answer, picture] of [[{ ...refused, refusalKind: "picture", refusalReason: "real_person" }, true], [refused, true], [{ ...refused, refusalKind: "idea" }, false]]) {
        const { job } = setup({ api: server({ answers: [answer] }) });
        job.begin({ picture: new Blob(["jpeg"]), cutout: true });
        await settle();
        assert.equal(isPictureRefused(job.current), picture);
        assert.equal(job.current.refusalReason, answer.refusalReason ?? null);
    }
});

test("a finished filter this browser can't draw didn't finish; it is never put on", async () => {
    const hair = { ...FILTER, recipe: { ...FILTER.recipe, semantic_effects: [{ target: "hair" }] } };
    const { job } = setup({ api: server({ answers: [{ ...ready, filter: hair }] }) });
    job.begin({ idea: "Blue hair" });
    await settle();
    assert.equal(job.current.phase, "failed");
    assert.equal(job.current.failure, NOT_CREATED);
    assert.equal(job.current.filter, null);
});

test("a job the server no longer has is forgotten after a reload", async () => {
    const api = server(), store = disk();
    setup({ api, store }).job.begin({ idea: "Tiny stars" });
    await settle();
    api.state.jobError = failure(404);
    const second = setup({ api, store });
    second.job.resume();
    await settle();
    for (let i = 0; i < FAILED_ASKS; i++) await second.tick();
    assert.equal(second.job.current, null);
    assert.equal(store.kept.job, null);
});

test("another tab's filter is shown, not a second one started", async () => {
    const api = server(), store = disk();
    setup({ api, store }).job.begin({ idea: "Tiny stars" });
    await settle();
    const other = setup({ api, store });
    assert.equal(other.job.begin({ idea: "Another" }), false);
    await settle();
    assert.equal(other.job.current.idea, "Tiny stars");
    assert.equal(api.state.sent.length, 1);
});

test("the line moves only by real stages", () => {
    assert.equal(makingProgress({ phase: "making", jobId: "j", progress: { approved: 0, total: 3 } }), 0.5);
    assert.ok(Math.abs(makingProgress({ phase: "making", jobId: "j", progress: { approved: 3, total: 3 } }) - 0.96) < 1e-9);
    assert.ok(makingProgress({ phase: "making", jobId: "j", progress: { approved: 9, total: 3 } }) <= 0.96);
    assert.equal(makingProgress({ phase: "ready" }), 1);
    assert.equal(instruction("  a ", " "), "a");
});
