import { expect, test } from '@playwright/test';

async function mount(page, total = 750) {
    await page.goto('/app/?signin=1');
    await page.evaluate(async total => {
        const { createChatsView } = await import('/app/chat/index.js');
        const chat = { id: 'scroll-chat', display_name: 'Maya', membership_status: 'accepted', accepted_count: 2 };
        const messages = Array.from({ length: total }, (_, i) => ({ id: `m-${i + 1}`, chat_id: chat.id,
            room_sequence: i + 1, sender_user_id: 'peer', sender_first_name: 'Maya', kind: 'text', status: 'active',
            body: `Message ${i + 1}. ` + 'A longer message that wraps naturally. '.repeat(i % 4), created_at: new Date(2e12 + i * 600000).toISOString() }));
        const requests = [];
        let active = 0;
        window.scrollFixture = { messages, requests, reads: [], maxActive: 0, fail: false, stalled: false, hold: null };
        class Source {
            static CLOSED = 2;
            addEventListener(_, handler) { window.scrollFixture.emit = event => handler({ data: JSON.stringify({ chat_id: chat.id, ...event }) }); }
        }
        window.EventSource = Source;
        const api = {
            assetURL: value => value, chatEventsURL: () => '/unused', setChatTyping: async () => {},
            getChats: async () => ({ items: [chat] }), getChat: async () => ({ chat, members: [] }), markChatRead: async (_, id, sequence) => { window.scrollFixture.reads.push({ id, sequence }); return {}; },
            getChatMessages: async (_, id, options) => {
                requests.push({ id, ...options });
                active++; window.scrollFixture.maxActive = Math.max(active, window.scrollFixture.maxActive);
                try {
                    if (window.scrollFixture.hold && (!window.scrollFixture.holdHistoryOnly || options.beforeSequence)) await window.scrollFixture.hold;
                    if (window.scrollFixture.denyRealtime && !options.beforeSequence) throw Object.assign(new Error('Access denied'), { status: 403 });
                    if (window.scrollFixture.fail) throw new Error('Offline');
                    const items = options.beforeSequence ? messages.filter(m => m.room_sequence < options.beforeSequence).slice(-options.limit)
                        : options.afterSequence != null ? messages.filter(m => m.room_sequence > options.afterSequence).slice(0, options.limit) : messages.slice(-options.limit);
                    if (window.scrollFixture.stalled) return { items: messages.slice(-50), next_before_sequence: options.beforeSequence };
                    return { items, next_before_sequence: items.length === options.limit ? items[0].room_sequence : null };
                } finally { active--; }
            },
        };
        const root = document.createElement('div'); root.id = 'scroll-fixture'; document.body.replaceChildren(root);
        const view = createChatsView({ root, api, getUser: () => ({ id: 'scroll-user' }), getConfig: () => ({ enable_chats: true, enable_web_chats: true, enable_chat_daily_ledger: false }) });
        Object.assign(window.scrollFixture, { view, root, api });
        await view.activate({ isCurrent: () => true }); await view.openChat(chat.id, { updateHistory: false });
    }, total);
    await expect.poll(() => page.locator('.chat-timeline').evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
}

test('call events refresh the same authoritative history row and preserve removal rules', async ({ page }) => {
    await mount(page, 10);
    await page.evaluate(() => {
        scrollFixture.messages.push({ id: 'call-message', chat_id: 'scroll-chat', room_sequence: 11,
            kind: 'system', status: 'active', sender_user_id: 'scroll-user', viewer_is_sender: true,
            call_id: 'call-1', call_state: 'ringing', call_media_type: 'audio', created_at: new Date().toISOString() });
        scrollFixture.emit({ type: 'call_started', call_id: 'call-1' });
    });
    await expect(page.locator('.chat-call-history')).toHaveText(/Outgoing voice call.*Outgoing/);
    await page.evaluate(() => {
        scrollFixture.messages.at(-1).call_state = 'cancelled';
        scrollFixture.emit({ type: 'call_ended', call_id: 'call-1' });
    });
    await expect(page.locator('.chat-call-history')).toHaveCount(1);
    await expect(page.locator('.chat-call-history')).toContainText('Cancelled voice call');
    await page.evaluate(() => { for (let i = 0; i < 20; i++) scrollFixture.emit({ type: 'call_ended', call_id: 'call-1' }); });
    await expect(page.locator('.chat-call-history')).toHaveCount(1);
    expect(await page.evaluate(() => scrollFixture.maxActive)).toBe(1);
    await page.screenshot({ path: test.info().outputPath('cancelled-call-history.png') });
    await page.evaluate(() => {
        scrollFixture.messages.at(-1).status = 'deleted';
        scrollFixture.emit({ type: 'message_deleted' });
    });
    await expect(page.locator('.chat-call-history')).toHaveCount(0);
    await expect(page.getByText('Message removed', { exact: true })).toBeVisible();
});

async function top(page) { await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 0; }); }

