import { expect, test } from '@playwright/test';
import { modulePath } from './fixtures/app-modules.js';

// An anonymous question reads "Someone at your school" to everyone, its author
// included, in Play and poll detail. These fixtures also exercise legacy
// responses carrying the author's own name marked as revealed.

const QUESTION = 'Who would survive a zombie apocalypse?';

async function signInWith(page, { play = null, feed = null }) {
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async ({ play, feed, path }) => {
        const { DemoAPI } = await import(path);
        if (play) {
            DemoAPI.prototype.getPlayQuestions = async function () {
                return { questions: [{ id: 990042, image_url: '../assets/app/pencil-clipboard.webp', ...play }] };
            };
        }
        if (feed) {
            const original = DemoAPI.prototype.getPersonalFeed;
            DemoAPI.prototype.getPersonalFeed = function (...args) {
                Object.assign(this.personalFeed[0], feed);
                return original.apply(this, args);
            };
        }
    }, { play, feed, path: modulePath('demo-api.js') });
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.getByRole('button', { name: 'Feed', exact: true })).toHaveAttribute('aria-current', 'page');
}

const playAuthor = { question_text: QUESTION, is_school_question: true, is_user_submitted: true, is_anonymous: true, submitted_by_user_id: 'demo-user', submitted_by_name: 'Jamie Rivera', submitted_by_avatar_url: '../assets/AppIconV2.png', can_reveal_submitter: false, question_submitter_revealed: true };
const playClassmate = { ...playAuthor, submitted_by_user_id: null, submitted_by_name: null, submitted_by_avatar_url: null, question_submitter_revealed: false };
const feedAuthor = { question_text: QUESTION, question_school_id: 1, question_is_user_submitted: true, question_is_anonymous: true, question_submitted_by_user_id: 'demo-user', question_submitted_by_display_name: 'Jamie Rivera', question_submitted_by_profile_picture_url: '../assets/AppIconV2.png', can_reveal_question_submitter: false, question_submitter_revealed: true };
const feedClassmate = { ...feedAuthor, question_submitted_by_user_id: null, question_submitted_by_display_name: null, question_submitted_by_profile_picture_url: null, question_submitter_revealed: false };

test('Play: the author of an anonymous question sees it anonymously, with the private hint', async ({ page }) => {
    await signInWith(page, { play: playAuthor });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const attribution = page.locator('#playCard .play-card:not(.play-card-leaving) .question-attribution');
    await expect(attribution).toContainText('Someone at your school');
    await expect(attribution).not.toContainText('Jamie Rivera');
    await expect(attribution.locator('img')).toHaveAttribute('src', /anonymous\.webp/);
    await expect(attribution.locator('[data-submitter-author-hint]')).toHaveText('Your name is hidden from classmates');
    await expect(attribution.getByRole('menuitem', { name: 'Block', exact: true, includeHidden: true })).toHaveCount(0);
});

test('Play: classmates see an anonymous question anonymously, without the hint', async ({ page }) => {
    await signInWith(page, { play: playClassmate });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const attribution = page.locator('#playCard .play-card:not(.play-card-leaving) .question-attribution');
    await expect(attribution).toContainText('Someone at your school');
    await expect(attribution.locator('[data-submitter-author-hint]')).toHaveCount(0);
});

test('Play: a named question still shows its author', async ({ page }) => {
    await signInWith(page, { play: { ...playAuthor, is_anonymous: false, question_submitter_revealed: false } });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const attribution = page.locator('#playCard .play-card:not(.play-card-leaving) .question-attribution');
    await expect(attribution).toContainText('Jamie Rivera');
    await expect(attribution.locator('[data-submitter-author-hint]')).toHaveCount(0);
});

test('Poll detail: the author of an anonymous question sees it anonymously, with the private hint', async ({ page }) => {
    await signInWith(page, { feed: feedAuthor });
    await page.locator('[data-feed-detail="9001"]').click();
    const author = page.locator('.poll-submitter-row');
    await expect(author).toContainText('Someone at your school');
    await expect(author).not.toContainText('Jamie Rivera');
    await expect(author.locator('img')).toHaveAttribute('src', /anonymous\.webp/);
    await expect(author.locator('[data-submitter-author-hint]')).toHaveText('Your name is hidden from classmates');
    await expect(page.locator('#blockFeedSubmitterButton')).toBeHidden();
});

test('Poll detail: classmates see an anonymous question anonymously, without the hint', async ({ page }) => {
    await signInWith(page, { feed: feedClassmate });
    await page.locator('[data-feed-detail="9001"]').click();
    const author = page.locator('.poll-submitter-row');
    await expect(author).toContainText('Someone at your school');
    await expect(author.locator('[data-submitter-author-hint]')).toHaveCount(0);
});

for (const theme of ['light', 'dark']) test('Play: a global copy has no school byline and stays reportable in ' + theme, async ({ page }, info) => {
    await page.setViewportSize({ width: theme === 'light' ? 320 : 390, height: 740 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    // The API redacts a named submission outside its school. Also exercise
    // a stale reveal permission on an anonymous copy.
    const global = { ...playClassmate, is_school_question: false, is_anonymous: false };
    await signInWith(page, { play: theme === 'light' ? global : { ...global, is_anonymous: true, can_reveal_submitter: true } });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const card = page.locator('#playCard .play-card:not(.play-card-leaving)');
    await expect(card.locator('h3')).toHaveText(QUESTION);
    await card.evaluate(async element => {
        await document.fonts.ready;
        await Promise.allSettled([...element.querySelectorAll('img')].map(img => img.decode()));
    });
    await page.screenshot({ path: info.outputPath('global-' + theme + '.png'), scale: 'css', animations: 'disabled' });
    await expect(card.locator('.question-attribution, [data-play-reveal-submitter]')).toHaveCount(0, { timeout: 1200 });
    await card.getByRole('button', { name: 'More question actions' }).click();
    await expect(card.locator('[data-play-question-action="block"]')).toHaveCount(0);
    await card.getByRole('menuitem', { name: 'Report a Safety Issue' }).click();
    await expect(page.getByRole('dialog', { name: 'Report this question' })).toBeVisible();
});

test('Play: the API reveal survives a fresh load without another reveal', async ({ page }) => {
    await signInWith(page, { play: { ...playAuthor, submitted_by_user_id: 'another-user' } });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const row = page.locator('#playCard .question-attribution');
    await expect(row).toContainText('Jamie Rivera', { timeout: 1800 });
    await expect(row.locator('[data-play-reveal-submitter]')).toHaveCount(0);
});
