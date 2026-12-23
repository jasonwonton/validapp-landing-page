import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const review = page => page.locator('[data-chat-screen="invite"]');
const profile = page => page.locator("#classmateProfileDialog");
const requests = page => page.locator("#friendsScreen");
const sender = (page, id = "classmate-3") => requests(page).locator(`[data-friends-request="${id}"] [data-friends-person]`);

async function openFriends(page, { mode = "", held = false, legacy = false } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off&friends=" + mode);
    await page.evaluate(async ({ path, held, legacy }) => {
        const { DemoAPI } = await import(path);
        const { getChats, getConfig, request } = DemoAPI.prototype;
        window.responses = [];
        DemoAPI.prototype.getConfig = async function (...args) {
            const data = await getConfig.apply(this, args);
            data.profile_redesign_enabled = true;
            window.flags = data;
            return data;
        };
        DemoAPI.prototype.getChats = async function (...args) {
            window.viewer = this;
            const data = await getChats.apply(this, args);
            if (!legacy) Object.assign(data.items.find(chat => chat.id === "chat-wave"), {
                people_request: "added_you", people_request_messages_held: held,
                invitation_preview: held ? "held message" : null,
            });
            return data;
        };
        DemoAPI.prototype.request = async function (url, options) {
            if (!url.endsWith("/people/requests")) return request.call(this, url, options);
            return { incoming: [{
                user_id:"classmate-3", first_name:"Ava", chat_id:"chat-wave",
                requester_is_adult:held, held, messages_held:held,
                connection:{ known:!held, known_outside_school:!held },
                latest_message_kind:"text", latest_message_body:held ? "held message" : "Hi there",
            }] };
        };
        for (const key of ["acceptChatInvitation", "declineChatInvitation", "sendChatMessage"]) {
            const previous = DemoAPI.prototype[key];
            DemoAPI.prototype[key] = function (...args) {
                window.responses.push(key);
                return previous.apply(this, args);
            };
        }
    }, {path:modulePath("demo-api.js"), held, legacy});
    await page.getByRole("button",{name:/^sign in$/i}).click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await page.locator("[data-open-friends]").click();
    await expect(sender(page)).toBeVisible();
}

test("Friends opens a matched pending invitation for review without accepting", async ({ page }, info) => {
    await page.emulateMedia({colorScheme:"light"});
    await page.setViewportSize({width:320,height:850});
    await openFriends(page);
    await expect(sender(page)).not.toHaveAttribute("aria-description", "Opens their profile", {timeout:800});
    await sender(page).click();
    await expect(review(page)).toBeVisible({timeout:2000});
    await expect(profile(page)).toBeHidden();
    await expect(review(page)).toContainText("Hi there");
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

for (const kind of ["legacy","accepted","changed sender","blocked chat","disabled"]) test("profile fallback for " + kind, async ({page}) => {
    await openFriends(page,{legacy:kind==="legacy"});
    await page.evaluate(async ({path,kind}) => {
        const {ensureView} = await import(path);
        const {store} = ensureView();
        const chat = store.state.chats.find(c => c.id === "chat-wave");
        if (kind === "accepted") chat.membership_status = "accepted";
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
    await expect(profile(page).locator(".friend-profile-badge")).toBeVisible();
    await expect(warning).toHaveCount(0);
});

test("a request found by username also shows the safety warning", async ({page}) => {
    await openFriends(page,{mode:"adultlookup"});
    await requests(page).locator("[data-friends-search]").fill("max_k");
    await requests(page).locator("[data-friends-row='person-max'] [data-friends-person]").click();
    await expect(profile(page).locator(".friends-warning")).toContainText("They're 18 or older.",{timeout:2000});
});

test("a Friends refresh during a Suggested press preserves the tap", async ({ page }) => {
    await openFriends(page);
    const suggested = requests(page).locator("[data-friends-segment=suggested]");
    // Drive the same re-render as a store refresh between press and release,
    // without depending on the timing of a browser or a network response.
    await page.evaluate(() => document.addEventListener("pointerdown", event => {
        const tab = event.target.closest("[data-friends-segment=suggested]");
        if (!tab) return;
        document.querySelector("#friendsScreen [data-friends-search]").dispatchEvent(new Event("input"));
        window.pressedTabSurvived = tab.isConnected;
    }, { once: true }));
    await suggested.click();
    expect(await page.evaluate(() => window.pressedTabSurvived)).toBe(true);
    await expect(suggested).toHaveAttribute("aria-selected", "true", { timeout: 1500 });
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
