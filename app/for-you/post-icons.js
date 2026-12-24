// Posting's glyphs, after the symbols the iPhone uses (named on each line).
// Shared ones come from ui-icons.js; the rest are drawn to its weight.
import { uiIcon } from "../ui-icons-more.js";

const shared = (name) => uiIcon(name, "").replace("<svg", '<svg width="24" height="24"');

export const POST_ICONS = {
    plus: shared("plus"),
    close: shared("close"),
    back: shared("back"),
    chevronDown: shared("chevron-down"),
    chevronRight: shared("next"),
    // arrow.up.circle.fill
    upload: shared("arrow-up-circle-filled"),
    // checkmark.circle.fill
    checkCircle: shared("checkmark-circle-filled"),
    // exclamationmark.circle.fill
    alertCircle: shared("alert-circle-filled"),
    // hourglass
    hourglass: shared("hourglass"),
    // arrow.triangle.2.circlepath.camera
    flip: shared("flip"),
    // photo.on.rectangle.angled
    library: shared("memento"),
    // photo.stack
    stack: shared("photo-stack"),
    // play.rectangle.on.rectangle.fill (the send sheet's row)
    forYou: shared("play-box-stack"),
    // square.on.square (a photo post in Drafts).
    photos: shared("stack-line"),
    // textformat
    text: shared("text"),
    // crop
    crop: shared("crop"),
    // rotate.right
    rotate: shared("rotate"),
    // camera.filters
    filter: shared("filters"),
    // star
    star: shared("star"),
    // trash
    trash: shared("trash"),
    // arrow.clockwise
    retry: shared("refresh"),
    // photo (the post step's Cover)
    photo: shared("photo"),
    // timer
    timer: shared("timer"),
    // bolt.fill / bolt.slash.fill
    flashOn: shared("bolt"),
    flashOff: shared("bolt-slash"),
    // mic.slash.fill
    micOff: shared("mic-off"),
    // checkmark
    check: shared("check"),
    // video
    videoIcon: shared("video-line"),
    // tray.full.fill
    tray: shared("tray-filled"),
    // play.fill
    play: shared("play"),
    // music.note
    music: shared("music"),
    // pencil
    pencil: shared("edit"),
    // tray.and.arrow.down
    save: shared("tray-down"),
    // globe.americas.fill / person.3.fill / lock.fill / person.2.fill
    everyone: shared("globe"),
    followers: shared("group"),
    only_me: shared("lock-filled"),
    friends: shared("person-2-fill"),
    // Comments: bubble.left.and.bubble.right / person.2 / person.2.circle / bubble…exclamationmark
    comments: shared("chat-pair"),
    radioOn: shared("radio-on"),
    radioOff: shared("circle-outline"),
    checkOn: shared("checkmark-circle-filled"),
    person: shared("person-circle-filled"),
    // The post's faded rail (person.crop.circle.fill, heart.fill, bubbles, share).
    railHeart: shared("heart-filled"),
    railComment: shared("bubble-dots"),
    railShare: shared("share"),
};

export const AUDIENCE_ICON = { everyone: POST_ICONS.everyone, followers: POST_ICONS.followers, only_me: POST_ICONS.only_me, friends: POST_ICONS.friends };
