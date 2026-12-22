import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const shared = "pl.abcdefghijklmnopqrstuv";
const contact = "pi.abcdefghijklmnop";
const id = "c7488f66-9171-4743-b3cc-6769d54afc48";
const resolve = "/users/viewer/plan-links/resolve";
const plan = "/users/viewer/plans/" + id;
const requests = page => page.evaluate(() => window.linkCalls);
const open = (page, inviteToken = shared) => page.evaluate(inviteToken => window.plans.open({ inviteToken }), inviteToken);

async function setup(page, options = {}) {
    if (page.url() === "about:blank") {
        await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
        await page.getByRole("button",{name:/^sign in$/i}).first().click();
        await page.getByRole("button",{name:"Chats",exact:true}).click();
        await expect(page.locator("[data-plans]")).toBeVisible();
    }
    await page.evaluate(async ({ path, id, options }) => {
        const { createPlans } = await import(path);
        const cfg = window.planConfig = { plans_enabled:true, enable_chats:true, enable_web_chats:true };
        window.viewer = "viewer";
        window.linkCalls = [];
        window.resumeLink = null;
        const invite = { id, status:"pending", viewer_role:"invitee", viewer_invite_state:"pending",
            organizer:{first_name:"Maya"}, activity:{label:"Get boba"}, when:{kind:"this_weekend"}, asker_muted:false };
        const api = {
            async request(route, {method, body}) {
                window.linkCalls.push({route, method, body:body && JSON.parse(body)});
                const step = options.steps?.shift();
                if (step === "pause") await new Promise(resolve => window.resumeLink = resolve);
                if (typeof step === "number") throw Object.assign(new Error("Private detail"), {status:step});
                if (route.endsWith("/resolve")) return {plan_id:options.resolved ?? id};
                if (route.endsWith("/claim")) return {plan_ids:[id]};
                if (route.endsWith("/plans")) return {plans:[invite]};
                if (route.endsWith("/accept")) return {plan:{...invite, status:"active", viewer_role:"member",
                    viewer_invite_state:"accepted", chat_id:"mine"}, chat_id:"mine"};
                return {...invite, ...options.override};
            }
        };
        window.plans = createPlans({ getAPI:() => api, getUserId:() => window.viewer, getConfig:() => cfg,
            openScreen:screen => screen.classList.remove("hidden"), closeScreen:screen => screen.classList.add("hidden"),
            openChat:id => window.openedChat = id });
    }, {path:modulePath("plans/index.js"), id, options});
    return page.locator("#plansScreen");
}

test("a shared link creates an ask and opens the chat only after I'm in", async ({page}) => {
    const screen = await setup(page);
    await page.evaluate(async inviteToken => {
        let active = true;
        await window.plans.open({inviteToken,isCurrent:() => active});
        active = false;
    },shared);
    expect(await requests(page)).toEqual([{route:resolve, method:"POST", body:{token:shared}}, {route:plan, method:"GET"}]);
    await expect(screen.getByText("Get boba")).toBeVisible();
    await expect(screen.getByRole("button", {name:"Report or block"})).toBeVisible();
    await expect(screen.getByRole("button", {name:"Not now"})).toBeVisible();
    await screen.getByRole("button", {name:"I'm in"}).click({timeout:3000});
    await expect(screen).toHaveCount(0);
    expect(await page.evaluate(() => window.openedChat)).toBe("mine");
    expect((await requests(page)).map(r=>r.route)).toEqual([resolve,plan,plan+"/accept"]);
});

test("contact invite claims only the signed-in account's pending asks, ignoring the token", async ({page}) => {
    const screen = await setup(page);
    await open(page,contact);
    expect(await requests(page)).toEqual([
        {route:"/users/viewer/plan-contact-invites/claim", method:"POST"}, {route:"/users/viewer/plans", method:"GET"}
    ]);
    await expect(screen.getByRole("button", {name:/Get boba/})).toBeVisible();
});

