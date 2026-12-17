// `preserveMedia` (a selector for elements carrying a stable data-media-key)
// moves already-loaded images from a replaced element into its replacement, so
// a re-render (new neighbours, a re-signed URL) never downloads them again.
// `keepElements` gives a changed entry's existing element the new markup
// instead of a new element, so the browser keeps what it knows of the row:
// content-visibility's remembered size and the scroll anchor.
export function reconcileKeyedElements(container, entries, {
    keyOf = (entry) => entry.key,
    markupOf = (entry) => entry.html,
    preserveMedia = null,
    keepElements = false,
} = {}) {
    const existing = new Map([...container.children]
        .filter((element) => element.dataset.listKey)
        .map((element) => [element.dataset.listKey, element]));
    const ordered = [];

    for (const entry of entries) {
        const key = String(keyOf(entry));
        const markup = markupOf(entry);
        let element = existing.get(key);
        if (!element || element.__validListMarkup !== markup) {
            const previous = element;
            const template = document.createElement("template");
            template.innerHTML = String(markup).trim();
            element = template.content.firstElementChild;
            if (!element) throw new Error(`List entry ${key} did not render an element.`);
            element.dataset.listKey = key;
            element.__validListMarkup = markup;
            if (previous && preserveMedia) carryLoadedMedia(previous, element, preserveMedia);
            if (keepElements && previous && previous.tagName === element.tagName && !ordered.includes(previous)) {
                for (const name of previous.getAttributeNames()) if (!element.hasAttribute(name)) previous.removeAttribute(name);
                for (const name of element.getAttributeNames()) previous.setAttribute(name, element.getAttribute(name));
                previous.replaceChildren(...element.childNodes);
                previous.__validListMarkup = markup;
                element = previous;
            }
            // A re-rendered entry takes its predecessor's place in the lookup,
            // so a repeated key reuses it rather than building it twice.
            existing.set(key, element);
        }
        ordered.push(element);
    }

    // Keys should be unique. A repeated key with the same markup reuses one row,
    // which keeps its last position; with different markup each entry builds
    // its own row (tests/keyed-list.spec.js pins both).
    const position = new Map();
    ordered.forEach((element, index) => position.set(element, index));
    const elements = ordered.filter((element, index) => position.get(element) === index);
    elements.forEach((element, index) => position.set(element, index));

    // Leaving rows go first, so they never serve as insertion anchors.
    for (const element of [...container.children]) if (!position.has(element)) element.remove();

    // Unchanged live nodes stay attached (focus, playing audio and scroll
    // anchors): the longest run already in the new relative order is never
    // touched, and only the remaining rows are inserted or moved. A row holding
    // focus or playing media stays put even when that costs more moves
    // (detaching it would blur the control or pause the media).
    const children = [...container.children];
    let stay = stationaryElements(children, position);
    if (stay.size < children.length) {
        const pinned = pinnedRows(container);
        if ([...pinned].some((element) => position.has(element) && !stay.has(element))) {
            stay = stationaryElements(children, position, pinned);
        }
    }
    let anchor = null;
    for (let index = elements.length - 1; index >= 0; index--) {
        const element = elements[index];
        if (!stay.has(element)) container.insertBefore(element, anchor);
        anchor = element;
    }
}

// The children that hold focus or a playing <audio>/<video>.
function pinnedRows(container) {
    const rowOf = (node) => {
        while (node && node.parentElement !== container) node = node.parentElement;
        return node;
    };
    const pinned = new Set();
    const active = document.activeElement;
    if (active && active !== container && container.contains(active)) pinned.add(rowOf(active));
    for (const media of container.querySelectorAll("audio, video")) {
        if (!media.paused && !media.ended) pinned.add(rowOf(media));
    }
    pinned.delete(null);
    return pinned;
}

// The largest set of current children that can stay where they are: the
// longest increasing subsequence of their new positions. With `pinned` rows,
// the heaviest such subsequence instead, where a pinned row outweighs all the
// others together, so it stays whenever it can (O(n^2), only on that path).
function stationaryElements(children, position, pinned = null) {
    const previous = new Array(children.length);
    let last = -1;
    if (pinned) {
        const weight = (element) => (pinned.has(element) ? children.length + 1 : 1);
        const best = new Array(children.length);
        for (let index = 0; index < children.length; index++) {
            const value = position.get(children[index]);
            best[index] = weight(children[index]);
            previous[index] = -1;
            for (let before = 0; before < index; before++) {
                if (position.get(children[before]) < value && best[before] + weight(children[index]) > best[index]) {
                    best[index] = best[before] + weight(children[index]);
                    previous[index] = before;
                }
            }
            if (last < 0 || best[index] > best[last]) last = index;
        }
    } else {
        const tails = [];
        for (let index = 0; index < children.length; index++) {
            const value = position.get(children[index]);
            let low = 0;
            let high = tails.length;
            while (low < high) {
                const middle = (low + high) >> 1;
                if (position.get(children[tails[middle]]) < value) low = middle + 1;
                else high = middle;
            }
            previous[index] = low > 0 ? tails[low - 1] : -1;
            tails[low] = index;
        }
        last = tails.length ? tails.at(-1) : -1;
    }
    const stay = new Set();
    for (let index = last; index >= 0; index = previous[index]) stay.add(children[index]);
    return stay;
}

function carryLoadedMedia(previous, next, selector) {
    const loaded = new Map();
    for (const image of previous.querySelectorAll(selector)) {
        // Only a real, successfully decoded image is worth keeping: a failed one
        // (fallback placeholder) must take the replacement's fresh URL instead.
        const real = image.complete && image.naturalWidth > 1 && image.dataset.mediaKey
            && !image.classList.contains("media-placeholder") && !String(image.currentSrc || image.src).startsWith("data:");
        if (real) loaded.set(image.dataset.mediaKey, image);
    }
    if (!loaded.size) return;
    for (const image of next.querySelectorAll(selector)) {
        const old = loaded.get(image.dataset.mediaKey);
        if (!old) continue;
        // Keep the new element's presentation attributes; keep the old bitmap.
        old.className = image.className;
        old.alt = image.alt;
        image.replaceWith(old);
        loaded.delete(image.dataset.mediaKey);
    }
}
