import { profileDetail } from "./profile-detail.js";
import { forYouConfig, forYouUserId } from "./profile-gate.js";
import { forYouEnabled } from "./contract.js";
import { uiIcon } from "../ui-icons-more.js";
import { ICONS, esc } from "./view.js";

export function pickSong(editor, api, identity, draft, choose) {
    if (identity.favorite_song_available !== true || !editor.open) return;
    const owner = forYouUserId();
    const screen = profileDetail("Favorite song", editor);
    const live = () => screen.open && owner && owner === forYouUserId() && forYouEnabled(forYouConfig());
    const apple = identity.favorite_song_search_provider === "apple";
    const body = screen.querySelector(".fy-setup-body");
    body.innerHTML = `<div class="fy-word-form"><input type="search" maxlength="100" autocomplete="off" autocorrect="off"
        aria-label="Search songs or artists" placeholder="Search songs or artists"></div>
        <div role="status"></div>
        <div class="fy-setup-card fy-privacy-card" hidden></div>
        <p class="fy-setup-detail">${apple ? "Songs on Apple Music" : "Powered by Spotify"}</p>`;
    const input = body.querySelector("input");
    const status = body.querySelector("[role=status]");
    const list = body.querySelector(".fy-setup-card");
    // The iPhone's empty states: the icon above the words.
    const say = (words, icon) => { status.innerHTML = `<p class="fy-song-says">${icon === "search" ? uiIcon("search") : uiIcon("music-list")}${words}</p>`; };
    let results = [], timer, sequence = 0, lastQuery, popular;
    function draw(songs, query) {
        results = songs.filter(s => s.track_id && s.title && !s.explicit && (!s.status || s.status === "ok")
            && (!s.provider || ["apple", "spotify"].includes(s.provider)));
        list.hidden = !results.length;
        status.hidden = Boolean(query && results.length);
        if (!results.length) say("No songs found", "search");
        else status.textContent = query ? "" : apple ? "Top songs on Apple Music" : "Popular this year";
        list.innerHTML = results.map((song, index) => `
            <button type="button" class="fy-privacy-option" data-song="${index}" aria-pressed="${draft?.track_id === song.track_id}">
                <span>${esc(song.title)}<small>${esc(song.artist)}</small></span>
                ${draft?.track_id === song.track_id ? ICONS.check : ""}
            </button>`).join("");
    }
    async function read(query, ticket) {
        if (ticket !== sequence || !live()) return;
        try {
            const songs = !query && popular ? popular : (await api.songs(query)).songs;
            if (!live()) return;
            if (!query) popular = songs;
            if (ticket === sequence) draw(songs, query);
        } catch {
            if (ticket !== sequence || !live()) return;
            lastQuery = undefined;
            status.innerHTML = '<button type="button" class="fy-setup-secondary">Can\'t search right now. Try again.</button>';
        }
    }
    function search() {
        const query = input.value.trim();
        if (!live() || query === lastQuery) return;
        lastQuery = query;
        clearTimeout(timer);
        const ticket = ++sequence;
        list.hidden = true;
        status.hidden = false;
        if ([...query].length === 1) {
            say("Find a song by its name or artist", "music-list");
            return;
        }
        status.textContent = "Loading…";
        if (!query) void read("", ticket);
        else timer = setTimeout(() => read(query, ticket), 400);
    }
    status.onclick = event => { if (event.target.closest("button")) search(); };
    list.onclick = event => {
        const song = results[event.target.closest("[data-song]")?.dataset.song];
        if (list.hidden || !live() || !song) return;
        window.ValidPreferences?.haptic?.("selection");
        screen.close();
        choose(song);
    };
    screen.addEventListener("close", () => clearTimeout(timer), { once: true });
    input.oninput = search;
    search();
    input.focus();
}
