// Localhost demo for Friends in Play: answers GET /users/{id}/play/friends with
// the server's exact shape, and supplies the /config play-friends values the
// shared DemoAPI /config does not carry (index.js merges them only where that
// /config lacks the key, so demo-api.js stays untouched).
//
// URL params (add &recap=off so the year-end recap stays closed):
//   ?playfriends=friends  switch on, friends arm: two friends who are DemoAPI
//                         classmates (Maya Chen, Ava Patel: de-duplicated), one
//                         friend at the viewer's school who is not in the
//                         loaded roster (Jordan Hayes) and one friend at
//                         another school (Riley Park: account_only)
//   ?playfriends=many     as friends, plus eight more: enough for Friends rounds
//   ?playfriends=cross    switch on, friends arm, only friends at other schools
//   ?playfriends=empty    switch on, friends arm, no friends
//   ?playfriends=control  switch on, control arm (the server sends no friends)
//   ?playfriends=off      switch off (/config false; nothing is read)
//   ?playfriends=fail     switch on, the read fails (503): Play goes on without friends
//   ?playfriends=slow     switch on, friends arm, the read answers after 8 s: the
//                         round waits for it, as on iPhone (30 s budget), then deals
//   (no playfriends)      switch off, so every other demo is unchanged
//   &playfriendsrate=R    play_friends_round_rate (default 0.2; 1 = every card
//                         a Friends round while enough friends remain)
//   &playfriendsweight=N  play_friend_weight (default 6)

import { demoError } from "../feature-request.js";

const PATH = /^\/users\/([^/]+)\/play\/friends$/;

const friend = (userId, first, last, extra = {}) => ({
    user_id: userId,
    name: `${first} ${last}`,
    first_name: first,
    last_name: last,
    profile_picture_url: null,
    school_id: 1,
    grade: "Junior",
    gender: null,
    major: null,
    is_cross_school: false,
    ...extra,
});

// Another school: the server sends the school and grade only where the viewer
// may see them; these show the nulled shape.
const crossSchool = (userId, first, last, extra = {}) => friend(userId, first, last, { school_id: null, grade: null, is_cross_school: true, ...extra });

const FRIENDS = [
    friend("classmate-1", "Maya", "Chen", { grade: "Senior", gender: "female" }),
    friend("classmate-3", "Ava", "Patel", { grade: "Junior", gender: "female" }),
    friend("friend-jordan", "Jordan", "Hayes", { grade: "Junior", gender: "male" }),
    crossSchool("friend-riley", "Riley", "Park", { gender: "female" }),
];

const MORE_FRIENDS = [
    friend("friend-lena", "Lena", "Ford", { grade: "Senior", gender: "female" }),
    friend("friend-omar", "Omar", "Haddad", { grade: "Sophomore", gender: "male" }),
    friend("friend-tess", "Tess", "Nguyen", { grade: "Junior", gender: "female" }),
    friend("friend-caleb", "Caleb", "Reyes", { grade: "Freshman", gender: "male" }),
    crossSchool("friend-sam", "Sam", "Ortiz", { gender: "male" }),
    crossSchool("friend-nia", "Nia", "Brooks", { gender: "female" }),
    friend("friend-wes", "Wes", "Carter", { grade: "Senior", gender: "male" }),
    friend("friend-june", "June", "Ellis", { grade: "Junior", gender: "female" }),
];

function param(name) {
    return new URLSearchParams(globalThis.location?.search || "").get(name);
}

function numberParam(name, fallback) {
    const value = Number(param(name));
    return param(name) !== null && Number.isFinite(value) ? value : fallback;
}

export function createDemo() {
    const mode = param("playfriends");
    return {
        /** The /config values this demo stands for. */
        config() {
            return {
                play_friends_weighting_enabled: Boolean(mode) && mode !== "off",
                play_friend_weight: numberParam("playfriendsweight", 6),
                play_friends_per_card_max: 2,
                play_friends_round_rate: numberParam("playfriendsrate", 0.2),
                play_friends_round_min_friends: 8,
                play_friends_round_cooldown: 8,
            };
        },
        async request(path, options = {}) {
            if (!PATH.test(path) || (options.method && options.method !== "GET")) throw demoError(404, "Not Found");
            if (!mode || mode === "off") return { enabled: false, arm: null, friends: [], truncated: false };
            if (mode === "fail") throw demoError(503, "Service unavailable");
            if (mode === "control") return { enabled: true, arm: "control", friends: [], truncated: false };
            if (mode === "slow") await new Promise((resolve) => setTimeout(resolve, 8_000));
            const friends = mode === "empty" ? []
                : mode === "cross" ? [FRIENDS[3], MORE_FRIENDS[4]]
                    : mode === "many" ? [...FRIENDS, ...MORE_FRIENDS] : FRIENDS;
            return { enabled: true, arm: "friends", friends: structuredClone(friends), truncated: false };
        },
    };
}