test("malformed links, 404s, rate limits, mismatched and expired asks all give a neutral answer", async ({page}) => {
    for (const options of [{invalid:true},{steps:[404]},{steps:[429]},{steps:[null,403]},
        {resolved:".."}, {override:{id:"other"}}, {override:{viewer_invite_state:"expired"}}]) {
        const screen = await setup(page,options);
        await open(page,options.invalid ? "pl.invalid" : shared);
        await expect(screen).toContainText("This plan isn't available");
        await expect(screen).not.toContainText(/Private detail|Maya|Get boba|Try again/);
        expect((await requests(page)).length).toBe(options.invalid ? 0 : options.override || options.steps?.length === 2 ? 2 : 1);
        await screen.getByRole("button", {name:"Done"}).click({timeout:3000});
        await expect(screen).toHaveCount(0);
    }
});

test("retry only the failed step, never create a second ask after resolving", async ({page}) => {
    const screen = await setup(page,{steps:[408,null,503]});
    await open(page);
    for (let i=0;i<2;i++) {
        await expect(screen).toContainText("Check your connection");
        await expect(screen).not.toContainText("Private detail");
        await screen.getByRole("button", {name:"Try again"}).click({timeout:3000});
    }
    await expect(screen).toContainText("Get boba");
    expect((await requests(page)).map(r=>r.route)).toEqual([resolve,resolve,plan,plan]);
    await screen.getByRole("button", {name:"Close"}).click({timeout:3000});
    await expect(screen).toHaveCount(0);
});

test("closing, changing account or losing eligibility suppresses slow replies and any follow-up read", async ({page}) => {
    for (const change of ["closed","account","flag"]) {
        const screen = await setup(page,{steps:["pause"]});
        const opening = open(page);
        await page.waitForFunction(() => !!window.resumeLink);
        await page.evaluate(change => {
            if (change === "closed") window.plans.reset();
            if (change === "account") window.viewer = "other";
            if (change === "flag") window.planConfig.plans_enabled = false;
            window.plans.sync();
            window.resumeLink();
        },change);
        await opening;
        await expect(screen).toHaveCount(0);
        expect(await requests(page)).toHaveLength(1);
    }
});

for (const theme of ["light","dark"]) test("link at narrow width in "+theme,async ({page},info) => {
    await page.setViewportSize({width:320,height:568});
    await page.emulateMedia({colorScheme:theme});
    const screen = await setup(page,{steps:[404,503]});
    for (const [key,copy] of [["unavailable","This plan isn't available"], ["retry","Check your connection"], ["ask","Get boba"]]) {
        await open(page);
        await expect(screen).toContainText(copy);
        expect(await screen.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
        await page.screenshot({path:info.outputPath(key+"-"+theme+".png"),animations:"disabled"});
    }
});

test("group ask explains the shared Hangout and shows who before any acceptance", async ({page}) => {
    const screen = await setup(page,{override:{kind:"group", organizer:{user_id:"m",first_name:"Maya"},
        invitees:[{user_id:"viewer",first_name:"Me"},{user_id:"a",first_name:"Ava"},{user_id:"m",first_name:"Maya"}]}});
    await open(page);
    expect(await screen.innerText()).toContain("Maya wants to hang out");
    await expect(screen.getByText("With Maya and Ava")).toBeVisible();
    await expect(screen.getByText("Tap I'm in and you'll add your pics to one Hangout together.")).toBeVisible();
    await screen.getByRole("button",{name:"Not now"}).click({timeout:3000});
    await page.locator(".ui-sheet-confirm").click({timeout:3000});
    await expect(screen).toHaveCount(0);
    expect((await requests(page)).map(r=>r.route)).toEqual([resolve,plan,plan+"/pass"]);
    expect(await page.evaluate(() => window.openedChat)).toBeUndefined();
});

test("a viewer and all three runtime gates are required before sending either kind of token", async ({page}) => {
    const screen = await setup(page);
    for (const key of ["enable_web_chats","enable_chats","plans_enabled","viewer"]) {
        await page.evaluate(key => {
            for (const flag in window.planConfig) window.planConfig[flag] = flag !== key;
            window.viewer = key === "viewer" ? null : "viewer";
        },key);
        await open(page);
        await open(page,contact);
        await expect(screen).toHaveCount(0);
    }
    expect(await requests(page)).toEqual([]);
});

test("leaving the opening chat while the sheet loads sends no invitation request", async ({page}) => {
    const screen = await setup(page);
    await page.evaluate(async inviteToken => {
        let active = true;
        const opening = window.plans.open({inviteToken, isCurrent:() => active});
        active = false;
        await opening;
    },shared);
    expect(await requests(page)).toEqual([]);
    await expect(screen).toHaveCount(0);
});
