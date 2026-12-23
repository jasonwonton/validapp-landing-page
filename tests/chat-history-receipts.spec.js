import { expect, test } from '@playwright/test';

// View receipts (POST .../history/viewed) in an open room, against the server's
// answers. A room is not locked by anything the web app knows: the server says
// so (423 chat_memento_required), or refuses the room for good (403 chat_forbidden).
async function mount(page, answer) {
    await page.goto('/app/?signin=1');
    await page.evaluate(async (answer) => {
        const { createChatsView } = await import('/app/chat/index.js');
        const day = new Date();
        const today = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
        const chat = { id: 'receipt-chat', display_name: 'Maya', membership_status: 'accepted', status: 'active', accepted_count: 2, has_posted_today_memento: false, is_memento_eligible_today: true };
        const messages = Array.from({ length: 30 }, (_, i) => ({ id: `m-${i + 1}`, chat_id: chat.id, room_sequence: i + 1, sender_user_id: 'peer', sender_first_name: 'Maya',
            viewer_is_sender: false, delivery_state: 'sent', kind: 'text', status: 'active', body: `Message ${i + 1}. ` + 'A longer message that wraps naturally. '.repeat(3), created_at: new Date(Date.now() - (40 - i) * 60_000).toISOString() }));
        const fixture = window.receipts = { answer, calls: [], posted: false, messages, log: [], member: true };
        if (answer === 'not-accepted') chat.name = 'Study group';
        class Source {
            static CLOSED = 2;
            addEventListener(_, handler) { fixture.emit = event => handler({ data: JSON.stringify({ chat_id: chat.id, ...event }) }); }
        }
        window.EventSource = Source;
        const refuse = (status, detail) => Object.assign(new Error('refused'), { status, detail });
        const api = {
            user: { id: 'receipt-user' },
            assetURL: value => value, chatEventsURL: () => '/unused',
            getChats: async () => ({ items: fixture.member ? [chat] : [] }), markChatRead: async () => ({}),
            // The list can lag behind the room: here the room's own answer says the viewer is no longer an accepted member.
            getChat: async () => {
                if (answer === 'no-details') throw Object.assign(new Error('Valid is temporarily unavailable.'), { status: 503 });
                return { chat: answer === 'not-accepted' ? { ...chat, membership_status: 'left' } : chat, members: [] };
            },
            leaveChat: async () => {
                fixture.log.push('leave');
                await new Promise(resolve => setTimeout(resolve, 50));
                fixture.member = false;
                return {};
            },
            getChatMessages: async (_, id, options) => ({ items: options.afterSequence != null ? messages.filter(m => m.room_sequence > options.afterSequence) : messages, next_before_sequence: null }),
            getChatDailyRow: async () => ({ ledger_date: today, viewer_has_shared: fixture.posted, viewer_is_eligible: true, posted_count: fixture.posted ? 1 : 0, entries: [] }),
            recordChatHistoryViews: async (_, id, sequences, ended) => {
                fixture.calls.push({ sequences: [...sequences], ended });
                fixture.log.push(ended ? 'exit-receipt' : 'view-receipt');
                // As the server: nobody but an accepted member may report.
                if (!fixture.member) throw refuse(403, { code: 'chat_forbidden', message: 'You are not a member of this chat' });
                if (ended) return { ok: true };
                if (fixture.answer === 'no-details') return { ok: true, history_changed: false };
                if (fixture.answer === 'locked' && !fixture.posted) throw refuse(423, { code: 'chat_memento_required', message: "Post today's Memento to open this chat" });
                if (fixture.answer === 'forbidden') throw refuse(403, { code: 'chat_forbidden', message: 'You are not a member of this chat' });
                return { ok: true, history_changed: false };
            },
        };
        const root = document.createElement('div'); document.body.replaceChildren(root);
        const view = createChatsView({ root, api, getUser: () => ({ id: 'receipt-user' }), getConfig: () => ({ enable_chats: true, enable_web_chats: true, enable_chat_daily_ledger: true, enable_web_mementos: true }) });
        fixture.view = view;
        await view.activate({ isCurrent: () => true }); await view.openChat(chat.id, { updateHistory: false });
    }, answer);
    await expect(page.locator('.chat-timeline [data-message-id]').last()).toBeVisible();
    if (answer !== 'not-accepted') await expect.poll(() => page.evaluate(() => receipts.calls.length)).toBeGreaterThan(0);
}
const views = page => page.evaluate(() => receipts.calls.filter(call => !call.ended));
const onScreen = page => page.locator('.chat-timeline').evaluate(el => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('[data-message-id]')].filter(row => { const r = row.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; })
        .map(row => Number(row.dataset.messageId.slice(2))).sort((a, b) => a - b);
});
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)))));
const scrollUp = async (page) => { await page.locator('.chat-timeline').evaluate(el => { el.scrollTop = Math.max(0, el.scrollTop - 400); }); await settle(page); };

