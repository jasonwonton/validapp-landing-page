// The editor's and the sounds' stylesheet, loaded with the first of them that opens.
import { uiIcon } from "../ui-icons-more.js";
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
/** The feed's own styles, for one of its sheets opened from outside it. */
export const feedStyles = () => feedSheet(new URL("./styles.css", import.meta.url).href, "for-you-styles");
/** Everything the sounds are drawn with: the camera opens them without For You. */
export async function soundStyles() {
    await feedStyles();
    await feedSheet(new URL("./post.css", import.meta.url).href, "for-you-post-styles");
    await editorStyles();
}

const shared = (name) => uiIcon(name, "").replace("<svg", '<svg width="24" height="24"');
/** The editor's glyphs, after the SF Symbols the iPhone uses (named on each line). */
export const EDITOR_ICONS = {
    // scissors
    scissors: shared("scissors"),
    // speedometer
    speed: shared("gauge"),
    // speaker.wave.2.fill / speaker.slash.fill
    speaker: shared("speaker"),
    speakerOff: shared("speaker-off"),
    // arrow.left / arrow.right
    left: shared("arrow-left"),
    right: shared("arrow-right"),
    // photo.badge.plus
    addVideos: shared("photo-plus"),
    // delete.left.fill
    deleteLast: shared("delete-left-filled"),
    // clock / clock.fill
    clock: shared("clock"),
    clockFill: shared("clock-filled"),
    // text.alignleft / center / right
    alignLeft: shared("align-left"),
    alignCenter: shared("align-center"),
    alignRight: shared("align-right"),
    // pause.fill
    pause: shared("pause"),
    // film
    film: shared("film"),
    // waveform
    waveform: shared("waveform"),
    // music.note.list
    musicList: shared("music-list"),
    // magnifyingglass
    search: shared("search"),
};
