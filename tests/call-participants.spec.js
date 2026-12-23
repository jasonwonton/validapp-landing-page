import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const viewer = "11111111-1111-4111-8111-111111111111";
const maya = "22222222-2222-4222-8222-222222222222";
const noah = "33333333-3333-4333-8333-333333333333";
const callId = "44444444-4444-4444-8444-444444444444";
const secondCall = "55555555-5555-4555-8555-555555555555";
const roster = page => page.getByRole("dialog", { name: /Participants|Connected people/i });
const writes = page => page.evaluate(() => window.callActions);
const connected = page => expect(page.locator("[data-call-status]")).toHaveText("Connected");
const remove = page => page.getByRole("button", { name: /^Remove( from call| Maya.*)?$/i });
const confirmation = page => page.getByRole("dialog", { name: "Remove Maya?" });

// Audio-only variant of calls.spec.js's FakeRoom. No media permission,
// signaling, account update, moderator request or actual call leaves the page.
async function joinGroup(page, { host = true, theme = "light" } = {}) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1");
    await page.evaluate(async ({ path, host, viewer, maya, noah, callId }) => {
        const { createCallsController } = await import(path);
        const log = window.callActions = [];
        const person = (identity, name) => ({ identity, name, sid: "sid-" + name, isMicrophoneEnabled: true, isCameraEnabled: false, trackPublications: new Map() });
        class FakeRoom {
            constructor() {
                window.callRoom = this;
                this.handlers = new Map();
                this.localParticipant = { ...person(viewer, "You"), setMicrophoneEnabled: async () => {} };
                this.remoteParticipants = new Map([[maya, person(maya, "Maya")], [noah, person(noah, "Noah")]]);
            }
            on(event, listener) { this.handlers.set(event, listener); return this; }
            async connect() {}
            async startAudio() {}
            async disconnect() { this.disconnected = true; }
        }
        const RoomEvent = Object.fromEntries(["TrackSubscribed", "TrackUnsubscribed", "TrackMuted", "TrackUnmuted",
            "LocalTrackPublished", "LocalTrackUnpublished", "ParticipantConnected", "ParticipantDisconnected",
            "Reconnecting", "Reconnected", "Disconnected", "ActiveSpeakersChanged"].map(event => [event, event]));
        window.__VALID_LIVEKIT_LOADER__ = async () => ({ Room: FakeRoom, RoomEvent });
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
        } });
        const chat = { id: "66666666-6666-4666-8666-666666666666", display_name: "Weekend Crew", accepted_count: 3 };
        const call = window.groupCall = {
            id: callId, chat_id: chat.id, initiated_by_user_id: host ? viewer : maya, media_type: "audio",
            caller_name: "Weekend Crew", state: "active", viewer_invitation_state: host ? "accepted" : "invited",
        };
        const api = window.callAPI = {
            user: { id: viewer }, sessionRevision: 1,
            startCall: async () => ({ ...call }),
            getCall: async () => ({ ...call }),
            acceptCall: async () => { call.viewer_invitation_state = "accepted"; return { ...call }; },
            joinCall: async () => ({ call: { ...call }, server_url: "wss://livekit.test", access_token: "test", room_name: call.id }),
            removeCallParticipant: async (owner, id, target) => {
                log.push(["remove", owner, id, target]);
                const response = { ...call };
                if (window.delayRemoval) {
                    await new Promise(resolve => { window.completeRemoval = resolve; });
                    response.state = "ended";
                }
                return response;
            },
        };
        for (const method of ["blockUser", "reportUser", "leaveCall", "endCall", "declineCall"]) {
            api[method] = async (owner, target) => {
                log.push([method, owner, target]);
                return { ...call, state: "ended" };
            };
        }
        const calls = window.groupCalls = createCallsController({
            api, getUser: () => api.user, getConfig: () => ({ enable_calls: true, enable_web_calls: true }),
            showToast() {}, onCallChanged() {},
        });
        window.startGroup = id => { call.id = id; return calls.start("audio", chat); };
        if (host) await window.startGroup(callId);
        else await calls.open(callId, { answer: true });
    }, { path: modulePath("calls/index.js"), host, viewer, maya, noah, callId });
    await connected(page);
    await page.getByRole("button", { name: /Participants/i }).click();
    await expect(roster(page)).toBeVisible();
}

async function mayaActions(page) {
    const more = roster(page).getByRole("button", { name: /More actions for Maya/i });
    if (await more.count()) await more.click();
}

