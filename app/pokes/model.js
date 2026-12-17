// Pokes (six7 docs/pokes.md): the profile button's states, the Pokes list's
// rules and the words for a failed poke. Kept free of the DOM so node can
// test it. Every user-facing string is the iOS app's, word for word (file
// references beside each group; ios/Six7/Six7/...).

export const COPY = Object.freeze({
    // ViewModels/People/PokesModel.swift:7-19 (PokeCopy)
    title: "Pokes",
    poke: "Poke",
    pokeBack: "Poke back",
    poked: "Poked",
    pokedBack: "Poked back",
    emptyTitle: "No pokes yet",
    emptyMessage: "Poke someone from their profile. They’ll get to poke you back.",
    loadFailed: "Couldn’t load your pokes.",
    retry: "Try again",
    fallbackError: "Couldn’t poke. Try again.",
    waitingHint: "You can poke again after they poke you back.",
    pokedYou: (name) => `${name} poked you`,
    // Views/People/ProfilePokeButtons.swift:103, :128 ("\(PokeCopy.poke) \(person.displayName)")
    pokeLabel: (name) => `Poke ${name}`,
    pokeBackLabel: (name) => `Poke back ${name}`,
    // Views/People/PokesScreen.swift:42 (ForYouRoundButton label), :124
    back: "Back",
    opensProfile: "Opens their profile",
    // Views/People/FriendsView.swift:754 (FriendsErrorBanner)
    dismissesMessage: "Dismisses the message",
});

// Six7Core/Utilities/UserFacingError.swift:20-58, the lines a failed poke
// can show when the server's own sentence can't be.
export const FAILURE = Object.freeze({
    connection: "Couldn't reach Valid. Check your connection, then try again.",
    status: Object.freeze({
        401: "You don't have access to that anymore.",
        403: "You don't have access to that anymore.",
        404: "That's no longer available.",
        408: "That took too long. Please try again.",
        504: "That took too long. Please try again.",
        429: "Too many attempts. Please wait a moment and try again.",
        server: "Valid is temporarily unavailable. Please try again shortly.",
    }),
});

// MARK: - The switch

/** `/config pokes_enabled` (POKES_ENABLED, a kill switch): off hides the button and the list. */
export function pokesEnabled(config) {
    return config?.pokes_enabled === true;
}

// MARK: - The profile button (ProfilePokeSlot, compact style)

/** The server's PokeState, normalised; null for anything that isn't one. */
export function pokeState(value) {
    if (!value || typeof value !== "object") return null;
    return {
        can_poke: value.can_poke === true,
        waiting: value.waiting === true,
        incoming_poke_id: value.incoming_poke_id ? String(value.incoming_poke_id) : null,
    };
}

/** They poked the viewer, who hasn't answered (ProfilePokeSlot.isIncoming). */
export function isIncoming(state) {
    return Boolean(state && !state.waiting && state.incoming_poke_id);
}

/**
 * What the profile shows (ProfilePokeSlot, compact): nothing with pokes
 * off, on the viewer's own profile, for someone the viewer blocked, or until
 * the server says the viewer may poke them; else a small round button at the
 * end of the last button row (Poke, or the grey tick while the viewer's poke
 * waits) or, only while they have poked the viewer, a full Poke back row.
 * @returns {{ round: null|"poke"|"waiting", row: null|"back" }}
 */
export function profileButtons({ enabled, isSelf = false, blockedByViewer = false, state }) {
    const none = { round: null, row: null };
    if (!enabled || isSelf || blockedByViewer || !state?.can_poke) return none;
    if (isIncoming(state)) return { round: null, row: "back" };
    return { round: state.waiting ? "waiting" : "poke", row: null };
}

/** The tap is allowed (ProfilePokeModel.poke's guard): one poke at a time, never while waiting. */
export function canSendPoke(state, busy) {
    return !busy && Boolean(state?.can_poke) && !state.waiting;
}

/** Poked on the tap: what the button shows while the request runs. */
export const OPTIMISTIC_STATE = Object.freeze({ can_poke: true, waiting: true, incoming_poke_id: null });

/**
 * After a failed poke (ProfilePokeModel.poke): a 409 means the poke is
 * already out (another device, a second tap), so the button waits; anything
 * else puts the button back as it was and says why. A cancelled request puts
 * it back silently.
 */
export function afterFailedPoke(error, before) {
    if (isCancellation(error)) return { state: before, message: null };
    if (error?.status === 409) return { state: { ...OPTIMISTIC_STATE }, message: null };
    return { state: before, message: failureMessage(error) };
}

