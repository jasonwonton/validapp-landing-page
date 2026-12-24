import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const sheet = page => page.locator("#graduationDialog");
const click = (dialog,name) => dialog.getByRole("button",{ name, exact:true }).click({timeout:3500});
const writes = page => page.evaluate(() => window.schoolWrites);

async function signIn(page, mode = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({path, mode}) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const read = api.getProfile, request = api.request, config = api.getConfig, edit = api.updateInformation;
        const original = { grade:"Senior (C/O 2027)", is_graduated:!!mode.graduate, can_change_information:!!mode.editable, ...mode.profile };
        window.schoolWrites = [];
        window.kindReads = [];
        window.addEventListener("pagehide",()=>{
            const cached = JSON.parse(localStorage.getItem("valid:pwa:v1:demo-user:profile"));
            sessionStorage.setItem("endedMove",JSON.stringify([cached?.data?.school_id,window.classReads || 0]));
        },{once:true});
        api.getProfile = async function(id) {
            window.viewerAPI = this;
            if (window.moved && mode.lost === "offline" && !window.onlineAgain) throw new TypeError("offline");
            return {...await read.call(this,id), ...original, ...window.moved};
        };
        api.getConfig = async function() {
            if (mode.noConfig) throw new TypeError("offline");
            return {...await config.call(this), profile_redesign_enabled:!mode.disabled && !window.disableMove, friends_enabled:!window.disableFriends};
        };
        api.getNearbySchools = async () => ({schools:[
            {id:77, name:"Westview High School",city:"Los Angeles",state:"CA"},
            {id:79,name:"Laurel High School",city:"Valley",state:"CA"},
            {id:78, name:"Valley College",city:"Pasadena",state:"CA"},
        ]});
        api.resolveSchool = async function(body) {
            window.schoolProposal = body;
            return {school:{id:78,name:body.school_name,is_college:true}};
        };
        api.updateInformation = async function(...args) {
            window.schoolWrites.push({route:"information"});
            return edit.apply(this,args);
        };
        api.request = async function(route, options={}) {
            if (/^\/highschools\/\d+\/kind$/.test(route)) {
                const id = Number(route.split("/")[2]);
                window.kindReads.push(id);
                if (mode.delayKind) await new Promise(resolve => window.finishKind = resolve);
                if (mode.kindFailed) throw new TypeError("offline");
                return {school_id:id,is_college:id === 78};
            }
            if (route.startsWith("/highschools/search?q=")) return {schools:[]};
            if (route === "/majors") return {majors:[{key:"cs",label:"Computer Science"}]};
            const body = JSON.parse(options.body || "{}");
            if (route.endsWith("/school-move")) {
                window.schoolWrites.push({route,body,method:options.method});
                if (mode.refuse) throw Object.assign(new Error("Pick a college or university"), {name:"APIError",status:400, detail:"Pick a college or university"});
                if (mode.slow) await new Promise(resolve => window.finishMove = resolve);
                window.moved = {...body, school_name:"Valley College",past_school_id:77,past_school_name:"Westview High School",
                    major_label:body.major ? "Computer Science" : null,is_graduated:false,can_change_information:false};
                if (mode.lost) throw new TypeError("offline");
                return this.getProfile(this.user.id);
            }
            if (route.endsWith("/people/past-classmates")) {
                window.classReads = (window.classReads || 0) + 1;
                if (mode.delayList) await new Promise(resolve => window.finishList = resolve);
                if (mode.retry && window.classReads === 1) throw new TypeError("offline");
                return {past_school_id:77, people:mode.empty ? [] : [
                    {user_id:"a",first_name:"Ari",relation:"none"}, {user_id:"b",name:"Sam",relation:"added_you"},
                    {user_id:"c",name:"Lee",relation:"requested"}, {name:"Missing ID"}]};
            }
            if (route.endsWith("/people/requests") && options.method === "POST") {
                window.schoolWrites.push({route,body});
                return {relation:body.user_id === "b" ? "added" : "requested",chat_id:"chat-friends"};
            }
            if (route.endsWith("/major")) {
                window.schoolWrites.push({route,body});
                window.moved = {...window.moved,major:body.major,major_label:body.major ? "Computer Science" : null};
                return this.getProfile(this.user.id);
            }
            return request.call(this,route,options);
        };
    }, {path:modulePath("demo-api.js"),mode});
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Profile",exact:true}).click();
}

async function hub(page) {
    await page.getByRole("button",{name:/Profile information/i}).click({timeout:4000});
    return page.locator("#profileDialog");
}

async function startMove(page) {
    const dialog = await hub(page);
    const button = dialog.getByRole("button",{name:/Moving to college/});
    await expect(button).toBeEnabled({timeout:2500});
    await button.click();
    return sheet(page);
}

