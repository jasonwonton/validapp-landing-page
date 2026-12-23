import { expect, test } from "@playwright/test";
import { openPlans } from "./fixtures/plans.js";
import { modulePath } from "./fixtures/app-modules.js";

async function plan(page, scenario = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ([path, scenario]) => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        const partialDaily = scenario === "plan_daily_partial";
        const reduced = scenario === "plan_reduced";
        let spots = scenario === "full" ? 0 : reduced ? 6 : 2;
        let stale = false, failRead = scenario === "plan_recheck";
        window.invites = [];
        window.eligibilityReads = 0;
        DemoAPI.prototype.request = async function (url, options) {
            if (url.endsWith("/plans/movie/invites") || url.endsWith("/plans/school/invites")) {
                invites.push(JSON.parse(options.body).recipient_user_ids);
                if (!stale && scenario.startsWith("plan_")) {
                    stale = true;
                    if (scenario === "plan_full") spots = 0;
                    if (partialDaily) throw {status:429,detail:{code:"plan_daily_limit"}};
                    if (reduced) throw {status:409,detail:{code:"plan_full"}};
                    if (failRead) throw Object.assign(new Error(),{status:403,detail:{code:"plan_recipient_unavailable"}});
                    const status = {plan_full:409, plan_recipient_unavailable:403, plan_daily_limit:429, plan_not_found:404}[scenario];
                    throw Object.assign(new Error(), {status, detail:{code:scenario, message:"private @hidden"}});
                }
            }
            const result = await request.call(this,url,options);
            // A plan with a chat opens the chat from the list; this is about its page.
            if (url.endsWith("/plans") && result.plans) return {plans:result.plans.map(({chat_id,...plan})=>plan)};
            if (url.endsWith("/plans/movie")) {
                if (failRead && stale) {
                    failRead = false;
                    throw Object.assign(new Error(),{status:503});
                }
                // Stable identities in a different order, with a repeated invitee.
                const [you, member] = result.participants;
                return {...result, participants:[member,you], invitees:[
                    {...member,state:"accepted"},{user_id:"past",first_name:"Past guest",state:"left"},
                ], spots_left:spots};
            }
            if (url.endsWith("/plans/eligibility") && JSON.parse(options.body).plan_id === "movie") {
                eligibilityReads++;
                const people = result.people.map((p,i) => {
                    if (i === 1) return {...p,eligible:false,reason:"in_plan",incoming_plan_id:"other"};
                    if (i === 3) return {...p,eligible:false,reason:"asked_you",incoming_plan_id:"other"};
                    if (scenario === "none" || (stale && !partialDaily && !reduced && i === 0)) return {...p,eligible:false,reason:"unavailable"};
                    return p;
                });
                if (reduced) people.push({user_id:"guest",first_name:"Guest",eligible:true});
                const daily = stale && scenario === "plan_daily_limit" ? 0 : stale && partialDaily ? 1 : result.daily_invites_left;
                // Eligibility can be newer than the plan detail we just read.
                return {...result,people,spots_left:stale && reduced ? 4 : spots,daily_invites_left:daily};
            }
            return result;
        };
    }, [modulePath("demo-api.js"),scenario]);
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await openPlans(page);
    const screen = page.locator("#plansScreen");
    const id = scenario === "member" ? "school" : "movie";
    await screen.locator(`[data-plan=plan][data-id=${id}]`).click();
    return screen;
}

const tap = (screen,key) => screen.locator(`[data-plan="${key}"]`).first().click({timeout:3000});
const sent = page => page.evaluate(() => invites);
const send = screen => screen.locator("[data-plan=send-invite]");

