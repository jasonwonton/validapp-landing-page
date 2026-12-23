import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function mine(page, mode = "tools", chat = false) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=" + mode);
    await page.evaluate(async ({ path, chat }) => {
        const { DemoAPI } = await import(path);
        const read = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await read.apply(this, args), enable_web_for_you: true, for_you_enabled: true, for_you_saves_enabled: true, for_you_chat_enabled: chat };
        };
    }, { path: modulePath("demo-api.js"), chat });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator("[data-fy-edit-profile]")).toBeVisible();
    return profile;
}

const requests = async (page, pattern) => (await page.evaluate(() => window.__validForYou.debug().requests)).filter(r => pattern.test(r.path));
const history = page => requests(page, /profile-view-history/);
const song = page => requests(page, /favorite-song/);

async function editorViewer(page, viaSwitcher = false, holdPrivacy = false) {
    const profile = await mine(page, "tools", holdPrivacy);
    if (holdPrivacy) await page.evaluate(async path => {
        const api = await (await import(path)).forYouSetupAPI();
        const pending = new Promise(resolve => { window.returnPrivacy = resolve; });
        for (const method of ["blockedWords", "messagesFrom"]) {
            const read = api[method];
            api[method] = async id => {
                const value = await read(id);
                await pending;
                return value;
            };
        }
    }, modulePath("for-you/profile-gate.js"));
    // Give the last paged viewer a real public profile in the local demo.
    await page.evaluate(async path => {
        const { forYouSetupAPI } = await import(path);
        const api = await forYouSetupAPI();
        const { views } = api;
        api.views = async (id, cursor) => {
            const result = await views(id, cursor);
            if (cursor) Object.assign(result.viewers.at(-1), { id:"a1000000-0000-4000-8000-000000000001", username:"maya.makes" });
            return result;
        };
    }, modulePath("for-you/profile-gate.js"));
    const switcher = page.locator("[data-for-you-switcher]");
    if (viaSwitcher) {
        await profile.locator("[data-fy-switcher]").click();
        await switcher.locator("[data-switcher-edit]").first().click();
    } else await profile.locator("[data-fy-edit-profile]").click();
    const editor = page.locator("[data-for-you-edit]");
    await editor.getByPlaceholder("Add a bio").fill("My unsaved bio");
    await editor.locator("[data-history]").click();
    const views = page.getByRole("dialog", { name: "Profile views", exact: true });
    await views.getByRole("button", { name:"See profile views" }).click();
    await expect(views.locator("[data-viewer]")).toHaveCount(30);
    await views.locator("[data-viewer]").last().scrollIntoViewIfNeeded();
    const viewer = views.locator('button[data-viewer="a1000000-0000-4000-8000-000000000001"]');
    await expect(viewer).toBeVisible({ timeout: 1500 });
    await viewer.scrollIntoViewIfNeeded();
    return { views, viewer, switcher, editor, target:page.locator(".fy-profile-screen").last() };
}

test("a session reset inside a viewer discards the editor, history and switcher", async ({ page }) => {
    const { viewer, target } = await editorViewer(page, true);
    await viewer.click();
    await expect(target).toContainText("Sketchbook");
    await page.evaluate(() => window.__validForYou.reset());
    await expect(page.locator("[data-for-you-edit], [data-for-you-switcher], .fy-privacy-screen, .fy-profile-screen")).toHaveCount(0);
});

test("leaving a viewer with the toolbar restores the editor over its switcher", async ({ page }) => {
    const { viewer, target, switcher, editor, views } = await editorViewer(page, true);
    await viewer.click();
    await expect(target).toContainText("Sketchbook");
    await target.locator("[data-fy-close]").click();
    await expect(viewer).toBeFocused();
    await views.getByRole("button", { name:"Back" }).click();
    await editor.locator("[data-edit=cancel]").click();
    await expect(switcher).toBeVisible({ timeout:1500 });
    await page.goBack();
    await expect(switcher).toHaveCount(0);
    await expect(page.locator(".fy-profile-screen [data-fy-edit-profile]")).toBeVisible();
});

