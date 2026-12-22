import {test, expect} from '@playwright/test';

test('an installed app cannot substitute its home page for a guest challenge',async ({page,browserName})=>{
    test.skip(browserName !== 'chromium', 'Use the installed Chromium worker for this regression.');
    await page.goto('/app/?signin=1',{waitUntil:'domcontentloaded'});
    await page.evaluate(async()=>{
        await navigator.serviceWorker.register('/app/service-worker.js');
        await navigator.serviceWorker.ready;
    });
    const code='f301ddc1-f58c-4869-937b-42db879f3321';
    await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:{rating:1200}}));
    await page.goto('/quiz/?c='+code+'&ignored=yes',{waitUntil:'commit'});
    await expect(page).toHaveURL(new RegExp('/app/quiz/\\?c='+code+'$'));
    await expect(page.locator('main.sq')).toBeVisible();
    const scope=await page.evaluate(async()=>
        new URL((await navigator.serviceWorker.getRegistration(location.href)).scope).pathname);
    expect(scope).toBe('/app/quiz/');
});
