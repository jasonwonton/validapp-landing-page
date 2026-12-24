import { expect, test } from '@playwright/test';

const artwork = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path fill="red" d="M0 0h256v256H0z"/></svg>';
const cdnURL = 'https://validappcdn.com/questions/images/poll_share_feed.jpeg';

async function openPoll(page, { missing = false, imageURL = cdnURL } = {}) {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
        Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => {
            const bitmap = await createImageBitmap(files[0]);
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width; canvas.height = bitmap.height;
            const context = canvas.getContext('2d');
            context.drawImage(bitmap, 0, 0);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
            let red = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i] > 240 && pixels[i + 1] < 20 && pixels[i + 2] < 20) red++;
            }
            window.sharedPoll = { width: bitmap.width, height: bitmap.height, red };
            bitmap.close();
        } });
    });
    // Model the browser's blocked CORS reads while allowing normal image display.
    await page.route(imageURL, route => {
        if (route.request().resourceType() === 'fetch' || route.request().headers().origin) return route.abort('blockedbyresponse');
        return route.fulfill({ contentType: 'image/svg+xml', body: artwork });
    });
    await page.route('**/api/v1/media/questions/images/poll_share_feed.jpeg', route => route.fulfill(
        missing ? { status: 404, body: 'Not found' } : { contentType: 'image/svg+xml', body: artwork },
    ));
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async url => {
        const { DemoAPI } = await import('/app/demo-api.js');
        const original = DemoAPI.prototype.getPersonalFeed;
        DemoAPI.prototype.getPersonalFeed = function(...args) {
            this.personalFeed.find(item => item.question_answer_id === 9001).image_url = url;
            return original.apply(this, args);
        };
    }, imageURL);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.locator('[data-feed-detail="9001"]').click();
    // Opening detail can replace the image during rendering. Observe the live
    // element's decoded dimensions instead of holding a stale decode() promise.
    await expect(page.locator('#feedDetailBody .feed-detail-art img')).toHaveJSProperty('naturalWidth', 256);
}

for (const platform of ['Snapchat', 'Instagram', 'TikTok']) {
    test(`${platform} share retains artwork when the CDN has no CORS headers`, async ({ page }) => {
        await openPoll(page);
        await expect(page.locator('.feed-detail-selection-indicator')).toHaveText('👆');
        const recovery = page.waitForResponse('**/api/v1/media/questions/images/poll_share_feed.jpeg');
        await page.getByRole('button', { name: `Share poll to ${platform}` }).click();
        expect((await recovery).status()).toBe(200);
        await expect.poll(() => page.evaluate(() => window.sharedPoll?.red || 0)).toBeGreaterThan(100_000);
        expect(await page.evaluate(() => window.sharedPoll)).toMatchObject({ width: 900, height: 1600 });
    });
}

test('unrecoverable artwork shows a retry error instead of sharing an incomplete photo', async ({ page }) => {
    await openPoll(page, { missing: true });
    const button = page.getByRole('button', { name: 'Share poll to Snapchat' });
    await button.click();
    await expect(page.locator('#feedDetailStatus')).toContainText('Could not create the poll photo');
    expect(await page.evaluate(() => window.sharedPoll)).toBeUndefined();
    await expect(button).toBeEnabled();
});

test('untrusted artwork hosts never use the public media fallback', async ({ page }) => {
    const requests = [];
    page.on('request', request => { if (request.url().includes('/api/v1/media/')) requests.push(request.url()); });
    await openPoll(page, { imageURL: 'https://untrusted.example/questions/images/poll_share_feed.jpeg' });
    await page.getByRole('button', { name: 'Share poll to TikTok' }).click();
    await expect(page.locator('#feedDetailStatus')).toContainText('Could not create the poll photo');
    expect(requests).toEqual([]);
});

async function socialShare(page, errors) {
    await page.evaluate(async names => {
        window.attempts = [];
        window.tracked = [];
        const { DemoAPI } = await import('/app/demo-api.js');
        // A reply's share is counted by its handoff event, as on iPhone; ask-shares only makes the link.
        DemoAPI.prototype.recordAnonymousReplyShare = async (_id, _question, { platform, event_stage }) => {
            if (event_stage === 'handoff_succeeded') window.tracked.push(platform);
        };
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
        Object.defineProperty(navigator, 'share', { configurable: true, value: async payload => {
            const file = payload.files[0];
            window.firstFile ||= file;
            window.attempts.push({ keys: Object.keys(payload), same: file === window.firstFile, type: file.type });
            const error = names.shift();
            if (error) throw new DOMException('Share interrupted', error);
        } });
    }, errors);
}