test("a profile change as the editor steps aside drops the pending viewer and draft", async ({page}) => {
    const { views, viewer } = await editorViewer(page);
    await views.evaluate(dialog => dialog.addEventListener("close", () => {
        window.dispatchEvent(new CustomEvent("valid:for-you-profiles"));
    }, { once:true }));
    await viewer.click();
    await expect(page.locator("[data-for-you-edit], .fy-privacy-screen")).toHaveCount(0);
    await expect(page.locator(".fy-profile-screen")).toHaveCount(1);
    expect(await requests(page, /a1000000-0000-4000-8000-000000000001\/public/)).toHaveLength(0);
});

test("a viewer blocked from their profile no longer appears when the draft resumes", async ({ page }) => {
    const { viewer, target, views, editor } = await editorViewer(page);
    const id = await viewer.getAttribute("data-viewer");
    await viewer.click();
    await expect(target).toContainText("Sketchbook");
    await page.evaluate(async ({ path, id }) => (await import(path)).forYouScreens().blockOwner(id),
        { path:modulePath("for-you/profile-gate.js"), id });
    await expect(views).toBeVisible();
    await expect(viewer).toHaveCount(0, { timeout:1500 });
    await views.getByRole("button", { name:"Back" }).click();
    await expect(editor.getByPlaceholder("Add a bio")).toHaveValue("My unsaved bio");
});

// Model a second device changing this profile between opening Edit and Save.
async function songConflict(page, mode = "changed") {
    const profile = await mine(page);
    if (mode === "removed") await page.evaluate(async path => {
        const { forYouSetupAPI } = await import(path);
        const api = await forYouSetupAPI();
        const result = await api.profiles();
        const [target] = Array.isArray(result) ? result : result.identities;
        api.profiles = async () => [{ ...target, favorite_song:{track_id:"3234567890123456789012", title:"Old song"} }];
    }, modulePath("for-you/profile-gate.js"));
    await profile.locator("[data-fy-edit-profile]").click();
    const editor = page.locator("[data-for-you-edit]");
    await editor.getByPlaceholder("Add a bio").fill("Keep this draft");
    await editor.locator("[data-edit=song]").click();
    const picker = page.getByRole("dialog", { name:"Favorite song" });
    await picker.getByPlaceholder("Search songs or artists").fill("moon");
    await picker.getByText("Moonlight").click();
    await page.evaluate(async ({path,mode}) => {
        const { forYouSetupAPI } = await import(path);
        const api = await forYouSetupAPI();
        const { edit, profiles } = api;
        const result = await profiles();
        const [target] = Array.isArray(result) ? result : result.identities;
        const other = { ...target, id:"different-profile", username:"another", favorite_song:null };
        const song = mode === "removed" ? null : { track_id:"2234567890123456789012", provider:"spotify", title:"Watercolors", artist:"Daybreak" };
        window.edits = [];
        window.reads = 0;
        api.profiles = async () => {
            window.reads++;
            if (mode === "delayed") await new Promise(resolve => { window.releaseSongRead = resolve; });
            if (mode === "missing" && window.reads === 1) return [other];
            if (mode === "disabled") return [{ ...target, favorite_song_available:false }];
            return { identities:[other, { ...target, favorite_song:song }] };
        };
        api.edit = async (id, body) => {
            window.edits.push({ id, ...body });
            if (mode === "unrelated") throw { status:409, detail:{ code:"username_taken", message:"That username is already taken." } };
            if (body.song !== undefined && body.expectedSong?.track_id !== song?.track_id) {
                throw { status:409, detail:{ code:"favorite_song_conflict", message:"Your favorite song changed somewhere else. Check it and try again." } };
            }
            return edit(id, body);
        };
    }, {path: modulePath("for-you/profile-gate.js"), mode});
    await editor.locator("[data-edit=save]").click();
    return editor;
}

