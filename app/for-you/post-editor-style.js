// The editor's and the sounds' stylesheet, loaded with the first of them that opens.
let loaded = null;
export function editorStyles() {
    return loaded ||= new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./post-editor.css", import.meta.url).href;
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", () => { loaded = null; link.remove(); resolve(); }, { once: true });
        document.head.append(link);
    });
}

/** One of For You's own stylesheets, once. `mark`: how the file that usually loads it (index.js, post.js) finds it. */
function feedSheet(href, mark) {
    const link = document.querySelector(`link[data-${mark}]`) || document.createElement("link");
    if (link.sheet) return null;
    const loaded = new Promise((resolve) => {
        for (const event of ["load", "error"]) link.addEventListener(event, resolve, { once: true });
        // One that failed before says nothing more.
        setTimeout(resolve, 5000);
    });
    if (!link.isConnected) {
        link.rel = "stylesheet";
        link.href = href;
        link.setAttribute(`data-${mark}`, "");
        // In the feed's order, whichever was loaded first.
        document.head.insertBefore(link, document.querySelector("link[data-for-you-post-styles]"));
    }
    return loaded;
}
/** Everything the sounds are drawn with: the camera opens them without For You. */
export async function soundStyles() {
    await feedSheet(new URL("./styles.css", import.meta.url).href, "for-you-styles");
    await feedSheet(new URL("./post.css", import.meta.url).href, "for-you-post-styles");
    await editorStyles();
}

const svg = (body) => `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${body}</svg>`;
const line = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
/** The editor's glyphs, after the SF Symbols the iPhone uses (named on each line). */
export const EDITOR_ICONS = {
    // scissors
    scissors: svg(`<circle cx="6" cy="6.5" r="2.8" ${line}/><circle cx="6" cy="17.5" r="2.8" ${line}/><path d="M8.4 8 20 17M8.4 16 20 7" ${line}/>`),
    // speedometer
    speed: svg(`<circle cx="12" cy="12" r="9" ${line}/><path d="m12 13 3.2-4" ${line}/><circle cx="12" cy="13.2" r="1.7" fill="currentColor"/><path d="M7.2 12h.01M8.7 8.5h.01M12 7h.01M16.8 12h.01" ${line}/>`),
    // speaker.wave.2.fill / speaker.slash.fill
    speaker: svg(`<path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4v-5Z" fill="currentColor"/><path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8" ${line}/>`),
    speakerOff: svg(`<path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4v-5Z" fill="currentColor"/><path d="m4 4 16 16" ${line}/>`),
    // arrow.left / arrow.right
    left: svg(`<path d="M20 12H4.5M11 5l-7 7 7 7" ${line}/>`),
    right: svg(`<path d="M4 12h15.5M13 5l7 7-7 7" ${line}/>`),
    // photo.badge.plus
    addVideos: svg(`<path d="M13 5H5.5A2.5 2.5 0 0 0 3 7.5v9A2.5 2.5 0 0 0 5.5 19h11a2.5 2.5 0 0 0 2.5-2.5V12" ${line}/><path d="m5 17 4.5-4.5 3 3 2-2L18 17M18.5 2.5v6M15.5 5.5h6" ${line}/>`),
    // delete.left.fill
    deleteLast: svg('<path d="M9 5h10a2.5 2.5 0 0 1 2.5 2.5v9A2.5 2.5 0 0 1 19 19H9l-6.5-7L9 5Z" fill="currentColor"/><path d="m11.5 9 6 6m0-6-6 6" stroke="#000" stroke-width="2" stroke-linecap="round"/>'),
    // clock / clock.fill
    clock: svg(`<circle cx="12" cy="12" r="8.8" ${line}/><path d="M12 7v5l3.2 2" ${line}/>`),
    clockFill: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7v5l3.2 2" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
    // text.alignleft / center / right
    alignLeft: svg(`<path d="M4 6h16M4 10.5h10M4 15h16M4 19.5h10" ${line}/>`),
    alignCenter: svg(`<path d="M4 6h16M7 10.5h10M4 15h16M7 19.5h10" ${line}/>`),
    alignRight: svg(`<path d="M4 6h16M10 10.5h10M4 15h16M10 19.5h10" ${line}/>`),
    // pause.fill
    pause: svg('<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/>'),
    // film
    film: svg(`<rect x="3.5" y="4.5" width="17" height="15" rx="2.5" ${line}/><path d="M8 4.5v15M16 4.5v15M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5" ${line} stroke-width="1.8"/>`),
    // waveform
    waveform: svg(`<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3" ${line}/>`),
    // music.note.list
    musicList: svg(`<path d="M3.5 6h9M3.5 11h7M3.5 16h5M20 5v10.5a2.6 2.6 0 1 1-1.8-2.4V7L15 7.8" ${line} stroke-width="2"/>`),
    // magnifyingglass
    search: svg(`<circle cx="10.5" cy="10.5" r="6.5" ${line}/><path d="m15.5 15.5 5 5" ${line}/>`),
};