async function chooseCollege(dialog,major = true) {
    await dialog.getByLabel("School, city, or ZIP").fill("90210");
    await click(dialog,"Show schools");
    await dialog.getByRole("button",{name:/Valley College/}).click();
    await dialog.getByRole("radio",{name:/Class of/}).first().click();
    await click(dialog,"Continue");
    if (major) await dialog.getByRole("radio",{name:"Computer Science"}).click();
    await click(dialog,major ? "Continue" : "Skip");
    await expect(dialog).toContainText("Your chats stay.");
}

test("senior can make one confirmed move during the ordinary correction cooldown",async ({page})=>{
    await signIn(page);
    const dialog = await startMove(page);
    await chooseCollege(dialog);
    expect(await writes(page)).toEqual([]);
    await click(dialog,"Move to college");
    await expect(dialog).toContainText("Add old classmates");
    expect(await writes(page)).toEqual([{route:"/users/demo-user/school-move",method:"POST",body:{
        school_id:78,grade:expect.stringMatching(/^Class of \d{4} \(C\/O \d{4}\)$/),major:"cs"
    }}]);
    await expect(dialog).not.toContainText("Missing ID");
    await click(dialog,"Follow");
    await click(dialog,"Follow back");
    await expect(dialog.getByText("Friends",{exact:true})).toBeVisible();
    await expect(dialog.getByText("Requested",{exact:true})).toHaveCount(2);
    expect((await writes(page)).slice(1).map(w=>w.body.user_id)).toEqual(["a","b"]);
    await click(dialog,"Done");
    await page.waitForFunction(()=>sessionStorage.getItem("endedMove") === "[78,1]",null,{timeout:4000});
});

test("graduate prompt declines per account while manual entry stays available",async ({page})=>{
    await signIn(page,{graduate:true});
    const dialog = sheet(page);
    await expect(dialog).toContainText("Congrats, grad");
    await click(dialog,"Not now");
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(()=>localStorage.getItem("valid:graduation.declined.demo-user"))).toBe("1");
    await startMove(page);
    await click(dialog,"Cancel");
    expect(await writes(page)).toEqual([]);
});

test("the normal correction cannot silently consume the move",async ({page})=>{
    await signIn(page,{graduate:true,editable:true});
    // The prompt opens by itself, over the profile.
    await expect(sheet(page)).toContainText("Congrats, grad");
    await click(sheet(page),"Not now");
    await expect(sheet(page)).toHaveCount(0);
    const profile = await hub(page);
    await profile.locator('[data-profile-editor="school"]').click();
    await profile.getByLabel("ZIP code").fill("90210");
    await click(profile,"Show schools");
    await profile.getByRole("option",{name:/Valley College/}).click();
    await expect(sheet(page)).toContainText("When do you graduate?");
    expect(await writes(page)).toEqual([]);
    await click(sheet(page),"Cancel");
    await expect(profile.locator("#profileSchoolValue")).toHaveText("Westview High School");
});

test("colleges use graduation years and a major can be changed and cleared while locked",async ({page})=>{
    await signIn(page,{profile:{school_id:78,school_name:"Valley College",grade:"Class of 2027 (C/O 2027)",past_school_id:77,past_school_name:"Westview High School"}});
    const profile = await hub(page);
    const row = profile.locator('[data-college="major"]');
    await expect(row).toBeEnabled();
    await expect(profile.locator('[data-college="school"]')).toHaveCount(0);
    await row.click();
    const d = sheet(page);
    await d.getByRole("radio",{name:"Computer Science"}).click();
    await click(d,"Continue");
    await expect(row).toContainText("Computer Science");
    await expect(page.locator("#profileCard")).toContainText("Westview High School alum");
    await row.click();
    await click(d,"Not set");
    await expect(row).toContainText("Not set");
    expect(await writes(page)).toEqual([{route:"/users/demo-user/major",body:{major:"cs"}},{route:"/users/demo-user/major",body:{major:null}}]);
});

test("failed kind, disabled profile rollout, and juniors cannot start a move",async ({page})=>{
    for (const mode of [{kindFailed:true},{disabled:true},{profile:{grade:"Junior"}}]) {
        await signIn(page,mode);
        const profile = await hub(page);
        await expect(profile).toBeVisible();
        if (!mode.disabled) await page.waitForFunction(()=>window.kindReads.includes(77));
        await expect(profile.locator("[data-college=school]")).toHaveCount(0);
        expect(await writes(page)).toEqual([]);
    }
});