test("unavailable profile tools make no requests and leave legacy counts and edits alone", async ({page}) => {
    const profile = await mine(page, "mine");
    await profile.locator("[data-fy-views]").click();
    await expect(profile.locator("[data-fy-views-note]")).toBeVisible();
    await profile.locator("[data-fy-edit-profile]").click();
    await expect(page.locator("[data-for-you-edit]")).toBeVisible();
    await expect(page.locator("[data-edit=song],[data-history]")).toHaveCount(0);
    expect(await history(page)).toHaveLength(0);
    expect(await song(page)).toHaveLength(0);
});

for (const colorScheme of ["light", "dark"]) test.describe(colorScheme, () => {
    test.use({ colorScheme, viewport: { width: colorScheme === "light" ? 320 : 390, height: 720 } });
    test("editor viewer opens and returns to the same page and unsaved draft", async ({ page }, info) => {
        const viaSwitcher = colorScheme === "dark";
        const { viewer, target, views, switcher, editor } = await editorViewer(page, viaSwitcher);
        const scroll = () => views.locator(".fy-setup-scroll").evaluate(node => node.scrollTop);
        const before = await scroll();
        expect(before).toBeGreaterThan(0);
        await viewer.click();
        await expect(target).toContainText("Sketchbook");
        await expect(page.locator("dialog[open]")).toHaveCount(0);
        await expect(target.locator("[data-fy-edit-profile]")).toHaveCount(0);
        await expect(target.locator("[data-fy-tile]").first()).toBeVisible();
        await expect(target.locator("[data-fy-follow-action]")).toContainText("@jules.fy");
        await page.screenshot({ path:info.outputPath(`viewer-${colorScheme}.png`), animations:"disabled", scale:"css" });
        if (viaSwitcher) await page.goBack();
        else await target.locator("[data-fy-close]").click();
        await expect(viewer).toBeFocused();
        expect(await scroll()).toBe(before);
        await expect(views.locator("[data-viewer]")).toHaveCount(31);
        expect(await history(page)).toHaveLength(3);
        await page.screenshot({ path:info.outputPath(`returned-${colorScheme}.png`), animations:"disabled", scale:"css" });
        await views.getByRole("button", { name:"Back" }).click();
        await expect(editor.getByPlaceholder("Add a bio")).toHaveValue("My unsaved bio");
        await editor.locator("[data-edit=cancel]").click();
        if (viaSwitcher) {
            await expect(switcher).toBeVisible();
            await switcher.locator("[data-switcher=done]").click();
        }
        await expect(page.locator(".fy-profile-screen [data-fy-edit-profile]")).toBeVisible();
    });
    test("a favorite song conflict preserves the draft and waits for a second Save", async ({page}, info) => {
        const editor = await songConflict(page);
        await expect(editor).toContainText("Watercolors", { timeout:2500 });
        await expect(editor.locator("[data-edit=song]")).toContainText("Moonlight");
        await expect(editor.getByPlaceholder("Add a bio")).toHaveValue("Keep this draft");
        expect(await page.evaluate(() => window.edits.length)).toBe(1);
        await page.screenshot({ path:info.outputPath(`song-conflict-${colorScheme}.png`) });
        await editor.locator("[data-edit=save]").click();
        await expect(editor).toHaveCount(0);
        const edits = await page.evaluate(() => window.edits);
        expect(edits).toHaveLength(2);
        expect(edits[1]).toMatchObject({ id:edits[0].id, bio:"Keep this draft", song:{ title:"Moonlight" }, expectedSong:{ title:"Watercolors" } });
    });
    test("profile views explain reciprocal visibility, mark only the displayed page and paginate once", async ({ page }, info) => {
        const profile = await mine(page);
        await profile.locator("[data-fy-views]").click();
        const screen = page.getByRole("dialog", { name: "Profile views", exact: true });
        await expect(screen).toBeVisible({ timeout: 2500 });
        await expect(screen).toContainText("profiles you view can see you too");
        expect(await history(page)).toHaveLength(0);
        await screen.getByRole("button", { name: "See profile views" }).click();
        await expect(screen.locator("[data-viewer]")).toHaveCount(30);
        await expect.poll(async () => (await history(page)).length).toBe(2);
        expect((await history(page))[1].body).toEqual({through:"2026-12-22T16:00:00Z"});
        await page.screenshot({ path: info.outputPath(`views-${colorScheme}.png`) });
        await expect(screen.getByRole("button", {name:"Try again"})).toBeHidden();
        await screen.locator("[data-viewer]").last().scrollIntoViewIfNeeded();
        await expect(screen.locator("[data-viewer]")).toHaveCount(31);
        expect(await history(page)).toHaveLength(3);
        await screen.getByRole("button", {name:"Turn off profile views"}).click();
        await expect(screen.locator("[data-viewer]")).toHaveCount(0);
        await screen.getByRole("button", {name:"Turn on profile views"}).click();
        await expect(screen.getByText("No profile views in the last 7 days.")).toBeVisible();
        expect((await history(page)).filter(r => r.body?.enabled != null).map(r=>r.body.enabled)).toEqual([false,true]);
    });

    test("a favorite song stays local until Save and the search sends one body without exposing text in URLs", async ({page}, info) => {
        const profile = await mine(page);
        await profile.locator("[data-fy-edit-profile]").click();
        const editor = page.locator("[data-for-you-edit]");
        await editor.getByPlaceholder("Add a bio").fill("Keep this");
        await editor.locator("[data-history]").click({ timeout: 2500 });
        await page.getByRole("dialog",{ name: "Profile views" }).getByRole("button",{name:"Back"}).click();
        expect(await history(page)).toHaveLength(0);
        expect(await song(page)).toHaveLength(0);
        await editor.locator("[data-edit=song]").click();
        const picker = page.getByRole("dialog", {name:"Favorite song"});
        await expect(picker.getByText("Popular this year")).toBeVisible();
        const search = picker.getByPlaceholder("Search songs or artists");
        await search.fill("m");
        await search.fill("mo");
        await search.fill("moon");
        await expect(picker.getByText("Moonlight")).toBeVisible();
        await page.screenshot({path: info.outputPath(`song-${colorScheme}.png`)});
        await picker.getByText("Moonlight").click();
        const calls = await song(page);
        expect(calls).toHaveLength(2);
        expect(calls[1]).toMatchObject({ method:"POST", body:{q:"moon",limit:10} });
        expect(calls[1].path).not.toContain("moon");
        await expect(editor.getByPlaceholder("Add a bio")).toHaveValue("Keep this");
        const edits = async () => (await requests(page,/posting-identities\/[^/]+$/)).filter(r => r.method === "PUT");
        expect(await edits()).toHaveLength(0);
        await editor.locator("[data-edit=save]").click();
        await expect(editor).toHaveCount(0);
        const first = (await edits())[0].body;
        expect(first).toMatchObject({bio:"Keep this",favorite_song_track_id:"1234567890123456789012",favorite_song_provider:"spotify",favorite_song_expected_track_id:null});
        await profile.locator("[data-fy-edit-profile]").click();
        await editor.locator("[data-edit=remove-song]").click();
        await editor.locator("[data-edit=save]").click();
        await expect(editor).toHaveCount(0);
        expect((await edits())[1].body).toMatchObject({favorite_song_track_id:null, favorite_song_expected_track_id:first.favorite_song_track_id});
    });
});

