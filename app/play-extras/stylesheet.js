let added = false;
/** play-extras/styles.css, loaded with the first of these screens. */
export function ensurePlayExtrasStylesheet() {
    if (added) return;
    added = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.playExtrasStyles = "";
    document.head.append(link);
}