test("refusal stays on review with the draft intact and a non-college is rejected",async ({page})=>{
    await signIn(page,{refuse:true});
    const d = await startMove(page);
    await d.getByLabel("School, city, or ZIP").fill("90210");
    await click(d,"Show schools");
    await expect(d.getByRole("button",{name:/Westview High/})).toHaveCount(0);
    await expect(d.locator("[data-school]").first()).toContainText("Valley College");
    expect(await page.evaluate(()=>window.kindReads)).toEqual([77]);
    await d.getByRole("button",{name:/Laurel High/}).click();
    await expect(d).toContainText("Pick a college or university");
    await chooseCollege(d,false);
    await click(d,"Move to college");
    await expect(d).toContainText("Pick a college or university");
    await expect(d).toContainText("Valley College");
    await click(d,"Back");
    await expect(d).toContainText("What are you studying?");
    expect((await writes(page))[0].body.major).toBeNull();
});

test("a lost move response reconciles with the profile, even after an offline check",async ({page})=>{
    await signIn(page,{lost:"offline",retry:true});
    const d = await startMove(page);
    await chooseCollege(d,false);
    await click(d,"Move to college");
    await expect(d).toContainText("Couldn't check your move");
    await page.evaluate(()=>window.onlineAgain = true);
    await click(d,"Check again");
    await expect(d).toContainText("Couldn't load your old classmates");
    await click(d,"Try again");
    await expect(d).toContainText("Ari");
    expect(await writes(page)).toHaveLength(1);
});

test("a late move response after account change never fetches former classmates",async ({page})=>{
    await signIn(page,{slow:true});
    const d = await startMove(page);
    await chooseCollege(d);
    await click(d,"Move to college");
    await page.waitForFunction(()=>!!window.finishMove);
    await page.evaluate(()=>{
        window.viewerAPI.user = {id:"other"};
        window.finishMove();
    });
    await expect(d).toHaveAttribute("aria-busy","false");
    expect(await page.evaluate(()=>window.classReads)).toBeUndefined();
    await expect(page.locator("#profileCard")).not.toContainText("Valley College");
});

for (const theme of ["light","dark"]) test("narrow move screens in "+theme, async ({page},info)=>{
    await page.setViewportSize({width:320,height:568});
    await page.emulateMedia({colorScheme:theme});
    await signIn(page,{graduate:true});
    const d = sheet(page);
    const capture = async step => {
        await expect(d).toBeVisible();
        expect(await d.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight)).toBe(true);
        await page.screenshot({path:info.outputPath(step+"-"+theme+".png"),animations:"disabled"});
    };
    await capture("prompt");
    await click(d,"Pick my college");
    await d.getByLabel("School, city, or ZIP").fill("90210");
    await click(d,"Show schools");
    await capture("schools");
    await click(d,"Can't find your school?");
    await capture("add-school");
    await click(d,"Back");
    await d.getByLabel("School, city, or ZIP").fill("90210");
    await click(d,"Show schools");
    await d.getByRole("button",{name:/Valley College/}).click();
    await capture("years");
    await d.getByRole("radio").first().click();
    await click(d,"Continue");
    await d.getByRole("radio",{name:"Computer Science"}).click();
    await capture("major");
    await click(d,"Continue");
    await capture("confirm");
    await click(d,"Move to college");
    await expect(d).toContainText("Ari");
    await capture("classmates");
});

test("starting a move twice sends once, keeps block preferences and invalidates the old roster",async ({page})=>{
    await signIn(page,{slow:true,empty:true});
    const d = await startMove(page);
    await chooseCollege(d,false);
    await page.evaluate(()=>{
        localStorage.setItem("valid:pwa:v1:demo-user:blocked-people","kept");
        localStorage.setItem("valid:pwa:v1:demo-user:classmates","old");
        document.querySelector("[data-grad=move]").click();
        document.querySelector("[data-grad=move]").click();
    });
    await page.waitForFunction(()=>!!window.finishMove);
    await page.evaluate(()=>window.finishMove());
    await expect(d).toContainText("No old classmates");
    expect(await writes(page)).toHaveLength(1);
    expect(await page.evaluate(()=>localStorage.getItem("valid:pwa:v1:demo-user:blocked-people"))).toBe("kept");
    expect(await page.evaluate(()=>localStorage.getItem("valid:pwa:v1:demo-user:classmates"))).not.toBe("old");
    await page.goBack();
    await page.waitForFunction(()=>sessionStorage.getItem("endedMove") === "[78,1]",null,{timeout:4000});
});

