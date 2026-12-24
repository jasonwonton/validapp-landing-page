import { createSayHi, dismissSayHiButton } from "../chat/say-hi.js";
import { uiIcon } from "../ui-icons.js";
import { reconcileKeyedElements } from "../keyed-list.js";
import { createStoriesView } from "../stories/index.js";
import { askSender } from "../feed-sender.js";

export async function activate({ isCurrent, refreshGate, isLocked, hasItems, isStale, load }) {
    await refreshGate();
    // Keep the rows visible and refresh in place when the tab returns to stale data.
    if (isCurrent() && !isLocked() && (!hasItems() || isStale?.())) await load(true);
}

export function createFeedView(context) {
    const {
        $, $$, state, api, personalInboxFilters,
        avatarMarkup, displayName, escapeHTML, formatGrade, relativeTime,
        normalizeReactionState, dominantReaction, promptForKey, tbhAuthorLine,
        tbhRequestsEnabled, renderTabBadges, showToast, commentControlMarkup, personalInboxUnreadCounts,
    } = context;
    // Created when /config allows Stories, which may only be known after a
    // later config refresh (the Feed view itself is built once).
    let storiesView = null;
    let schoolPosts;
    // The previous Inbox rows can remain mounted while School is loading.
    const schoolActive = () => state.activePanel === "feed" && state.feedType === "school" && !state.feedSearch.trim()
        && state.schoolPageGeneration === state.feedGeneration
        && !context.isLocked?.() && !document.hidden && !document.body.classList.contains("fy-showing");
    const sayHi = createSayHi({
        api, userId: () => api.user?.id, getConfig: () => state.config, isBlocked: context.isBlocked,
        feed: true, active: schoolActive, render: () => renderFeed({ stories: false }),
        deliver: context.deliverWave, feedback: context.softHaptic,
    });
    // Wait for the higher-priority suggestion before making the fallback
    // tappable. Never replace one action under a finger with the other.
    let inviteAction;
    $("#feedList").addEventListener("click", event => {
        if (event.target.closest("[data-school-invite]")) {
            if (!schoolActive() || !inviteAction || sayHi.pending() || sayHi.visible().length) return;
            inviteAction();
            renderFeed({ stories: false });
            return;
        }
        const button = event.target.closest(".feed-say-hi button");
        if (button?.dataset.sayHi) void sayHi.send(button.dataset.sayHi);
        else if (button?.matches("[data-dismiss-say-hi]")) sayHi.dismiss();
    });

    async function schoolPage({ reset, generation, search, schoolSort }) {
        const recent = schoolSort === "recent";
        const viewer = api.user?.id;
        if (state.config?.plans_school_post_enabled === true && recent && !state.feedSearch.trim() && state.schoolFeedContent === "all") {
            try {
                const { createSchoolFeed } = await import("../memento/school-feed.js");
                schoolPosts ||= createSchoolFeed(context, () => renderFeed({ stories: false }));
            } catch { /* The poll feed also works without the optional module. */ }
        }
        if (!viewer || generation !== state.feedGeneration || viewer !== api.user?.id) return [];
        const args = [viewer, recent ? state.feedCursor : null, search, schoolSort, recent ? 20 : 100];
        return schoolPosts ? schoolPosts.read(args, reset, generation) : api.getSchoolFeed(...args);
    }
    const ensureStoriesView = () => {
        if (!storiesView && state.config?.enable_stories === true && state.config?.enable_web_stories === true) {
            storiesView = createStoriesView({ root: $("#storiesRoot"), api, getUser: () => api.user, getProfile: () => state.profile, getConfig: () => state.config, escapeHTML, showToast, onCreate: context.openStoryCamera, openProfile: context.openPersonProfile, offerAdds: context.offerAdds });
        }
        return storiesView;
    };

    const reactionControlMarkup = (item, targetType, targetId) => {
        normalizeReactionState(item);
        const displayed = dominantReaction(item);
        const selected = context.reactionByType.get(item.current_user_reaction);
        const canReact = item.can_react !== false && Boolean(targetId);
        const target = `${targetType}:${targetId}`;
        return `<span class="reaction-control ${selected ? "selected" : ""} ${canReact ? "" : "disabled"}" data-reaction-control="${escapeHTML(target)}"><button class="reaction-picker-button" type="button" data-reaction-picker="${escapeHTML(target)}" aria-label="${escapeHTML(selected ? `Your reaction is ${selected.label}. Change reaction` : "React")}" ${canReact ? "" : "disabled"}>${displayed ? `<span aria-hidden="true">${displayed.emoji}</span>` : `<span aria-hidden="true">${uiIcon("smile")}</span>`}</button><span class="reaction-divider" aria-hidden="true"></span><button class="reaction-count-button" type="button" data-reactors="${escapeHTML(target)}" aria-label="View ${Number(item.reaction_count || 0)} reactions">${Number(item.reaction_count || 0)}</button></span>`;
    };
    // One real button opens the card; the reaction and comment buttons sit beside it
    // instead of inside an element that is itself a button.
    const cardOpenButton = (label) => `<button class="feed-card-open" type="button" aria-label="${escapeHTML(label)}"></button>`;
    const tbhAvatarMarkup = (profile, request = false) => `<span class="tbh-avatar-shell ${request ? "request" : "response"}">${avatarMarkup(profile, "row-avatar tbh-avatar")}<span class="tbh-avatar-badge" aria-hidden="true">TBH</span></span>`;
    const inboxAvatar = (avatar, kind) => `<span class="inbox-avatar-shell">${avatar}<span class="inbox-content-badge ${kind}" aria-hidden="true">${kind === "poll" ? "POLL" : "ASK ME"}</span></span>`;
    // FeedItemRow: Inbox rows show your avatar with a POLL badge; School rows show
    // the classmate, whose avatar and name open their profile.
    const schoolName = (item) => item.voted_for_name || item.contact_name || "Someone";
    const feedAvatar = (item) => {
        if (state.feedType === "personal") return inboxAvatar(avatarMarkup(state.profile), "poll");
        const avatar = avatarMarkup({ first_name: schoolName(item), profile_picture_url: item.voted_for_profile_picture_url });
        return item.contact_user_id
            ? `<button class="feed-profile-button" type="button" data-feed-profile="${escapeHTML(item.contact_user_id)}" aria-label="Open ${escapeHTML(schoolName(item))}’s profile.">${avatar}</button>`
            : `<span class="feed-profile-button">${avatar}</span>`;
    };
    // FeedItemRow.revealedVoterProfileId: "by …" opens the voter in the Inbox, and
    // only once they are revealed to you. School's line is never a button.
    const voterLine = (item) => {
        const detail = context.formatVoterHint(item);
        if (!detail) return "<span></span>";
        const line = `<span class="feed-answer">${escapeHTML(detail)}</span>`;
        return state.feedType === "personal" && item.voter_name && !item.current_user_voted
            ? context.personLink({ id: item.voter_id, name: item.voter_name, picture: item.voter_profile_picture_url }, line) : line;
    };
    const crown = `<img class="feed-nomination-icon" src="../assets/app/crown.webp" alt="" width="22" height="22" decoding="async"> `;

    function pendingTbhRows() {
        if (state.feedType !== "personal" || !tbhRequestsEnabled() || state.feedSearch.trim()) return [];
        return state.tbhPendingRequests.map((request) => ({ key: `tbh-request:${request.id}`, timestamp: request.created_at, html: `<article class="tbh-row tbh-request-row ${request.opened_at ? "" : "unread"}"><button class="tbh-row-main" type="button" data-tbh-request="${escapeHTML(request.id)}">${tbhAvatarMarkup({ first_name: request.requester_first_name, last_name: request.requester_last_name, profile_picture_url: request.requester_profile_picture_url }, true)}<span class="tbh-row-copy"><span><strong>${escapeHTML(request.requester_first_name)} wants a TBH</strong>${request.opened_at ? "" : `<i aria-label="Unread"></i>`}</span><small>${escapeHTML(promptForKey(request.prompt_key).title)}</small></span></button><details class="tbh-row-menu"><summary aria-label="More options for ${escapeHTML(request.requester_first_name)}'s TBH request">•••</summary><span><button type="button" data-tbh-dismiss="${escapeHTML(request.id)}">Dismiss request</button><button type="button" data-tbh-suppress="${escapeHTML(request.requester_user_id)}">Stop requests from ${escapeHTML(request.requester_first_name)}</button></span></details></article>` }));
    }

    function tbhFeedRows(items, kind) {
        return items.map((item) => {
            const received = kind === "received";
            const school = kind === "school";
            const firstName = received ? item.author_first_name : item.subject_first_name;
            const lastName = received ? item.author_last_name : item.subject_last_name;
            const picture = received ? item.author_profile_picture_url : item.subject_profile_picture_url;
            const title = received ? `<strong>${escapeHTML(`${firstName} ${lastName}`)}</strong> sent you a TBH` : school ? `<strong>${escapeHTML(`${firstName} ${lastName}`)}</strong> got a TBH` : `You sent <strong>${escapeHTML(`${firstName} ${lastName}`)}</strong> a TBH`;
            const detail = school ? tbhAuthorLine(item) : promptForKey(item.prompt_key).title;
            return { key: `tbh-${kind}:${item.id}`, timestamp: item.created_at, item, html: `<article class="feed-card tbh-row tbh-feed-row tbh-${kind}" data-tbh-detail="${escapeHTML(`${kind}:${item.id}`)}">${cardOpenButton("Open TBH details")}${tbhAvatarMarkup({ first_name: firstName, last_name: lastName, profile_picture_url: picture })}<div class="tbh-feed-copy"><div class="tbh-feed-title">${title}</div><div class="tbh-feed-body">${escapeHTML(item.body)}</div><div class="tbh-feed-meta"><span>${escapeHTML(detail)}</span><time>${escapeHTML(relativeTime(item.created_at))}</time></div></div>${reactionControlMarkup(item, "activity", item.activity_id)}</article>` };
        });
    }

    function schoolHotScore(entry) {
        const item = entry.item;
        normalizeReactionState(item);
        const total = Number(item.reaction_count || 0);
        const negative = Number(item.reaction_summary?.thumbs_down || 0);
        const positive = Math.max(0, total - negative);
        const hours = Math.max(0, (Date.now() - (Date.parse(entry.timestamp) || Date.now())) / 3_600_000);
        return (positive * 2 + total) / Math.pow(hours + 2, 1.15);
    }

    function anonymousInboxRows() {
        if (state.feedType !== "personal" || !state.anonymousInbox || state.feedSearch.trim()) return [];
        // Ask Me's Received | Sent (app/asks/): All shows both; the Ask Me filter one side.
        const segment = state.personalInboxFilter === "ask_me" ? context.askInbox?.()?.segment() : null;
        const answers = segment === "received" ? [] : context.askInbox?.()?.sentRows() || [];
        // AnonymousQuestionFeedRow: the message first, then who it is from and when. The Ask Me list itself needs no ASK ME tag.
        const mark = '<span class="anonymous-row-icon" aria-hidden="true">?</span>';
        const avatar = state.personalInboxFilter === "ask_me" ? `<span class="inbox-avatar-shell">${mark}</span>` : inboxAvatar(mark, "ask");
        const questions = (segment === "sent" ? [] : state.anonymousInbox.questions || []).map((question) => ({ key: `ask-question:${question.id}`, timestamp: question.created_at, html: `<button class="anonymous-question-row ${question.opened_at ? "" : "unread"} ${question.status === "answered" ? "answered" : ""}" type="button" data-anonymous-question="${escapeHTML(question.id)}">${avatar}<span class="anonymous-row-copy"><span class="anonymous-row-message">${escapeHTML(question.body)}</span><span class="anonymous-row-meta">${question.opened_at ? "" : `<i role="img" aria-label="New"></i>`}<span>${escapeHTML(askSender(question))} · <time>${escapeHTML(relativeTime(question.created_at))}</time></span></span></span><span class="anonymous-row-state" aria-hidden="true">›</span></button>` }));
        return [...answers, ...questions];
    }


    function renderPersonalInboxControls() {
        context.renderFeedFilters();
        if (state.feedType !== "personal" || state.feedSearch.trim()) return;
        // FeedInboxEntries: TBHs and Ask Me leave when their server switches are off.
        const hiddenFilters = new Set([
            ...(tbhRequestsEnabled() ? [] : ["tbhs"]),
            ...(state.config?.enable_ngl_link === false ? ["ask_me"] : []),
        ]);
        if (!personalInboxFilters[state.personalInboxFilter] || hiddenFilters.has(state.personalInboxFilter)) state.personalInboxFilter = "all";
        $$('[data-inbox-filter]').forEach((button) => button.classList.toggle("hidden", hiddenFilters.has(button.dataset.inboxFilter)));
        const counts = personalInboxUnreadCounts();
        $$('[data-inbox-filter]').forEach((button) => {
            const filter = button.dataset.inboxFilter;
            const selected = filter === state.personalInboxFilter;
            button.classList.toggle("active", selected);
            button.setAttribute("aria-pressed", String(selected));
            const badge = button.querySelector("[data-inbox-count]");
            const count = counts[filter] || 0;
            badge.textContent = count > 99 ? "99+" : String(count || "");
            badge.classList.toggle("hidden", count < 1);
        });
        $("#personalInboxDescription").textContent = personalInboxFilters[state.personalInboxFilter].description;
        revealSelectedInboxFilter();
    }

    // The chip rail scrolls sideways; keep the selected chip fully in view.
    function revealSelectedInboxFilter() {
        const rail = $(".personal-inbox-filter-rail");
        const chip = rail?.querySelector("[data-inbox-filter].active");
        if (!chip || rail.scrollWidth <= rail.clientWidth) return;
        const railBox = rail.getBoundingClientRect(), chipBox = chip.getBoundingClientRect();
        const inset = 16;
        if (chipBox.right > railBox.right) rail.scrollLeft += chipBox.right - railBox.right + inset;
        else if (chipBox.left < railBox.left) rail.scrollLeft -= railBox.left - chipBox.left + inset;
    }

    function renderFeedClassmateResults() {
        const container = $("#feedClassmateResults");
        const query = state.feedSearch.trim();
        if (query.length < 2 || !state.feedClassmateResults.length) {
            container.classList.add("hidden");
            container.innerHTML = "";
            return;
        }
        container.innerHTML = `<div class="feed-search-section-heading"><span>CLASSMATES</span><small>${state.feedClassmateResults.length}</small></div><div class="feed-classmate-list">${state.feedClassmateResults.slice(0, 10).map((classmate) => `<button type="button" data-feed-classmate="${escapeHTML(classmate.user_id)}">${avatarMarkup(classmate, "row-avatar")}<span><strong>${escapeHTML(displayName(classmate))}</strong><small>${escapeHTML(formatGrade(classmate.grade || "Classmate"))}</small></span><span aria-hidden="true">›</span></button>`).join("")}</div>`;
        container.classList.remove("hidden");
    }

    // FeedView+PersonalInbox: a Give a TBH card on top while requests wait, then
    // "New" (since this visit began) and "Earlier"; the divider holds still
    // until the user leaves the Inbox.
    function personalInboxSections(rows) {
        const sections = [];
        const requests = state.tbhPendingRequests || [];
        if (tbhRequestsEnabled() && requests.length && ["all", "tbhs"].includes(state.personalInboxFilter)) {
            const count = requests.length;
            sections.push({ key: "give-tbh-card", html: `<button class="give-tbh-card" type="button" data-give-tbh aria-label="Give a TBH. ${count} requests waiting."><span class="give-tbh-badge" aria-hidden="true">TBH</span><span class="give-tbh-copy"><strong>Give a TBH</strong><small>${count === 1 ? "1 classmate is waiting for your honest take" : `${count} classmates are waiting for your honest take`}</small></span><span class="give-tbh-chevron" aria-hidden="true">${uiIcon("next")}</span></button>` });
        }
        const cutoff = state.personalInboxVisible ? state.personalInboxCutoff : null;
        let newCount = 0;
        if (cutoff !== null) while (newCount < rows.length && (Date.parse(rows[newCount].timestamp) || 0) > cutoff) newCount += 1;
        const header = (title) => ({ key: `inbox-header:${title}`, html: `<h3 class="inbox-section-header">${title}</h3>` });
        rows.forEach((row, index) => {
            if (newCount > 0 && index === 0) sections.push(header("New"));
            if (newCount > 0 && index === newCount) sections.push(header("Earlier"));
            sections.push(row);
        });
        return sections;
    }

    // `stories: false`: rows only (a block or unblock), the Stories strip untouched.
    function renderFeed({ stories = true } = {}) {
        if (stories) void ensureStoriesView()?.activate();
        const list = $("#feedList");
        $("#feedSearch").placeholder = state.feedType === "personal" ? "Search your inbox..." : "Search your school...";
        const query = state.feedSearch.trim().toLowerCase();
        renderPersonalInboxControls();
        renderFeedClassmateResults();
        const unblocked = context.hidesBlockedFeedRow ? state.feedItems.filter((item) => !context.hidesBlockedFeedRow(item)) : state.feedItems;
        const visible = query ? unblocked.filter((item) => [item.question_text, item.voted_for_name, item.contact_name, item.voter_name].some((value) => String(value || "").toLowerCase().includes(query))) : unblocked;
        const appliesPersonalFilter = state.feedType === "personal" && !query;
        const showPolls = !appliesPersonalFilter || ["all", "polls"].includes(state.personalInboxFilter);
        const showTbhs = !appliesPersonalFilter || ["all", "tbhs"].includes(state.personalInboxFilter);
        const showAskMe = !appliesPersonalFilter || ["all", "ask_me"].includes(state.personalInboxFilter);
        const anonymousRows = showAskMe ? anonymousInboxRows() : [];
        const personalTbhRows = state.feedType === "personal" && !query && showTbhs ? [...pendingTbhRows(), ...tbhFeedRows(state.tbhInboxItems, "received"), ...tbhFeedRows(state.tbhSentItems, "sent")] : [];
        const schoolTbhRows = state.feedType === "school" && !query && state.schoolFeedContent !== "my_votes" ? tbhFeedRows(state.schoolTbhItems, "school") : [];
        const posts = schoolPosts?.rows() || [];
        const filteredVotes = (state.feedType === "school" && state.schoolFeedContent === "tbhs") || !showPolls ? [] : visible;
        // Inbox search (FeedSearchState): what Enter found in all history, for this query and scope.
        // search/model.js arrives with the search module, loaded at the first keystroke (not precached).
        const searchModel = query ? context.searchModel?.() : null;
        const search = searchModel ? currentInboxSearch(searchModel) : null;
        const searchRows = search ? searchResultRows(searchModel, search, filteredVotes) : [];
        const empty = !posts.length && !filteredVotes.length && !anonymousRows.length && !personalTbhRows.length && !schoolTbhRows.length && !searchRows.length;
        context.askInbox?.()?.renderChrome({ empty });
        if (empty) {
            // A search that matched classmates is not empty: their section above is the result.
            // Nor is one still loading: "No results" waits for the answer to this query.
            const searchPending = query && !search?.submitted && !search?.error && state.feedSearch.trim() !== (state.feedAppliedSearch || "");
            if (searchPending || (query.length >= 2 && state.feedClassmateResults?.length)) {
                context.observeSearchPager?.(null);
                list.replaceChildren();
                renderTabBadges();
                return;
            }
            context.observeSearchPager?.(null);
            if (query) {
                if (search) list.innerHTML = searchStateMarkup(searchModel, search);
                else list.replaceChildren();
                renderTabBadges();
                return;
            }
            const emptyState = state.schoolFeedContent === "tbhs" ? { title: "No TBHs yet", message: "Public TBHs from your school will show up here." } : state.myVotesOnly ? { title: "You haven't voted yet", message: "Answer some questions in the Play tab to see your votes here." } : state.feedType === "personal" ? { title: state.personalInboxFilter === "all" ? "Nothing in your Inbox yet" : `No ${personalInboxFilters[state.personalInboxFilter].title} yet`, message: (state.personalInboxFilter === "ask_me" && context.askInbox?.()?.emptyMessage()) || personalInboxFilters[state.personalInboxFilter].empty } : { title: "No school activity yet", message: "As students at your school answer questions, activity will appear here." };
            // FeedEmptyStateView draws the winged envelope (message_1); search results show a magnifier.
            const art = query
                ? `<span class="feed-search-empty-art" aria-hidden="true">${uiIcon("search")}</span>`
                : `<img class="feed-empty-artwork" src="../assets/app/message-1.webp" alt="" width="689" height="309" decoding="async">`;
            list.innerHTML = `<div class="feed-empty-state ${query ? "search-empty" : ""}">${art}<strong>${escapeHTML(emptyState.title)}</strong><p>${escapeHTML(emptyState.message)}</p></div>`;
            renderTabBadges();
            return;
        }
        const voteRows = filteredVotes.map((item) => {
            normalizeReactionState(item);
            const name = state.feedType === "personal" ? "<strong>You</strong>"
                : item.contact_user_id ? `<button class="feed-profile-name" type="button" data-feed-profile="${escapeHTML(item.contact_user_id)}">${escapeHTML(schoolName(item))}</button>`
                : `<strong>${escapeHTML(schoolName(item))}</strong>`;
            const title = `${item.is_nomination ? crown : ""}${name} got ${item.is_nomination ? "nominated" : "voted"}`;
            return { key: `poll:${item.question_answer_id}`, timestamp: item.timestamp, item, html: `<article class="feed-card vote-feed-row" data-answer-id="${item.question_answer_id}" data-feed-detail="${item.question_answer_id}">${cardOpenButton(`Open poll details: ${item.question_text}`)}${feedAvatar(item)}<div class="feed-body"><div class="feed-meta"><span>${title}</span></div><div class="feed-question">${escapeHTML(item.question_text)}</div><div class="feed-detail-row">${voterLine(item)}<time>${escapeHTML(relativeTime(item.timestamp))}</time></div></div>${reactionControlMarkup(item, "poll", item.question_answer_id)}</article>` };
        });
        const rows = [...anonymousRows, ...personalTbhRows, ...schoolTbhRows, ...posts, ...voteRows, ...searchRows];
        const sortedRows = rows.sort((left, right) => state.feedType === "school" && state.schoolFeedSort === "hottest" ? schoolHotScore(right) - schoolHotScore(left) : (Date.parse(right.timestamp) || 0) - (Date.parse(left.timestamp) || 0));
        const entries = appliesPersonalFilter ? personalInboxSections(sortedRows) : search ? [...sortedRows, ...searchFooterRows(searchModel, search)] : sortedRows;
        const preview = !query && (appliesPersonalFilter ? state.personalInboxFilter : state.schoolFeedContent) === "all"
            && (state.config?.for_you_feed_row_enabled === true || (api.user?.id && state.config?.for_you_feed_row_enabled_for === api.user.id));
        if (preview) {
            const surface = appliesPersonalFilter ? "inbox" : "school";
            for (let slot = 2; slot >= 0; slot--) {
                const after = sortedRows[3 + 15 * slot];
                if (!after) continue;
                entries.splice(entries.indexOf(after) + 1, 0, {
                    key: `fy-strip:${surface}:${slot}`,
                    html: `<section hidden data-fy-strip="${slot}" data-surface="${surface}"></section>`,
                });
            }
        }
        // Above the first School entry, outside sorting and preview positions.
        inviteAction = null;
        if (schoolActive()) {
            void sayHi.load();
            const [friend] = sayHi.visible();
            if (friend) entries.unshift({ key: "school-say-hi", html: `<article class="feed-say-hi">${sayHi.row(friend)}${dismissSayHiButton}</article>` });
            else if (!sayHi.pending()) {
                inviteAction = context.schoolInvite?.(schoolActive);
                if (inviteAction) entries.unshift({
                    key: "school-invite",
                    html: `<button type="button" data-school-invite><img src="../assets/app/invite-letter.webp" width="36" height="36" alt="" decoding="async"><span><strong>Invite friends to Valid!</strong><small>More classmates = more votes for you</small></span>${uiIcon("next")}</button>`,
                });
            }
        }
        reconcileKeyedElements(list, entries);
        if (preview) void context.getForYou?.()?.then(view => view?.renderFeedRows()).catch(() => {});
        context.observeSearchPager?.(list.querySelector(".inbox-search-more"));
        renderTabBadges();
    }

    function currentInboxSearch({ searchScope }) {
        const search = state.inboxSearch;
        const { types } = searchScope(state.feedType, state.personalInboxFilter);
        const normalized = state.feedSearch.trim().split(/\s+/).join(" ");
        if (!search || search.userId !== api.user?.id || search.query !== normalized || search.types.join() !== types.join()) {
            return { query: normalized, types, submitted: false, loading: false, error: null, response: null, loadingMore: [] };
        }
        return search;
    }

    // Rows Enter found that the loaded list doesn't already show.
    function searchResultRows({ resultRows }, search, shownVotes) {
        if (!search?.response) return [];
        const shown = new Set(shownVotes.map((item) => String(item.question_answer_id)));
        return resultRows(search.response, search.types)
            .filter((row) => row.kind !== "poll" || !shown.has(String(row.item.question_answer_id)))
            .map((row) => (row.kind === "poll" ? searchPollRow(row.item) : searchContentRow(row.item)));
    }

    function searchPollRow(item) {
        normalizeReactionState(item);
        const subject = state.feedType === "personal" ? "<strong>You</strong>" : `<strong>${escapeHTML(schoolName(item))}</strong>`;
        return { key: `poll:${item.question_answer_id}`, timestamp: item.timestamp, item, html: `<article class="feed-card vote-feed-row search-result-row" data-search-result="poll" data-search-key="${escapeHTML(item.question_answer_id)}"><button class="feed-card-open" type="button" aria-label="${escapeHTML(`Open poll details: ${item.question_text}`)}"></button>${feedAvatar(item)}<div class="feed-body"><div class="feed-meta"><span>${item.is_nomination ? crown : ""}${subject} got ${item.is_nomination ? "nominated" : "voted"}</span></div><div class="feed-question">${escapeHTML(item.question_text)}</div><div class="feed-detail-row">${voterLine(item)}<time>${escapeHTML(relativeTime(item.timestamp))}</time></div></div></article>` };
    }

    function searchContentRow(item) {
        const key = `${item.result_type}:${item.id}`;
        const lines = [item.subtitle, item.snippet].filter(Boolean);
        return { key: `content:${key}`, timestamp: item.occurred_at, html: `<article class="feed-card search-result-row search-content-row" data-search-result="content" data-search-key="${escapeHTML(key)}"><button class="feed-card-open" type="button" aria-label="${escapeHTML(`Open ${item.title}`)}"></button><span class="search-content-icon" aria-hidden="true">${uiIcon(item.result_type === "chat" || item.result_type === "message" ? "chat" : "search")}</span><div class="feed-body"><div class="feed-meta"><strong>${escapeHTML(item.title)}</strong></div>${lines.map((line) => `<div class="search-content-line">${escapeHTML(line)}</div>`).join("")}<div class="feed-detail-row"><span></span><time>${escapeHTML(relativeTime(item.occurred_at))}</time></div></div></article>` };
    }

    // UnifiedSearchResultsView.searchFooter and its pager.
    function searchFooterRows({ footerText, categoriesWithMore }, search) {
        const rows = [{ key: "search-footer", html: `<p class="inbox-search-footer" role="status">${escapeHTML(footerText({ query: search.query, types: search.types, loading: search.loading, error: search.error, submitted: search.submitted }))}</p>` }];
        const more = categoriesWithMore(search.response, search.types, search.failedMore || []);
        if (search.submitted && more.length) rows.push({ key: "search-more", html: `<div class="inbox-search-more" data-search-more="${escapeHTML(more.join(","))}">${search.loadingMore.length ? `<span class="feed-load-more-spinner" aria-hidden="true"></span>Loading more…` : ""}</div>` });
        return rows;
    }

    // UnifiedSearchResultsView's loading, failed and empty states.
    function searchStateMarkup({ presentation, actionDescription, categoryDescription, emptyMessage }, search) {
        const shown = presentation({ hasResults: false, loading: search.loading, error: Boolean(search.error), submitted: search.submitted });
        const state = shown === "loading"
            ? { art: `<span class="feed-load-more-spinner inbox-search-spinner" aria-hidden="true"></span>`, title: `Searching all ${actionDescription(search.types)}…`, message: `Checking ${categoryDescription(search.types)}.` }
            : shown === "failed"
            ? { art: uiIcon("search"), title: "Search didn’t finish", message: "No loaded items matched. Press Enter to retry." }
            : { art: uiIcon("search"), title: "No results found", message: emptyMessage({ query: search.query, types: search.types, submitted: shown === "remoteEmpty" }) };
        return `<div class="feed-empty-state search-empty" role="status"><span class="feed-search-empty-art" aria-hidden="true">${state.art}</span><strong>${escapeHTML(state.title)}</strong><p>${escapeHTML(state.message)}</p></div>`;
    }

    return {
        schoolPage, reactionControlMarkup, renderFeed, renderFeedClassmateResults,
        refreshStories: () => ensureStoriesView()?.refresh(),
        resetStories() {
            storiesView?.resetForAccount();
            schoolPosts?.reset();
            sayHi.reset();
            inviteAction = null;
        },
    };
}
