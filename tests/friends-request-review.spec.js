import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const review = page => page.locator('[data-chat-screen="invite"]');
const profile = page => page.locator("#classmateProfileDialog");
const requests = page => page.locator("#friendsScreen");
const sender = (page, id = "classmate-3") => requests(page).locator(`[data-friends-request="${id}"] [data-friends-person]`);

async function openFriends(page, { mode = "", held = false, legacy = false, direct = false } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off&friends=" + mode);
    await page.evaluate(async ({ path, held, legacy, direct }) => {
        const { DemoAPI } = await import(path);
        const { getChats, getChat, getConfig, request } = DemoAPI.prototype;
        window.responses = [];
        DemoAPI.prototype.getConfig = async function (...args) {
            const data = await getConfig.apply(this, args);
            data.profile_redesign_enabled = true;
            window.flags = data;
            return data;
        };
        DemoAPI.prototype.getChat = async function (...args) {
            const data = await getChat.apply(this, args);
            if (!legacy && data.chat.id === "chat-wave") Object.assign(data.chat, {
                people_request: "added_you", people_request_messages_held: held, invitation_preview: "old wave",
            });
            return data;
        };
        DemoAPI.prototype.getChats = async function (...args) {
            window.viewer = this;
            const data = await getChats.apply(this, args);
            const wave = data.items.find(chat => chat.id === "chat-wave");
            if (!legacy && wave) Object.assign(wave, {
                people_request: "added_you", people_request_messages_held: held,
                invitation_preview: held ? "held message" : null,
            });
            return data;
        };
        DemoAPI.prototype.request = async function (url, options) {
            if (direct && url.endsWith("/people/requests/classmate-3/messages")) {
                window.previews = (window.previews || 0) + 1;
                return { chat_id:"chat-wave", held, messages:[
                    {sender_user_id:"classmate-3", room_sequence:1, created_at:"2026-12-21T20:00:00Z", kind:"text", body:held ? "held message" : "Hi there"},
                    {sender_user_id:"classmate-3", room_sequence:2, created_at:"2026-12-21T20:01:00Z", kind:"photo", media_url:"/private-photo.jpg"},
                ] };
            }
            if (!url.endsWith("/people/requests")) return request.call(this, url, options);
            return { incoming: [{
                user_id:"classmate-3", first_name:"Ava", chat_id:"chat-wave",
                requester_is_adult:held, held, messages_held:held,
                connection:{ known:!held, known_outside_school:!held },
                latest_message_kind:"text", latest_message_body:held ? "held message" : "Hi there",
            }] };
        };
        for (const key of ["acceptChatInvitation", "declineChatInvitation", "sendChatMessage", "markChatRead", "getChatMessages"]) {
            const previous = DemoAPI.prototype[key];
            DemoAPI.prototype[key] = function (...args) {
                window.responses.push(key);
                return previous.apply(this, args);
            };
        }
    }, {path:modulePath("demo-api.js"), held, legacy, direct});
    await page.getByRole("button",{name:/^sign in$/i}).click();
    if (direct) {
        await page.getByRole("button",{name:"Profile",exact:true}).click();
        await page.locator("[data-profile-friends]").click();
        await expect(sender(page)).toBeVisible();
        return;
    }
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await page.locator("[data-open-friends]").click();
    await expect(sender(page)).toBeVisible();
}

test("Friends opens a matched pending invitation for review without accepting", async ({ page }, info) => {
    await page.emulateMedia({colorScheme:"light"});
    await page.setViewportSize({width:320,height:850});
    await openFriends(page);
    await expect(requests(page).locator(".friends-requests h2")).toHaveAccessibleName("Requests, 3");
    await expect(requests(page).locator('[data-friends-request="classmate-3"] [data-friends-act=follow-back]')).toHaveText("Add back");
    await expect(sender(page)).not.toHaveAttribute("aria-description", "Opens their profile", {timeout:800});
    await sender(page).click();
    await expect(review(page)).toBeVisible({timeout:2000});
    await expect(profile(page)).toBeHidden();
    await expect(review(page)).toContainText("Hi there");
    await expect(review(page).locator("[data-invite-accept]")).toHaveText("Follow back");
    await expect(review(page).getByRole("button",{name:"More"})).toBeVisible();
    await expect(page.locator(".chat-room-screen")).toBeHidden();
    await page.screenshot({path:info.outputPath("request-light.png"),scale:"css",animations:"disabled"});
    await page.goBack();
    await expect(requests(page)).toBeVisible();
    await expect(review(page)).toBeHidden();
    expect(await page.evaluate(() => window.responses)).toEqual([]);
});

