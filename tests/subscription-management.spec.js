import { test, expect } from '@playwright/test';
import { modulePath } from './fixtures/app-modules.js';

// Records the pages the app opens instead of opening them.
const recordOpened = page => page.evaluate(() => {
    window.opened = [];
    window.open = url => {
        const tab = opened.push(url) - 1;
        return { location: { replace: next => { opened[tab] = next; } }, close() {} };
    };
});

test('management link survives sign-in and requires confirmation to cancel', async ({ page }) => {
    await page.goto('/app/?demo=1&signin=1&godmode=1&freeweek=0&manage=god-mode');
    await expect(page.locator('#profileDialog')).not.toBeVisible();
    await expect(page).toHaveURL(/manage=god-mode/);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.locator('#profileDialog')).toBeVisible();
    await expect(page.locator('#godModeUnsubscribeButton')).toBeVisible();
    await expect(page.locator('#godModeUnsubscribeButton')).toBeEnabled();
    await expect(page).not.toHaveURL(/manage=god-mode/);
    await expect(page.locator('#godModeUnsubscribeButton')).toHaveText('Manage God Mode');
    // GodModePlanSheet: the plan first; only "Unsubscribe" goes on to cancel.
    const plan = page.getByRole('dialog', { name: 'God Mode', exact: true });
    await page.locator('#godModeUnsubscribeButton').click();
    await expect(plan).toContainText(/Renews \w{3} \d{1,2} · on the web/);
    await plan.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(plan).toBeHidden();
    await page.locator('#godModeUnsubscribeButton').click();
    await plan.getByRole('button', { name: 'Unsubscribe', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Unsubscribe from God Mode?', exact: true });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Keep God Mode', exact: true }).click();
    await expect(page.locator('#godModeUnsubscribeButton')).toBeEnabled();
    await page.locator('#godModeUnsubscribeButton').click();
    await plan.getByRole('button', { name: 'Unsubscribe', exact: true }).click();
    await confirmation.getByRole('button', { name: 'Unsubscribe', exact: true }).click();
    await expect(page.locator('#profileGodModeStatus')).toContainText('Unsubscribed');
    await expect(page.locator('#godModeUnsubscribeButton')).toHaveText(/^God Mode ends \w{3} \d{1,2}$/);
});

// GodModeSubscriptionRow: a cancelled subscription still opens the portal, to resubscribe.
test('a cancelled God Mode still opens billing, and shows the change on the way back', async ({ page }) => {
    await page.goto('/app/?demo=1&signin=1&godmode=1&freeweek=0&manage=god-mode');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await recordOpened(page);
    const row = page.locator('#godModeUnsubscribeButton');
    const plan = page.locator('#godModePlanDialog');
    await row.click();
    await plan.getByRole('button', { name: 'Unsubscribe', exact: true }).click();
    await page.locator('.ui-sheet').getByRole('button', { name: 'Unsubscribe', exact: true }).click();
    await expect(row).toHaveText(/^God Mode ends \w{3} \d{1,2}$/);

    await expect(row).toBeEnabled({ timeout: 2000 });
    await row.click();
    await expect.poll(() => page.evaluate(() => opened)).toEqual(['https://billing.stripe.com/demo']);
    await expect(plan).toBeHidden();
    await expect(row).toBeEnabled();

    const comeBack = (answer) => page.evaluate(async ({ path, answer }) => {
        const { DemoAPI } = await import(path);
        const read = DemoAPI.prototype.getGodModeBilling;
        window.billingReads = 0;
        DemoAPI.prototype.getGodModeBilling = async function () {
            window.billingReads += 1;
            return { ...await read.call(this), ...answer };
        };
        document.dispatchEvent(new Event('visibilitychange'));
    }, { path: modulePath('demo-api.js'), answer });
    // Stripe didn't answer: still what we last knew.
    await comeBack({ stripe_status: null, cancel_at_period_end: null });
    await expect.poll(() => page.evaluate(() => billingReads)).toBe(1);
    await expect(row).toHaveText(/^God Mode ends/);
    // Renewed in Stripe: back to the plan sheet.
    await row.click();
    await expect.poll(() => page.evaluate(() => opened.length)).toBe(2);
    await comeBack({ stripe_status: 'active', cancel_at_period_end: false });
    await expect(row).toHaveText('Manage God Mode');
    await row.click();
    await expect(plan).toContainText(/Renews \w{3} \d{1,2} · on the web/);
});

test('a card fixed in Stripe turns God Mode back on when they return to the paywall', async ({ page }) => {
    await page.goto('/app/?demo=1&signin=1&recap=off&godmodebilling=past_due');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await recordOpened(page);
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    await page.locator('#godModeCard button').click();
    const paywall = page.locator('#godModePitchDialog');
    await paywall.getByRole('button', { name: /^Fix your card/ }).click();
    await expect.poll(() => page.evaluate(() => opened)).toEqual(['https://billing.stripe.com/demo']);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const getUser = DemoAPI.prototype.getUser;
        DemoAPI.prototype.getUser = async function (...args) { return { ...await getUser.apply(this, args), subscribed_user: true }; };
        DemoAPI.prototype.getGodModeBilling = async () => ({ subscribed: true, provider: 'stripe', stripe_status: 'active', manage: 'stripe_portal',
            cancel_at_period_end: false, web_checkout: { available: false, reason: 'subscribed' } });
        document.dispatchEvent(new Event('visibilitychange'));
    }, modulePath('demo-api.js'));
    await expect(paywall).toBeHidden();
    await expect(page.locator('#godModeCard')).toContainText('God Mode Active');
});