test("a missing target blocks Save until a read succeeds and keeping the current song omits the song edit", async ({page}) => {
    const editor = await songConflict(page, "missing");
    await expect(editor.locator("[data-edit=save]")).toBeDisabled();
    await editor.getByRole("button", {name:"Try again", exact:true}).click();
    await expect(editor).toContainText("Watercolors");
    expect(await page.evaluate(() => window.edits.length)).toBe(1);
    await editor.getByRole("button", {name:"Keep current song"}).click();
    await expect(editor.locator("[data-edit=song]")).toContainText("Watercolors");
    await editor.locator("[data-edit=save]").click();
    await expect(editor).toHaveCount(0);
    const puts = (await requests(page,/posting-identities\/[^/]+$/)).filter(r => r.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toEqual({username:"jules.fy", bio:"Keep this draft"});
});

test("a remote removal uses an explicit empty expectation on the next Save", async ({page}) => {
    const editor = await songConflict(page, "removed");
    await expect(editor).toContainText("Your song was removed");
    await editor.locator("[data-edit=save]").click();
    await expect(editor).toHaveCount(0);
    const puts = (await requests(page,/posting-identities\/[^/]+$/)).filter(r => r.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toMatchObject({favorite_song_track_id:"1234567890123456789012", favorite_song_expected_track_id:null});
});

test("a profile that no longer allows songs cannot overwrite the published choice", async ({page}) => {
    const editor = await songConflict(page, "disabled");
    await expect(editor.locator("[data-edit=save]")).toBeDisabled();
    await expect(editor.getByRole("button", {name:"Try again", exact:true})).toBeVisible();
    expect(await page.evaluate(() => window.edits.length)).toBe(1);
});

test("an unrelated 409 leaves the song draft and expected song unchanged", async ({page}) => {
    const editor = await songConflict(page, "unrelated");
    await expect(editor).toContainText("That username is already taken.");
    await expect(editor.locator("[data-edit=song]")).toContainText("Moonlight");
    expect(await page.evaluate(() => window.reads)).toBe(0);
});

test("an account reset discards a late song conflict read", async ({page}) => {
    const editor = await songConflict(page, "delayed");
    await page.waitForFunction(() => !!window.releaseSongRead);
    await page.evaluate(() => {
        window.__validForYou.reset();
        window.releaseSongRead();
    });
    await expect(editor).toHaveCount(0);
    expect(await page.evaluate(() => window.edits.length)).toBe(1);
});

test("the same Edit control survives a profile refresh and a rapid second tap opens only one editor", async ({page}) => {
    const profile = await mine(page);
    const edit = profile.locator("[data-fy-edit-profile]");
    await expect(profile.locator(".fy-tile").first()).toBeVisible();
    const original = await edit.elementHandle();
    await edit.click();
    const editor = page.locator("[data-for-you-edit]");
    await editor.getByPlaceholder("Add a bio").fill("Updated bio");
    await editor.locator("[data-edit=save]").click();
    await expect(profile.getByText("Updated bio")).toBeVisible();
    expect(await original.evaluate(button => button.isConnected)).toBe(true);
    await edit.evaluate(button => { button.click(); button.click(); });
    await expect(editor).toHaveCount(1);
    await editor.locator("[data-edit=cancel]").click();
    await expect(editor).toHaveCount(0);
});

test("privacy reads arriving during a viewer visit update the retained editor", async ({ page }) => {
    const { viewer, target, views, editor } = await editorViewer(page, false, true);
    await viewer.click();
    await expect(target).toContainText("Sketchbook");
    await page.evaluate(() => window.returnPrivacy());
    await target.locator("[data-fy-close]").click();
    await expect(viewer).toBeFocused();
    await views.getByRole("button", { name: "Back" }).click();
    await expect(editor.locator("[data-words]")).toBeVisible({ timeout: 1500 });
    await expect(editor.locator("[data-pick]").first()).toBeVisible({ timeout: 1500 });
    await expect(editor.getByPlaceholder("Add a bio")).toHaveValue("My unsaved bio");
});
