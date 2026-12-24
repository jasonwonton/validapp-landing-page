import { test, expect } from "@playwright/test";
import { START, openPlans } from "./fixtures/plans.js";

// Android and browser Back inside Plans do what the screen's own Back does.
async function chats(page) {
    await page.setViewportSize({width:412,height:915});
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await expect(page.locator(START)).toBeVisible();
    return page.locator("#plansScreen");
}
const tap = (screen,key) => screen.locator(`[data-plan="${key}"]`).first().click({timeout:3500});

test("browser Back in Make a plan goes one step, then asks before it drops the plan", async ({page})=>{
    const screen = await chats(page);
    await openPlans(page);
    await tap(screen,"compose");
    const noah = screen.locator('[data-plan=pick]',{hasText:"Noah"});
    await noah.click();
    await tap(screen,"edit");
    await screen.locator("[data-plan=activity][data-id=get_food]").click();
    await screen.getByText("This weekend").click();
    const question = page.locator(".ui-sheet",{hasText:"Discard this plan?"});

    // Three in a row, with no tap between them.
    await page.goBack();
    await expect(screen.locator("[data-plan=activity][data-id=get_food]")).toHaveAttribute("aria-pressed","true");
    await page.goBack();
    await expect(noah).toHaveAttribute("aria-pressed","true");
    await page.goBack();
    await expect(question).toBeVisible();
    await page.getByRole("button",{name:"Keep editing"}).click();
    await expect(question).toHaveCount(0);
    await expect(noah).toHaveAttribute("aria-pressed","true");

    // Back on the question keeps the plan too; Discard drops it.
    await page.goBack();
    await expect(question).toBeVisible();
    await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(noah).toHaveAttribute("aria-pressed","true");
    await page.goBack();
    await page.getByRole("button",{name:"Discard"}).click();
    await expect(screen.getByRole("heading",{name:"Your plans"})).toBeVisible();
    // With nothing to lose, Back leaves Plans for Chats as before.
    await page.goBack();
    await expect(screen).toHaveCount(0);
    await expect(page.locator(START)).toBeVisible();
    await expect(page).toHaveURL(/tab=chats/);
});

test("browser Back from a Hangout pic returns to the Hangout", async ({page})=>{
    const screen = await chats(page);
    await openPlans(page);
    await tap(screen,"hangout");
    await tap(screen,"photo");
    await expect(screen.locator(".pl-viewer")).toBeVisible();
    await page.goBack();
    await expect(screen.locator(".pl-album")).toBeVisible();
    await page.goBack();
    await expect(screen.getByRole("heading",{name:"Your plans"})).toBeVisible();
    await page.goBack();
    await expect(screen).toHaveCount(0);
});
