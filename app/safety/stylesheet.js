// The safety stylesheet, loaded once with the first safety screen. Precached
// (with styles.css), so Play's "Polls are off" draws offline too.

let stylesheet;
export function ensureSafetyStylesheet() {
    if (stylesheet) return stylesheet;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.safetyStyles = "";
    stylesheet = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return stylesheet;
}