// An App Store payer in Profile information; `answer` and `offer` override the server's.
async function appStorePayer(page, { answer = {}, offer } = {}) {
    await page.goto('/app/?demo=1&signin=1&godmode=1&godmodeprovider=apple&manage=god-mode');
    await page.evaluate(async ({ path, answer, offer }) => {
        const { DemoAPI } = await import(path);
        const read = DemoAPI.prototype.getGodModeBilling;
        DemoAPI.prototype.getGodModeBilling = async function () { return { ...await read.call(this), ...answer }; };
        if (offer) DemoAPI.prototype.getGodModeRetentionOffer = () => offer === 'slow' ? new Promise(() => {}) : Promise.resolve(offer);
        window.stripeCalls = [];
        for (const name of ['unsubscribeFromGodMode', 'createGodModeBillingPortal', 'acceptGodModeRetentionOffer', 'declineGodModeRetentionOffer', 'createGodModeCheckout'])
            DemoAPI.prototype[name] = async () => { stripeCalls.push(name); return {}; };
    }, { path: modulePath('demo-api.js'), answer, offer });
    await recordOpened(page);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.locator('#profileDialog')).toBeVisible();
    return page.locator('#godModeUnsubscribeButton');
}
const APPLE = 'https://apps.apple.com/account/subscriptions';

test('an App Store subscriber manages God Mode on Apple\'s page, never in Stripe', async ({ page }) => {
    const row = await appStorePayer(page);
    await expect(row).toHaveText('Manage God Mode', { timeout: 2000 });
    await row.click();
    const plan = page.getByRole('dialog', { name: 'God Mode', exact: true });
    await expect(plan).toContainText(/Active through \w{3} \d{1,2} · App Store/);
    expect(await page.evaluate(() => opened)).toEqual([]);
    await plan.getByRole('button', { name: 'Unsubscribe', exact: true }).click();
    await expect.poll(() => page.evaluate(() => opened)).toEqual([APPLE]);
    // The free week needs StoreKit, so it is never offered here.
    await expect(page.locator('dialog.ui-sheet[open]')).toHaveCount(0);
    await expect(row).toBeEnabled();
    expect(await page.evaluate(() => stripeCalls)).toEqual([]);
});

test('an App Store free week is not lost without a warning', async ({ page }) => {
    const row = await appStorePayer(page, { offer: { available: false, reason: 'in_free_week', provider: 'apple', paid_through: '2026-12-28T20:00:00Z' } });
    const warning = page.getByRole('dialog', { name: 'Unsubscribe from God Mode?', exact: true });
    for (const [button, pages] of [['Keep God Mode', []], ['Unsubscribe', [APPLE]]]) {
        await row.click();
        await page.locator('#godModePlanUnsubscribe').click();
        await expect(warning).toContainText("You'll lose your free week.");
        await warning.getByRole('button', { name: button, exact: true }).click();
        await expect(warning).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => opened)).toEqual(pages);
    }
    expect(await page.evaluate(() => stripeCalls)).toEqual([]);
});

test('a slow free-week check never holds up an App Store cancel for long', async ({ page }) => {
    const row = await appStorePayer(page, { offer: 'slow' });
    await row.click();
    await page.locator('#godModePlanUnsubscribe').click();
    await expect.poll(() => page.evaluate(() => opened), { timeout: 6000 }).toEqual([APPLE]);
});

test('only an App Store cancellation says when an App Store God Mode ends', async ({ page }) => {
    // A web subscription set to cancel beside it is not this one.
    let row = await appStorePayer(page, { answer: { stripe_status: 'active', cancel_at_period_end: true } });
    await expect(row).toHaveText('Manage God Mode');
    row = await appStorePayer(page, { answer: { cancel_at_period_end: true } });
    await expect(row).toHaveText(/^God Mode ends \w{3} \d{1,2}$/);
    await row.click();
    await expect.poll(() => page.evaluate(() => opened)).toEqual([APPLE]);
    await expect(page.locator('#godModePlanDialog')).toBeHidden();
});

test('God Mode that was given, not bought, has nothing to manage', async ({ page }) => {
    const row = await appStorePayer(page, { answer: { provider: 'grant', manage: null } });
    await expect(page.locator('#deleteAccountButton')).toBeVisible();
    await expect(row).toBeHidden();
    await expect(page.locator('#godModeBillingRow')).toBeHidden();
});

test('public management page provides web and App Store paths', async ({ page }) => {
    await page.goto('/manage-subscription.html');
    await expect(page.getByRole('link', { name: 'Open subscription settings', exact: true }))
        .toHaveAttribute('href', '/app/?signin=1&tab=profile&manage=god-mode');
    await expect(page.getByRole('link', { name: 'open the billing portal', exact: true }))
        .toHaveAttribute('href', /^https:\/\/billing\.stripe\.com\/p\/login\//);
    await expect(page.getByRole('link', { name: 'Open Apple subscriptions', exact: true }))
        .toHaveAttribute('href', 'https://apps.apple.com/account/subscriptions');
});
