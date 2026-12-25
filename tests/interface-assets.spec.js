import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('interface source has no decorative emoji; product reactions remain intact', async () => {
    const root = new URL('../app/', import.meta.url);
    const paths = await readdir(root, { recursive: true });
    // Demo fixtures (demo-api.js, */demo*.js, */*-demo.js) hold server payloads, such as the
    // majors catalog's emoji that the server sends and the app shows as data.
    for (const path of paths.filter(p => /\.(js|html)$/.test(p) && !/(^|\/)(demo[^/]*|[^/]*-demo)\.js$/.test(p))) {
        let source = await readFile(new URL(path, root), 'utf8');
        // Explicit native product labels requested in the feed follow-up, not
        // decorative interface emoji. Keep this exception exact and file-scoped.
        if (path === 'feed-sender.js') source = source.replace(/👦💙|👧💗|🧑💛|🫵/gu, '');
        // The selected-poll finger and nomination celebration are native product artwork.
        if (path === 'app.js') source = source
            .replace('aria-label="Picked">👆</span>', 'aria-label="Picked"></span>')
            .replace('<span aria-hidden="true">🎉</span></div>', '<span aria-hidden="true"></span></div>');
        // iOS ParentApprovalView draws these four as the steps' artwork (emoji("📸") etc.).
        if (path === 'signup/parent-approval/view.js') source = source.replace(/emoji\("(?:📸|📱|⏳|🎉)"\)/gu, 'emoji("")');
        // The privacy line above Choose Friends, word for word the iPhone's.
        if (path === 'index.html' || path === 'contacts/model.js') source = source.replace('🔒 Valid uploads your contacts', 'Valid uploads your contacts');
        // SchoolRequestView.swift's note once a missing school's name is a college's.
        if (path === 'index.html') source = source.replace('<span aria-hidden="true">🎓</span><span>We\'ll list it as a college.', '<span aria-hidden="true"></span><span>We\'ll list it as a college.');
        // Content copied from the iPhone app's models, emoji for emoji: Activity
        // row symbols (Six7Core ActivityModels.swift), request previews and the
        // follow-back warning (PeopleRequestCard.swift, PeopleRequestWarning.swift)
        // and the Pokes list's empty state (EmptyFilteredView.swift).
        const iosEmoji = {
            // Plans activity choices are the wire catalog in app/config/plans_rules.py.
            'plans/model.js': [
                '["🛋️", "Just hang out"]', '["🍔", "Get food"]', '["🧋", "Get boba"]',
                '["🎬", "Movie"]', '["🛍️", "Mall"]', '["🎮", "Play games"]', '["📚", "Study"]',
                '["🏈", "Football game"]', '["🏀", "Basketball game"]', '["⚾", "Baseball game"]',
                '["🏟️", "Sports game"]', '["✨", "Other"]',
                // HangoutStoryShare.swift's title for typed words.
                '"📸 Hangout"',
            ],
            // HangoutStoryShare.swift's message to a friend.
            'plans/story.js': ['"my pic from our hangout on Valid 📸"'],
            // WhosDownStripViews.swift:101–102 uses the exact HangoutPage.swift:239 photo-count badge.
            'plans/strip.js': ['card.hangout ? "📸 "+(card.hangout.pics || 0)'],
            // PlansCopy.swift's two steps, and PlanModels.swift's symbol for "other".
            'plans/view.js': [
                '<span aria-hidden="true">👀</span>See if they want to hang out.',
                '<span aria-hidden="true">📸</span>If they\'re in, add your pics to one Hangout together.',
                '"✨ "+(d.custom?.trim() || "Other")',
            ],
            // CollegeMoveFlowView.swift's rows and GraduationPromptLeaf.swift's title.
            'settings/graduation.js': ['uiIcon("book-closed") : "🎓"', '"Congrats, grad 🎓"'],
            // RepeatPickBanner.swift uses a wave for its action and sent confirmation.
            'repeat-picks/play.js': [
                'class="play-repeat-action">👋 Say hi</button>', 'You said hi to ${name} 👋',
            ],
            // MutualMatchCard.swift uses these three state labels and one action.
            'repeat-picks/index.js': [
                "picked each other 👀</strong>", 'data-match="open">👋 Say hi</button>',
                "waiting ? '🤞' : '👀'",
            ],
            'activity/model.js': [
                'newFriendSymbol: "🤝"',
                'love: "❤️", funny: "😂", eyes: "👀", fire: "🔥"',
                'surprised: "😮", thumbs_down: "👎", legacy_agree: "👍"',
                'case "targeted_by_boost": return "💘";',
                'case "poke": case "poke_back": return "👉";',
                'case "free_week_reveal": return "👀";',
                'case "vote_upvoted": case "voted_for_upvoted": return "❤️";',
                'case "aura_gifted": return "🔥";',
                'case "boost_expired": case "target_voted": return "🚀";',
                'case "question_approved": return "🎉";',
                'case "camera_filter_ready": return "✨";',
                'case "story_tagged": case "story_capture": return "📸";',
                'case "profile_post_liked": return "❤️";',
                'case "profile_follow_approved": return "➕";',
                'case "profile_follow_requested": return "🔒";',
                'case "profile_mentioned": return "📣";',
                'case "plan_time_suggested": return "📅";',
                'case "plan_hangout_added": return "📸";',
                '? "💬" : "✨";',
            ],
            'friends/model.js': [
                'lines.push(`⚠️ ${notConnected(',
                "the request's lines without the ⚠️.",
                'line.startsWith("⚠️ ") ? line.slice("⚠️ ".length)',
                'return "📷 Photo";', 'return "🎥 Video";', 'return "🎤 Voice note";', 'return "📸 Memento";',
            ],
            'pokes/view.js': ['<span class="pokes-message-emoji" aria-hidden="true">👉</span>'],
            // ForYouFeedCard.Kind.caughtUp.title
            'for-you/view.js': ["You're all caught up 🎉"],
            // ActivityInboxRow's symbols, on the banner for the same notice.
            'activity/banner.js': [
                'case "targeted_by_boost": return "💘";', 'case "vote_received": return "🗳️";',
                'case "free_week_reveal": return "👀";', 'case "tbh_commented": return "💬";',
                'case "story_capture": return "📸";', 'case "aura_gifted": return "🔥";', 'default: return "✨";',
            ],
            // ValidChatLink's symbol for a link without a picture.
            'chat/link-cards.js': ['emoji: "🗳️"', 'emoji: "💌"', 'emoji: "💬"', 'emoji: "👋"', 'emoji: "🏁"'],
            // NotificationRepromptSheet's bell, and a plan whose activity has no emoji of its own.
            'activity/reprompt.js': ['<span class="notification-reprompt-bell" aria-hidden="true">🔔</span>'],
            'chat/plan-recap-card.js': ['plan.activity.emoji || "✨"'],
            // PlansCopy.swift's cardHangoutLine.
            'chat/plan-card.js': ["<small>📸 Add your pic to the Hangout when you're there</small>"],
            // BoostSentimentModal's first answer.
            'feedback/index.js': ['Loving it 😍'],
            // TargetBackSheet: the sheet's title and NeedsMoreAuraCard's artwork.
            'app.js': ['"Target someone back 💘"'],
            'target-back/index.js': ['<span class="target-back-emoji" aria-hidden="true">💘</span>'],
        }[path] || [];
        for (const exact of iosEmoji) {
            expect(source, `${path} no longer has: ${exact}`).toContain(exact);
            source = source.replaceAll(exact, '');
        }
        // The poll share image (drawn by the lazy share-cards module) paints the same finger.
        if (path === 'share-cards.js') source = source.replace('context.fillText("👆", selectedPointer.x, selectedPointer.y);', '');
        // Allow only the existing reaction enum definitions, never arbitrary UI text.
        const withoutReactions = source
            .replace(/\{ type: "(?:thumbs_down|surprised|fire|eyes|funny|love|legacy_agree)", emoji: "[^"]+", label: "[^"]+" \}/g, '')
            .replace(/\["(?:thumbs_down|surprised|fire|eyes|funny|love)", "[^"]+"\]/g, '');
        expect(withoutReactions, path).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(withoutReactions, path).not.toMatch(/[☺♥♡✎✦▶⧉↩＋]/u);
    }
    const { CHAT_REACTIONS } = await import('../app/chat/models.js');
    expect(CHAT_REACTIONS).toEqual([
        ['love', '❤️'], ['funny', '😂'], ['eyes', '👀'],
        ['fire', '🔥'], ['surprised', '😮'], ['thumbs_down', '👎'],
    ]);
});

test('imported iOS artwork has pinned provenance and stays outside the offline shell', async () => {
    const manifest = JSON.parse(await readFile(new URL('../assets/app/ios-interface-provenance.json', import.meta.url), 'utf8'));
    const worker = await readFile(new URL('../app/service-worker.js', import.meta.url), 'utf8');
    expect(manifest).toHaveLength(8);
    for (const entry of manifest) {
        const bytes = await readFile(new URL(`../${entry.web}`, import.meta.url));
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.webSHA256);
        expect(bytes.length).toBe(entry.bytes);
        expect(entry.sourceSHA256).toMatch(/^[a-f0-9]{64}$/);
        expect(worker).not.toContain(entry.web);
    }
});

