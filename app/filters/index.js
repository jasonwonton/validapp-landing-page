// Filters people make, as one part of the chat camera: what its Make a Filter
// and Explore tiles open, a filter waiting to go on (a link, a notification, a
// post's "Made with"), and which of a capture's places count as a use.
// chat/index.js and app.js load it only where the server's
// enable_web_make_a_filter is on. See docs/filters-people-make.md.
import { userMessage } from "../user-message.js";
import { filtersAPI } from "./api.js";
import { pendingFilterLink } from "./link.js";
import { createFilterUsage, uses } from "./usage.js";

export const filtersOn = (config) => config?.enable_web_make_a_filter === true;

/**
 * One for the chat camera, whoever is signed in.
 * @param {{ host: Element, camera: () => object | null, api: object, userId: () => string | null, getConfig: () => object, demoMode?: boolean,
 *   toast: (words: string) => void, haptic: (kind: string) => void, openProfile?: (identityId: string) => void, openGodMode?: (said?: object) => void,
 *   isOpen: () => boolean, challenges?: { lend: Function, giveBack: Function, onVideo: Function | null } | null }} options
 */
export function createCameraFilters({ host, camera, api, userId, getConfig, demoMode = false, toast, haptic, openProfile, openGodMode, isOpen, challenges = null }) {
    let owned = null; // { owner, context, usage } of the account signed in now
    let sheet = null;

    /** This account's own client, counts and callbacks; another account starts over. */
    async function mine() {
        const owner = userId();
        if (!owner) return null;
        if (owned?.owner !== owner) {
            owned?.usage.end();
            const client = await filtersAPI({ api, demoMode });
            if (userId() !== owner) return null;
            const usage = createFilterUsage({ api: client });
            owned = {
                owner, usage,
                context: {
                    host, api: client, chatAPI: api, usage, demoMode, getConfig, toast, haptic, openProfile,
                    get userId() { return userId(); },
                    get camera() { return camera(); },
                    onUpgrade: (said) => openGodMode?.(said),
                    onShare: (filter, { made = false } = {}) => void shareFilter(filter, made),
                },
            };
        }
        return owned.context;
    }

    /** Opens one sheet over the camera that is open now; a slow load whose camera has closed opens nothing. */
    async function show(load, open) {
        const owner = userId();
        try {
            const [context, module] = await Promise.all([mine(), load()]);
            if (!context || userId() !== owner || !isOpen()) return;
            sheet?.close?.();
            sheet = open(module, context) || null;
        } catch (error) { toast(userMessage(error)); }
    }
    const loadMaking = () => import("./create.js");
    async function shareFilter(filter, made) {
        const [{ openFilterShare }, extra] = await Promise.all([
            import("./share.js"),
            made && getConfig()?.camera_filter_directory_enabled === true ? import("./create-own.js").then(({ exploreSwitch }) => exploreSwitch(owned.context, filter.id)) : null,
        ]);
        if (isOpen()) openFilterShare(owned.context, { filter, extra });
    }

    const filters = {
        make: () => show(loadMaking, ({ openCreate }, context) => openCreate(context, {})),
        /** Held: your own filter's menu, or anyone else's page. */
        async held(filter) {
            const context = await mine().catch(() => null);
            const own = await context?.api.mine().then((all) => all.some(({ id }) => id === filter.id)).catch(() => false);
            if (own) return show(loadMaking, ({ openCreate }, context) => openCreate(context, { worn: filter, onDeleted: () => void context.camera?.filters?.wear(null) }));
            return show(() => import("./page.js"), ({ openFilterPage }, context) => openFilterPage(context, { filterId: filter.id }));
        },
        share: (filter) => void mine().then((context) => context && shareFilter(filter, false)).catch((error) => toast(userMessage(error))),
        /** A photo taken with a made filter, to friends: share.js's photo mode. */
        photoShare: (options) => show(() => import("./share.js"), ({ openPhotoShare }, context) => openPhotoShare(context, options)),
        explore: ({ tab = "popular" } = {}) => show(
            () => Promise.all([import("./explore.js"), challenges ? import("./explore.js").then(({ challengeShelf }) => challengeShelf({ ...challenges, api })).catch(() => null) : null]),
            ([{ openExplore }, shelf], context) => openExplore(context, { tab, challenges: shelf, onMake: () => void filters.make() }),
        ),
        /** The camera is on: a filter on its way shows its line again, and one that waited goes on. */
        async opened(waiting = null) {
            const owner = userId(), context = await mine().catch(() => null);
            if (!context || !isOpen()) return;
            if (getConfig()?.camera_filter_create_enabled === true) {
                const { hasMaking } = await import("./create-store.js");
                if (hasMaking(owner) && userId() === owner) void loadMaking().then(({ resumeMaking }) => resumeMaking(context, {})).catch(() => {});
            }
            const token = waiting?.token || pendingFilterLink(localStorage, owner);
            if (token) return void (await import("./link.js")).openFilterLink(context, token);
            if (!waiting?.id) return;
            // A finished filter's notification names one of your own; a post's
            // "Made with" anyone's, whose page answers when it can't go on.
            const { openFilterPage, wearFilter } = await import("./page.js");
            const filter = waiting.filter || await (waiting.mine ? context.api.mine().then((all) => all.find(({ id }) => id === waiting.id)) : context.api.filterPage(waiting.id, { from: waiting.mine ? "directory" : "made_with" }).then(({ filter: made }) => made)).catch(() => null);
            if (userId() !== owner || !isOpen()) return;
            if (filter && await wearFilter(context, filter, { mine: waiting.mine === true })) return;
            if (isOpen()) openFilterPage(context, { filterId: waiting.id, from: waiting.mine ? "directory" : "made_with" });
        },
        /** A capture with the worn filter: "Take a pic with it" has been done. */
        captured: () => void loadMaking().then(({ tookPicture }) => tookPicture()).catch(() => {}),
        /** Counted where the capture was taken in; a place that failed is left out. */
        used: (filterId, { video, places }) => void mine().then((context) => context?.usage.report(filterId, uses({ video, places }))).catch(() => {}),
        close() { sheet?.close?.(); sheet = null; },
    };
    for (const name of ["valid:signed-out", "valid:session-expired"]) window.addEventListener(name, () => { owned?.usage.end(); owned = null; filters.close(); });
    return filters;
}
