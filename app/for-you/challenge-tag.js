// "Play: Eat the donuts" on a video made in one of the camera's challenges (six7 ios
// ForYouChallengeTag.swift): a tap opens the same game over the video. Its words
// are the published list's, never the post's. Nothing while the list doesn't
// have the game, or where this browser can't play it. The list has no words for
// a piece swapped into a game (`camera_challenge.swap`), so the game's own show.
// Loaded only for a post that says it was made in a challenge.

import { playableChallenges } from "../weekly-game/challenges.js";
import { cameraGameSupport } from "../weekly-game/support.js";
import { ICONS, esc } from "./view.js";

const challengeOf = (post) => playableChallenges().find(({ release }) => release.game_id === post.camera_challenge?.game);

export function challengeTagMarkup(post, config) {
    const challenge = config?.web_camera_games_enabled !== false && cameraGameSupport().supported && challengeOf(post);
    return challenge ? `<button class="fy-challenge-tag" type="button" data-fy-action="challenge"><span>${ICONS.play}<b>Play: ${esc(challenge.dare || challenge.title)}</b></span></button>` : "";
}

/**
 * The game, until it closes. `send(video, onClosed)` takes a finished round to
 * the camera's review and Send to, as from the camera's own Challenges, and is
 * true once that is open; without it there is no Send.
 */
export async function playChallenge(post, { send = null } = {}) {
    const challenge = challengeOf(post);
    if (!challenge) return;
    const { createCameraWeeklyGame } = await import("../weekly-game/camera.js");
    const video = await new Promise((resolve) => {
        const game = createCameraWeeklyGame({
            onVideo: send && (({ file, durationMs, poster }) => { resolve({ file, durationMs, poster, challenge: challenge.release.game_id }); game.close(); }),
            onClose: () => resolve(null),
        });
        void game.open({ release: challenge.release, challenge: true });
    });
    if (!video) return;
    await new Promise((resolve) => { Promise.resolve(send(video, resolve)).then((opened) => { if (!opened) resolve(); }, () => resolve()); });
}