test("a held message stays hidden even when its chat has an older preview", async ({page},info) => {
    await page.emulateMedia({colorScheme:"dark"});
    await page.setViewportSize({width:390,height:850});
    await openFriends(page,{held:true});
    await sender(page).click();
    await expect(review(page)).toBeVisible({timeout:2000});
    await expect(review(page).locator(".chat-invite-warning")).toContainText("They're 18 or older.");
    await expect(review(page)).not.toContainText("held message");
    await expect(review(page).locator("[data-wave-back]")).toHaveCount(0);
    await page.screenshot({path:info.outputPath("request-dark.png"),scale:"css",animations:"disabled"});
    expect(await page.evaluate(() => window.responses)).toEqual([]);
});

test("a friend's plain invitation opens with their own words, as it did from Requests", async ({page}) => {
    await openFriends(page,{legacy:true});
    await sender(page).click();
    await expect(review(page).locator("[data-invite-title]")).toHaveText("Chat invite");
    await expect(review(page).locator("[data-wave-back]")).toBeVisible();
    await expect(profile(page)).toBeHidden();
    await review(page).getByRole("button",{name:"Back to Friends"}).click();
    await expect(sender(page)).toBeVisible();
    expect(await page.evaluate(() => window.responses)).toEqual([]);
});

test("a request whose chat was joined is no longer waiting", async ({page}) => {
    await openFriends(page);
    await page.evaluate(async path => {
        const {ensureView} = await import(path);
        ensureView().store.state.chats.find(c => c.id === "chat-wave").membership_status = "accepted";
    },modulePath("routes/chats.js"));
    await requests(page).getByRole("button",{name:"Back",exact:true}).click();
    await page.locator("[data-open-friends]").click();
    await expect(requests(page).locator(".friends-requests h2")).toHaveAccessibleName("Requests, 2");
    await expect(sender(page)).toHaveCount(0);
});

for (const kind of ["changed sender","blocked chat","disabled"]) test("profile fallback for " + kind, async ({page}) => {
    await openFriends(page);
    await page.evaluate(async ({path,kind}) => {
        const {ensureView} = await import(path);
        const {store} = ensureView();
        const chat = store.state.chats.find(c => c.id === "chat-wave");
        if (kind === "changed sender") chat.owner_user_id = "classmate-1";
        if (kind === "blocked chat") chat.has_viewer_blocked_member = true;
        if (kind === "disabled") window.flags.enable_web_chats = false;
    },{path:modulePath("routes/chats.js"),kind});
    await sender(page).click();
    await expect(profile(page)).toBeVisible({timeout:2000});
    await expect(review(page)).toBeHidden();
    expect(await page.evaluate(() => window.responses)).toEqual([]);
});

test("a request row from the previous account cannot open a room or profile", async ({page}) => {
    await openFriends(page);
    await sender(page).evaluate(button => {
        window.viewer.user = {id:"new-account"};
        button.click();
    });
    await expect(profile(page)).toBeHidden();
    await expect(review(page)).toBeHidden();
    expect(await page.evaluate(() => window.responses)).toEqual([]);
});

