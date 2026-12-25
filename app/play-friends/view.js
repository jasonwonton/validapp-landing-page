// Friends in Play markup: the "Friends" pill on a dealt Friends round
// (ios/Six7/Six7/Views/Play/PlayGameView.swift:237-256, friendsRoundTag).

import { uiIcon } from "../ui-icons-more.js";
import { COPY } from "./model.js";

/** person.2.fill + "Friends", read as one element: "Friends round". */
export function friendsTagMarkup() {
    return `<span class="play-friends-tag" role="img" aria-label="${COPY.friendsTagAccessibility}" data-play-friends-tag>${uiIcon("person-2-fill")}<span>${COPY.friendsTag}</span></span>`;
}
