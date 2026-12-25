// Pokes on the web (six7 docs/pokes.md), at parity with the iOS app's
// ProfilePokeSlot (the profile's Poke, Poke back and the grey tick while a
// poke waits) and PokesScreen (the pokes waiting for a poke back, opened by
// the bell's poke rows and a poke push). The server is the guard: the
// profile shows nothing until it says the viewer may poke this person
// (never across a block, outside an under-13's reach or the adult-minor
// gate), and the list is only what it returns.

import { createFeatureRequest } from "../feature-request.js";
import { getPokeState, getPokes, sendPoke, sendPokeBack } from "./api.js";
import {
    OPTIMISTIC_STATE, afterFailedPoke, afterFailedPokeBack, canSendPoke, isCancellation, mergeRead, pokeItems,
    pokeState, pokesEnabled, profileButtons, profilePreview,
} from "./model.js";
import { listMarkup, profileSlotMarkup, roundButtonMarkup, screenFrameMarkup } from "./view.js";

const SCREEN_ID = "pokesScreen";

/** Loaded with this module, on demand, so neither joins the startup shell. */
function ensureStylesheet() {
    const existing = document.querySelector("link[data-pokes-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.pokesStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

const sameId = (left, right) => left != null && right != null && String(left) === String(right);

function personName(record) {
    return [record?.first_name, record?.last_name].filter(Boolean).join(" ") || record?.username || "";
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI or DemoAPI
 * @param {boolean} options.demoMode
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getConfig the /config answer
 * @param {(screen: HTMLElement) => void} options.openScreen
 * @param {(screen: HTMLElement, options?: { leaving?: boolean }) => void} options.closeScreen
 * @param {(preview: object) => void} options.openProfile the web's profile screen, over the list
 */
export function createPokes({ getAPI, demoMode = false, getUserId, getConfig, openScreen, closeScreen, openProfile }) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    let demoConfig = null;
    let screen = null;
    let listElement = null;
    const account = { userId: null, generation: 0 };
    const profile = freshProfile();
    const list = freshList();
    const watchedDialogs = new WeakSet();

    function freshProfile() {
        return { dialog: null, record: null, otherId: null, state: null, loaded: false, loading: false, busy: false, pokedBack: false, error: null, generation: 0 };
    }

    function freshList() {
        return { generation: 0, visiting: false, phase: "loading", items: [], busy: new Set(), answered: new Set(), error: null };
    }

    // MARK: - Account and config

    const config = () => ({ ...(getConfig?.() || {}), ...(demoConfig || {}) });
    const enabled = () => pokesEnabled(config());

    async function ready() {
        await ensureStylesheet();
        if (demoMode && !demoConfig) demoConfig = (await import("./demo.js")).demoConfig();
    }

    /** The signed-in account; another account than last time starts from nothing. */
    function currentUser() {
        const userId = getUserId?.() || null;
        if (!sameId(userId, account.userId)) forgetAccount(userId);
        return userId;
    }

    function forgetAccount(userId) {
        account.userId = userId;
        account.generation += 1;
        clearProfile();
        Object.assign(profile, freshProfile(), { generation: profile.generation + 1 });
        if (isOpen()) closeScreen(screen, { leaving: true });
        Object.assign(list, freshList(), { generation: list.generation + 1 });
        if (listElement) listElement.innerHTML = "";
    }

    // MARK: - The profile (ProfilePokeSlot)

    /**
     * Draws Poke on someone's profile; called after every render of the
     * profile card (it redraws its buttons). The first call for a person
     * reads the button's state; nothing shows until it answers.
     */
    async function renderProfile(dialog, record) {
        if (!dialog || !record?.user_id) return;
        const viewer = currentUser();
        watchProfileDialog(dialog);
        const otherId = String(record.user_id);
        if (profile.dialog !== dialog || !sameId(profile.otherId, otherId)) {
            Object.assign(profile, freshProfile(), { generation: profile.generation + 1, dialog, otherId });
        }
        profile.record = record;
        const { generation } = profile;
        await ready();
        if (generation !== profile.generation) return;
        paintProfile();
        const asks = viewer && enabled() && !sameId(otherId, viewer) && record.blocked_by_viewer !== true;
        if (asks && !profile.loaded && !profile.loading) void loadProfileState();
    }

    async function loadProfileState() {
        const viewer = currentUser();
        const { generation, otherId } = profile;
        profile.loading = true;
        try {
            const state = pokeState(await getPokeState(request, viewer, otherId));
            if (generation !== profile.generation || !sameId(viewer, getUserId?.())) return;
            profile.state = state;
            profile.loaded = true;
        } catch (_) {
            // A failure shows nothing: the profile works without it (ProfilePokeModel.load).
        } finally {
            if (generation === profile.generation) {
                profile.loading = false;
                paintProfile();
            }
        }
    }

    function shownButtons() {
        const viewer = getUserId?.() || null;
        return profileButtons({
            enabled: Boolean(viewer) && enabled(),
            isSelf: sameId(profile.otherId, viewer),
            blockedByViewer: profile.record?.blocked_by_viewer === true,
            state: profile.state,
        });
    }

    /**
     * The round button goes at the end of the profile's last button row:
     * beside Ask anonymously, else beside the friend button, as iOS puts it
     * beside Chat and Ask. Its row is [data-poke-row]; the slot under the
     * buttons ([data-poke-profile-slot]) holds the error and Poke back.
     */
    function paintProfile() {
        const dialog = profile.dialog;
        if (!dialog) return;
        const slot = dialog.querySelector("[data-poke-profile-slot]");
        if (!slot) return;
        const { round, row } = shownButtons();
        const name = personName(profile.record);
        // Focus on Poke, Poke back or the banner stays on the profile's poke control across the repaint.
        // (The button itself: the round one's holder outlives it.)
        const focused = dialog.contains(document.activeElement)
            && document.activeElement.closest("[data-poke-round], [data-poke-act], [data-poke-dismiss]") && document.activeElement;
        let wrap = dialog.querySelector("[data-poke-row]");
        if (round) {
            if (!wrap) {
                const anchor = dialog.querySelector(".visitor-actions [data-friend-profile-slot]")
                    || dialog.querySelector(".classmate-ask-button") || dialog.querySelector("[data-friend-profile-slot]");
                wrap = document.createElement("div");
                wrap.className = "poke-profile-row";
                wrap.dataset.pokeRow = "";
                const holder = document.createElement("span");
                holder.className = "poke-round-slot";
                holder.dataset.pokeRound = "";
                if (anchor) {
                    anchor.before(wrap);
                    wrap.append(anchor);
                } else {
                    slot.before(wrap);
                }
                wrap.append(holder);
            }
            wrap.querySelector("[data-poke-round]").innerHTML = roundButtonMarkup({ kind: round, name, pokedBack: profile.pokedBack, busy: profile.busy, labelled: Boolean(wrap.closest(".visitor-actions")) });
        } else if (wrap) {
            unwrap(wrap);
        }
        const shown = round || row;
        slot.innerHTML = shown ? profileSlotMarkup({ error: profile.error, row, name, busy: profile.busy }) : "";
        slot.hidden = !slot.innerHTML.trim();
        if (focused && !dialog.contains(focused)) {
            dialog.querySelector("[data-poke-round] button, [data-poke-act=back]")?.focus({ preventScroll: true });
        }
    }

    function unwrap(wrap) {
        const anchor = wrap.querySelector(":scope > :not([data-poke-round])");
        if (anchor) wrap.before(anchor);
        wrap.remove();
    }

    function clearProfile() {
        const dialog = profile.dialog;
        if (!dialog) return;
        const wrap = dialog.querySelector("[data-poke-row]");
        if (wrap) unwrap(wrap);
        const slot = dialog.querySelector("[data-poke-profile-slot]");
        if (slot) { slot.innerHTML = ""; slot.hidden = true; }
    }

    /** Poked on the tap; put back if the server refuses (ProfilePokeModel.poke). */
    async function poke() {
        const viewer = currentUser();
        if (!viewer || !enabled() || !canSendPoke(profile.state, profile.busy)) return;
        const before = profile.state;
        const { generation, otherId } = profile;
        profile.busy = true;
        profile.error = null;
        profile.state = { ...OPTIMISTIC_STATE };
        paintProfile();
        try {
            const sent = await sendPoke(request, viewer, otherId);
            if (generation !== profile.generation) return;
            profile.state = pokeState(sent?.state) || { ...OPTIMISTIC_STATE };
            profile.pokedBack = sent?.poked_back === true;
        } catch (error) {
            if (generation !== profile.generation) return;
            const after = afterFailedPoke(error, before);
            profile.state = after.state;
            profile.error = after.message;
        } finally {
            if (generation === profile.generation) {
                profile.busy = false;
                paintProfile();
            }
        }
    }

    function watchProfileDialog(dialog) {
        if (watchedDialogs.has(dialog)) return;
        watchedDialogs.add(dialog);
        dialog.addEventListener("click", (event) => {
            if (event.target.closest("[data-poke-dismiss]")) {
                profile.error = null;
                paintProfile();
                return;
            }
            const button = event.target.closest("[data-poke-act]");
            if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") void poke();
        });
        // Closed: the next open reads the button again (iOS reads it each time
        // a profile appears), and a list under it reads its pokes again, so a
        // block or report there takes the row away at once.
        // Everything still on its way for the closed profile (a state read, a
        // poke) is dropped: a block made there must not bring back an old answer.
        let wasHidden = dialog.classList.contains("hidden");
        new MutationObserver(() => {
            const hidden = dialog.classList.contains("hidden");
            if (hidden === wasHidden) return;
            wasHidden = hidden;
            if (!hidden) return;
            if (profile.dialog === dialog) {
                Object.assign(profile, {
                    loaded: false, loading: false, state: null, error: null, busy: false, pokedBack: false, generation: profile.generation + 1,
                });
            }
            if (isOpen() && list.visiting) void loadList();
        }).observe(dialog, { attributes: true, attributeFilter: ["class"] });
    }

    // MARK: - The Pokes screen (PokesScreen, PokesListModel)

    function ensureScreen() {
        if (screen) return screen;
        screen = document.createElement("section");
        screen.id = SCREEN_ID;
        screen.className = "detail-screen pokes-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.setAttribute("aria-labelledby", "pokesScreenTitle");
        screen.innerHTML = screenFrameMarkup();
        listElement = screen.querySelector("[data-pokes-list]");
        screen.addEventListener("click", onScreenClick);
        // However it closes (Back, a route, the browser's back), the visit ends
        // and its rows go; shown again by the browser's history, a new one begins.
        new MutationObserver(() => {
            const hidden = screen.classList.contains("hidden");
            if (hidden && list.visiting) endVisit();
            else if (!hidden && !list.visiting && currentUser()) beginVisit();
        }).observe(screen, { attributes: true, attributeFilter: ["class"] });
        document.body.append(screen);
        return screen;
    }

    const isOpen = () => Boolean(screen && !screen.classList.contains("hidden"));

    /** The bell's poke rows and a poke push. Nothing with pokes off. */
    async function open() {
        const viewer = currentUser();
        if (!viewer) return;
        await ready();
        if (!sameId(getUserId?.(), viewer) || !enabled()) return;
        ensureScreen();
        // Over whatever is open (the bell's list).
        if (screen.nextElementSibling) document.body.append(screen);
        if (isOpen()) return void loadList();
        openScreen(screen);
        if (!list.visiting) beginVisit();
    }

    function close() {
        if (isOpen()) closeScreen(screen);
    }

    function beginVisit() {
        Object.assign(list, freshList(), { generation: list.generation + 1, visiting: true });
        render();
        void loadList();
    }

    /** Closed: a new screen next time (iOS makes a new model each time it presents). */
    function endVisit() {
        Object.assign(list, freshList(), { generation: list.generation + 1 });
        if (listElement) listElement.innerHTML = "";
    }

    async function loadList() {
        const viewer = currentUser();
        if (!viewer || !list.visiting) return;
        const { generation } = list;
        if (!list.items.length) { list.phase = "loading"; render(); }
        try {
            const read = pokeItems(await getPokes(request, viewer));
            if (generation !== list.generation || !sameId(viewer, getUserId?.())) return;
            list.items = mergeRead(read, list.items, list.answered);
            list.phase = list.items.length ? "list" : "empty";
        } catch (error) {
            if (generation !== list.generation || isCancellation(error)) return;
            // A failed refresh keeps the rows that showed.
            if (!list.items.length) list.phase = "failed";
        }
        render();
    }

    async function pokeBack(pokeId) {
        const viewer = currentUser();
        const item = list.items.find((candidate) => candidate.poke_id === pokeId);
        if (!viewer || !item || list.answered.has(pokeId) || list.busy.has(pokeId)) return;
        const { generation } = list;
        list.busy.add(pokeId);
        list.error = null;
        render();
        try {
            await sendPokeBack(request, viewer, pokeId);
            if (generation !== list.generation) return;
            list.answered.add(pokeId);
        } catch (error) {
            if (generation !== list.generation) return;
            const after = afterFailedPokeBack(error);
            if (after.answered) list.answered.add(pokeId);
            else if (after.message) list.error = after.message;
        } finally {
            if (generation === list.generation) {
                list.busy.delete(pokeId);
                render();
            }
        }
    }

    function render() {
        if (!listElement || !list.visiting) return;
        const api = getAPI();
        const focused = document.activeElement?.closest?.("[data-poke-back], [data-poke-person]");
        const focusKey = focused ? (focused.dataset.pokeBack ? `back:${focused.dataset.pokeBack}` : `person:${focused.dataset.pokePerson}`) : null;
        listElement.setAttribute("aria-busy", String(list.phase === "loading"));
        listElement.innerHTML = listMarkup({
            phase: list.phase, items: list.items, busy: list.busy, answered: list.answered, error: list.error,
            faceURL: (url) => api?.assetURL?.(url) || null,
        });
        if (focusKey) {
            const [kind, id] = focusKey.split(/:(.*)/s);
            const again = [...listElement.querySelectorAll(kind === "back" ? "[data-poke-back]" : "[data-poke-person]")]
                .find((element) => (kind === "back" ? element.dataset.pokeBack : element.dataset.pokePerson) === id);
            // A poke back that became "Poked back": focus stays on the row's person.
            const fallback = kind === "back" ? listElement.querySelector(`[data-poke-row="${CSS.escape(id)}"] [data-poke-person]`) : null;
            (again || fallback)?.focus({ preventScroll: true });
        }
    }

    function onScreenClick(event) {
        const action = event.target.closest("[data-pokes-action]")?.dataset.pokesAction;
        if (action === "close") return close();
        if (action === "retry") return void loadList();
        if (action === "dismiss") { list.error = null; return render(); }
        const back = event.target.closest("[data-poke-back]");
        if (back) { if (!back.disabled) void pokeBack(back.dataset.pokeBack); return; }
        const person = event.target.closest("[data-poke-person]");
        if (person) {
            const item = list.items.find((candidate) => candidate.sender.user_id === person.dataset.pokePerson);
            if (item) openProfile?.(profilePreview(item.sender));
        }
    }

    // MARK: - Sign-out

    /** Signed out: the screen closes and nothing of the account stays. */
    function reset() {
        forgetAccount(null);
    }

    return { renderProfile, open, close, reset, enabled, get screen() { return screen; } };
}