for (const theme of ["light","dark"]) test("incoming profile shows the warning before Add back, " + theme, async ({ page },info) => {
    await page.emulateMedia({colorScheme:theme});
    await page.setViewportSize({width:theme==="light"?320:390,height:850});
    await openFriends(page);
    const chris = sender(page,"person-chris");
    await chris.click();
    const warning = profile(page).locator(".friends-warning");
    const accept = profile(page).locator("[data-friend-profile-act=accept]");
    await expect(warning).toContainText("They go to college.",{timeout:2000});
    await expect(warning).toContainText("Only follow back if you know them in real life.");
    // The directory preview and the loaded profile can have different heights.
    // Measure both controls on the same loaded card, never across two renders.
    await expect(page.locator("#classmateProfileStatus")).not.toHaveText("Loading profile...");
    await expect(warning).toBeVisible();
    await expect(accept).toBeVisible();
    expect(await profile(page).evaluate(card => {
        const note = card.querySelector(".friends-warning");
        const button = card.querySelector("[data-friend-profile-act=accept]");
        return note.getBoundingClientRect().bottom <= button.getBoundingClientRect().top;
    })).toBe(true);
    await page.screenshot({path:info.outputPath("warning-"+theme+".png"),scale:"css",animations:"disabled"});
    await accept.click();
    const confirm = page.getByRole("dialog",{name:"Do you know Chris?"});
    await expect(confirm).toContainText("They go to college.");
    await confirm.getByRole("button",{name:"Add back"}).click();
    await expect(profile(page).locator("[data-friend-relation]")).toContainText("✓ Friends");
    await expect(warning).toHaveCount(0);
});

test("a request found by username also shows the safety warning", async ({page}) => {
    await openFriends(page,{mode:"adultlookup"});
    await requests(page).locator("[data-friends-search]").fill("max_k");
    await requests(page).locator("[data-friends-row='person-max'] [data-friends-person]").click();
    await expect(profile(page).locator(".friends-warning")).toContainText("They're 18 or older.",{timeout:2000});
});

test("a Friends refresh while pressing See all suggestions preserves the tap", async ({ page }) => {
    await openFriends(page);
    const suggestions = requests(page).locator(".friends-suggestions .friends-suggestion");
    const seeAll = requests(page).locator("[data-friends-action=see-suggestions]");
    await expect(suggestions).toHaveCount(3);
    await expect(seeAll).toHaveAccessibleName("See all 8");
    // Drive the same re-render as a store refresh between press and release,
    // without depending on the timing of a browser or a network response.
    await page.evaluate(() => document.addEventListener("pointerdown", event => {
        const button = event.target.closest("[data-friends-action=see-suggestions]");
        if (!button) return;
        document.querySelector("#friendsScreen [data-friends-search]").dispatchEvent(new Event("input"));
        window.pressedSeeAllSurvived = button.isConnected;
    }, { once: true }));
    await seeAll.click();
    expect(await page.evaluate(() => window.pressedSeeAllSurvived)).toBe(true);
    await expect(seeAll).toHaveCount(0);
    await expect(suggestions).toHaveCount(8, { timeout: 1500 });
    await expect(requests(page).locator("[data-friends-row='person-priya'] [data-friends-act=follow]")).toBeVisible();
});

test("refreshing Friends mid-press still opens the intended profile with its safety warning", async ({page}) => {
    await openFriends(page);
    const chris = sender(page, "person-chris");
    await page.evaluate(() => document.addEventListener("pointerdown", event => {
        const button = event.target.closest('[data-friends-request="person-chris"] [data-friends-person]');
        if (!button) return;
        document.querySelector("#friendsScreen [data-friends-search]").dispatchEvent(new Event("input"));
        window.pressedRequestSurvived = button.isConnected;
    }, { once: true }));
    await chris.click();
    expect(await page.evaluate(() => window.pressedRequestSurvived)).toBe(true);
    await expect(profile(page).locator(".friends-warning")).toContainText("They go to college.");
    expect(await page.evaluate(() => window.responses)).toEqual([]);
});

