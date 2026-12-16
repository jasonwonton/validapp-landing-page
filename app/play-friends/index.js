// Friends in Play on the web, at parity with the iOS app
// (six7 docs/play-friends-weighting.md; PlayViewModel+Friends.swift).
//
// Loaded on demand by app.js when a Play round loads while /config's
// play_friends_weighting_enabled is on (always on the localhost demo, whose
// /config comes from this module's demo router). Play never waits on it for
// long: app.js gives the read a short deadline and plays without friends past it.

import { createFeatureRequest } from "../feature-request.js";
import { selectPlayCard } from "../play-choices.js";
import { getPlayFriends } from "./api.js";
import {
    createPlayFriendsCache, friendsRulesFromConfig, friendsSwitchOn, mergePlayFriends,
    showsFriendsTag, voteFields,
} from "./model.js";
import { friendsTagMarkup } from "./view.js";

const PLAY_FRIENDS_CONFIG_KEYS = [
    "play_friends_weighting_enabled", "play_friend_weight", "play_friends_per_card_max",
    "play_friends_round_rate", "play_friends_round_min_friends", "play_friends_round_cooldown",
];

/** Loaded with this module, on demand, so it never joins the startup shell. */
function ensureStylesheet() {
    if (document.querySelector("link[data-play-friends-styles]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.playFriendsStyles = "";
    document.head.append(link);
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI, or DemoAPI on the localhost demo
 * @param {boolean} options.demoMode
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getConfig the /config answer
 * @param {() => number} [options.now]
 */
export function createPlayFriends({ getAPI, demoMode, getUserId, getConfig, now = Date.now }) {
    // One demo router (localhost only) answers the read and the demo /config values.
    let demo = null;
    let demoPromise = null;
    const demoRouter = () => (demoPromise ||= import("./demo.js").then((module) => module.createDemo(getAPI())));
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: async () => ({ createDemo: () => demoRouter() }) });
    const cache = createPlayFriendsCache({ read: (userId) => getPlayFriends(request, userId), currentUserId: getUserId, now });
    // Per card: whether it was dealt as a Friends round; ids a shuffle redealt.
    const cards = new Map();
    const shuffled = new Set();
    ensureStylesheet();

    /** /config, with the demo router's values for keys the demo /config lacks. */
    function config() {
        const live = getConfig?.() || null;
        if (!demoMode || !demo) return live;
        const merged = { ...(live || {}) };
        const values = demo.config();
        for (const key of PLAY_FRIENDS_CONFIG_KEYS) {
            if (merged[key] === undefined || merged[key] === null) merged[key] = values[key];
        }
        return merged;
    }

    /** friendsSelectionRules: null unless this account weights friends. */
    function rules(userId) {
        const current = config();
        if (!friendsSwitchOn(current) || !cache.weightsFor(userId)) return null;
        return friendsRulesFromConfig(current);
    }

    return {
        /** refreshPlayFriendsIfNeeded; never rejects. */
        async refresh(userId, { force = false } = {}) {
            if (demoMode && !demo) demo = await demoRouter().catch(() => null);
            await cache.refresh(userId, { enabled: friendsSwitchOn(config()), force }).catch(() => null);
        },
        /** The contacts + classmates pool with this account's friends merged in. */
        applyToPool(pool, { selfUserId, blockedUserIds = [] } = {}) {
            if (!rules(selfUserId)) return pool;
            return mergePlayFriends(pool, cache.friendsFor(selfUserId), { selfUserId, blockedUserIds });
        },
        /** One card's choices (selectCardChoices), remembering a Friends round. */
        pickCard(questionId, pool, options) {
            const pick = selectPlayCard(pool, { ...options, friendsRules: rules(options?.viewerUserId) });
            cards.set(String(questionId), { friendsRound: pick.isFriendsRound });
            return pick.choices;
        },
        /** A shuffle redeals this card: a Friends round it lands on shows no tag. */
        markShuffled(questionId) {
            shuffled.add(String(questionId));
        },
        tagMarkup(questionId) {
            const id = String(questionId);
            return showsFriendsTag(cards.get(id), shuffled.has(id)) ? friendsTagMarkup() : "";
        },
        /** `selectedSource` / `friendsRound` for answerPayload (not nominations). */
        voteFields(choice, questionId) {
            return voteFields(config(), choice, { viewerId: getUserId(), friendsRound: cards.get(String(questionId))?.friendsRound === true });
        },
        reset() {
            cache.reset();
            cards.clear();
            shuffled.clear();
        },
    };
}
