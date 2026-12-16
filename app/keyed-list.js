// `preserveMedia` (a selector for elements carrying a stable data-media-key)
// moves already-loaded images from a replaced element into its replacement, so
// a re-render (new neighbours, a re-signed URL) never downloads them again.
export function reconcileKeyedElements(container, entries, {
    keyOf = (entry) => entry.key,
    markupOf = (entry) => entry.html,
    preserveMedia = null,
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
            // A re-rendered entry takes its predecessor's place in the lookup,
            // so a repeated key reuses it rather than building it twice.
            existing.set(key, element);
        }
        ordered.push(element);
    }

    // A repeated key keeps its last position, as one element can sit only once.
    const position = new Map();
    ordered.forEach((element, index) => position.set(element, index));
    const elements = ordered.filter((element, index) => position.get(element) === index);
    elements.forEach((element, index) => position.set(element, index));

    // Leaving rows go first, so they never serve as insertion anchors.
    for (const element of [...container.children]) if (!position.has(element)) element.remove();

    // Unchanged live nodes stay attached (focus, playing audio and scroll
    // anchors): the longest run already in the new relative order is never
    // touched, and only the remaining rows are inserted or moved.
    const stay = stationaryElements([...container.children], position);
    let anchor = null;
    for (let index = elements.length - 1; index >= 0; index--) {
        const element = elements[index];
        if (!stay.has(element)) container.insertBefore(element, anchor);
        anchor = element;
    }
}

// The longest increasing subsequence of the current children's new positions:
// the largest set of rows that can stay where they are.
function stationaryElements(children, position) {
    const tails = [];
    const previous = new Array(children.length);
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
    const stay = new Set();
    for (let index = tails.length ? tails.at(-1) : -1; index >= 0; index = previous[index]) stay.add(children[index]);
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
