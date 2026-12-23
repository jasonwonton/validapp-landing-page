// Posting's glyphs, drawn after the SF Symbols the iPhone uses (named on
// each line). Inline SVG in currentColor, as view.js's ICONS.

const svg = (body, view = "0 0 24 24") => `<svg viewBox="${view}" width="24" height="24" aria-hidden="true" focusable="false">${body}</svg>`;
const stroke = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';

export const POST_ICONS = {
    plus: svg(`<path d="M12 5v14M5 12h14" ${stroke} stroke-width="2.6"/>`),
    close: svg(`<path d="m6 6 12 12M18 6 6 18" ${stroke} stroke-width="2.6"/>`),
    back: svg(`<path d="M15 5 8 12l7 7" ${stroke} stroke-width="2.6"/>`),
    chevronDown: svg(`<path d="m6 9 6 6 6-6" ${stroke} stroke-width="2.6"/>`),
    chevronRight: svg(`<path d="m9 6 6 6-6 6" ${stroke} stroke-width="2.6"/>`),
    // arrow.up.circle.fill
    upload: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 17V8m-4 4 4-4 4 4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    // checkmark.circle.fill
    checkCircle: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    // exclamationmark.circle.fill
    alertCircle: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7v6" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="16.8" r="1.4" fill="#fff"/>'),
    // hourglass
    hourglass: svg(`<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" ${stroke}/>`),
    // arrow.triangle.2.circlepath.camera
    flip: svg(`<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8L10 4h4l1.7 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z" ${stroke}/><path d="M9 12.5a3 3 0 0 1 5.2-2M15 12.5a3 3 0 0 1-5.2 2M14.6 9v1.7h-1.7M9.4 16v-1.7h1.7" ${stroke} stroke-width="1.8"/>`),
    // photo.on.rectangle.angled
    library: svg(`<rect x="6" y="5" width="15" height="12" rx="2.5" ${stroke}/><path d="M3.5 8.5v9A2.5 2.5 0 0 0 6 20h11" ${stroke}/><path d="m8 15 3.5-3.5 2.5 2.5 2-2 3 3" ${stroke} stroke-width="1.8"/>`),
    // photo.stack
    stack: svg(`<rect x="4" y="7" width="16" height="13" rx="2.5" ${stroke}/><path d="M7 4h10" ${stroke}/><path d="m6.5 17 4-4 3 3 2-2 2.5 2.5" ${stroke} stroke-width="1.8"/>`),
    // textformat
    text: svg('<path d="M3 18 8 5l5 13M4.8 13.5h6.4M14 18l3.5-9 3.5 9M15.2 15h4.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    // crop
    crop: svg(`<path d="M7 3v14h14M3 7h14v14" ${stroke}/>`),
    // rotate.right
    rotate: svg(`<path d="M13 4.5A7.5 7.5 0 1 1 5 11" ${stroke}/><path d="m10.5 2 3 2.5-3 2.5" ${stroke}/>`),
    // camera.filters
    filter: svg(`<circle cx="9" cy="9" r="5.5" ${stroke} stroke-width="2"/><circle cx="15" cy="9" r="5.5" ${stroke} stroke-width="2"/><circle cx="12" cy="14.5" r="5.5" ${stroke} stroke-width="2"/>`),
    // star
    star: svg(`<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" ${stroke} stroke-width="2"/>`),
    // trash
    trash: svg(`<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10 10.5v6M14 10.5v6" ${stroke} stroke-width="2"/>`),
    // photo (the post step's Cover)
    photo: svg(`<rect x="3.5" y="5" width="17" height="14" rx="2.5" ${stroke} stroke-width="2"/><circle cx="9" cy="10" r="1.6" fill="currentColor"/><path d="m5 17 5-4.5 3.5 3 2.5-2 3 3" ${stroke} stroke-width="1.9"/>`),
    // timer
    timer: svg(`<circle cx="12" cy="13" r="8" ${stroke} stroke-width="2"/><path d="M12 9v4l2.5 2M9.5 2.5h5" ${stroke} stroke-width="2"/>`),
    // bolt.fill / bolt.slash.fill
    flashOn: svg('<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" fill="currentColor"/>'),
    flashOff: svg(`<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" fill="currentColor"/><path d="m3.5 3.5 17 17" stroke="#000" stroke-width="4" stroke-linecap="round"/><path d="m3.5 3.5 17 17" ${stroke} stroke-width="2"/>`),
    // mic.slash.fill
    micOff: svg(`<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4" ${stroke} stroke-width="2"/><path d="m4 4 16 16" ${stroke} stroke-width="2.4"/>`),
    // checkmark
    check: svg(`<path d="m5.5 12.5 4.5 4.5 8.5-10" ${stroke} stroke-width="3"/>`),
    // video
    videoIcon: svg(`<rect x="3" y="6.5" width="12.5" height="11" rx="2.5" ${stroke} stroke-width="2"/><path d="m15.5 10.5 5-3v9l-5-3" ${stroke} stroke-width="2"/>`),
    // tray.full.fill
    tray: svg('<path d="M3 13.5 5.5 5A2 2 0 0 1 7.4 3.5h9.2A2 2 0 0 1 18.5 5l2.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19v-5.5Z" fill="currentColor"/><path d="M3.5 13.5h5l1 2h5l1-2h5" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1.6"/><path d="M7.5 7h9M7 10h10" stroke="#000" stroke-opacity=".35" stroke-width="1.6"/>'),
    // play.fill
    play: svg('<path d="M7 4.5v15l12.5-7.5L7 4.5Z" fill="currentColor"/>'),
    // music.note
    music: svg(`<path d="M11 17.2a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM11 17.2V3.5c.5 3.4 6 3.9 6 8.5" ${stroke} stroke-width="2"/>`),
    // pencil
    pencil: svg(`<path d="m4 20 1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20Z" ${stroke} stroke-width="2"/>`),
    // tray.and.arrow.down
    save: svg(`<path d="M12 3v10m-4-4 4 4 4-4M4 14v4.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V14" ${stroke} stroke-width="2"/>`),
    // globe.americas.fill / person.3.fill / lock.fill / person.2.fill
    everyone: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M2.8 12h18.4M12 2.5c2.7 2.8 4 6 4 9.5s-1.3 6.7-4 9.5c-2.7-2.8-4-6-4-9.5s1.3-6.7 4-9.5Z" fill="none" stroke="currentColor" stroke-width="2"/>'),
    followers: svg('<circle cx="12" cy="8" r="3.5" fill="currentColor"/><circle cx="5.5" cy="9.5" r="2.6" fill="currentColor"/><circle cx="18.5" cy="9.5" r="2.6" fill="currentColor"/><path d="M6 20c0-3.6 2.7-6 6-6s6 2.4 6 6H6ZM1 19c0-2.6 1.8-4.4 4.2-4.4.8 0 1.5.2 2 .5C6 16.3 5.2 17.7 5 19H1Zm22 0c0-2.6-1.8-4.4-4.2-4.4-.8 0-1.5.2-2 .5 1.2 1.2 2 2.6 2.2 3.9H23Z" fill="currentColor"/>'),
    only_me: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="currentColor" stroke-width="2.2"/>'),
    friends: svg('<circle cx="9" cy="8" r="3.5" fill="currentColor"/><circle cx="16.5" cy="9" r="3" fill="currentColor"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6h-13Zm14 0c0-1.9-.7-3.6-1.9-4.8.6-.2 1.2-.3 1.9-.3 2.9 0 5 2 5 5.1h-5Z" fill="currentColor"/>'),
    // Comments: bubble.left.and.bubble.right / person.2 / person.2.circle / bubble…exclamationmark
    comments: svg(`<path d="M4 5h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" ${stroke} stroke-width="1.9"/><path d="M18 9h2a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v2.5L16 18h-3" ${stroke} stroke-width="1.9"/>`),
    radioOn: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="5" fill="currentColor"/>'),
    radioOff: svg('<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2.2"/>'),
    checkOn: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="var(--white, #fff)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    person: svg('<circle cx="12" cy="12" r="11" fill="currentColor" opacity=".35"/><circle cx="12" cy="9.5" r="4" fill="currentColor"/><path d="M4.8 19.2c1.4-2.6 4-4 7.2-4s5.8 1.4 7.2 4" fill="currentColor"/>'),
    // The post's faded rail (person.crop.circle.fill, heart.fill, bubbles, share).
    railHeart: svg('<path d="M12 21.2 10.6 20C5.4 15.3 2 12.2 2 8.4 2 5.3 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.3 22 8.4c0 3.8-3.4 6.9-8.6 11.6L12 21.2Z" fill="currentColor"/>'),
    railComment: svg('<path d="M12 3c5.5 0 9.5 3.6 9.5 8.2 0 4.6-4 8.2-9.5 8.2-1 0-2-.1-2.9-.4L4 21l1.3-4.2C3.5 15.3 2.5 13.4 2.5 11.2 2.5 6.6 6.5 3 12 3Z" fill="currentColor"/>'),
    railShare: svg('<path d="M13.5 4.5v4C6.8 9 3.5 13.2 3 19.5c2.2-3.3 5.3-4.8 10.5-4.8v4.3L21 11.8l-7.5-7.3Z" fill="currentColor"/>'),
};

export const AUDIENCE_ICON = { everyone: POST_ICONS.everyone, followers: POST_ICONS.followers, only_me: POST_ICONS.only_me, friends: POST_ICONS.friends };
