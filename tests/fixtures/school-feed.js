import { expect } from "@playwright/test";
import { modulePath } from "./app-modules.js";

const ids = {
    plan: "eb29a211-7301-4a4a-a1fe-952b1f177218",
    album: "33b8765c-25f5-44cd-8945-36a93d64bb91",
    single: "c3000000-0000-4000-8000-000000000005",
    next: "c85f4d5f-4421-434c-9012-2edc033fc82e",
};
const card = (page, id) => page.locator(`#feedList [data-school-post="${id}"]`);
const reads = page => page.evaluate(() => window.schoolReads);

async function school(page, { enabled = true, paging = false, onlyPosts = false, mine = false, twoShots = false, hangout = {} } = {}) {
    await page.addInitScript(() => sessionStorage.setItem("valid:forYou.mode", "feed"));
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fylike=followers&fysetup=two&foryoudelay=270");
    await page.evaluate(async ({ demo, api, ids, enabled, paging, onlyPosts, mine, twoShots, hangout }) => {
        const { DemoAPI } = await import(demo);
        const { ValidAPI } = await import(api);
        const { getConfig, request } = DemoAPI.prototype;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await getConfig.call(this), plans_enabled: true, plans_memento_enabled: true,
                plans_school_post_enabled: enabled, enable_ngl_link: false };
        };
        window.schoolReads = [];
        window.schoolDeletes = [];
        // Exercise the real query and headers. Only the transport is replaced.
        DemoAPI.prototype.getSchoolFeed = ValidAPI.prototype.getSchoolFeed;
        const now = Math.floor(Date.now() / 1000) * 1000;
        const stamp = minutes => new Date(now - minutes * 60000).toISOString();
        const photo = index => new URL("/tests/fixtures/for-you/photo" + index + ".jpg", location.href).href;
        const owner = { user_id: "5f5aa68a-945c-4877-8dbe-4611973d9806", first_name: "Maya",
            last_name: "Chen", identity_kind: "main", is_mine: false, has_avatar: false };
        const post = (id, age, caption, number) => ({
            id, kind: "carousel", audience: "school_contacts", memento: true,
            created_at: stamp(age), caption, owner,
            media: [{ url: photo(number), thumbnail_url: photo(number), content_type: "image/jpeg",
                width: 720, height: 960, variants: [], request_headers: {} }],
            counts: { likes: 7, views: 19, comments: 3, shares: 1, saves: 0, tries: 0 }, liked_by_me: false,
        });
        const album = post(ids.album, 70, "", 2);
        album.hangout = {
            plan_id: ids.plan, post_id: ids.album, card: true, title: "Basketball", when_text: "Today",
            activity: { key: "basketball", emoji: "🏀", label: "Basketball" },
            live: true, updated_at: stamp(3), viewer_in: false, total: 2, people_total: 4,
            people: [{ user_id: owner.user_id, first_name: "Maya", friend: true, me: false }],
            contributors: [{ user_id: owner.user_id, first_name: "Maya" }],
            items: [2, 3].map((n, i) => ({
                user_id: owner.user_id, first_name: "Maya", mine: false, kind: "photo", created_at: stamp(i + 2),
                item_id: i ? "5eb0c028-ad3b-40dd-9e07-43805324cb4a" : ids.album, image_url: photo(n),
            })),
            videos: [], ...hangout,
        };
        const row = (post, age, moved = false) => ({
            item_type: "school_memento_post", question_answer_id: 0, question_id: 0,
            question_text: "", can_react: false, timestamp: stamp(age), memento_post: { post, moved },
        });
        DemoAPI.prototype.request = async function (path, options = {}) {
            const { pathname, searchParams } = new URL(path, location.href);
            if (pathname === "/users/demo-user/feed/school") {
                const moved = new Headers(options.headers).get("X-School-Moved-Hangouts");
                window.schoolReads.push({ moved, ...Object.fromEntries(searchParams) });
                const optedIn = searchParams.get("include_memento_posts") === "true";
                if (searchParams.has("before_ts")) {
                    return optedIn ? [row(post(ids.next, 50, "After practice", 5), 50)] : [];
                }
                const polls = Array.from({ length: onlyPosts ? 0 : paging ? 20 : 1 }, (_, i) => ({
                    ...this.schoolFeed[0], question_answer_id: 9003 + i, timestamp: stamp(5 + i),
                }));
                window.lastPoll = polls.at(-1);
                if (!optedIn) return polls;
                const single = post(ids.single, 24, "Sunset walk", 1);
                if (mine) single.owner = { ...owner, user_id: "demo-user", is_mine: true };
                if (twoShots) single.media.push({ ...single.media[0], url: photo(2), thumbnail_url: photo(2) });
                return [row(album, 1, true), ...polls, row(single, 24)];
            }
            if (pathname.endsWith("/" + ids.plan + "/hangout")) {
                return { view: "school", plan_id: ids.plan, title: "Basketball", activity: album.hangout.activity,
                    people: album.hangout.people, pics: album.hangout.items.map(p => ({ ...p, id: p.item_id })),
                    videos: [], ...hangout, chat_id: "private", can_add: true, can_add_from_library: true };
            }
            if (pathname.includes("/memento-school-posts/") && options.method === "DELETE") {
                window.schoolDeletes.push(pathname);
                return {};
            }
            return request.call(this, path, options);
        };
    }, { demo: modulePath("demo-api.js"), api: modulePath("api.js"), ids, enabled, paging, onlyPosts, mine, twoShots, hangout });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "School", exact: true }).click();
    await expect.poll(() => reads(page)).toHaveLength(1);
}

export { ids, school, card, reads };
