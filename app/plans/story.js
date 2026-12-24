// A Hangout's Story card (HangoutStoryShare.swift): your own pic on the
// Memento card's design, with the activity and the day. It is offered in two
// places: under your pic in the album (HangoutAlbumShareBar, mountStoryBar) and
// on top of the School Hangout's share sheet (HangoutStoryShareSection, drawn
// by for-you/share.js). Never from anybody else's pic, and never a video.
//
// A browser can't open these apps itself, so each button opens the phone's
// share sheet with the card, or downloads it where there is none.

import { badgeHandle, canvasFile, download, drawCard, loadImage } from "../memento/share.js";
import { shareCardFile } from "../votes-are-in/model.js";
import { escapeChatHTML as esc, safeMediaURL } from "../chat/models.js";
import { uiIcon } from "../ui-icons-more.js";
import { ownPhoto, storyTitle } from "./model.js";

/**
 * The card's file, drawn once and kept: the share sheet only opens for a fresh
 * tap, so the card is made before one. A failed one is made again when asked.
 */
export function storyCard({url,title,handle = null}) {
    let file = null;
    const make = async () => {
        const [photo,logo] = await Promise.all([loadImage(url),loadImage(new URL("../assets/valid_logo.png",document.baseURI).href)]);
        if (!photo) throw new Error("No photo");
        return canvasFile(drawCard(photo,{title,handle,logo}),"hangout.jpg");
    };
    return () => file ||= make().catch(error => { file = null; throw error; });
}

/** "shared", "cancelled", or "saved" when this browser could only download the card. */
export const shareCard = (file,options) => shareCardFile(file,{...options,save:download});

/** HangoutStoryOffer.make: the first photo of yours on a School Hangout's card, or null. */
export function hangoutStory(post,{viewer,api}) {
    const hangout = post?.hangout;
    const url = safeMediaURL(hangout?.items?.find(item => ownPhoto(item,viewer))?.image_url,api);
    return url ? {
        postId:hangout.post_id || post.id,
        card:storyCard({url,title:storyTitle(hangout.activity,hangout.when_text),handle:badgeHandle(api.user?.username)}),
        share:shareCard,
    } : null;
}

const art = name => `<img src="../assets/app/${name}.webp" alt="" decoding="async">`;
// StoryCardDestinationButtons, .viewer: its order, words and labels.
const TILES = [
    ["snapchat","Snapchat","Share, Snapchat",art("snapchat-logo")],
    ["instagram","Instagram","Share to Instagram Stories",art("instagram")],
    ["tiktok","TikTok","Share, TikTok",art("tiktok-icon-black-square")],
    ["messages","Messages","Share, Messages",uiIcon("message-fill")],
];

/** HangoutAlbumShareBar: the row under your own pic in the album. */
export function mountStoryBar({host,url,title,haptic}) {
    const card = storyCard({url,title});
    let open = true, working = null, saved = false, error = "";
    card().catch(() => { /* The tap says so. */ });

    const tile = ([key,label,name,icon]) => `<button type="button" data-story="${key}" aria-label="${esc(name)}"
        aria-busy="${working === key}"${working || (key === "save" && saved) ? ' aria-disabled="true"' : ""}>
        <span>${icon}${working === key ? '<i class="play-spinner" aria-hidden="true"></i>' : ""}</span><span>${label}</span></button>`;
    function render() {
        if (!open) return;
        const focused = host.contains(document.activeElement) ? document.activeElement.dataset.story : null;
        const save = saved ? ["save","Saved","Saved",uiIcon("check")] : ["save","Save","Save",uiIcon("save-down")];
        host.innerHTML = `${error ? `<p role="alert">${esc(error)}</p>` : ""}<div>${[...TILES,save].map(tile).join("")}</div>`;
        if (focused) host.querySelector(`[data-story="${focused}"]`)?.focus({preventScroll:true});
    }
    async function share(key) {
        if (working || (key === "save" && saved)) return;
        error = "";
        working = key;
        render();
        try {
            const file = await card();
            if (!open) return;
            const result = await shareCard(file,{method:key === "save" ? "save" : "share",
                text:key === "messages" ? "my pic from our hangout on Valid 📸" : ""});
            if (result === "saved") saved = true;
            if (result !== "cancelled") haptic();
        } catch (reason) {
            window.ValidPreferences?.haptic?.("error");
            error = reason?.name === "InvalidStateError" ? "Couldn’t open the share sheet. Try again."
                : `Couldn’t ${key === "save" ? "save" : "share"} this pic. Try again.`;
        } finally {
            working = null;
            render();
        }
    }
    host.onclick = event => {
        const button = event.target.closest("[data-story]");
        if (button) void share(button.dataset.story);
    };
    render();
    return () => { open = false; };
}