for (const theme of ['light', 'dark']) {
    test(`${theme} interface uses accessible vectors without stripping user emoji`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.goto('/app/?demo=1&signin=1');
        await page.getByRole('button', { name: /^sign in$/i }).click();
        await page.getByRole('button', { name: 'Profile', exact: true }).click();
        await expect(page.locator('.profile-streak')).toHaveText('7');
        await expect(page.locator('.profile-streak')).toHaveAttribute('aria-label', '7 day streak');
        await expect(page.locator('.profile-streak [data-ui-icon="fire"]')).toBeVisible();
        await expect(page.locator('.photo-edit-badge [data-ui-icon="edit"]')).toBeVisible();
        await expect(page.locator('.profile-bio-button')).toContainText('✨');
        await expect(page.locator('.heart [data-ui-icon="heart-filled"]')).toBeVisible();
        await page.getByRole('button', { name: 'Play', exact: true }).click();
        await expect(page.locator('.play-streak-chip [data-ui-icon="fire"]')).toBeVisible();
        await expect(page.locator('.play-streak-chip [data-ui-icon="fire"]')).toHaveCSS('color', theme === 'dark' ? 'rgb(255, 168, 82)' : 'rgb(255, 149, 0)');
        await page.getByRole('button', { name: 'Chats', exact: true }).click();
        await page.getByRole('button', { name: /Noah Williams/ }).click();
        const sticker = page.getByRole('button', { name: 'Send a sticker', exact: true }).locator('.native-sticker-icon');
        await expect(sticker).toBeVisible();
        expect(await sticker.evaluate(el => getComputedStyle(el).maskImage)).toContain('sticker-icon.webp');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
}
