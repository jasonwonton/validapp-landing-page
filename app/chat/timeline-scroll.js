// Pixel anchoring is independent of the bounded message window. Never center a
// message just because history arrived or a receipt changed its markup.
export function createTimelineScroll(timeline, { onEdge, onPosition } = {}) {
    let frame = 0;
    let lastTop = 0;
    let snapshot = null;
    let following = true;
    let suppressedTop = null;
    const rows = () => [...timeline.querySelectorAll(':scope > [data-list-key]')];
    const gap = () => timeline.scrollHeight - timeline.clientHeight - timeline.scrollTop;
    const atBottom = () => gap() < 48;
    function capture() {
        const top = timeline.getBoundingClientRect().top;
        // Anchor on messages only: history edges and day separators come and go.
        // The first three on screen are enough, so rows below them are not measured.
        const anchors = [];
        for (const row of rows()) {
            if (/^(window|sep):/.test(row.dataset.listKey)) continue;
            const box = row.getBoundingClientRect();
            if (box.bottom > top && anchors.push({ key: row.dataset.listKey, offset: box.top - top }) === 3) break;
        }
        return { anchors, top: timeline.scrollTop, bottom: following && atBottom() };
    }
    function remember() { snapshot = capture(); lastTop = timeline.scrollTop; }
    function restore(saved, { bottom = false } = {}) {
        if (bottom) timeline.scrollTop = timeline.scrollHeight;
        else if (saved) {
            const byKey = new Map();
            for (const row of rows()) if (!byKey.has(row.dataset.listKey)) byKey.set(row.dataset.listKey, row);
            const anchor = saved.anchors.find(item => byKey.has(item.key));
            const row = anchor && byKey.get(anchor.key);
            timeline.scrollTop = row ? timeline.scrollTop + row.getBoundingClientRect().top - timeline.getBoundingClientRect().top - anchor.offset : saved.top;
        }
        suppressedTop = timeline.scrollTop;
        following = bottom;
        remember();
        onPosition?.();
    }
    function handleScroll() {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const top = timeline.scrollTop;
            const direction = top < lastTop ? 'older' : top > lastTop ? 'newer' : null;
            const programmed = suppressedTop !== null && Math.abs(top - suppressedTop) < 1;
            suppressedTop = null;
            following = atBottom();
            remember();
            onPosition?.();
            if (!programmed && direction && timeline.clientHeight &&
                (direction === 'older' ? top < 220 : timeline.scrollHeight - timeline.clientHeight - top < 220)) onEdge?.(direction);
        });
    }
    timeline.addEventListener('scroll', handleScroll, { passive: true });
    // A single observer, bounded to rendered rows, also covers decoded media,
    // expanded reactions, font loading and keyboard/viewport resizing.
    const observer = new ResizeObserver(() => {
        if (!timeline.clientHeight || !snapshot) return;
        restore(snapshot, { bottom: following });
    });
    function observe() {
        observer.disconnect();
        observer.observe(timeline);
        for (const row of rows()) observer.observe(row);
        remember();
    }
    return {
        capture, restore, observe, atBottom, gap,
        reset() { observer.disconnect(); cancelAnimationFrame(frame); frame = 0; following = true; snapshot = null; suppressedTop = null; lastTop = timeline.scrollTop; },
        disconnect() { observer.disconnect(); cancelAnimationFrame(frame); timeline.removeEventListener('scroll', handleScroll); },
    };
}