test('TikTok gets only the poll PNG and a fresh tap reuses it after activation expires', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await openPoll(page);
    await socialShare(page, ['NotAllowedError']);
    await page.getByRole('button', { name: 'Share poll to TikTok' }).click();
    const retry = page.getByRole('button', { name: 'Share image', exact: true });
    await expect(retry).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('poll-retry-light.png') });
    await retry.click();
    await expect(page.locator('#feedDetailStatus')).toBeEmpty();
    const attempt = { keys: ['files'], same: true, type: 'image/png' };
    expect(await page.evaluate(() => window.attempts)).toEqual([attempt, attempt]);
});

test('canceling an Instagram share dismisses recovery without a success message', async ({ page }) => {
    await openPoll(page);
    await socialShare(page, ['AbortError']);
    await page.getByRole('button', { name: 'Share poll to Instagram' }).click();
    await expect.poll(() => page.evaluate(() => window.attempts.length)).toBe(1);
    await expect(page.locator('#feedDetailStatus')).toBeEmpty();
    await expect(page.locator('#toast')).not.toContainText('Poll photo shared');
    expect(await page.evaluate(() => window.attempts[0].keys)).toEqual(['files']);
});

async function openReply(page) {
    await page.goto('/app/?demo=1&signin=1&recap=off');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.locator('[data-anonymous-question="ask-demo-1"]').click();
    const dialog = page.locator('#anonymousQuestionDialog');
    await dialog.getByLabel('Your reply').fill('Helping my friends.');
    await dialog.getByRole('button', { name: 'Send reply' }).click();
    await expect(dialog.locator('#anonymousAnswerShare')).toBeVisible();
}

test('Instagram reply offers a download after refusal, without recording a share', async ({ page }) => {
    await openReply(page);
    await socialShare(page, ['NotAllowedError']);
    await page.getByRole('button', { name: 'Share answer to Instagram' }).click();
    const save = page.getByRole('button', { name: 'Download image' });
    await expect(save).toBeInViewport();
    const download = page.waitForEvent('download');
    await save.click();
    expect((await download).suggestedFilename()).toMatch(/^valid-reply-.*\.png$/);
    expect(await page.evaluate(() => window.attempts[0].keys)).toEqual(['files']);
    expect(await page.evaluate(() => window.tracked)).toEqual([]);
    await expect(page.locator('#anonymousAnswerStatus')).toContainText('Instagram');
});

test('leaving a poll while its PNG renders cancels the pending handoff', async ({ page }) => {
    await openPoll(page);
    await socialShare(page, []);
    await page.evaluate(() => {
        const encode = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args) {
            if (this.width !== 900 || this.height !== 1600) return encode.apply(this, args);
            window.finishPNG = () => encode.apply(this, args);
        };
    });
    const share = page.getByRole('button', { name: 'Share poll to TikTok' });
    await share.click();
    await page.waitForFunction(() => !!window.finishPNG);
    await page.locator('[data-close-feed-detail]').click();
    await page.evaluate(() => window.finishPNG());
    await expect(page.locator('[data-share-feed-platform=tiktok]')).toBeEnabled();
    expect(await page.evaluate(() => window.attempts)).toHaveLength(0);
});

test('a TikTok reply counts only the successful retry', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await openReply(page);
    await socialShare(page, ['NotAllowedError']);
    await page.getByRole('button', { name: 'Share answer to TikTok' }).click();
    const retry = page.getByRole('button', { name: 'Share image', exact: true });
    await expect(retry).toBeInViewport();
    await expect(page.locator('#anonymousAnswerButton')).toHaveText('Update reply');
    await page.screenshot({ path: testInfo.outputPath('reply-retry-dark.png') });
    expect(await page.evaluate(() => window.tracked)).toEqual([]);
    await retry.click();
    await expect.poll(() => page.evaluate(() => window.tracked)).toEqual(['tiktok']);
    await expect(page.locator('#anonymousAnswerStatus')).toBeEmpty();
    expect(await page.evaluate(() => window.attempts[1].same)).toBe(true);
});