for (const theme of ["light", "dark"]) {
    test("joined group lists connected people with no self actions in " + theme, async ({ page }, info) => {
        await joinGroup(page, { theme });
        await expect(roster(page)).toContainText("Maya");
        await expect(roster(page)).toContainText("Noah");
        await expect(roster(page).getByText("You", { exact: true })).toBeVisible({ timeout: 700 });
        await expect(roster(page).getByRole("button", { name: "More actions for You" })).toHaveCount(0);
        const exit = roster(page).getByRole("button", { name: "Leave call" });
        expect((await exit.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await page.screenshot({ path: info.outputPath("participants-" + theme + ".png"), animations: "disabled", scale: "css" });
        await page.evaluate(id => {
            window.callRoom.remoteParticipants.delete(id);
            window.callRoom.handlers.get("ParticipantDisconnected")();
        }, noah);
        await expect(roster(page)).not.toContainText("Noah");
        await expect(roster(page)).toContainText("Maya");
        expect(await writes(page)).toEqual([]);
    });
}

test("only the host can remove participants", async ({ page }) => {
    await joinGroup(page, { host: false });
    await mayaActions(page);
    await expect(page.getByRole("button", { name: /^Block( Maya)?$/i }).first()).toBeVisible();
    await expect(remove(page)).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
});

test("cancel leaves the room untouched and confirmed removal targets exactly one remote identity", async ({ page }) => {
    await joinGroup(page);
    await mayaActions(page);
    await remove(page).first().click();
    await confirmation(page).getByRole("button", { name: "Cancel" }).click();
    await connected(page);
    expect(await writes(page)).toEqual([]);
    await mayaActions(page);
    await remove(page).first().click();
    await confirmation(page).getByRole("button", { name: /^Remove/ }).click();
    await expect.poll(() => writes(page)).toEqual([["remove", viewer, callId, maya]]);
    await connected(page);
});

test("late removal for the previous room cannot finish the replacement call", async ({ page }) => {
    await joinGroup(page);
    await page.evaluate(() => { window.delayRemoval = true; });
    await mayaActions(page);
    await remove(page).first().click();
    await confirmation(page).getByRole("button", { name: /^Remove/ }).click();
    await page.waitForFunction(() => !!window.completeRemoval);
    await page.evaluate(async id => {
        await window.groupCalls.beforeSessionEnd();
        await window.startGroup(id);
        window.completeRemoval();
        await new Promise(requestAnimationFrame);
    }, secondCall);
    await connected(page);
    await expect(roster(page)).toHaveCount(0);
    expect(await page.evaluate(() => Boolean(window.callRoom.disconnected))).toBe(false);
    expect(await writes(page)).toEqual([["remove", viewer, callId, maya], ["leaveCall", viewer, callId]]);
});

for (const action of ["Block", "Report"]) {
    test("cancelling " + action + " keeps the group call connected", async ({ page }) => {
        await joinGroup(page, { host: false });
        await mayaActions(page);
        await page.getByRole("button", { name: new RegExp("^" + action + "( Maya)?$") }).first().click();
        const dialog = page.getByRole("dialog", { name: new RegExp("^" + action + " Maya") });
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(dialog).toBeHidden();
        await connected(page);
        expect(await writes(page)).toEqual([]);
    });
}

for (const action of ["Block", "Report"]) {
    test(action + " acts on a single connected person and leaves only after confirmation", async ({ page }) => {
        await joinGroup(page, { host: false });
        await mayaActions(page);
        await roster(page).getByRole("button", { name: action, exact: true }).click();
        expect(await writes(page)).toEqual([]);
        if (action === "Report") {
            await page.getByRole("button", { name: "Pretending to be someone" }).click();
            await page.getByRole("button", { name: "Report & Block" }).click();
        } else {
            await page.getByRole("dialog", { name: "Block Maya?" }).getByRole("button", { name: "Block", exact: true }).click();
        }
        await expect.poll(() => writes(page)).toEqual([[action === "Report" ? "reportUser" : "blockUser", viewer, maya], ["leaveCall", viewer, callId]]);
        await expect(roster(page)).toHaveCount(0);
    });
}

test("a remote disconnect dismisses the open confirmation and never retargets the next row", async ({ page }) => {
    await joinGroup(page);
    await mayaActions(page);
    await remove(page).first().click();
    await expect(confirmation(page)).toBeVisible();
    await page.evaluate(id => {
        window.callRoom.remoteParticipants.delete(id);
        window.callRoom.handlers.get("ParticipantDisconnected")();
    }, maya);
    await expect(confirmation(page)).toHaveCount(0);
    await expect(roster(page)).not.toContainText("Maya");
    await expect(roster(page)).toContainText("Noah");
    expect(await writes(page)).toEqual([]);
});

test("a rejected removal allows retry without disconnecting anyone", async ({ page }) => {
    await joinGroup(page);
    await page.evaluate(() => {
        window.callAPI.removeCallParticipant = async () => { throw new Error("Not allowed"); };
    });
    await mayaActions(page);
    await remove(page).first().click();
    await confirmation(page).getByRole("button", { name: /^Remove/ }).click();
    await expect(roster(page).getByRole("status")).toContainText("Try again");
    await expect(roster(page)).toContainText("Maya");
    await connected(page);
    expect(await writes(page)).toEqual([]);
});

test("the API sends removal to the call participant route with no body", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const result = await page.evaluate(async path => {
        // Like the invite contract tests, identify the adapter by its
        // methods because the release bundle renames the class export.
        const ValidAPI = Object.values(await import(path)).find(value =>
            typeof value?.prototype?.removeCallParticipant === "function" && typeof value.prototype.joinCall === "function");
        if (!ValidAPI) throw new Error("Participant API missing from the tested build");
        const api = Object.create(ValidAPI.prototype);
        api.request = async (url, options) => ({ url, ...options });
        return api.removeCallParticipant("viewer", "room", "target");
    }, modulePath("api.js"));
    expect(result).toEqual({ url: "/users/viewer/calls/room/participants/target", method: "DELETE" });
});

test("a submitted report that succeeds after the target leaves still closes the original call", async ({ page }) => {
    await joinGroup(page);
    await page.evaluate(() => {
        const send = window.callAPI.reportUser;
        window.callAPI.reportUser = async (...args) => {
            await new Promise(resolve => { window.finishReport = resolve; });
            return send(...args);
        };
    });
    await mayaActions(page);
    await roster(page).getByRole("button", { name: "Report" }).click();
    await page.getByRole("button", { name: "Pretending to be someone" }).click();
    await page.getByRole("button", { name: "Report & Block" }).click();
    await page.waitForFunction(() => !!window.finishReport);
    await page.evaluate(id => {
        window.callRoom.remoteParticipants.delete(id);
        window.callRoom.handlers.get("ParticipantDisconnected")();
        window.finishReport();
    }, maya);
    await expect.poll(() => writes(page), { timeout: 1300 }).toEqual([["reportUser", viewer, maya], ["leaveCall", viewer, callId]]);
    await expect(roster(page)).toHaveCount(0);
});

test("connected count and mic, camera and speaking labels track live media without moving focus", async ({ page }) => {
    await joinGroup(page);
    const count = page.locator("[data-call-people]");
    await expect(count).toHaveAccessibleName(/3 connected/, { timeout: 700 });
    const more = roster(page).getByRole("button", { name: "More actions for Maya" });
    await more.focus();
    await page.evaluate(id => {
        const room = window.callRoom;
        room.remoteParticipants.get(id).isSpeaking = true;
        room.handlers.get("ActiveSpeakersChanged")();
    }, maya);
    await expect(roster(page)).toContainText("Speaking");
    await expect(more).toBeFocused();
    await page.evaluate(id => {
        const room = window.callRoom;
        Object.assign(room.remoteParticipants.get(id), { isSpeaking: false, isMicrophoneEnabled: false, isCameraEnabled: true });
        room.handlers.get("TrackMuted")();
    }, maya);
    await expect(roster(page)).toContainText("Muted · Camera on");
    await expect(roster(page)).not.toContainText("Speaking");
    await expect(more).toBeFocused();
    await roster(page).getByRole("button", { name: "Leave call" }).click();
    await expect.poll(() => writes(page)).toEqual([["leaveCall", viewer, callId]]);
});

test("room SIDs and unrecognized identities can never be used for a safety action", async ({ page }) => {
    await joinGroup(page);
    await page.evaluate(() => {
        const room = window.callRoom;
        const person = { identity: "unverified", sid: "99999999-9999-4999-8999-999999999999", name: "A & B", trackPublications: new Map() };
        room.remoteParticipants.set(person.identity, person);
        room.handlers.get("ParticipantConnected")();
    });
    await expect(roster(page)).toContainText("A & B");
    await expect(roster(page).getByRole("button", { name: /More actions/ })).toHaveCount(2);
    await roster(page).getByRole("button", { name: "Done" }).click();
    await connected(page);
    expect(await writes(page)).toEqual([]);
});

test("the server can end the call on removal without a duplicate leave", async ({ page }) => {
    await joinGroup(page);
    await page.evaluate(() => { window.delayRemoval = true; });
    await mayaActions(page);
    await remove(page).first().click();
    await confirmation(page).getByRole("button", { name: /^Remove/ }).click();
    await page.waitForFunction(() => !!window.completeRemoval);
    await page.evaluate(() => window.completeRemoval());
    await expect(roster(page)).toHaveCount(0);
    await expect(page.locator("dialog.call-overlay")).toBeHidden();
    expect(await writes(page)).toEqual([["remove", viewer, callId, maya]]);
});

test("an account change while disconnecting cannot leave as the replacement user", async ({ page }) => {
    await joinGroup(page);
    await page.evaluate(() => {
        window.callRoom.disconnect = async () => {
            window.callAPI.sessionRevision++;
            window.callAPI.user.id = "another-user";
        };
    });
    await roster(page).getByRole("button", { name: "Leave call" }).click();
    await expect(page.locator("dialog.call-overlay")).toBeHidden();
    expect(await writes(page)).toEqual([]);
});

test("on a narrow screen the person menu keeps all three actions reachable", async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await joinGroup(page, { theme: "dark" });
    await mayaActions(page);
    const sheet = roster(page);
    for (const name of ["Report", "Block", "Remove from call"]) {
        const button = sheet.getByRole("button", { name, exact: true });
        await expect(button).toBeVisible();
        expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    expect(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("participant-menu-dark.png"), scale: "css", animations: "disabled" });
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toHaveCount(0);
    await connected(page);
    expect(await writes(page)).toEqual([]);
});