// MARK: - The list (PokesListModel)

/** A received poke the list can draw; null for anything malformed. */
export function pokeItem(value) {
    const id = value?.poke_id;
    const sender = value?.sender;
    if (!id || !sender?.user_id) return null;
    const first = typeof sender.first_name === "string" && sender.first_name.trim() ? sender.first_name.trim() : "Friend";
    const display = typeof sender.display_name === "string" && sender.display_name.trim() ? sender.display_name.trim() : first;
    return {
        poke_id: String(id),
        created_at: value.created_at || null,
        sender: {
            user_id: String(sender.user_id),
            first_name: first,
            display_name: display,
            username: typeof sender.username === "string" && sender.username ? sender.username : null,
            avatar_url: typeof sender.avatar_url === "string" && sender.avatar_url ? sender.avatar_url : null,
        },
    };
}

/** The list response's pokes, malformed rows and repeats dropped. */
export function pokeItems(response) {
    const seen = new Set();
    const items = [];
    for (const raw of Array.isArray(response?.pokes) ? response.pokes : []) {
        const item = pokeItem(raw);
        if (!item || seen.has(item.poke_id)) continue;
        seen.add(item.poke_id);
        items.push(item);
    }
    return items;
}

/** A fresh read, plus the rows answered while the list is up (they stay as "Poked back"). */
export function mergeRead(read, previous, answered) {
    const readIds = new Set(read.map((item) => item.poke_id));
    const kept = previous.filter((item) => answered.has(item.poke_id) && !readIds.has(item.poke_id));
    return [...read, ...kept];
}

/** After a failed poke back: 409 is done either way (answered elsewhere); else the banner's words. */
export function afterFailedPokeBack(error) {
    if (isCancellation(error)) return { answered: false, message: null };
    if (error?.status === 409) return { answered: true, message: null };
    return { answered: false, message: failureMessage(error) };
}

/** Who the row opens: a profile preview the web's profile screen can draw before its read. */
export function profilePreview(sender) {
    const first = sender.first_name || "";
    const display = sender.display_name || first;
    const last = display.startsWith(`${first} `) ? display.slice(first.length + 1) : "";
    return {
        user_id: sender.user_id,
        first_name: first,
        last_name: last,
        username: sender.username,
        profile_picture_url: sender.avatar_url,
    };
}

/** ChatAvatar's letters when there is no photo: the display name's initials. */
export function initials(name) {
    const letters = String(name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2)
        .map((part) => Array.from(part)[0] || "").join("");
    return (letters || "?").toLocaleUpperCase();
}

// MARK: - Failures (UserFacingError.message with PokeCopy.fallbackError)

export function isCancellation(error) {
    return error?.name === "AbortError";
}

/**
 * Whether the server's text was written for a person (UserFacingError
 * .isPresentable): short, no markup or JSON, no developer prefix.
 */
export function isPresentable(text) {
    const trimmed = String(text ?? "").trim();
    if (!trimmed || trimmed.length > 200) return false;
    if (trimmed.includes("<") || trimmed.includes("{")) return false;
    if (/\(.*\serror -?\d+\.?\)/.test(trimmed)) return false;
    return !["Failed to", "Invalid response", "Invalid URL", "Server error", "Request failed"].some((prefix) => trimmed.startsWith(prefix));
}

function serverText(error) {
    const detail = error?.detail;
    if (detail && typeof detail === "object" && typeof detail.message === "string") return detail.message;
    return typeof detail === "string" ? detail : "";
}

/**
 * The words for a failed poke: the server's own sentence ("You can't poke
 * this person.", "That's all your pokes for today.", "That poke is gone.",
 * "Too many tries. Wait a moment and try again."), else iOS's line for the
 * status, else "Couldn’t poke. Try again.".
 */
export function failureMessage(error) {
    const status = Number.isInteger(error?.status) ? error.status : null;
    if (status === null || status === 0) {
        const offline = error?.name === "TypeError" || status === 0;
        return offline ? FAILURE.connection : COPY.fallbackError;
    }
    if (status >= 500) return status === 504 ? FAILURE.status[504] : FAILURE.status.server;
    const text = serverText(error);
    // api.js's own timeout (408 with no server detail) is a connection failure
    // on iOS (URLError.timedOut → UserFacingError.connectionMessage).
    if (status === 408 && !text) return FAILURE.connection;
    if (isPresentable(text)) return text.trim();
    return FAILURE.status[status] || COPY.fallbackError;
}