for (const width of [320,390]) for (const theme of ["light","dark"]) {
    test(`invite more friends at ${width} ${theme}`, async ({page},info) => {
        await page.setViewportSize({width,height:width === 320 ? 568 : 844});
        await page.emulateMedia({colorScheme:theme});
        const screen = await plan(page);
        await tap(screen,"invite");
        await expect(screen.getByText("Already in: You, Noah",{exact:true})).toBeVisible({timeout:1300});
        await expect(screen.locator("[data-plan=plan]")).toHaveCount(0);
        await expect(screen).not.toContainText("Past guest");
        await expect(screen.getByText("2 spots left",{exact:true})).toBeVisible();
        const search = screen.getByRole("searchbox");
        await search.fill("none_match");
        await expect(screen.getByText("No friends match.")).toBeVisible();
        await search.fill("Maya");
        await tap(screen,"pick");
        await expect(send(screen)).toHaveText("Invite Maya");
        await expect(screen.getByText("1 of 2")).toBeVisible();
        await expect(screen.getByText("1 spot left",{exact:true})).toBeVisible();
        expect(await screen.evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
        await page.screenshot({path:info.outputPath(`invite-${width}-${theme}.png`),scale:"css"});
        await search.fill("");
        await screen.locator("[data-plan=pick][aria-pressed=false]").first().click();
        await expect(send(screen)).toHaveText("Invite 2 friends");
        await expect(screen.locator("[data-plan=pick][aria-pressed=false]").first()).toBeDisabled();
        await tap(screen,"send-invite");
        await expect(screen.locator("[data-plan=chat]")).toBeVisible();
        expect(await sent(page)).toEqual([["classmate-1","classmate-3"]]);
    });
}

test("full plan explains capacity without offering an invite or link",async ({page}) => {
    const screen = await plan(page,"full");
    await expect(screen.getByText("Full · 50 people")).toBeVisible({timeout:1300});
    await expect(screen.locator("[data-plan=invite],[data-plan=link]")).toHaveCount(0);
    await expect(screen.locator("[data-plan=chat]")).toBeVisible();
});

test("no more friends to invite keeps existing membership distinct from an empty friend list",async ({page}) => {
    const screen = await plan(page,"none");
    await tap(screen,"invite");
    await expect(screen.getByText("No more friends to invite right now.")).toBeVisible({timeout:1300});
    await expect(send(screen)).toBeDisabled();
    await expect(screen.locator("[data-plan=plan]")).toHaveCount(0);
});

for (const scenario of ["plan_recipient_unavailable","plan_full","plan_daily_limit","plan_not_found"]) {
    test(`reconcile rejected invitations without replaying ${scenario}`, async ({page}) => {
        const screen = await plan(page,scenario);
        await tap(screen,"invite");
        await screen.locator('[data-plan=pick][data-id="classmate-1"]').click();
        await tap(screen,"send-invite");
        await expect.poll(() => sent(page)).toEqual([["classmate-1"]]);
        await expect(screen).not.toHaveAttribute("aria-busy","true");
        if (scenario === "plan_recipient_unavailable") {
            await expect(screen).toContainText("Someone you picked can't be invited. Pick again.",{timeout:1300});
            await expect(screen.locator('[data-plan=pick][data-id="classmate-1"]')).toHaveCount(0);
            await expect(send(screen)).toBeDisabled();
            await tap(screen,"pick");
            await tap(screen,"send-invite");
            await expect.poll(() => sent(page)).toEqual([["classmate-1"],["classmate-3"]]);
        } else if (scenario === "plan_full") {
            await expect(screen).toContainText("Full · 50 people",{timeout:1300});
            await expect(screen.locator("[data-plan=chat]")).toBeVisible();
            await expect(send(screen)).toHaveCount(0);
        } else if (scenario === "plan_daily_limit") {
            await expect(screen).toContainText("You've invited a lot of people today.",{timeout:1300});
            await expect(send(screen)).toBeDisabled();
        } else {
            await expect(screen.locator("[data-plan=pick]")).toHaveCount(0);
            await expect(screen).not.toContainText("Noah");
        }
    });
}


test("retry a failed membership recheck with no second send",async ({page}) => {
    const screen = await plan(page,"plan_recheck");
    await tap(screen,"invite");
    await tap(screen,"pick");
    await tap(screen,"send-invite");
    await expect(screen.locator("[data-plan=retry]")).toBeVisible();
    await expect(screen).not.toContainText("Noah");
    await tap(screen,"retry");
    await expect(send(screen)).toBeDisabled();
    await expect(screen).toContainText("Someone you picked can't be invited. Pick again.");
    expect(await sent(page)).toEqual([["classmate-1"]]);
});


test("a member sees their own group and invites only the selected friend",async ({page}) => {
    const screen = await plan(page,"member");
    await tap(screen,"invite");
    await expect(screen).toContainText("Already in: You, Maya, Ava");
    await expect(screen.locator('[data-plan=pick][data-id="classmate-3"]')).toHaveCount(0);
    await screen.locator('[data-plan=pick][data-id="classmate-2"]').click();
    await expect(send(screen)).toHaveText("Invite Noah");
    await tap(screen,"send-invite");
    await expect(screen.locator("[data-plan=chat]")).toBeVisible();
    expect(await sent(page)).toEqual([["classmate-2"]]);
});


for (const [scenario,size,limit] of [["plan_daily_partial",2,1],["plan_reduced",5,4]]) {
    test(`a rejected group can be picked again up to the refreshed limit · ${scenario}`,async ({page},info) => {
        await page.setViewportSize({width:320,height:568});
        await page.emulateMedia({colorScheme:limit === 1 ? "light" : "dark"});
        const screen = await plan(page,scenario);
        await tap(screen,"invite");
        const unpicked = screen.locator("[data-plan=pick][aria-pressed=false]");
        for (let i = 0; i < size; i++) await unpicked.first().click({timeout:2500});
        await tap(screen,"send-invite");
        await expect(screen.getByRole("status")).toHaveText(
            limit === 1 ? "Your daily limit allows 1 more invite. Pick again." : "You can invite 4 more friends right now. Pick again.",
            {timeout:1600});
        expect(await page.evaluate(() => eligibilityReads)).toBe(2);
        await expect(send(screen)).toBeDisabled();
        await expect(screen.locator("[data-plan=pick][aria-pressed=true]")).toHaveCount(0);
        await expect(screen).not.toContainText("Try again tomorrow.");
        expect((await sent(page)).map(group => group.length)).toEqual([size]);
        await page.screenshot({path:info.outputPath(scenario+".png"),scale:"css"});
        for (let i = 0; i < limit; i++) await unpicked.first().click();
        await expect(unpicked.first()).toBeDisabled();
        await tap(screen,"send-invite");
        await expect.poll(async () => (await sent(page)).map(group => group.length)).toEqual([size,limit]);
    });
}
