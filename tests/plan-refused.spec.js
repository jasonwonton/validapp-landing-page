import { test, expect } from "@playwright/test";
import { START, openPlans } from "./fixtures/plans.js";
import { modulePath } from "./fixtures/app-modules.js";

// A refused send keeps what the person made, as the iPhone's composer does.
async function chats(page) {
    await page.setViewportSize({width:412,height:915});
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async path => {
        const {DemoAPI} = await import(path);
        const request = DemoAPI.prototype.request;
        const send = DemoAPI.prototype.sendChatMessage;
        const refuse = ({status,code,message}) => Object.assign(new Error(message),{name:"APIError",status,detail:{code,message}});
        window.refusal = null;
        DemoAPI.prototype.sendChatMessage = async function (...args) {
            if (window.refusal?.route === "messages") throw refuse(window.refusal);
            return send.apply(this,args);
        };
        DemoAPI.prototype.request = async function (route,options = {}) {
            const refused = window.refusal;
            if (refused && options.method === "POST" && route.endsWith(refused.route)) throw refuse(refused);
            const result = await request.call(this,route,options);
            if (refused?.gone && route.endsWith("/plans/eligibility")) {
                result.people = result.people.map(p => p.user_id === refused.gone ? {...p,eligible:false} : p);
            }
            return result;
        };
    },modulePath("demo-api.js"));
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await expect(page.locator(START)).toBeVisible();
    return page.locator("#plansScreen");
}
const tap = (screen,key) => screen.locator(`[data-plan="${key}"]`).first().click({timeout:3500});
const refuse = (page,refusal) => page.evaluate(value => { window.refusal = value; },refusal);

test("a refused plan stays in the composer with everything the person chose", async ({page})=>{
    const screen = await chats(page);
    await openPlans(page);
    await tap(screen,"compose");
    const pick = name => screen.locator("[data-plan=pick]",{hasText:name});
    await pick("Noah").click();
    await pick("Ava").click();
    await tap(screen,"edit");
    await screen.locator("[data-plan=activity][data-id=get_food]").click();
    await screen.getByText("This weekend").click();
    await screen.locator("[name=where]").fill("Food court");

    await refuse(page,{route:"/plans",status:409,code:"plan_request_reused",message:"This plan was already sent."});
    await tap(screen,"send");
    await expect(screen.getByRole("status")).toHaveText("This plan was already sent.");
    await expect(screen.locator("[name=where]")).toHaveValue("Food court");
    await expect(screen.locator("[data-plan=retry]")).toHaveCount(0);

    // Someone who can't be asked is unpicked; the rest of the plan stays.
    await refuse(page,{route:"/plans",status:403,code:"plan_recipient_unavailable",message:"Someone you picked can't get plans right now.",gone:"classmate-2"});
    await tap(screen,"send");
    await expect(screen.getByRole("status")).toHaveText("You can't invite them right now. Nothing was sent.");
    await expect(screen.locator("[name=where]")).toHaveValue("Food court");
    await expect(screen.locator("[data-plan=send]")).toHaveText("Invite Ava");
    await refuse(page,null);
    await tap(screen,"send");
    await expect(screen).toContainText("Sent!");
});

test("a refused Hangout pic stays ready to send again", async ({page})=>{
    const screen = await chats(page);
    await openPlans(page);
    await tap(screen,"hangout");
    await screen.locator("input[type=file]").first().setInputFiles("assets/app/rocket.webp");
    const preview = screen.locator('.pl-viewer img[alt="Preview"]');
    await expect(preview).toBeVisible();
    await refuse(page,{route:"messages",status:409,code:"plan_unavailable",message:"That plan isn't available anymore."});
    await tap(screen,"send-media");
    await expect(screen.getByRole("status")).toHaveText("That plan isn't available anymore.");
    await expect(preview).toBeVisible();
    await expect(screen.locator("[data-plan=send-media]")).toBeEnabled();
});
