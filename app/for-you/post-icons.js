// Posting's glyphs, after the symbols the iPhone uses (named on each line).
// Shared ones come from ui-icons.js; the rest are drawn to its weight.
import { uiIcon } from "../ui-icons.js";

const svg = (body, view = "0 0 24 24") => `<svg viewBox="${view}" width="24" height="24" aria-hidden="true" focusable="false">${body}</svg>`;
const stroke = 'fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"';
const shared = (name) => uiIcon(name, "").replace("<svg", '<svg width="24" height="24"');

export const POST_ICONS = {
    plus: shared("plus"),
    close: shared("close"),
    back: shared("back"),
    chevronDown: svg(`<path d="m6 9 6 6 6-6" ${stroke}/>`),
    chevronRight: shared("next"),
    // arrow.up.circle.fill
    upload: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 17V8m-4 4 4-4 4 4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    // checkmark.circle.fill
    checkCircle: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    // exclamationmark.circle.fill
    alertCircle: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7v6" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="16.8" r="1.4" fill="#fff"/>'),
    // hourglass
    hourglass: shared("hourglass"),
    // arrow.triangle.2.circlepath.camera
    flip: shared("flip"),
    // photo.on.rectangle.angled
    library: shared("memento"),
    // photo.stack
    stack: shared("memento"),
    // textformat
    text: svg('<path d="M3 18 8 5l5 13M4.8 13.5h6.4M14 18l3.5-9 3.5 9M15.2 15h4.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    // crop
    crop: svg(`<path d="M7 3v14h14M3 7h14v14" ${stroke}/>`),
    // rotate.right
    rotate: svg(`<path d="M13 4.5A7.5 7.5 0 1 1 5 11" ${stroke}/><path d="m10.5 2 3 2.5-3 2.5" ${stroke}/>`),
    // camera.filters
    filter: svg(`<circle cx="9" cy="9" r="5.5" ${stroke} stroke-width="2.25"/><circle cx="15" cy="9" r="5.5" ${stroke} stroke-width="2.25"/><circle cx="12" cy="14.5" r="5.5" ${stroke} stroke-width="2.25"/>`),
    // star
    star: svg(`<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" ${stroke} stroke-width="2.25"/>`),
    // trash
    trash: shared("trash"),
    // photo (the post step's Cover)
    photo: shared("photo"),
    // timer
    timer: svg(`<path d="M12 7.5V3.5a8.7 8.7 0 1 1-6.5 2.9M8.8 8.8l3.2 3.4" ${stroke}/>`),
    // bolt.fill / bolt.slash.fill
    flashOn: svg('<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" fill="currentColor"/>'),
    flashOff: svg(`<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" fill="currentColor"/><path d="m3.5 3.5 17 17" stroke="#000" stroke-width="4" stroke-linecap="round"/><path d="m3.5 3.5 17 17" ${stroke} stroke-width="2.25"/>`),
    // mic.slash.fill
    micOff: shared("mic-off"),
    // checkmark
    check: shared("check"),
    // video
    videoIcon: shared("video"),
    // tray.full.fill
    tray: svg('<path d="M3 13.5 5.5 5A2 2 0 0 1 7.4 3.5h9.2A2 2 0 0 1 18.5 5l2.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19v-5.5Z" fill="currentColor"/><path d="M3.5 13.5h5l1 2h5l1-2h5" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1.6"/><path d="M7.5 7h9M7 10h10" stroke="#000" stroke-opacity=".35" stroke-width="1.6"/>'),
    // play.fill
    play: shared("play"),
    // music.note
    music: svg(`<path d="M11 17.2a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM11 17.2V3.5c.5 3.4 6 3.9 6 8.5" ${stroke} stroke-width="2.25"/>`),
    // pencil
    pencil: shared("edit"),
    // tray.and.arrow.down
    save: svg(`<path d="M12 3v10m-4-4 4 4 4-4M4 14v4.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V14" ${stroke} stroke-width="2.25"/>`),
    // globe.americas.fill / person.3.fill / lock.fill / person.2.fill
    everyone: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M2.8 12h18.4M12 2.5c2.7 2.8 4 6 4 9.5s-1.3 6.7-4 9.5c-2.7-2.8-4-6-4-9.5s1.3-6.7 4-9.5Z" fill="none" stroke="currentColor" stroke-width="2.25"/>'),
    followers: svg('<circle cx="12" cy="8" r="3.5" fill="currentColor"/><circle cx="5.5" cy="9.5" r="2.6" fill="currentColor"/><circle cx="18.5" cy="9.5" r="2.6" fill="currentColor"/><path d="M6 20c0-3.6 2.7-6 6-6s6 2.4 6 6H6ZM1 19c0-2.6 1.8-4.4 4.2-4.4.8 0 1.5.2 2 .5C6 16.3 5.2 17.7 5 19H1Zm22 0c0-2.6-1.8-4.4-4.2-4.4-.8 0-1.5.2-2 .5 1.2 1.2 2 2.6 2.2 3.9H23Z" fill="currentColor"/>'),
    only_me: shared("lock-filled"),
    friends: svg('<circle cx="9" cy="8" r="3.5" fill="currentColor"/><circle cx="16.5" cy="9" r="3" fill="currentColor"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6h-13Zm14 0c0-1.9-.7-3.6-1.9-4.8.6-.2 1.2-.3 1.9-.3 2.9 0 5 2 5 5.1h-5Z" fill="currentColor"/>'),
    // Comments: bubble.left.and.bubble.right / person.2 / person.2.circle / bubble…exclamationmark
    comments: shared("chat-pair"),
    radioOn: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="5" fill="currentColor"/>'),
    radioOff: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2.2"/>'),
    checkOn: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="var(--white, #fff)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    person: svg('<circle cx="12" cy="12" r="11" fill="currentColor" opacity=".35"/><circle cx="12" cy="9.5" r="4" fill="currentColor"/><path d="M4.8 19.2c1.4-2.6 4-4 7.2-4s5.8 1.4 7.2 4" fill="currentColor"/>'),
    // The post's faded rail (person.crop.circle.fill, heart.fill, bubbles, share).
    railHeart: shared("heart-filled"),
    railComment: svg('<path d="M12 3c5.5 0 9.5 3.6 9.5 8.2 0 4.6-4 8.2-9.5 8.2-1 0-2-.1-2.9-.4L4 21l1.3-4.2C3.5 15.3 2.5 13.4 2.5 11.2 2.5 6.6 6.5 3 12 3Z" fill="currentColor"/>'),
    railShare: svg('<path d="M13.5 4.5v4C6.8 9 3.5 13.2 3 19.5c2.2-3.3 5.3-4.8 10.5-4.8v4.3L21 11.8l-7.5-7.3Z" fill="currentColor"/>'),
};

export const AUDIENCE_ICON = { everyone: POST_ICONS.everyone, followers: POST_ICONS.followers, only_me: POST_ICONS.only_me, friends: POST_ICONS.friends };
