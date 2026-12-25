import { linkExpiry } from "./contract.js";
import { ownerLine } from "./model.js";
import { esc } from "./view.js";
import { uiIcon } from "../ui-icons-more.js";

// FeedForYouRows uses the player's current page. A browser request for another
// page is a real For You open on the server, even with X-Valid-Preview.
const maxAge = 6 * 60 * 60 * 1000;
const image = post => post.media?.[0]?.thumbnail_url || (post.kind === "video" ? null : post.media?.[0]?.url);

export function pickRows(posts, start, used, eligible) {
    const local = [], other = [];
    for (let i = Math.max(0, start); i < posts.length; i++) {
        if (i - start >= 40 && local.length + other.length >= 5) break;
        const post = posts[i];
        if (used.has(post.id) || !eligible(post)) continue;
        if (["school", "friends"].includes(post.feed_source)
            || ["school_hot", "friends_engaged"].includes(post.recommendation?.source)) local.push(post.id);
        else if (other.length < 5) other.push(post.id);
        if (local.length === 5) break;
    }
    return [...local, ...other].slice(0, 5);
}

export function createFeedRows({ player, viewer, config, active, open }) {
    let loaded = new WeakMap();
    const slots = new Map(), claimed = new Map();
    const visible = new IntersectionObserver(entries => {
        for (const { target, intersectionRatio } of entries) {
            if (intersectionRatio >= .5 && active() && target.isConnected && !target.hidden) {
                claimed.set(target.dataset.fyStrip, target.dataset.surface);
            }
        }
    }, { threshold: .5 });
    let timer;
    function deadline(post) {
        const media = post.media?.[0];
        return Math.min((loaded.get(post) || 0) + maxAge, linkExpiry(image(post)) ?? Infinity,
            linkExpiry(media?.url) ?? Infinity, post.reply_access_expires_at == null ? Infinity : post.reply_access_expires_at * 1000);
    }
    function eligible(post) {
        return post?.recommendation?.token && loaded.has(post) && !post.recommendation.report_warm_open && post.feed_source !== "replay"
            && !post.owner?.is_mine && post.owner?.user_id !== viewer() && image(post)
            && !player.hasMeasured(post.id) && deadline(post) > Date.now();
    }
    const enabled = () => active() && viewer() && (config()?.for_you_feed_row_enabled === true
        || config()?.for_you_feed_row_enabled_for === viewer());
    function render() {
        visible.disconnect();
        clearTimeout(timer);
        const hosts = document.querySelectorAll("#feedList [data-fy-strip]");
        if (!hosts.length) return;
        const posts = enabled() ? player.posts : [];
        const start = player.pager.activeIndex();
        const byId = new Map(posts.map(post => [post.id, post]));
        let until = Infinity;
        for (const host of hosts) {
            const { fyStrip: slot, surface } = host.dataset;
            const available = () => enabled() && (!claimed.has(slot) || claimed.get(slot) === surface);
            if (available() && !slots.has(slot)) {
                const ids = pickRows(posts, start, new Set([...slots.values()].flat()), eligible);
                if (ids.length) slots.set(slot, ids);
            }
            const items = available() ? (slots.get(slot) || []).map(id => byId.get(id)).filter(eligible) : [];
            host.hidden = !items.length;
            if (host.hidden) {
                host.replaceChildren();
                host.onclick = null;
                delete host.dataset.ids;
                continue;
            }
            for (const post of items) until = Math.min(until, deadline(post));
            const key = items.map(post => post.id).join(",");
            if (host.dataset.ids !== key) {
                host.dataset.ids = key;
                host.innerHTML = `<div><h3>For You</h3><button type="button" data-haptic="selection" data-fy-all>See all${uiIcon("next")}</button></div>
                    <div class="fy-picks">${items.map(post => `<button type="button" data-fy-pick="${esc(post.id)}" data-haptic="selection">
                        <img src="${esc(image(post))}" loading="lazy" decoding="async" alt=""><span>${esc(ownerLine(post.owner))}</span></button>`).join("")}</div>`;
            }
            host.onclick = event => {
                const button = event.target.closest("button");
                if (!button || !available() || !host.isConnected) return;
                const id = button.dataset.fyPick;
                const valid = player.posts.some(p => slots.get(slot)?.includes(p.id) && (!id || p.id === id) && eligible(p));
                if (!valid) return render();
                claimed.set(slot, surface);
                open(id);
            };
            visible.observe(host);
        }
        if (Number.isFinite(until)) timer = setTimeout(render, Math.max(1, until - Date.now()));
    }
    return {
        render,
        /** Play's end card (play-extras/end-card.js): three posts ahead, school and friends first. */
        playPicks() {
            const posts = player.posts.filter(eligible);
            const ids = pickRows(player.posts, player.pager.activeIndex(), new Set(), eligible).slice(0, 3);
            return ids.map(id => posts.find(post => post.id === id)).map(post => ({ id: post.id, image: image(post), until: deadline(post) }));
        },
        playable(id) { return player.posts.some(post => post.id === id && eligible(post)); },
        added(posts) { for (const post of posts) loaded.set(post, Date.now()); },
        reset() {
            visible.disconnect();
            clearTimeout(timer);
            loaded = new WeakMap();
            slots.clear();
            claimed.clear();
            for (const host of document.querySelectorAll("#feedList [data-fy-strip]")) {
                host.hidden = true;
                host.onclick = null;
                host.replaceChildren();
                delete host.dataset.ids;
            }
        },
    };
}
