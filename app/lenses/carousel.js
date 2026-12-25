// The camera's lens carousel, after iOS ChatMediaCaptureView
// .cameraLensCarousel: 56 pt gradient circles 13 pt apart in 76 pt columns,
// a 66 pt white ring and full scale on the selection (0.94 otherwise), the
// selection kept centred, a light haptic on change, and a horizontal swipe
// on the preview stepping through lenses with wraparound.
import { setRuntimeStyles } from '../runtime-style.js';
import { uiIcon } from '../ui-icons-more.js';

const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const reducedMotion = () => matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** One tile and the gap after it. */
const TILE = 76, PITCH = 89;
/**
 * How far the row scrolls so its first tile rests 8 from the edge, with the
 * selected one still whole; null when the middle already shows every entry
 * tile, or the selected one wouldn't fit (CameraLensCarousel.leadingRestOffset).
 */
export function leadingRestOffset({ index, entries, width, gap = 8 }) {
    const inset = Math.max(0, (width - TILE) / 2);
    if (!(entries > 0) || width <= TILE || inset - index * PITCH >= gap || gap + index * PITCH + TILE > width - gap) return null;
    return inset - gap;
}

/** A made filter's tile held this long opens what it has; a finger that moves more is scrolling. */
const HOLD_MS = 500, HOLD_TRAVEL = 10;