for (const theme of ["light","dark"]) test("direct from Profile reviews pending requests without entering the room, " + theme, async ({ page }, info) => {
    const held = theme === "dark";
    await page.emulateMedia({colorScheme:theme});
    await page.setViewportSize({width:held ? 390 : 320,height:850});
    await openFriends(page,{direct:true,held});
    await sender(page).click();
    await expect(review(page)).toBeVisible({timeout:2000});
    await expect(profile(page)).toBeHidden();
    await expect(review(page).getByRole("button",{name:"More"})).toBeVisible();
    await expect(page.locator(".chat-room-screen")).toBeHidden();
    if (held) {
        await expect(review(page).locator(".chat-invite-warning")).toContainText("They're 18 or older.");
        await expect(review(page)).not.toContainText("held message");
    } else {
        await expect(review(page).locator(".chat-request-bubble")).toHaveText("Hi there");
        await expect(review(page)).toContainText("Accept to view");
        await expect(review(page).locator('[src*="private-photo"]')).toHaveCount(0);
    }
    await expect(review(page)).not.toContainText("old wave");
    await page.screenshot({path:info.outputPath("friends-direct-"+theme+".png"),scale:"css",animations:"disabled"});
    if (held) await page.goBack();
    else {
        await review(page).getByRole("button",{name:"More"}).click();
        const sheet = page.getByRole("dialog",{name:"Ava Patel"});
        await expect(sheet.getByRole("button",{name:"Report"})).toBeVisible();
        await expect(sheet.getByRole("button",{name:"Block"})).toBeVisible();
        await sheet.getByRole("button",{name:"Cancel"}).click();
        await review(page).getByRole("button",{name:"Back to Friends"}).click();
    }
    await expect(sender(page)).toBeVisible();
    await expect(review(page)).toBeHidden();
    expect(await page.evaluate(() => window.previews || 0)).toBe(held ? 0 : 1);
    expect(await page.evaluate(() => window.responses)).toEqual([]);
});

for (const reason of ["changed sender","wrong chat","accepted","blocked","group","disabled","missing card","restricted","offline"]) {
    test("direct request falls back safely for " + reason, async ({page}) => {
        await openFriends(page,{direct:true});
        await page.evaluate(async ({path,reason}) => {
            const {DemoAPI} = await import(path);
            const {getChat,request} = DemoAPI.prototype;
            DemoAPI.prototype.getChat = async function (...args) {
                if (reason === "offline") throw new Error("offline");
                const detail = await getChat.apply(this,args);
                const {chat} = detail;
                if (reason === "changed sender") chat.owner_user_id = "classmate-1";
                if (reason === "wrong chat") chat.id = "chat-other";
                if (reason === "accepted") chat.membership_status = "accepted";
                if (reason === "blocked") chat.has_viewer_blocked_member = true;
                if (reason === "group") chat.name = "Club";
                return detail;
            };
            if (reason === "disabled") window.flags.enable_web_chats = false;
            DemoAPI.prototype.request = async function (url,options) {
                const data = await request.call(this,url,options);
                if (url.endsWith("/people/requests")) {
                    if (reason === "missing card") return {incoming:[]};
                    if (reason === "restricted") return {...data,can_add_people:false};
                }
                return data;
            };
        },{path:modulePath("demo-api.js"),reason});
        await sender(page).click();
        await expect(profile(page)).toBeVisible({timeout:2500});
        await expect(review(page)).toBeHidden();
        expect(await page.evaluate(() => window.previews || 0)).toBe(0);
        expect(await page.evaluate(() => window.responses)).toEqual([]);
    });
}

for (const action of ["sign out","switch account","new session","Back"]) {
    test("pending direct request navigation is cancelled on " + action, async ({page}) => {
        await openFriends(page,{direct:true});
        await page.evaluate(async path => {
            const {DemoAPI} = await import(path);
            const {getChat} = DemoAPI.prototype;
            DemoAPI.prototype.getChat = async function (...args) {
                window.account = this;
                await new Promise(resolve => { window.releaseDetail = resolve; });
                return getChat.apply(this,args);
            };
        },modulePath("demo-api.js"));
        await sender(page).click();
        await page.waitForFunction(() => window.releaseDetail);
        if (action === "Back") {
            await page.goBack();
            await expect(requests(page)).toBeHidden();
        }
        await page.evaluate(async action => {
            if (action === "sign out") window.account.clearSession();
            if (action === "switch account") window.account.user = {id:"new-user"};
            if (action === "new session") window.account.sessionRevision = 42;
            window.releaseDetail();
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }, action);
        await expect(review(page)).toBeHidden();
        await expect(profile(page)).toBeHidden();
        await expect(page.locator("#profilePanel")).toBeVisible();
        expect(await page.evaluate(() => window.previews || 0)).toBe(0);
        expect(await page.evaluate(() => window.responses)).toEqual([]);
    });
}

