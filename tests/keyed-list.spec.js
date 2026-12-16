import { expect, test } from '@playwright/test';

// Counts what one keyed update does to the DOM: `moves` are rows that were
// already in the list and got re-inserted; `inserted` are new rows; `removed`
// are rows that left. A kept row that is already in order must never move.
async function reconcileCase(page, before, after, { changed = [] } = {}) {
    return page.evaluate(async ({ before, after, changed }) => {
        const { reconcileKeyedElements } = await import('/app/keyed-list.js');
        const entry = (key) => ({ key, html: `<p>${key}${changed.includes(key) ? '!' : ''}</p>` });
        const root = document.createElement('div');
        document.body.append(root);
        reconcileKeyedElements(root, before.map((key) => ({ key, html: `<p>${key}</p>` })));
        const original = new Map([...root.children].map((node) => [node.dataset.listKey, node]));
        let moves = 0;
        let inserted = 0;
        const insertBefore = root.insertBefore.bind(root);
        root.insertBefore = (node, anchor) => {
            if (node.parentNode === root) moves++;
            else inserted++;
            return insertBefore(node, anchor);
        };
        const detached = new Set();
        const observer = new MutationObserver((records) => records.forEach((record) => record.removedNodes.forEach((node) => detached.add(node))));
        observer.observe(root, { childList: true });
        reconcileKeyedElements(root, after.map(entry));
        for (const record of observer.takeRecords()) record.removedNodes.forEach((node) => detached.add(node));
        observer.disconnect();
        const keys = [...root.children].map((node) => node.dataset.listKey);
        const keptDetached = after.filter((key) => !changed.includes(key) && original.has(key) && detached.has(original.get(key)));
        const keptSame = after.filter((key) => !changed.includes(key) && original.has(key)).every((key) => root.querySelector(`[data-list-key="${key}"]`) === original.get(key));
        const removed = [...detached].filter((node) => !node.isConnected).length;
        root.remove();
        return { keys, moves, inserted, removed, keptDetached, keptSame };
    }, { before, after, changed });
}

const range = (from, to) => Array.from({ length: to - from }, (_, index) => `m${from + index}`);

test.beforeEach(async ({ page }) => {
    await page.goto('/app/?signin=1');
});

test('a new message that pushes the oldest row out of the window moves nothing', async ({ page }) => {
    // The chat room's incoming-message case: 120 rows, the first leaves, one arrives.
    const result = await reconcileCase(page, range(0, 120), range(1, 121));
    expect(result.keys).toEqual(range(1, 121));
    expect(result).toMatchObject({ moves: 0, inserted: 1, removed: 1, keptDetached: [], keptSame: true });
});

test('appending at the end inserts only the new rows', async ({ page }) => {
    const result = await reconcileCase(page, range(0, 50), range(0, 53));
    expect(result.keys).toEqual(range(0, 53));
    expect(result).toMatchObject({ moves: 0, inserted: 3, removed: 0, keptDetached: [], keptSame: true });
});

test('dropping rows from the start only removes them', async ({ page }) => {
    const result = await reconcileCase(page, range(0, 120), range(30, 120));
    expect(result.keys).toEqual(range(30, 120));
    expect(result).toMatchObject({ moves: 0, inserted: 0, removed: 30, keptDetached: [], keptSame: true });
});

test('prepending an older page inserts only the older rows', async ({ page }) => {
    // History paging: 30 older rows arrive above, and the window drops 30 at the bottom.
    const result = await reconcileCase(page, range(100, 220), range(70, 190));
    expect(result.keys).toEqual(range(70, 190));
    expect(result).toMatchObject({ moves: 0, inserted: 30, removed: 30, keptDetached: [], keptSame: true });
});

test('replacing one changed row swaps only that row', async ({ page }) => {
    const result = await reconcileCase(page, range(0, 40), range(0, 40), { changed: ['m17'] });
    expect(result.keys).toEqual(range(0, 40));
    expect(result).toMatchObject({ moves: 0, inserted: 1, removed: 1, keptDetached: [], keptSame: true });
});

