import { expect } from "@playwright/test";

// Recent's first circle: Who's down? when it is on, else Make a plan.
export const START = ".chat-recent-rail :is([data-down=start], [data-plans])";

// Plans, as someone reaches it: the circle, then "Your plans" on the camera.
export async function openPlans(page) {
    await page.locator(START).click();
    const screen = page.locator("#plansScreen");
    await expect(screen.locator(".pl-your-plans, .pl-history, .pl-people").first()).toBeAttached();
    const plans = screen.locator(".pl-your-plans");
    if (await plans.count()) await plans.click();
    return screen;
}

export const openStart = async page => {
    await page.locator(START).click();
    return page.locator("#plansScreen");
};
