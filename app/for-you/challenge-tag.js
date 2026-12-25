// "Play: Eat the donuts" on a video made in one of the camera's challenges (six7 ios
// ForYouChallengeTag.swift): a tap opens the same game over the video. Its words
// are the published list's, never the post's. Nothing while the list doesn't
// have the game, or where this browser can't play it. The list has no words for
// a piece swapped into a game (`camera_challenge.swap`), so the game's own show.
// Loaded only for a post that says it was made in a challenge, and for Try it on a
// hashtag's challenge that is one of the live games (ForYouChallengeGameView.swift).

import { loadChallenges, playableChallenges } from "../weekly-game/challenges.js";
import { cameraGameSupport } from "../weekly-game/support.js";
import { ICONS, esc } from "./view.js";

const challengeOf = (post) => playableChallenges().find(({ release }) => release.game_id === post.camera_challenge?.game);

export async function challengeTagMarkup(post, config, api) {
    if (config?.web_camera_games_enabled === false || !cameraGameSupport().supported) return "";
    await loadChallenges(api);
    const challenge = challengeOf(post);
    return challenge ? `<button class="fy-challenge-tag" type="button" data-fy-action="challenge"><span>${ICONS.play}<b>Play: ${esc(challenge.dare || challenge.title)}</b></span></button>` : "";
}

/**
 * The game, until it closes. `send(video, onClosed)` takes a finished round to
 * the camera's review and Send to, as from the camera's own Challenges, and is
 * true once that is open; without it there is no Send. `forYou`: Send to opens
 * with Post to For You chosen, this caption in it (app/chat openCaptureFlow).
 */
async function play(opening, { api, send, forYou = null, boards = null }) {
    const { createCameraWeeklyGame } = await import("../weekly-game/camera.js");
    const video = await new Promise((resolve) => {
        const game = createCameraWeeklyGame({
            api, boards,
            onVideo: send && (({ file, durationMs, poster }) => { resolve({ file, durationMs, poster, challenge: opening.challenge ? opening.release.game_id : null, forYou }); game.close(); }),
            onClose: () => resolve(null),
        });
        void game.open(opening);
    });
    if (!video) return;
    await new Promise((resolve) => { Promise.resolve(send(video, resolve)).then((opened) => { if (!opened) resolve(); }, () => resolve()); });
}

/** The tag's challenge over its video. */
export async function playChallenge(post, { api = null, config = null, send = null } = {}) {
    const challenge = challengeOf(post);
    if (challenge) await play({ release: challenge.release, board: challenge.board, challenge: true }, { send, boards: config?.challenge_leaderboards_enabled === true ? api : null });
}

/**
 * One of the server's live games, by its id. False while it isn't offered, or this browser can't play it.
 * `forYou`: a hashtag challenge's `{ caption, challengeId }`, which its video is posted with.
 */
export async function playLiveGame(gameId, { api, config, send = null, forYou = null }) {
    const cameraGames = config?.web_camera_games_enabled !== false;
    const [featured, { setCameraGames, weeklyGameEntry }] = await Promise.all([api.getWeeklyGame({ cameraGames }), import("../weekly-game/compat.js")]);
    setCameraGames(cameraGames);
    const release = [featured?.release, ...(featured?.games || []).map((game) => game.release)]
        .find((live) => live?.game_id === gameId && live.runtime === "camera-v1" && weeklyGameEntry(live) === "play");
    if (!release || !cameraGameSupport().supported) return false;
    await play({ ...featured, release }, { api, send, forYou });
    return true;
}