export function createLensCarousel({ container, lenses, onSelect, selected = 'original', swipeTarget = null, onExplore = null, onMakeFilter = null, onHold = null, haptic = kind => window.ValidPreferences?.haptic?.(kind) }) {
    let items = [...lenses], current = selected, loadingId = null, busy = false, disabled = false, making = null, justMade = null;
    const root = document.createElement('div');
    root.className = 'lens-carousel';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Lenses');
    root.innerHTML = '<div class="lens-carousel-track"></div>';
    const track = root.firstElementChild;
    container.append(root);

    function render() {
        track.innerHTML = items.map(lens => {
            const made = lens.kind === 'recipe';
            const icon = made ? '' : lens.icon
                ? `<img src="${escapeHTML(lens.icon)}" alt="" width="54" height="54" decoding="async" loading="lazy" draggable="false">`
                : '<span class="lens-original-mark" aria-hidden="true"></span>';
            return `<button type="button" class="lens-carousel-item${made ? ' is-made' : ''}" data-lens-id="${escapeHTML(lens.id)}" aria-label="${escapeHTML(lens.name)}" aria-pressed="false"><span class="lens-circle"><span class="lens-gradient"></span>${icon}<span class="lens-spinner" aria-hidden="true"></span></span><span class="lens-title">${escapeHTML(lens.name)}</span></button>`;
        }).join('');
        if (onExplore) track.insertAdjacentHTML('afterbegin', `<button type="button" class="lens-carousel-item" data-lens-explore aria-label="Explore"><span class="lens-circle"><span class="lens-gradient lens-explore"></span>${uiIcon('grid-filled')}</span><span class="lens-title">Explore</span></button>`);
        if (onMakeFilter) track.insertAdjacentHTML('afterbegin', `<button type="button" class="lens-carousel-item" data-lens-make aria-label="Make a Filter"><span class="lens-circle"><span class="lens-gradient lens-make"></span>${uiIcon('plus')}</span><span class="lens-title">Make a Filter</span></button>`);
        root.classList.toggle('has-make', Boolean(onMakeFilter));
        renderMaking();
        // Gradients come from data, and the CSP forbids inline style
        // attributes, so they go through the trusted runtime stylesheet.
        for (const button of track.querySelectorAll('[data-lens-id]')) {
            const lens = items.find(item => item.id === button.dataset.lensId);
            setRuntimeStyles(button.querySelector('.lens-gradient'), { background: `linear-gradient(135deg, ${lens.colors[0]}, ${lens.colors[1]})` });
            if (lens.kind === 'recipe') void madePicture(button, lens);
        }
        sync(false);
    }

    /** A made filter's picture, or the sparkles the iPhone shows without one. Its links last 15 minutes. */
    async function madePicture(button, lens) {
        const gradient = button.querySelector('.lens-gradient'), plain = () => gradient.insertAdjacentHTML('afterend', uiIcon('sparkles'));
        const demo = lens.icon?.startsWith('demo:') ? (await import('../filters/demo-art.js')).demoArtURL(lens.icon) : lens.icon;
        const address = await demo;
        if (!button.isConnected) return;
        if (!address) { plain(); return; }
        const image = new Image(54, 54);
        image.alt = ''; image.draggable = false; image.decoding = 'async';
        image.addEventListener('error', () => { image.remove(); plain(); }, { once: true });
        image.src = address;
        gradient.after(image);
    }

    /** The filter being made: its colours or its picture, dimmed, in a ring that fills. A tap only brings it to the middle. */
    function renderMaking() {
        track.querySelector('[data-lens-making]')?.remove();
        if (!making) return;
        const name = making.name || '', tile = document.createElement('button');
        tile.type = 'button'; tile.className = 'lens-carousel-item is-making'; tile.dataset.lensMaking = '';
        tile.setAttribute('aria-label', name);
        tile.innerHTML = `<span class="lens-circle"><span class="lens-gradient"></span><span class="lens-making-veil"></span><svg class="lens-making-ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30.75"/><circle cx="32" cy="32" r="30.75" pathLength="1"/></svg></span><span class="lens-title">${escapeHTML(name)}</span>`;
        const [from, to] = making.colors || ['var(--peach, #FFB15E)', 'rgba(0, 0, 0, .6)'];
        setRuntimeStyles(tile.querySelector('.lens-gradient'), { background: `linear-gradient(135deg, ${from}, ${to})` });
        if (making.thumbnail) {
            const image = new Image(54, 54);
            image.alt = ''; image.draggable = false; image.src = making.thumbnail;
            tile.querySelector('.lens-gradient').after(image);
        }
        const original = track.querySelector('[data-lens-id="original"]');
        if (original) original.after(tile); else track.prepend(tile);
        fillRing();
    }
    function fillRing() {
        const done = Math.min(1, Math.max(0, Number(making?.progress) || 0));
        track.querySelector('.lens-making-ring circle:last-child')?.setAttribute('stroke-dasharray', `${done} 2`);
    }

    function sync(animated = true) {
        for (const button of track.querySelectorAll('[data-lens-id]')) {
            const isSelected = button.dataset.lensId === current;
            button.classList.toggle('is-selected', isSelected);
            button.setAttribute('aria-pressed', String(isSelected));
            button.classList.toggle('is-loading', button.dataset.lensId === loadingId);
            button.classList.toggle('is-just-made', button.dataset.lensId === justMade);
            button.disabled = disabled;
        }
        root.setAttribute('aria-busy', String(busy));
        root.classList.toggle('is-busy', busy);
        centre(animated);
    }

    function centre(animated) {
        const button = [...track.children].find(item => item.dataset.lensId === current);
        if (!button || !track.clientWidth) return;
        const left = restingOffset(button) ?? button.offsetLeft + button.offsetWidth / 2 - track.clientWidth / 2;
        track.scrollTo({ left, behavior: animated && !reducedMotion() ? 'smooth' : 'auto' });
    }

    /** With Make a Filter in the row, Original and a made filter leave it and Explore in view (leadingRestOffset). */
    function restingOffset(button) {
        const entries = track.querySelectorAll('[data-lens-make], [data-lens-explore]').length;
        if (!onMakeFilter || !button.matches('[data-lens-id="original"], .is-made')) return null;
        return leadingRestOffset({ index: [...track.children].indexOf(button), entries, width: track.clientWidth });
    }

    function select(id, { source = 'tap' } = {}) {
        if (disabled || !items.some(lens => lens.id === id)) return;
        const changed = id !== current;
        current = id;
        sync();
        // A made filter buzzes once it is on (made-filters.js), as on the iPhone.
        if (changed) { if (items.find(lens => lens.id === id).kind !== 'recipe') haptic('light'); onSelect?.(id, { source }); }
    }

    function cycle(offset) {
        if (disabled || !items.length) return;
        const index = Math.max(0, items.findIndex(lens => lens.id === (loadingId ?? current)));
        select(items[(index + offset + items.length) % items.length].id, { source: 'swipe' });
    }

    track.addEventListener('click', event => {
        const button = event.target.closest('.lens-carousel-item');
        // The lift after a hold is no tap.
        if (!button || held && event.detail) return;
        if (button.matches('[data-lens-explore]')) { if (!disabled) onExplore(); }
        else if (button.matches('[data-lens-make]')) { if (!disabled) onMakeFilter(); }
        else if (button.matches('[data-lens-making]')) button.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
        else select(button.dataset.lensId);
    });

    // Held (or its context menu, which a keyboard opens too): the made filter's own menu.
    // Once a press: a phone sends its own context menu for the same one.
    let holding = null, held = false;
    const letGo = () => { clearTimeout(holding); holding = null; };
    function hold(button) {
        letGo();
        const lens = items.find(item => item.id === button.dataset.lensId);
        if (!lens || disabled || held) return;
        held = true;
        haptic('medium'); onHold(lens);
    }
    if (onHold) {
        let from = null;
        track.addEventListener('pointerdown', event => {
            letGo(); held = false; from = { x: event.clientX, y: event.clientY };
            const button = event.isPrimary && event.button === 0 && event.target.closest('.is-made');
            if (button) holding = setTimeout(() => hold(button), HOLD_MS);
        });
        track.addEventListener('keydown', () => { held = false; });
        track.addEventListener('pointermove', event => { if (holding && Math.hypot(event.clientX - from.x, event.clientY - from.y) > HOLD_TRAVEL) letGo(); });
        for (const type of ['pointerup', 'pointercancel', 'scroll']) track.addEventListener(type, letGo);
        track.addEventListener('contextmenu', event => {
            const button = event.target.closest('.is-made');
            if (button) { event.preventDefault(); hold(button); }
        });
    }

    // Swipe on the preview: at least 44 px sideways and clearly more sideways
    // than vertical, as on iOS (translation > 44, |x| > |y| * 1.35).
    let start = null, finishedAt = -Infinity, landed = null;
    const down = event => {
        // Dragging the carousel itself scrolls it; it is not a lens swipe.
        if (!event.isPrimary || root.contains(event.target)) { start = null; return; }
        start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    };
    const up = event => {
        if (!start || event.pointerId !== start.id) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        start = null;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.35) cycle(dx < 0 ? 1 : -1);
    };
    const cancel = () => { start = null; };
    if (swipeTarget) {
        swipeTarget.classList.add('lens-swipe-surface');
        swipeTarget.addEventListener('pointerdown', down);
        swipeTarget.addEventListener('pointerup', up);
        swipeTarget.addEventListener('pointercancel', cancel);
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => centre(false)) : null;
    resize?.observe(track);

    render();
    return {
        element: root,
        get selected() { return current; },
        select, cycle,
        /** { progress 0 to 1, thumbnail, name, colors } while a filter is made; null when it is done. */
        setMaking(value) {
            const before = making;
            making = value || null;
            // Only the ring moves while the same one is made.
            if (before && making && ['thumbnail', 'name'].every(key => before[key] === making[key]) && String(before.colors) === String(making.colors)) { fillRing(); return; }
            if (before && !making) finishedAt = Date.now();
            renderMaking(); centre(false);
        },
        setLenses(next) {
            const had = items.find(lens => lens.kind === 'recipe')?.id, now = next.find(lens => lens.kind === 'recipe')?.id;
            // The one that was being made: an orange ring for a moment, as it lands.
            if (now && now !== had && Date.now() - finishedAt < 4000) { justMade = now; clearTimeout(landed); landed = setTimeout(() => { justMade = null; sync(false); }, 2000); }
            items = [...next];
            if (!items.some(lens => lens.id === current)) current = items[0]?.id ?? 'original';
            render();
        },
        setSelected(id) { current = id; sync(); },
        /** `busy`: the model is still loading; `lensId`: the lens waiting on it. */
        setLoading(isBusy, lensId = null) { busy = Boolean(isBusy); loadingId = lensId; sync(false); },
        setDisabled(value) { disabled = Boolean(value); sync(false); },
        destroy() {
            clearTimeout(landed); letGo();
            resize?.disconnect();
            if (swipeTarget) {
                swipeTarget.classList.remove('lens-swipe-surface');
                swipeTarget.removeEventListener('pointerdown', down);
                swipeTarget.removeEventListener('pointerup', up);
                swipeTarget.removeEventListener('pointercancel', cancel);
            }
            root.remove();
        },
    };
}