test('automatic history preserves the exact visible pixel and deduplicates in-flight loads', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => { scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await top(page);
    await expect.poll(() => page.evaluate(() => scrollFixture.requests.filter(r => r.beforeSequence).length)).toBe(1);
    const anchor = await page.locator('.chat-timeline').evaluate(el => {
        const row = el.querySelector('[data-message-id]');
        return { id: row.dataset.messageId, offset: row.getBoundingClientRect().top - el.getBoundingClientRect().top };
    });
    await page.locator('.chat-timeline').evaluate(el => { for (let i = 0; i < 20; i++) el.dispatchEvent(new Event('scroll')); });
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.locator('[data-message-id]')).toHaveCount(100);
    await expect.poll(() => page.locator('.chat-timeline').evaluate((el, anchor) => Math.abs(el.querySelector(`[data-message-id="${anchor.id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset), anchor)).toBeLessThan(2);
    expect(await page.evaluate(() => scrollFixture.maxActive)).toBe(1);
    expect(await page.evaluate(() => scrollFixture.requests.filter(r => r.beforeSequence).length)).toBe(1);
});

test('scrolls beyond 500 messages and back with bounded memory and DOM', async ({ page }) => {
    await mount(page);
    for (let i = 0; i < 40 && !await page.locator('[data-message-id="m-1"]').count(); i++) {
        const first = await page.locator('[data-message-id]').first().getAttribute('data-message-id');
        await top(page);
        await expect(page.locator('[data-message-id]').first()).not.toHaveAttribute('data-message-id', first);
        expect(await page.locator('[data-message-id]').count()).toBeLessThanOrEqual(120);
        expect(await page.evaluate(() => scrollFixture.view.store.messages().length)).toBeLessThanOrEqual(500);
    }
    await expect(page.locator('[data-message-id="m-1"]')).toHaveCount(1);
    for (let i = 0; i < 40 && !await page.locator('[data-message-id="m-750"]').count(); i++) {
        const last = await page.locator('[data-message-id]').last().getAttribute('data-message-id');
        await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = el.scrollHeight; });
        await expect(page.locator('[data-message-id]').last()).not.toHaveAttribute('data-message-id', last);
        expect(await page.locator('[data-message-id]').count()).toBeLessThanOrEqual(120);
        expect(await page.evaluate(() => scrollFixture.view.store.messages().length)).toBeLessThanOrEqual(500);
    }
    await expect(page.locator('[data-message-id="m-750"]')).toHaveCount(1);
});

test('history failure pauses automatic retry and stale pages cannot enter another room', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => { scrollFixture.fail = true; });
    await top(page);
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    const count = await page.evaluate(() => scrollFixture.requests.length);
    await page.locator('.chat-timeline').evaluate(el => { for (let i = 0; i < 10; i++) el.dispatchEvent(new Event('scroll')); });
    expect(await page.evaluate(() => scrollFixture.requests.length)).toBe(count);
    await page.evaluate(() => { scrollFixture.fail = false; scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.evaluate(async () => {
        const pending = scrollFixture.view.openChat('other-room', { updateHistory: false });
        scrollFixture.hold = null; scrollFixture.release(); await pending;
    });
    expect(await page.evaluate(() => scrollFixture.view.store.messages('scroll-chat').length)).toBe(50);
});

test('realtime and refresh preserve reading position; Latest returns to the newest messages', async ({ page }) => {
    await mount(page, 90);
    await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 600; });
    await expect(page.getByRole('button', { name: 'Jump to the latest message' })).toBeVisible();
    const anchor = await page.locator('.chat-timeline').evaluate(el => {
        const row = [...el.querySelectorAll('[data-message-id]')].find(row => row.getBoundingClientRect().bottom > el.getBoundingClientRect().top);
        return { id: row.dataset.messageId, offset: row.getBoundingClientRect().top - el.getBoundingClientRect().top };
    });
    await page.evaluate(() => { scrollFixture.messages.push({ ...scrollFixture.messages.at(-1), id: 'm-91', room_sequence: 91, body: 'A new message' }); scrollFixture.emit({ type: 'message_created' }); });
    await expect(page.locator('[data-message-id="m-91"]')).toHaveCount(1);
    const offset = () => page.locator('.chat-timeline').evaluate((el, anchor) => Math.abs(el.querySelector(`[data-message-id="${anchor.id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset), anchor);
    await expect.poll(offset).toBeLessThan(2);
    expect(await page.evaluate(() => scrollFixture.reads.at(-1).sequence)).toBe(90);
    await page.evaluate(() => scrollFixture.view.refresh());
    await expect.poll(offset).toBeLessThan(2);
    await page.getByRole('button', { name: 'One new message. Jump to latest.' }).click();
    await expect.poll(() => page.locator('.chat-timeline').evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
    expect(await page.evaluate(() => scrollFixture.reads.at(-1).sequence)).toBe(91);
});

test('the final forward window preserves its overlap instead of skipping to the bottom', async ({ page }) => {
    await mount(page, 130);
    await top(page);
    await expect(page.locator('[data-message-id="m-31"]')).toHaveCount(1);
    await top(page);
    await expect(page.locator('[data-message-id="m-1"]')).toHaveCount(1);
    await expect(page.locator('[data-message-id="m-130"]')).toHaveCount(0);
    const anchor = await page.locator('.chat-timeline').evaluate(el => {
        el.scrollTop = el.scrollHeight;
        const row = [...el.querySelectorAll('[data-message-id]')].find(row => row.getBoundingClientRect().bottom > el.getBoundingClientRect().top);
        return { id: row.dataset.messageId, offset: row.getBoundingClientRect().top - el.getBoundingClientRect().top };
    });
    await expect(page.locator('[data-message-id="m-130"]')).toHaveCount(1);
    await expect.poll(() => page.locator('.chat-timeline').evaluate((el, anchor) => Math.abs(el.querySelector(`[data-message-id="${anchor.id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset), anchor)).toBeLessThan(2);
});

test('delayed row growth preserves a reader and follows the bottom only when already there', async ({ page }) => {
    await mount(page, 60);
    await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 1100; });
    await expect(page.getByRole('button', { name: 'Jump to the latest message' })).toBeVisible();
    const anchor = await page.locator('.chat-timeline').evaluate(el => {
        const row = [...el.querySelectorAll('[data-message-id]')].find(row => row.getBoundingClientRect().bottom > el.getBoundingClientRect().top);
        return { id: row.dataset.messageId, offset: row.getBoundingClientRect().top - el.getBoundingClientRect().top };
    });
    await page.locator('[data-message-id]').first().locator('p').evaluate(el => { el.textContent += ' A media caption expanding after loading.'.repeat(30); });
    await expect.poll(() => page.locator('.chat-timeline').evaluate((el, anchor) => Math.abs(el.querySelector(`[data-message-id="${anchor.id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset), anchor)).toBeLessThan(2);
    await page.getByRole('button', { name: 'Jump to the latest message' }).click();
    await page.evaluate(() => { scrollFixture.messages.push({ ...scrollFixture.messages.at(-1), id: 'm-61', room_sequence: 61 }); scrollFixture.emit({ type: 'message_created' }); });
    await expect(page.locator('[data-message-id="m-61"]')).toHaveCount(1);
    await expect.poll(() => page.locator('.chat-timeline').evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
});

test('a non-advancing history response stops instead of looping', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => { scrollFixture.stalled = true; });
    await top(page);
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    expect(await page.evaluate(() => scrollFixture.view.store.messages().length)).toBe(50);
    expect(await page.evaluate(() => scrollFixture.requests.filter(r => r.beforeSequence).length)).toBe(1);
});

test('an old history response cannot restore messages after an access-denied repair', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => {
        scrollFixture.holdHistoryOnly = true;
        scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; });
    });
    await top(page);
    await expect.poll(() => page.evaluate(() => scrollFixture.requests.filter(r => r.beforeSequence).length)).toBe(1);
    await page.evaluate(() => { scrollFixture.denyRealtime = true; scrollFixture.emit({ type: 'resync' }); });
    await expect(page.locator('[data-message-id]')).toHaveCount(0);
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect.poll(() => page.evaluate(() => scrollFixture.view.store.messages().length)).toBe(0);
    await expect(page.locator('[data-message-id]')).toHaveCount(0);
});

test('keyed updates keep unchanged focused controls connected', async ({ page }) => {
    await page.goto('/app/?signin=1');
    const result = await page.evaluate(async () => {
        const { reconcileKeyedElements } = await import('/app/keyed-list.js');
        const root = document.createElement('div'); document.body.append(root);
        const entries = ['a', 'b'].map(key => ({ key, html: `<button data-list-key="${key}">${key}</button>` }));
        reconcileKeyedElements(root, entries);
        const button = root.lastElementChild; button.focus();
        let blurCount = 0; button.addEventListener('blur', () => blurCount++);
        reconcileKeyedElements(root, [{ key: 'c', html: '<button>c</button>' }, ...entries]);
        return { same: root.lastElementChild === button, focused: document.activeElement === button, blurCount };
    });
    expect(result).toEqual({ same: true, focused: true, blurCount: 0 });
});

test('reopening a cached room is at latest on its first frame while refresh waits', async ({page}) => {
    await mount(page, 750);
    await page.locator('.chat-timeline').evaluate(el => {el.scrollTop=500;});
    await page.getByRole('button',{name:'Back to chats'}).click();
    const gap = await page.evaluate(async()=>{
        scrollFixture.hold=new Promise(resolve=>scrollFixture.release=resolve);
        scrollFixture.opening=scrollFixture.view.openChat('scroll-chat',{updateHistory:false});
        return new Promise(resolve=>requestAnimationFrame(()=>{
            const el=document.querySelector('.chat-timeline');
            resolve(el.scrollHeight-el.clientHeight-el.scrollTop);
        }));
    });
    expect(gap).toBeLessThan(2);
    await page.evaluate(async()=>{scrollFixture.release();await scrollFixture.opening;});
    await expect.poll(()=>page.locator('.chat-timeline').evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
});

test('message times reuse one formatter per option set', async ({ page }) => {
    await page.goto('/app/?signin=1');
    const result = await page.evaluate(async () => {
        const { messageTime, messageDateTime } = await import('/app/chat/models.js');
        const Original = Intl.DateTimeFormat;
        let built = 0;
        Intl.DateTimeFormat = function (...args) { built++; return new Original(...args); };
        const at = (minutes) => new Date(2e12 + minutes * 60000).toISOString();
        const expected = new Original(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(at(5)));
        const times = Array.from({ length: 120 }, (_, i) => messageTime(at(i)));
        for (let i = 0; i < 120; i++) messageDateTime(at(i));
        Intl.DateTimeFormat = Original;
        return { built, same: times[5] === expected };
    });
    // At most one each for time, weekday and date, plus the once-a-minute time zone check.
    expect(result.built).toBeLessThanOrEqual(4);
    expect(result.same).toBe(true);
});

test('an older page changes only the edge while it loads, then builds only its own rows', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => { scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await page.locator('.chat-timeline').evaluate(el => {
        window.historyProbe = { rows: new Map([...el.querySelectorAll('[data-message-id]')].map(row => [row.dataset.messageId, row])), added: [], removed: [] };
        new MutationObserver(records => {
            for (const record of records) {
                historyProbe.added.push(...[...record.addedNodes].map(node => node.dataset?.listKey));
                historyProbe.removed.push(...[...record.removedNodes].map(node => node.dataset?.listKey));
            }
        }).observe(el, { childList: true });
    });
    await top(page);
    await expect(page.locator('.chat-history-edge [role="status"]').first()).toHaveText('Loading…');
    await expect(page.locator('[data-history-direction="older"]')).toBeDisabled();
    // Loading swapped the edge and nothing else: no message row was added, moved or removed.
    expect(await page.evaluate(() => ({ added: historyProbe.added, removed: historyProbe.removed }))).toEqual({ added: ['window:earlier'], removed: ['window:earlier'] });
    await page.evaluate(() => { historyProbe.added = []; historyProbe.removed = []; scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.locator('[data-message-id]')).toHaveCount(100);
    const result = await page.evaluate(() => {
        const now = new Map([...document.querySelectorAll('.chat-timeline [data-message-id]')].map(row => [row.dataset.messageId, row]));
        const rebuilt = [...historyProbe.rows].filter(([id, row]) => now.get(id) !== row).map(([id]) => id);
        const built = historyProbe.added.filter(key => key && !/^(window|sep):/.test(key));
        return { rebuilt, built: built.length, builtOld: built.filter(key => historyProbe.rows.has(key)), moved: historyProbe.removed.filter(key => now.has(key)) };
    });
    // The 50 rows of the page are new. Of the rows already there, only the one
    // next to the page may be redrawn (it gained a neighbour); none is moved.
    expect(result.built).toBeLessThanOrEqual(51);
    expect(result.built).toBeGreaterThanOrEqual(50);
    expect(result.rebuilt.every(id => id === 'm-701')).toBe(true);
    expect(result.builtOld.every(id => id === 'm-701')).toBe(true);
    expect(result.moved.filter(id => id !== 'm-701')).toEqual([]);
});

// The first message at least 120 px into the timeline: what a finger would rest on.
const fingerRow = page => page.locator('.chat-timeline').evaluate(el => {
    const top = el.getBoundingClientRect().top;
    const row = [...el.querySelectorAll('[data-message-id]')].find(item => item.getBoundingClientRect().top - top >= 120);
    return { id: row.dataset.messageId, offset: row.getBoundingClientRect().top - top };
});
const fingerDrift = (page, anchor) => page.locator('.chat-timeline').evaluate((el, anchor) =>
    Math.abs(el.querySelector(`[data-message-id="${anchor.id}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset), anchor);
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));

test('the message under the finger stays put when an older page starts to load, and when it arrives', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => { scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    // Near the top, with room above the anchor; recorded before the request is made.
    await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 150; });
    const anchor = await fingerRow(page);
    await expect(page.locator('.chat-history-edge [role="status"]').first()).toHaveText('Loading…');
    await settle(page);
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.locator('[data-message-id]')).toHaveCount(100);
    await settle(page);
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
});

test('Retry after a failed older page keeps the reader in place and the keyboard focus on the edge', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => { scrollFixture.fail = true; });
    await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 150; });
    const retry = page.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 40; });
    // Focusing the button may scroll it into view: the reader's place is taken after that.
    await retry.focus();
    await settle(page);
    const anchor = await fingerRow(page);
    const failedHeight = await page.locator('.chat-history-edge').first().evaluate(el => el.getBoundingClientRect().height);
    await page.evaluate(() => { scrollFixture.fail = false; scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await page.keyboard.press('Enter');
    await expect(page.locator('.chat-history-edge [role="status"]').first()).toHaveText('Loading…');
    // The edge above the reader keeps its height while it loads; the reader does not move, at once and after.
    expect(Math.abs(await page.locator('.chat-history-edge').first().evaluate(el => el.getBoundingClientRect().height) - failedHeight)).toBeLessThan(1);
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
    await settle(page);
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
    // Focus is on the edge row, not dropped to the page.
    expect(await page.evaluate(() => document.activeElement?.dataset.listKey)).toBe('window:earlier');
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.locator('[data-message-id]')).toHaveCount(100);
    await settle(page);
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
    // With the page in, focus is on the edge's button again.
    expect(await page.evaluate(() => document.activeElement?.dataset.historyDirection)).toBe('older');
    expect(await page.evaluate(() => scrollFixture.maxActive)).toBe(1);
});

// A failed older page with the reader 40 px from the top, Retry on screen.
async function failedPage(page) {
    await mount(page);
    await page.evaluate(() => { scrollFixture.fail = true; });
    await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 150; });
    const retry = page.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = 40; });
    await settle(page);
    return retry;
}
const edgeState = page => page.locator('.chat-history-edge').first().evaluate(el => ({
    minHeight: el.style.minHeight, managed: el.hasAttribute('data-valid-runtime-style'), failed: el.classList.contains('failed'), height: Math.round(el.getBoundingClientRect().height),
}));

test('Retry by tap or click keeps the reader in place too', async ({ page }) => {
    const retry = await failedPage(page);
    // A click scrolls its target into view first: the reader's place is taken after that.
    await retry.scrollIntoViewIfNeeded();
    await settle(page);
    const anchor = await fingerRow(page);
    await page.evaluate(() => { scrollFixture.fail = false; scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await retry.click();
    await expect(page.locator('.chat-history-edge [role="status"]').first()).toHaveText('Loading…');
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
    await settle(page);
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.locator('[data-message-id]')).toHaveCount(100);
    await settle(page);
    expect(await fingerDrift(page, anchor)).toBeLessThan(1);
    expect(await page.evaluate(() => scrollFixture.requests.filter(r => r.beforeSequence).length)).toBe(2);
});

test('the loading edge gives its kept height back when the page arrives, and when it fails again', async ({ page }) => {
    const retry = await failedPage(page);
    const failed = await edgeState(page);
    expect(failed).toMatchObject({ minHeight: '', failed: true });
    // Second failure: the edge is a plain Retry edge again, nothing held over from loading.
    await page.evaluate(() => { scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await retry.click();
    await expect(page.locator('.chat-history-edge [role="status"]').first()).toHaveText('Loading…');
    expect((await edgeState(page)).minHeight).toBe(`${failed.height}px`);
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    expect(await edgeState(page)).toEqual({ ...failed });
    // Then it works: the edge above the new page holds no height of its own.
    await page.evaluate(() => { scrollFixture.fail = false; scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(page.locator('.chat-history-edge [role="status"]').first()).toHaveText('Loading…');
    expect((await edgeState(page)).minHeight).toBe(`${failed.height}px`);
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.locator('[data-message-id]')).toHaveCount(100);
    await settle(page);
    // Focus is not on the page's button here (the pointer moved it off), so the edge is at its resting height.
    await page.locator('.chat-composer textarea').focus();
    await settle(page);
    const arrived = await edgeState(page);
    expect(arrived).toMatchObject({ minHeight: '', managed: false, failed: false });
    expect(arrived.height).toBeLessThan(failed.height);
});

test('typing in the composer while a retried page loads keeps the focus there', async ({ page }) => {
    const retry = await failedPage(page);
    await page.evaluate(() => { scrollFixture.fail = false; scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.chat-history-edge [role="status"]').first()).toHaveText('Loading…');
    const composer = page.locator('.chat-composer textarea');
    await composer.click();
    await page.keyboard.type('still here');
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect(page.locator('[data-message-id]')).toHaveCount(100);
    await settle(page);
    // The page arriving does not pull the focus back to the edge.
    expect(await page.evaluate(() => document.activeElement === document.querySelector('.chat-composer textarea'))).toBe(true);
    await page.keyboard.type(' typing');
    await expect(composer).toHaveValue('still here typing');
});

// Sends that fail stay in the room as "Not sent" bubbles after its newest message.
async function failSends(page, ...texts) {
    await page.evaluate(() => { scrollFixture.api.sendChatMessage = async () => { throw Object.assign(new Error('Offline'), { status: 503 }); }; });
    for (const text of texts) {
        await page.locator('.chat-composer textarea').fill(text);
        await page.locator('.chat-composer').evaluate(form => form.requestSubmit());
        await expect(page.locator('.chat-message.failed').filter({ hasText: text })).toHaveCount(1);
    }
}
const friendSays = (page, sequence, body, event) => page.evaluate(([sequence, body, event]) => {
    scrollFixture.messages.push({ id: `m-${sequence}`, chat_id: 'scroll-chat', room_sequence: sequence, sender_user_id: 'peer',
        sender_first_name: 'Maya', kind: 'text', status: 'active', body, created_at: new Date(2e12 + sequence * 600000).toISOString() });
    scrollFixture.emit(event);
}, [sequence, body, event]);
const lastRows = page => page.locator('.chat-message').evaluateAll(rows => rows.slice(-3).map(row => row.querySelector('.chat-bubble').textContent.match(/first|second|from Maya/)?.[0]));

test('a friend\'s message is neither skipped nor marked read behind unsent ones', async ({ page }) => {
    await mount(page, 10);
    await failSends(page, 'first', 'second');
    await expect.poll(() => lastRows(page)).toEqual([undefined, 'first', 'second']);
    await page.evaluate(() => { scrollFixture.requests.length = 0; });
    await page.evaluate(() => scrollFixture.emit({ type: 'message_created' }));
    await expect.poll(() => page.evaluate(() => scrollFixture.requests.at(-1)?.afterSequence)).toBe(10);
    expect(await page.evaluate(() => Math.max(...scrollFixture.reads.map(read => read.sequence)))).toBe(10);
    await friendSays(page, 11, 'from Maya', { type: 'message_created' });
    await expect(page.getByText('from Maya')).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollFixture.reads.at(-1).sequence)).toBe(11);
});

test('unsent messages stay through a resync, and one the server has by then shows once', async ({ page }) => {
    await mount(page, 10);
    await failSends(page, 'first', 'second');
    await page.evaluate(() => {
        scrollFixture.messages.splice(scrollFixture.messages.findIndex(item => item.id === 'm-9'), 1);
        scrollFixture.emit({ type: 'message_deleted' });
    });
    await expect(page.locator('[data-message-id="m-9"]')).toHaveCount(0);
    expect(await lastRows(page)).toEqual([undefined, 'first', 'second']);
    await expect(page.locator('.chat-message.failed')).toHaveCount(2);
    await page.evaluate(() => {
        const { id, ...unsent } = scrollFixture.view.store.messages().find(item => item.body === 'second');
        scrollFixture.messages.push({ ...unsent, id: 'm-11', room_sequence: 11, delivery_state: undefined });
        scrollFixture.emit({ type: 'message_updated' });
    });
    await expect(page.locator('[data-message-id="m-11"]')).toHaveCount(1);
    await expect(page.locator('.chat-message').filter({ hasText: 'second' })).toHaveCount(1);
    await expect(page.locator('.chat-message.failed')).toHaveCount(1);
});

test('a friend\'s reaction shows in the open room, beside unsent messages', async ({ page }) => {
    await mount(page, 10);
    await failSends(page, 'first');
    await page.evaluate(() => {
        Object.assign(scrollFixture.messages.at(-1), { reaction_count: 1, reaction_summary: { love: 1 } });
        for (let i = 0; i < 10; i++) scrollFixture.emit({ type: 'message_reaction_changed', message_id: 'm-10', room_sequence: 10, actor_user_id: 'peer' });
    });
    await expect(page.locator('[data-message-id="m-10"] .chat-reaction-summary')).toBeVisible();
    await expect(page.locator('.chat-message.failed')).toHaveCount(1);
    expect(await page.evaluate(() => scrollFixture.maxActive)).toBe(1);
});

test('a quote stops saying Loading… when the room is read again under its search', async ({ page }) => {
    await mount(page, 750);
    await page.evaluate(async () => {
        scrollFixture.messages[748].reply_to_message_id = 'm-400';
        const read = scrollFixture.api.getChatMessages;
        scrollFixture.api.getChatMessages = async (...args) => {
            const page = await read(...args);
            if (args[2].beforeSequence) await new Promise(resolve => setTimeout(resolve, 600));
            return page;
        };
        await scrollFixture.view.openChat('scroll-chat', { updateHistory: false, force: true });
    });
    const quote = page.locator('[data-message-id="m-749"] .chat-reply-preview');
    await quote.click();
    await expect(quote).toContainText('Loading…');
    await page.evaluate(() => void scrollFixture.view.refresh());
    await expect(quote).toContainText('Tap to view');
});

const react = (page, sequence) => page.evaluate(sequence => {
    Object.assign(scrollFixture.messages[sequence - 1], { reaction_count: 1, reaction_summary: { love: 1 } });
    scrollFixture.emit({ type: 'message_reaction_changed', message_id: `m-${sequence}`, room_sequence: sequence, actor_user_id: 'peer' });
}, sequence);
const marks = (page, sequence) => page.locator(`[data-message-id="m-${sequence}"] .chat-reaction-summary`);

test('a reaction reads its own message only, and nothing loaded is lost', async ({ page }) => {
    await mount(page);
    for (let i = 0; i < 3; i++) {
        const first = await page.locator('[data-message-id]').first().getAttribute('data-message-id');
        await top(page);
        await expect(page.locator('[data-message-id]').first()).not.toHaveAttribute('data-message-id', first);
    }
    const before = await page.evaluate(() => {
        const list = document.querySelector('.chat-timeline'), edge = list.getBoundingClientRect().top;
        const row = [...list.querySelectorAll('[data-message-id]')].find(item => item.getBoundingClientRect().top >= edge);
        scrollFixture.requests.length = scrollFixture.reads.length = 0;
        return { loaded: scrollFixture.view.store.messages().length, id: row.dataset.messageId, top: row.getBoundingClientRect().top };
    });
    const seen = Number(before.id.slice(2));
    // Three in view, one loaded but off screen, one never loaded.
    for (const sequence of [seen + 1, seen + 2, seen + 3, 745, 2]) await react(page, sequence);
    for (const sequence of [seen + 1, seen + 2, seen + 3]) await expect(marks(page, sequence)).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollFixture.view.store.messages().find(item => item.id === 'm-745').reaction_count)).toBe(1);
    const after = await page.evaluate(id => ({
        loaded: scrollFixture.view.store.messages().length, top: document.querySelector(`[data-message-id="${id}"]`).getBoundingClientRect().top,
        limits: scrollFixture.requests.map(request => request.limit), reads: scrollFixture.reads.length,
    }), before.id);
    expect(after.loaded).toBe(before.loaded);
    expect(after.limits).toEqual([1, 1, 1, 1]);
    expect(after.reads).toBe(0);
    expect(Math.abs(after.top - before.top)).toBeLessThan(2);
});

test('reactions during a slow read or a repair end on the newest one', async ({ page }) => {
    await mount(page, 60);
    const hold = () => page.evaluate(() => { scrollFixture.requests.length = 0; scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; }); });
    const release = () => page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await hold();
    for (let i = 0; i < 10; i++) await react(page, 59);
    expect(await page.evaluate(() => scrollFixture.requests.length)).toBe(1);
    await release();
    await expect(marks(page, 59)).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollFixture.requests.map(request => request.limit))).toEqual([1, 1]);

    // A repair may have read the room just before the reaction: ask again after it.
    await hold();
    await page.evaluate(() => scrollFixture.emit({ type: 'message_updated', message_id: 'm-1' }));
    for (let i = 0; i < 10; i++) await react(page, 60);
    expect(await page.evaluate(() => scrollFixture.requests.length)).toBe(1);
    await release();
    await expect(marks(page, 60)).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollFixture.requests.map(request => request.limit))).toEqual([100, 1]);
    // At the bottom the room stays there, though the pill makes the last row taller.
    await expect.poll(() => page.locator('.chat-timeline').evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
});

test('a reaction leaves a running load of older messages alone', async ({ page }) => {
    await mount(page);
    await page.evaluate(() => {
        scrollFixture.holdHistoryOnly = true;
        scrollFixture.hold = new Promise(resolve => { scrollFixture.release = resolve; });
    });
    await top(page);
    const older = () => page.evaluate(() => scrollFixture.requests.filter(request => request.beforeSequence).length);
    await expect.poll(older).toBe(1);
    await react(page, 702);
    await expect(marks(page, 702)).toBeVisible();
    await page.evaluate(() => { scrollFixture.hold = null; scrollFixture.release(); });
    await expect.poll(() => page.evaluate(() => scrollFixture.view.store.messages().length)).toBe(100);
    await expect(marks(page, 702)).toHaveCount(1);
    expect(await older()).toBe(1);
});

test('a quote jump still lands when someone reacts on the way', async ({ page }) => {
    await mount(page, 750);
    await page.evaluate(async () => {
        scrollFixture.messages[748].reply_to_message_id = 'm-400';
        const read = scrollFixture.api.getChatMessages;
        scrollFixture.api.getChatMessages = async (...args) => {
            const page = await read(...args);
            if (args[2].beforeSequence) await new Promise(resolve => setTimeout(resolve, 150));
            return page;
        };
        await scrollFixture.view.openChat('scroll-chat', { updateHistory: false, force: true });
    });
    const quote = page.locator('[data-message-id="m-749"] .chat-reply-preview');
    await quote.click();
    await expect(quote).toContainText('Loading…');
    for (let i = 0; i < 3; i++) await react(page, 748);
    await expect(page.locator('[data-message-id="m-400"]')).toBeInViewport({ timeout: 15_000 });
});