test('a reorder moves only the rows out of order and removes non-list children', async ({ page }) => {
    const moved = await reconcileCase(page, ['a', 'b', 'c', 'd', 'e'], ['b', 'c', 'd', 'e', 'a']);
    expect(moved.keys).toEqual(['b', 'c', 'd', 'e', 'a']);
    expect(moved).toMatchObject({ moves: 1, inserted: 0, removed: 0 });

    const reversed = await reconcileCase(page, ['a', 'b', 'c', 'd'], ['d', 'c', 'b', 'a']);
    expect(reversed.keys).toEqual(['d', 'c', 'b', 'a']);
    expect(reversed.moves).toBe(3);

    const cleaned = await page.evaluate(async () => {
        const { reconcileKeyedElements } = await import('/app/keyed-list.js');
        const root = document.createElement('div');
        root.innerHTML = '<span>loading</span>';
        reconcileKeyedElements(root, [{ key: 'x', html: '<p>x</p>' }, { key: 'x', html: '<p>x</p>' }, { key: 'y', html: '<p>y</p>' }]);
        return [...root.children].map((node) => node.dataset.listKey || node.tagName);
    });
    // Non-list children leave; a repeated key keeps its last position.
    expect(cleaned).toEqual(['x', 'y']);
});

test('a row holding focus or playing media stays put even when moving it would be cheaper', async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { reconcileKeyedElements } = await import('/app/keyed-list.js');
        const entry = (key) => ({ key, html: `<div><button>${key}</button><video></video></div>` });
        const run = (pin) => {
            const root = document.createElement('div');
            document.body.append(root);
            reconcileKeyedElements(root, ['a', 'b', 'c', 'd'].map(entry));
            const a = root.firstElementChild;
            let blurs = 0;
            if (pin === 'focus') { a.querySelector('button').focus(); a.querySelector('button').addEventListener('blur', () => blurs++); }
            if (pin === 'media') Object.defineProperty(a.querySelector('video'), 'paused', { get: () => false });
            const detached = [];
            new MutationObserver((records) => records.forEach((record) => detached.push(...[...record.removedNodes].map((node) => node.dataset.listKey))))
                .observe(root, { childList: true });
            reconcileKeyedElements(root, ['b', 'c', 'd', 'a'].map(entry));
            return new Promise((resolve) => queueMicrotask(() => {
                const out = { keys: [...root.children].map((node) => node.dataset.listKey), detached: detached.sort(), same: root.lastElementChild === a, blurs, focused: pin !== 'focus' || document.activeElement === a.querySelector('button') };
                root.remove();
                resolve(out);
            }));
        };
        return { none: await run(null), focus: await run('focus'), media: await run('media') };
    });
    // Without a pinned row the cheapest change moves only `a`.
    expect(result.none).toMatchObject({ keys: ['b', 'c', 'd', 'a'], detached: ['a'], same: true });
    // With focus or playing media in `a`, `a` stays attached and its neighbours move.
    expect(result.focus).toMatchObject({ keys: ['b', 'c', 'd', 'a'], detached: ['b', 'c', 'd'], same: true, blurs: 0, focused: true });
    expect(result.media).toMatchObject({ keys: ['b', 'c', 'd', 'a'], detached: ['b', 'c', 'd'], same: true });
});

test('a re-rendered row keeps its already-loaded image (preserveMedia)', async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { reconcileKeyedElements } = await import('/app/keyed-list.js');
        const row = (text, src) => ({ key: 'r', html: `<p>${text}<img class="${text}" data-media-key="photo-1" src="${src}" alt=""></p>` });
        const root = document.createElement('div');
        document.body.append(root);
        reconcileKeyedElements(root, [row('first', '/assets/AppIconV2.png')], { preserveMedia: 'img[data-media-key]' });
        const image = root.querySelector('img');
        await image.decode();
        // New markup (new text and a re-signed URL): the row is rebuilt, the bitmap is kept.
        reconcileKeyedElements(root, [row('second', '/assets/AppIconV2.png?signed=2')], { preserveMedia: 'img[data-media-key]' });
        const now = root.querySelector('img');
        const out = { rebuilt: root.firstElementChild.textContent === 'second', sameImage: now === image, className: now.className, src: new URL(now.src).search };
        root.remove();
        return out;
    });
    expect(result).toEqual({ rebuilt: true, sameImage: true, className: 'second', src: '' });
});

// Keys are meant to be unique. Pinned as it behaves today (and did before the
// rewrite): a repeated key with the same markup reuses one row, which keeps its
// last position; with different markup each entry builds its own row.
test('repeated keys with different markup each render a row (current behaviour)', async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { reconcileKeyedElements } = await import('/app/keyed-list.js');
        const root = document.createElement('div');
        reconcileKeyedElements(root, [{ key: 'x', html: '<p>old</p>' }]);
        reconcileKeyedElements(root, [{ key: 'x', html: '<p>one</p>' }, { key: 'y', html: '<p>y</p>' }, { key: 'x', html: '<p>two</p>' }]);
        return [...root.children].map((node) => `${node.dataset.listKey}:${node.textContent}`);
    });
    expect(result).toEqual(['x:one', 'y:y', 'x:two']);
});