for (const accept of [true,false]) test("direct review settles once on " + (accept ? "Follow back" : "Remove"), async ({page}) => {
    await openFriends(page,{direct:true});
    await sender(page).click();
    await expect(review(page).locator(".chat-request-bubble")).toHaveText("Hi there");
    await review(page).locator(accept ? "[data-invite-accept]" : "[data-invite-decline]").click();
    if (accept) {
        await expect(page.locator(".chat-room-screen")).toBeVisible({timeout:2500});
        await expect(page).toHaveURL(/chat=chat-wave/);
        await page.goBack();
    }
    await expect(requests(page)).toBeVisible({timeout:2500});
    await expect(sender(page)).toHaveCount(0,{timeout:1500});
    expect(await page.evaluate(() => window.responses.filter(key => key.endsWith("Invitation"))))
        .toEqual([accept ? "acceptChatInvitation" : "declineChatInvitation"]);
});

for (const held of [true,false]) test("accepted room's Back button returns directly to Friends, held=" + held, async ({page}) => {
    await openFriends(page,{direct:true,held});
    await sender(page).click();
    await review(page).locator("[data-invite-accept]").click();
    if (held) await page.getByRole("button",{name:"Yes, accept"}).click({timeout:1500});
    await expect(page).toHaveURL(/chat=chat-wave/);
    const back = page.locator(".chat-room-screen [data-chat-list]");
    await expect(back).toHaveAccessibleName("Back to Friends",{timeout:1500});
    await back.click();
    await expect(requests(page)).toBeVisible({timeout:1500});
    await expect(sender(page)).toHaveCount(0);
});

for (const action of ["Follow back","Remove","new session"]) test("direct answer after Back: " + action, async ({page}) => {
    const accept = action !== "Remove";
    const key = accept ? "acceptChatInvitation" : "declineChatInvitation";
    await openFriends(page,{direct:true});
    await sender(page).click();
    await expect(review(page).locator(".chat-request-bubble")).toHaveText("Hi there");
    await page.evaluate(async ({path,key}) => {
        const {DemoAPI} = await import(path);
        const answer = DemoAPI.prototype[key];
        DemoAPI.prototype[key] = async function (...args) {
            window.account = this;
            await new Promise(resolve => { window.releaseAnswer = resolve; });
            return answer.apply(this,args);
        };
    }, {path:modulePath("demo-api.js"),key});
    await review(page).locator(accept ? "[data-invite-accept]" : "[data-invite-decline]").click();
    await page.waitForFunction(() => window.releaseAnswer);
    if (accept) await page.goBack();
    else await review(page).getByRole("button",{name:"Back to Friends"}).click();
    await expect(sender(page)).toBeVisible();
    await page.evaluate(async action => {
        if (action === "new session") window.account.sessionRevision = 42;
        window.releaseAnswer();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, action);
    expect(await page.evaluate(() => window.responses)).toEqual([key]);
    await expect(sender(page)).toHaveCount(action === "new session" ? 1 : 0,{timeout:1200});
    await expect(requests(page)).toBeVisible();
    await expect(page.locator(".chat-room-screen")).toBeHidden();
});

test("direct review does not race an answer with another inbox read", async ({page}) => {
    await openFriends(page,{direct:true});
    // prepareFriendReview revalidates the card. Starting another full Friends
    // refresh on Chats activation can put the old card back after Remove.
    await page.waitForFunction(() => window.__validFriendsDemo.requests.some(r => r.path.includes("/friends/suggestions")));
    const reads = () => page.evaluate(() => window.__validFriendsDemo.requests.filter(r => r.path.endsWith("/people/requests")).length);
    const before = await reads();
    await sender(page).click();
    await expect(review(page).locator(".chat-request-bubble")).toHaveText("Hi there");
    await review(page).locator("[data-invite-decline]").click();
    await expect(requests(page)).toBeVisible();
    await expect(sender(page)).toHaveCount(0);
    expect(await reads()).toBe(before);
});