test('a room that is not locked sends the views of what is on screen, and of new rows as they come', async ({ page }) => {
    await mount(page, 'ok');
    await settle(page);
    const first = await views(page);
    expect(first).toHaveLength(1);
    expect(first[0].sequences).toEqual(await onScreen(page));
    await scrollUp(page);
    const all = await views(page);
    expect(all.length).toBeGreaterThan(1);
    // Every row is reported once.
    const reported = all.flatMap(call => call.sequences);
    expect(new Set(reported).size).toBe(reported.length);
    expect([...reported].sort((a, b) => a - b)).toEqual([...new Set([...first[0].sequences, ...await onScreen(page)])].sort((a, b) => a - b));
});

test('a room the server keeps locked until today\'s Memento sends no more views, then sends what is on screen once it is posted', async ({ page }) => {
    await mount(page, 'locked');
    await settle(page);
    expect(await views(page)).toHaveLength(1); // the one the server answered 423
    await scrollUp(page);
    await scrollUp(page);
    expect(await views(page)).toHaveLength(1);
    // The viewer's Memento arrives: the room's daily row says it is posted.
    await page.evaluate(() => { receipts.posted = true; receipts.emit({ id: 'event-1', type: 'memento_created' }); });
    await expect.poll(async () => (await views(page)).length).toBe(2);
    await settle(page);
    const sent = await views(page);
    expect(sent).toHaveLength(2);
    // Everything seen while it was locked, the rows on screen now among them.
    for (const sequence of await onScreen(page)) expect(sent[1].sequences).toContain(sequence);
    for (const sequence of sent[0].sequences) expect(sent[1].sequences).toContain(sequence);
    // And only once.
    await page.evaluate(() => receipts.emit({ id: 'event-2', type: 'memento_created' }));
    await settle(page);
    expect(await views(page)).toHaveLength(2);
});

test('a room the server refuses with 403 is asked once, whatever comes on screen after', async ({ page }) => {
    await mount(page, 'forbidden');
    await settle(page);
    expect(await views(page)).toHaveLength(1);
    await scrollUp(page);
    await scrollUp(page);
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
    await settle(page);
    expect(await page.evaluate(() => receipts.calls)).toHaveLength(1);
    // Leaving reports nothing for it.
    await page.locator('[data-chat-screen="room"] [data-chat-list]').click();
    await settle(page);
    expect(await page.evaluate(() => receipts.calls)).toHaveLength(1);
});

test('leaving a chat reports the exit while still a member, and nothing after', async ({ page }) => {
    await mount(page, 'ok');
    await settle(page);
    await page.locator('.chat-room-header [data-chat-settings]').last().click();
    await page.locator('[data-leave-current-chat]').click();
    await page.getByRole('button', { name: /^Leave/ }).last().click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await settle(page);
    const log = await page.evaluate(() => receipts.log);
    // The exit receipt goes before the leave request; no receipt follows it.
    expect(log.indexOf('exit-receipt')).toBeGreaterThan(-1);
    expect(log.indexOf('exit-receipt')).toBeLessThan(log.indexOf('leave'));
    expect(log.slice(log.indexOf('leave') + 1)).toEqual([]);
    // So the server refused nothing.
    expect(await page.evaluate(() => receipts.calls.filter(call => call.ended).length)).toBe(1);
});

test('a room whose own answer says the viewer is not an accepted member records no views', async ({ page }) => {
    await mount(page, 'not-accepted');
    await settle(page);
    await scrollUp(page);
    await scrollUp(page);
    expect(await page.evaluate(() => receipts.calls)).toEqual([]);
});

test('a room whose details failed to load still reports its views, from the inbox row\'s membership', async ({ page }) => {
    await mount(page, 'no-details');
    await settle(page);
    // The messages are on screen; the room's details never arrived.
    expect(await page.evaluate(() => receipts.view.store.state.detail)).toBeNull();
    const first = await views(page);
    expect(first).toHaveLength(1);
    expect(first[0].sequences).toEqual(await onScreen(page));
    await scrollUp(page);
    const reported = (await views(page)).flatMap(call => call.sequences);
    for (const sequence of await onScreen(page)) expect(reported).toContain(sequence);
});