test("college grade corrections only offer the signup graduation years",async ({page})=>{
    await signIn(page,{editable:true,profile:{school_id:78,school_name:"Valley College",grade:"Class of 2027 (C/O 2027)"}});
    const profile = await hub(page);
    await expect(profile.locator('[data-college="major"]')).toBeVisible();
    await profile.locator('[data-profile-editor="grade"]').click();
    await expect(profile.getByRole("radio",{name:/Class of/})).toHaveCount(8);
    await profile.getByRole("radio",{name:/Class of/}).last().click();
    await profile.locator('[data-profile-done="grade"]').click();
    await expect(profile.locator("#profileReviewButton")).toBeEnabled();
});

test("disabled or offline rollout cannot consume graduation through the correction route",async ({page})=>{
    for (const config of [{disabled:true},{noConfig:true}]) {
        await signIn(page,{graduate:true, editable:true,...config});
        const profile = await hub(page);
        await profile.locator('[data-profile-editor="school"]').click();
        await profile.getByLabel("ZIP code").fill("90210");
        await click(profile,"Show schools");
        await profile.getByRole("option",{name:/Valley College/}).click();
        await expect(profile.locator("#profileSchoolStatus")).toContainText("Moving to college is unavailable",{timeout:1500});
        await expect(profile.locator("#profileSchoolValue")).toHaveText("Westview High School");
        await expect(sheet(page)).toHaveCount(0);
        expect(await writes(page)).toEqual([]);
    }
});

test("a college never offers high school grades while the kind check is delayed",async ({page})=>{
    await signIn(page,{delayKind:true,editable:true,profile:{school_id:78,school_name:"Valley College",grade:"Class of 2027 (C/O 2027)"}});
    const profile = await hub(page);
    await profile.locator('[data-profile-editor="grade"]').click();
    await page.waitForFunction(()=>!!window.finishKind);
    expect(await profile.locator("[data-profile-grade]").count()).toBe(0);
    await page.evaluate(()=>window.finishKind());
    await expect(profile.getByRole("radio",{name:/Class of/})).toHaveCount(8);
});

test("disabling Friends during a read dismisses classmates and drops the answer",async ({page})=>{
    await signIn(page,{delayList:true,profile:{school_id:78,school_name:"Valley College",past_school_id:77,past_school_name:"Westview High School"}});
    const profile = await hub(page);
    await profile.locator('[data-college="classmates"]').click();
    await page.waitForFunction(()=>!!window.finishList);
    await page.evaluate(()=>{
        window.disableFriends = true;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(sheet(page)).toHaveCount(0,{timeout:2000});
    await page.evaluate(()=>window.finishList());
    await expect(page.locator("[data-follow]")).toHaveCount(0);
});

test("an omitted college can be requested without the profile correction path",async ({page})=>{
    await signIn(page);
    const d = await startMove(page);
    await d.getByLabel("School, city, or ZIP").fill("Distant College");
    await click(d,"Show schools");
    await expect(d).toContainText("No schools found");
    await click(d,"Can't find your school?");
    await d.getByLabel("School name").fill("Distant College");
    await d.getByLabel("City",{exact:true}).fill("Oak City");
    await d.getByLabel("State",{exact:true}).fill("CA");
    await click(d,"Add school");
    await expect(d).toContainText("When do you graduate?");
    expect(await page.evaluate(()=>window.schoolProposal)).toEqual({school_name:"Distant College",city:"Oak City",state:"CA"});
    expect(await writes(page)).toHaveLength(0);
});

test("turning off graduation during a move still applies the authenticated result",async ({page})=>{
    await signIn(page,{slow:true});
    const d = await startMove(page);
    await chooseCollege(d);
    await click(d,"Move to college");
    await page.waitForFunction(()=>!!window.finishMove);
    await page.evaluate(()=>{
        window.addEventListener("valid:config-refreshed",()=>window.rolloutChanged = true,{once:true});
        window.disableMove = true;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(()=>window.rolloutChanged);
    await expect(d).toHaveAttribute("aria-busy","true");
    await page.evaluate(()=>window.finishMove());
    await expect(d).toHaveCount(0);
    await page.waitForFunction(()=>sessionStorage.getItem("endedMove") === "[78,0]",null,{timeout:4000});
});


test("an unavailable school lookup cannot fall back to high school grades",async ({page})=>{
    await signIn(page,{kindFailed:true,editable:true,profile:{school_id:78,school_name:"Valley College",grade:"Class of 2027 (C/O 2027)"}});
    const profile = await hub(page);
    await profile.locator('[data-profile-editor="grade"]').click();
    await expect(profile.getByRole("button",{name:"Try again"})).toBeVisible();
    await expect(profile.locator("[data-profile-grade]")).toHaveCount(0);
    await click(profile,"Try again");
    await expect(profile.getByRole("button",{name:"Try again"})).toBeVisible();
    expect(await page.evaluate(()=>window.kindReads)).toEqual([78,78]);
});
