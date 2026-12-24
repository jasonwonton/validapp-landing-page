// Dynamic layout values (gesture offsets, progress, positions, viewport sizes)
// are written through the CSSOM on the element itself. A strict
// `style-src 'self'` allows CSSOM writes; it blocks only parsed inline styles,
// so markup strings and setAttribute("style", ...) must never carry styles.
//
// These values used to be rules appended to the 3,389-rule app stylesheet, and
// every gesture frame paid for a stylesheet edit (2.9 ms per write at 4x CPU).
// Element styles cost a style recalculation of that element only, and leave
// with the element, so no cleanup pass is needed. They also win over author
// rules (as the old rules were meant to; see the :where() defaults in
// stories/styles.css), so runtime-positioned elements need no special care in
// sheets that load later.
//
// Managed elements carry `data-valid-runtime-style` while they hold values, so
// CSS can give unstyled elements a default and the CSP check can tell runtime
// values from styles that were parsed out of markup.
const RUNTIME_STYLE_ATTRIBUTE = "data-valid-runtime-style";

export function setRuntimeStyles(element, styles) {
    if (!element) return;
    if (!element.hasAttribute(RUNTIME_STYLE_ATTRIBUTE)) element.setAttribute(RUNTIME_STYLE_ATTRIBUTE, "");
    for (const [property, value] of Object.entries(styles)) {
        if (value === null || value === undefined || value === "") element.style.removeProperty(property);
        else element.style.setProperty(property, String(value));
    }
}

export function clearRuntimeStyles(element, ...properties) {
    if (!element?.hasAttribute(RUNTIME_STYLE_ATTRIBUTE)) return;
    for (const property of properties) element.style.removeProperty(property);
    if (!element.style.length) {
        // Chrome writes the attribute late; unread, it comes back as style="".
        element.getAttribute("style");
        element.removeAttribute("style");
        element.removeAttribute(RUNTIME_STYLE_ATTRIBUTE);
    }
}
