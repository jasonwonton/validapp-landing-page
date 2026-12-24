import { chooseShot, clearShot, startShot, uploadShot } from "./shot.js";
import { albumViews, mountAlbumSwap } from "./album-swap.js";
import { allPlans, cardsForViewer, ensureStyles, friendCards, live } from "./strip.js";
import { getFriends } from "../friends/api.js";
import { timeZone } from "../friends/model.js";
import { confirmBlock, PERSON_SAFETY_COPY } from "../safety/person-safety.js";
import { confirmSheet } from "../ui-dialogs.js";
import { isPlanToken } from "../routes/plan-link.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";
import { escapeChatHTML as esc } from "../chat/models.js";
import { acceptedRoom, safetyPeople, activities, actions, appendUnique, canShowHangout, createPayload, mergePage, ownPhoto, reviewTitle, schoolChoice, selectionLimit, sentNotice, storyTitle, whenPayload } from "./model.js";
import { action, album, shortName, canAdd, changeView, detail, editor, frame, friendView, historyView, home, homeAlbum, inviteButton, isMember, linkMessage, media, peopleView, photoView, planRows, rowAction, sentView, whatStep, whenStep } from "./view.js";

const encode = encodeURIComponent;
const cursor = value => value ? "?cursor=" + encode(value) : "";
const haptic = () => window.ValidPreferences?.haptic?.("success");
export function createPlans({getDiscovery = () => null,getAPI,getUserId,getConfig,openChat,openScreen,closeScreen,demoMode,contactsHost,showToast = () => {}}) {
    let screen, session, opening = 0;
    const enabled = () => canShowHangout(getConfig()) && getConfig().enable_chats && getConfig().enable_web_chats;
    const cameraEnabled = () => getConfig()?.enable_chat_daily_ledger === true && getConfig()?.enable_web_mementos === true;
    const flags = () => [getConfig()?.plans_whos_down_enabled,getConfig()?.plans_memento_enabled].join(",");
    const valid = s => s && s === session && s.user === getUserId() && s.api === getAPI() && s.revision === s.api.sessionRevision && s.flags === flags()
        && (!s.draft?.open || (s.draft.camera === cameraEnabled() && !!s.draft.schoolChoice === (getConfig()?.plans_school_post_enabled === true)))
        && enabled() && !s.abort.signal.aborted && !screen.classList.contains("hidden");
    function releasePreview(s) {
        if (s.preview) URL.revokeObjectURL(s.preview);
        s.preview = s.attachment = null;
    }
    function releaseViewer() {
        session.swap?.dispose();
        session.closeStory?.();
        session.swap = session.closeStory = null;
        for (const video of screen.querySelectorAll("[data-album-item] video")) {
            video.pause();
            video.removeAttribute("src");
            video.load();
        }
    }
    function reset(leaving = true) {
        ++opening;
        if (!session) return;
        const changed = session.changed;
        session.abort.abort();
        session.busy?.page?.abort();
        releaseViewer();
        session.stopCamera?.();
        clearShot(session.draft);
        releasePreview(session);
        session = null;
        if (!screen.classList.contains("hidden")) closeScreen(screen,{leaving});
        screen.remove();
        screen = null;
        if (changed) queueMicrotask(() => getDiscovery()?.refresh());
    }
    function sync() { if (session && !valid(session)) reset(); }
    const request = (s,path,method = "GET",body) => {
        if (!valid(s)) throw new DOMException("Closed","AbortError");
        if (s.cardReview && s.busy) {
            const base = planPath(s.cardReview.planId);
            s.busy.reviewingPlan = path === base || path.startsWith(base+"/time") || path.startsWith(base+"/where");
        }
        return s.api.request("/users/"+encode(s.user)+"/"+path,{
            method, signal:s.busy?.page?.signal ?? s.abort.signal, ...(body ? {body:JSON.stringify(body)} : {}),
        });
    };
    const planPath = (id,sub = "") => "plans/"+encode(id)+sub;

    function paint(s,title,body,back,footer,keepScroll = false,safety = false,step = 0) {
        if (!valid(s)) return;
        noteEntry(s);
        releaseViewer();
        const scroll = screen.scrollTop;
        s.back = back;
        screen.setAttribute("aria-label",title);
        s.watch?.disconnect();
        screen.innerHTML = frame(title,body,!!back,footer,safety,step);
        screen.scrollTop = keepScroll ? scroll : 0;
        if (!keepScroll) screen.querySelector("h2").focus({preventScroll:true});
    }
    function notice(s,message) {
        if (!valid(s)) return;
        const target = screen.querySelector("[role=status]");
        target.textContent = message;
        target.hidden = !message;
    }
    async function run(s,task) {
        if (!valid(s) || s.busy) return;
        // Back can cancel a cursor read. Its late response must not clear
        // the new view's busy state or replace it with an error.
        const taskState = s.busy = {};
        screen.setAttribute("aria-busy","true");
        try {
            notice(s,"");
            await task();
        } catch (error) {
            if (!valid(s) || s.busy !== taskState) return;
            if (s.cardReview && taskState.reviewingPlan &&
                ([403,404,410].includes(error?.status) || error?.detail?.code === "plan_unavailable")) return s.cardReview.unavailable();
            // A refused send keeps everything the person made, as the iPhone's composer does.
            if (taskState.sending && (s.attachment || (s.draft && !s.draft.planId))) return await keepUnsent(s,error);
            const message = userMessage(error,"Couldn't load. Try again.");
            if (s.loading || [403,404,409,410].includes(error?.status)) {
                if (s.fromStrip || s.down) {
                    s.changed = true;
                    getDiscovery()?.invalidate();
                }
                releasePreview(s);
                clearShot(s.draft);
                const retry = s.loading || (() => list(s));
                s.retry = retry;
                paint(s,"Plans",action("retry","Try again","pl-quiet"),null);
            }
            notice(s,message);
        } finally {
            if (valid(s) && s.busy === taskState) {
                s.busy = null;
                s.loading = null;
                screen.removeAttribute("aria-busy");
            }
        }
    }
    async function open(options = {}) {
        reset();
        const key = opening, user = getUserId();
        if (!user || !enabled()) return;
        await ensureStyles();
        // Resolving can create a real ask. Check the originating visit one last
        // time before this sheet takes over navigation and owns its session.
        if (key !== opening || user !== getUserId() || !enabled() || options.isCurrent?.() === false) return;
        const api = getAPI();
        const s = session = { api,revision:api.sessionRevision,user,flags:flags(),abort:new AbortController(),history:true,firstList:true };
        screen = document.createElement("section");
        screen.id = "plansScreen";
        screen.className = "detail-screen plans-screen hidden";
        screen.setAttribute("role","dialog");
        screen.setAttribute("aria-modal","true");
        screen.innerHTML = frame("Plans","Loading…",false);
        screen.addEventListener("click", event => {
            const button = event.target.closest("[data-plan]");
            if (!button || button.disabled || !valid(s)) return;
            const {plan,id} = button.dataset;
            // A tap on a swiped row puts it back, like the iPhone's list.
            const swiped = button.closest(".pl-swipe");
            if (plan === "plan" && swiped?.scrollLeft > 4) return void (swiped.scrollLeft = 0);
            if (plan === "exit") return void exit(s);
            if (plan === "back") return goBack(s);
            void run(s,() => click(s,plan,id));
        });
        // One row is open at a time: touching or focusing elsewhere closes it.
        const closeRows = event => {
            for (const row of screen.querySelectorAll(".pl-swipe")) if (!row.contains(event.target)) row.scrollLeft = 0;
        };
        screen.addEventListener("pointerdown",closeRows);
        screen.addEventListener("focusin",closeRows);
        const pager = () => screen.querySelector(".pl-friend, [data-album-item]");
        function pageBy(surface,delta) {
            if (!valid(s) || !surface || surface !== pager()) return;
            void run(s,()=>surface.hasAttribute("data-album-item") ? pagePic(s,delta) : pageFriend(s,delta));
        }
        screen.addEventListener("keydown",event=>{
            if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest("video") || !pager()) return;
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                pageBy(pager(),event.key === "ArrowLeft" ? -1 : 1);
            }
        });
        let start;
        screen.addEventListener("touchstart",event=>{
            // Reserve the left edge for swipe-back and video gestures for the native player.
            const surface = event.target.closest(".pl-friend, [data-album-item]");
            const point = event.touches[0];
            start = surface && !event.target.closest("video") && event.touches.length === 1 && point.clientX > 24
                ? {surface,point} : null;
        },{passive:true});
        screen.addEventListener("touchcancel",()=>{ start = null; });
        screen.addEventListener("touchend",event=>{
            const end = event.changedTouches[0];
            const from = start;
            start = null;
            if (!from || !end || from.surface !== pager()) return;
            const x = end.clientX-from.point.clientX, y = end.clientY-from.point.clientY;
            if (Math.abs(x)>50 && Math.abs(x)>Math.abs(y)*1.6) {
                if (event.cancelable) event.preventDefault();
                pageBy(from.surface,x<0 ? 1 : -1);
            }
        },{passive:false});
        screen.addEventListener("input", event => input(s,event.target));
        screen.addEventListener("change", event => {
            const field = event.target;
            if (field.type !== "file" || !field.files?.length) return;
            const file = field.files[0];
            field.value = "";
            void run(s,() => review(s,file,field.name));
        });
        document.body.append(screen);
        openScreen(screen);
        noteEntry(s);
        // app.js asks first: a Back answered here must not close the whole screen.
        screen.addEventListener("app-back",event => browserBack(s,event));
        const observer = new MutationObserver(() => {
            if (s === session && screen.classList.contains("hidden")) reset();
        });
        observer.observe(screen,{attributes:true,attributeFilter:["class"]});
        s.abort.signal.addEventListener("abort",() => observer.disconnect(),{once:true});
        const first = () => options.down ? fromChats(s,options)
            : "activityPlanId" in options ? openLink(s,undefined,options.activityPlanId)
            : "inviteToken" in options ? openLink(s,options.inviteToken)
            : options.hangoutId ? fromHangout(s,options)
            : options.chatCard ? openChatCard(s,options)
            : options.planId ? showPlan(s,options.planId)
            : options.compose || options.chatId || options.userId ? compose(s,{...options,first:true})
            : list(s);
        s.loading = first;
        await run(s,first);
    }
    function goBack(s) {
        if (!s.back) return void exit(s);
        if (s.busy?.page) {
            s.busy.page.abort();
            s.busy = null;
        }
        void run(s,() => s.back());
    }
    const noteEntry = s => { s.entry ||= window.history.state?.detail === screen.id; };
    // Browser and Android Back do what the screen's own Back does: one step, or
    // "Discard this plan?". They have already left this screen's history entry,
    // so go forward to it again. (A new entry would let Chrome skip the one
    // below, and a second Back could then leave the app with the plan.)
    function browserBack(s,event) {
        if (!valid(s)) return;
        const {popstate} = event.detail, here = popstate.state?.detail === screen.id;
        const answered = () => { event.preventDefault(); popstate.stopImmediatePropagation(); };
        if (s.returning) {
            answered();
            if (!here) return window.history.forward();
            const act = s.returning;
            s.returning = null;
            return act();
        }
        if (here) { s.entry = true; return; }
        const sheet = [...document.querySelectorAll("dialog[open]")].at(-1);
        // The camera's own way out is its Close.
        const leaves = !s.back || screen.classList.contains("pl-capturing");
        const unsaved = !!(s.writing || s.preview || hasContent(s.draft));
        // Nothing to lose: the app closes the screen, also under a slow read.
        if (!s.entry || (!sheet && !unsaved && (leaves || (s.busy && !s.busy.page)))) return;
        answered();
        s.returning = () => {
            if (sheet) {
                if (sheet.open && sheet.dispatchEvent(new Event("cancel",{cancelable:true}))) sheet.close();
            } else if (leaves) void exit(s);
            else goBack(s);
        };
        window.history.forward();
    }
    async function exit(s) {
        if (s.busy && s.writing) return;
        if ((s.preview || hasContent(s.draft)) && !await discard(s)) return;
        if (valid(s)) reset(false);
    }
    const hasContent = d => !!d && !d.planId && !!(d.picked?.length || d.shot || d.where?.trim() || d.note?.trim() || d.custom?.trim());
    const discard = s => confirmSheet({title:s.preview ? "Discard this pic?" : "Discard this plan?",
        confirmLabel:"Discard",cancelLabel:"Keep editing",destructive:true});
    async function optional(s,path) {
        try { return await request(s,path); }
        catch (error) { if (error.status === 404) return null; throw error; }
    }
    async function list(s) {
        s.cardReview = null;
        stopCamera(s);
        clearShot(s.draft);
        s.linkPlanId = s.down = s.all = s.fromStrip = null;
        s.loading = () => list(s);
        s.readingList = true;
        const response = await request(s,"plans");
        if (!valid(s)) return;
        s.readingList = false;
        s.draft = s.change = s.plan = s.album = null;
        s.plans = response.plans;
        // With no plans yet the list is Make a plan (PlansListModel.opensComposer).
        // Someone's past Hangouts are only here, so they keep the list.
        if (s.firstList && !response.plans.length) {
            s.firstList = false;
            if (!s.history || !(await optional(s,"hangouts").catch(() => null))?.hangouts?.length) {
                if (valid(s)) return compose(s,{fromEmpty:true});
                return;
            }
            if (!valid(s)) return;
        }
        s.firstList = false;
        paint(s,"Plans",home({plans:response.plans},s.user),null);
        if (s.history) void history(s);
    }
    // Hangouts load under the plans and page as they come into view. The
    // plans above stay usable while it is slow, missing or offline.
    async function history(s,more = false) {
        const slot = screen.querySelector(".pl-history");
        if (!slot || s.readingHistory === slot) return;
        s.readingHistory = slot;
        try {
            const page = await optional(s,"hangouts"+cursor(more && s.historyData.next_cursor));
            if (!valid(s) || !slot.isConnected) return;
            if (!page) { s.history = false; return; }
            if (more) page.hangouts = appendUnique(s.historyData.hangouts,page.hangouts,"plan_id");
            if (more && page.next_cursor === s.historyData.next_cursor) page.next_cursor = null;
            s.historyData = page;
            slot.innerHTML = historyView(page,s.api);
            slot.hidden = !page.hangouts.length;
            const next = slot.querySelector(".pl-more-history");
            s.watch?.disconnect();
            if (next) {
                s.watch = new IntersectionObserver(entries => {
                    if (entries.some(entry=>entry.isIntersecting) && valid(s)) void history(s,true);
                },{root:screen,rootMargin:"200px"});
                s.watch.observe(next);
            }
        } catch { /* The plans above stay; opening the list again retries. */ }
        finally { if (s.readingHistory === slot) s.readingHistory = null; }
    }
    async function openLink(s,token,activityPlanId) {
        const unavailable = () => paint(s,"Plans",linkMessage("This plan isn't available"),null,action("exit","Done","pl-primary"));
        if (!activityPlanId && !s.linkPlanId && !isPlanToken(token)) return unavailable();
        s.retry = null;
        paint(s,"Plans",linkMessage("Loading…"),null);
        try {
            if (token?.startsWith("pi.")) {
                // The verified number owns the ask. A forwarded contact link grants no access.
                await request(s,"plan-contact-invites/claim","POST");
                if (valid(s)) return list(s);
                return;
            }
            if (!s.linkPlanId) {
                // Activity already names the plan. Never claim or create an ask just to view it.
                const id = activityPlanId ?? (await request(s,"plan-links/resolve","POST",{token}))?.plan_id;
                if (!valid(s)) return;
                if (typeof id !== "string" || !(demoMode ? /^[a-z0-9-]+$/i : /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i).test(id)) return unavailable();
                s.linkPlanId = id;
            }
            const plan = await request(s,planPath(s.linkPlanId));
            if (!valid(s)) return;
            if (plan?.id !== s.linkPlanId) return unavailable();
            const permissions = actions(plan);
            if (!permissions.manage && !permissions.answer) return unavailable();
            showPlanResult(s,plan);
        } catch (error) {
            if (!valid(s)) return;
            // Don't identify blocked, expired, full or rate-limited links. Resolve
            // creates an ask, so retry only the plan read once it has succeeded.
            if (error?.status && error.status !== 408 && error.status < 500) return unavailable();
            s.retry = () => openLink(s,s.linkPlanId ? undefined : token);
            paint(s,"Plans",linkMessage("Couldn't open this link. Check your connection and try again.",true),null);
        }
    }
    function showAll(s,own = false) {
        s.all = own ? "mine" : "all";
        const cards = s.strip.plans.filter(card=>live(card) && (!own || card.mine));
        if (!cards.length) return s.down ? reset(false) : list(s);
        paint(s,own ? "Your plans" : "Who's down?",(own ? "" : `<p class="pl-title" aria-hidden="true">Who's down?</p>`)+allPlans(cards,s.api),s.down ? null : () => list(s));
    }
    function parent(s) {
        if (s.all) return () => showAll(s,s.all === "mine");
        return s.down ? null : () => list(s);
    }
    // A chat's own card leads back to that chat, not to the Plans list.
    function fromHangout(s,{hangoutId,fromRoom}) {
        s.down = fromRoom;
        return showAlbum(s,hangoutId);
    }
    async function fromChats(s,{down,id,strip}) {
        if (getConfig().plans_whos_down_enabled !== true) return reset(false);
        s.strip = cardsForViewer(strip,s.user);
        s.down = true;
        // Several of your own: the Plans list, as on iPhone (onOpenOwnPlans).
        if (down === "mine") { s.firstList = false; return list(s); }
        if (down === "all") return showAll(s);
        const card = s.strip?.plans.find(c=>c.plan_id === id);
        if (!card) return reset(false);
        if (down === "hangout") return showAlbum(s,id);
        if (down === "plan") return showPlan(s,id);
        await showPlan(s,id,card);
        if (!valid(s)) return;
        // Retry can re-read the list, never repeat a one-tap write.
        s.loading = null;
        if (down === "join") return answer(s);
        if (down === "hide") return end(s,"pass");
    }
    function pageFriend(s,delta) {
        const cards = friendCards(s.strip.plans,s.plan.organizer.user_id);
        const index = cards.findIndex(c=>c.plan_id === s.planId);
        if (index < 0) return afterRemoval(s,0);
        const next = cards[index+delta];
        if (next) return showPlan(s,next.plan_id,next);
    }
    function afterRemoval(s,index) {
        const cards = friendCards(s.strip.plans,s.plan.organizer.user_id);
        const next = cards[Math.min(index,cards.length-1)];
        if (next) return showPlan(s,next.plan_id,next);
        return s.down ? reset(false) : list(s);
    }
    // Only a deliberate tap fetches details. The message may be out of date,
    // so recheck membership, the room and the exact suggestion before acting.
    async function openChatCard(s,{planId,chatCard,isCurrent}) {
        const {action,card,blocked,reconcile} = chatCard;
        const unavailable = () => {
            reconcile(null);
            paint(s,"Plans",linkMessage("This plan isn't available"),null);
        };
        let version = Date.parse(card.plan.updated_at);
        const allowed = p => isCurrent() && p?.id === planId && p.chat_id === card.plan.chat_id && p.status === "active" &&
            p.organizer?.user_id === card.plan.organizer_user_id && actions(p).manage &&
            (p.viewer_role === "organizer") === card.owner && Array.isArray(p.participants) &&
            p.participants.some(person => person?.user_id === s.user) &&
            p.participants.every(person => person?.user_id && !blocked(person.user_id)) &&
            Date.parse(p.updated_at) >= version;
        s.cardReview = {planId,allowed,unavailable,reconcile(result) {
            if (result) version = Date.parse(result.updated_at);
            reconcile(result);
        }};
        // Retry only reads, even if the first attempt failed during a write.
        if (!card.moved) s.loading = () => showPlan(s,planId);
        const p = await request(s,planPath(planId));
        if (!valid(s)) return;
        if (!allowed(p)) return unavailable();
        version = Date.parse(p.updated_at);
        if (card.moved) {
            if (action !== "moved") return unavailable();
            const room = await s.api.getChat(s.user,p.chat_id);
            if (!valid(s)) return;
            if (!isCurrent() || room?.chat?.id !== p.chat_id || room.chat.status !== "active" ||
                room.chat.membership_status !== "accepted" || room.chat.has_viewer_blocked_member ||
                room.members?.some(member => member.is_blocked_by_viewer || blocked(member.user_id))) return unavailable();
            reset();
            return openChat(p.chat_id);
        }
        s.plan = p;
        s.planId = p.id;
        s.room = p.chat_id;
        if (action === "invite" && actions(p).invite) return compose(s,{planId});
        if (action === "time") return change(s,"time");
        const suggestion = card.proposal;
        // Detail includes historical suggestions in creation order. Only the
        // newest different time on the same plan version is still actionable.
        const latest = p.time_suggestions?.findLast(item => item.when?.kind !== p.when?.kind || item.when?.at !== p.when?.at);
        if (action === "confirm" && card.owner && suggestion && !blocked(suggestion.user_id) &&
            card.plan.updated_at === p.updated_at && latest?.id === suggestion.id && latest.user_id === suggestion.user_id &&
            latest.when?.kind === suggestion.when.kind && latest.when.at === suggestion.when.at &&
            latest.when.timezone === suggestion.when.timezone) {
            return update(s,"time","PUT",{suggestion_id:suggestion.id});
        }
        return showPlanResult(s,p);
    }
    async function showPlan(s,id,card) {
        if (!card) {
            const plan = await request(s,planPath(id));
            if (!valid(s)) return;
            if (plan?.id !== id && !s.cardReview) return paint(s,"Plans",linkMessage("This plan isn't available"),null);
            return showPlanResult(s,plan);
        }
        const cards = friendCards(s.strip.plans,card.organizer.user_id);
        if (!cards.includes(card)) return s.down ? reset(false) : list(s);
        s.plan = card;
        s.room = null;
        s.planId = id;
        s.fromStrip = true;
        s.draft = s.change = null;
        paint(s,"Who's down?",friendView(card,cards,s.api),parent(s));
    }
    function returnToPlan(s) {
        return showPlan(s,s.planId,s.fromStrip ? s.plan : null);
    }
    async function readAlbum(s,id,previous) {
        const task = s.busy;
        const page = await request(s,planPath(id,"/hangout")+cursor(previous?.next_cursor));
        if (!valid(s) || s.busy !== task) return false;
        if (page?.plan_id !== id || !["member","school"].includes(page.view)) {
            throw Object.assign(new Error(),{status:404});
        }
        s.room = isMember(page) ? page.chat_id : null;
        s.album = mergePage(previous,page);
        return true;
    }
    async function showAlbum(s,id,more = false) {
        const previous = more ? s.album : null;
        if (more && !previous?.next_cursor) return;
        if (await readAlbum(s,id,previous)) drawAlbum(s,previous?.view === s.album.view);
    }
    function drawAlbum(s,keep = false) {
        releasePreview(s);
        paint(s,"Hangout",album(s.album,s.api,getConfig(),s.user),s.plan && !s.fromStrip && s.planId === s.album.plan_id ? () => returnToPlan(s)
            : s.down || s.all ? parent(s) : () => list(s),"",keep);
    }
    function viewPic(s,index) {
        const pic = media(s.album)[index];
        if (!pic) return;
        const focus = document.activeElement?.dataset.plan;
        s.index = index;
        const shares = getConfig()?.memento_share_card_enabled === true && ownPhoto(pic,s.user);
        paint(s,"Hangout",photoView(s.album,index,s.api,shares),()=>{
            drawAlbum(s);
            const tile = [...screen.querySelectorAll("[data-plan=photo]")].find(node=>node.dataset.id === pic.item_id);
            tile?.focus();
        });
        if (shares) void storyBar(s,pic);
        const button = screen.querySelector("[data-album-swap]");
        if (button) {
            const views = albumViews(pic,s.api);
            const current = () => {
                if (!valid(s) || s.busy || !button.isConnected) return false;
                const selected = media(s.album)[s.index];
                if (selected?.item_id !== pic.item_id) return false;
                const now = albumViews(selected,s.api);
                return now[0] === views[0] && now[1] === views[1];
            };
            s.swap = mountAlbumSwap({button,image:screen.querySelector("[data-album-item] img"),views,current,notice:text=>notice(s,text)});
        }
        if (focus === "next" || focus === "prev") {
            const same = screen.querySelector("[data-plan="+focus+"]:enabled");
            (same || screen.querySelector("[data-plan=prev]:enabled, [data-plan=next]:enabled"))?.focus({preventScroll:true});
        }
    }
    async function storyBar(s,pic) {
        const host = screen.querySelector(".pl-story");
        const { mountStoryBar } = await import("./story.js").catch(() => ({}));
        if (!mountStoryBar || !valid(s) || !host.isConnected) return;
        s.closeStory = mountStoryBar({host,haptic,url:albumViews({image_url:pic.image_url},s.api)[0],title:storyTitle(s.album.activity,s.album.when_text)});
    }
    async function pagePic(s,delta) {
        const previous = s.album;
        const items = media(previous);
        const selected = items[s.index];
        if (!selected) return;
        if (items[s.index+delta]) return viewPic(s,s.index+delta);
        if (delta < 0 || !previous.next_cursor) return;
        const task = s.busy;
        s.swap?.cancel();
        task.page = new AbortController();
        const next = screen.querySelector("[data-plan=next]");
        let label = next.textContent;
        next.setAttribute("aria-busy","true");
        next.textContent = "Loading…";
        try {
            // The server can filter videos after paging. Skip one empty
            // page per gesture, then let the viewer request more explicitly.
            for (let read = 0; read < 2; read++) {
                if (!await readAlbum(s,previous.plan_id,s.album) || !valid(s) || s.busy !== task) return;
                if (s.album.view !== previous.view) return drawAlbum(s);
                // mergePage handles A → A. Stop a second page returning B → A too.
                if (s.album.next_cursor === previous.next_cursor) s.album.next_cursor = null;
                const updated = media(s.album);
                const at = updated.findIndex(pic=>pic.item_id === selected.item_id);
                if (at < 0) return drawAlbum(s);
                if (updated[at+1]) return viewPic(s,at+1);
                if (!s.album.next_cursor) {
                    label = "Next";
                    break;
                }
                label = "Load more";
            }
            // Preserve the currently playing video and keyboard focus.
            const focused = document.activeElement === next;
            next.disabled = !s.album.next_cursor;
            if (next.disabled && focused) {
                (screen.querySelector("[data-plan=prev]:enabled") || screen.querySelector("[data-plan=back]")).focus();
            }
        } finally {
            next.textContent = label;
            next.removeAttribute("aria-busy");
        }
    }
    async function review(s,file,source) {
        const a = s.album;
        if (!canAdd(a,getConfig()) || (source === "library" && !a.can_add_from_library)) return;
        const {prepareAttachment} = await import("./media.js");
        const record = await prepareAttachment(file,a,getConfig());
        if (!valid(s)) return;
        s.preview = URL.createObjectURL(record.file);
        s.attachment = record;
        const video = record.content_type.startsWith("video/");
        const copy = a.show_on_school ? "This goes to the chat and Hangout. Your school can see it once it's checked." : "This goes to the chat and Hangout. Your pics are off School.";
        paint(s,"Add to the Hangout",`<section class="pl-viewer">${video ? `<video playsinline controls src="${esc(s.preview)}"></video>` : `<img alt="Preview" src="${esc(s.preview)}">`}</section><p>${esc(copy)}</p>`,
            async () => { if (await discard(s) && valid(s)) drawAlbum(s); },action("send-media","Add to the Hangout","pl-primary"));
    }
    async function sendMedia(s) {
        const {sendAttachment} = await import("./media.js");
        if (!valid(s) || !canAdd(s.album,getConfig())) return;
        const record = s.attachment;
        notice(s,"Sending…");
        s.writing = s.busy.sending = true;
        try {
            await sendAttachment(s.api,s.user,record,s.abort.signal,message => notice(s,message));
            if (!valid(s)) return;
            if (demoMode) (await import("./demo.js")).addDemoAttachment(s.api,record);
            releasePreview(s);
            s.loading = () => showAlbum(s,record.plan_id);
            haptic();
            await s.loading();
        } finally { s.writing = false; }
    }

    async function capacity(s) {
        // Join a pending refresh before trusting either copy of the start button.
        const strip = await (getDiscovery()?.read() ?? optional(s,"whos-down"));
        return strip?.open_plans_left;
    }

    // Read at most one eligibility batch per page. Chat shortcuts start with
    // that room alone and can then page through the viewer's other friends.
    async function compose(s,{chatId,userId,planId,schoolActivity,open = false,first = false,fromEmpty = false} = {}) {
        if (open && getConfig().plans_whos_down_enabled !== true) return list(s);
        // A School post can suggest a known activity, never its audience or private details.
        const activity = typeof schoolActivity === "string" && Object.hasOwn(activities,schoolActivity) ? schoolActivity : open ? "hang_out" : null;
        const d = s.draft = {chatId,userId,planId,open,first,fromEmpty,camera:open && cameraEnabled(),activity,seeded:!open && activity,
            intro:!planId && !introSeen(s),kind:open ? "later_today" : null,people:[],picked:[],unavailable:[]};
        if (open && getConfig().plans_school_post_enabled === true) {
            d.schoolChoice = {enabled:false,detail:"Checking School access…"};
            void checkSchool(s,d);
        }
        if (open) return d.camera ? shoot(s) : edit(s);
        await people(s,d);
    }
    function stopCamera(s) {
        s.stopCamera?.();
        s.stopCamera = null;
        screen.classList.remove("pl-capturing");
    }
    function shoot(s) {
        const d = s.draft;
        if (!d?.open || !d.camera || getConfig().plans_whos_down_enabled !== true) return;
        stopCamera(s);
        // "Your plans" on the first photo and on a retake; Close is beside it.
        const back = async () => {
            if (hasContent(d) && !await discard(s) || !valid(s)) return;
            stopCamera(s);
            s.firstList = false;
            return list(s);
        };
        paint(s,"Who's down?",`<section hidden class="live-camera" aria-label="Memento camera"></section>`,back,
            action("plan-later","Plan for later","","",false,"calendar-plus"));
        screen.classList.add("pl-capturing");
        screen.querySelector(".pl-top h2").classList.remove("visually-hidden");
        const plans = screen.querySelector("[data-plan=back]");
        plans.textContent = "Your plans";
        plans.removeAttribute("aria-label");
        plans.classList.add("pl-your-plans");
        plans.closest("header").insertAdjacentHTML("beforeend",'<button type="button" class="pl-camera-close" data-plan="exit" aria-label="Close">'+uiIcon("close")+"</button>");
        s.stopCamera = startShot(screen.querySelector(".live-camera"), files => {
            if (!valid(s) || d !== s.draft) return;
            stopCamera(s);
            chooseShot(d,files);
            d.cameraFailed = false;
            edit(s);
        }, message => {
            if (!valid(s) || d !== s.draft) return;
            stopCamera(s);
            // No camera to go back to: Back from the review leaves instead.
            d.cameraFailed = true;
            edit(s);
            notice(s,message);
        });
    }
    async function checkSchool(s,d) {
        let answer;
        try {
            answer = await request(s,"memento-school-posts/eligibility?account_only=true");
        } catch (error) {
            if ([401,403,404].includes(error.status)) answer = {available:false};
        }
        if (!valid(s) || s.draft !== d) return;
        d.schoolChoice = schoolChoice(answer);
        // The organizer can already be typing. Only update the School row.
        const field = screen.querySelector("[name=school]");
        if (field) {
            field.disabled = !d.schoolChoice.enabled;
            screen.querySelector("#planSchoolHint").textContent = d.schoolChoice.detail;
        }
    }
    async function people(s,d,more = false,forAudience = false) {
        const direct = !more && (d.chatId || d.userId);
        let user_ids = d.userId ? [d.userId] : [];
        let next = direct ? "start" : null;
        if (!direct) {
            const friends = demoMode ? {friends:s.api.classmates} : await getFriends((path,options) =>
                s.api.request(path,{...options,signal:s.abort.signal}),s.user,{limit:50,cursor:d.cursor === "start" ? null : d.cursor});
            user_ids = friends.friends.map(p => p.user_id).filter(id => id && id !== s.user);
            next = friends.next_cursor;
        }
        const data = await request(s,"plans/eligibility","POST",{user_ids,chat_id:direct ? d.chatId : undefined,plan_id:d.planId});
        const spots = data.spots_left ?? d.spots_left ?? (d.planId ? s.plan.spots_left : null);
        Object.assign(d,{...data,spots_left:spots,people:appendUnique(d.people,data.people,"user_id"),cursor:next});
        if (!more && d.people.length === 1 && d.people[0].eligible && !d.people[0].needs_known_check && direct && selectionLimit(d)) {
            d.picked = [d.people[0].user_id];
        }
        await fit(s,d,d.picked);
        d.peopleLoaded = true;
        if (d.open) {
            if (forAudience) d.showAudience = true;
            return edit(s,true);
        }
        // One friend chosen from their chat or profile: straight to What.
        if (!more && direct && d.picked.length === 1) return step(s,d.seeded ? "when" : "what");
        drawPeople(s,more);
    }
    async function fit(s,d,picked) {
        const others = d.people.filter(p => p.eligible && !picked.includes(p.user_id)).map(p => p.user_id);
        const unavailable = [];
        if (picked.length) for (let i = 0; i < others.length; i += 500) {
            const result = await request(s,"plans/fit","POST",{picked_user_ids:picked,user_ids:others.slice(i,i+500)});
            unavailable.push(...result.unavailable_user_ids);
        }
        d.unavailable = unavailable;
        d.picked = picked;
    }
    function drawPeople(s,keep = false) {
        const d = s.draft;
        const button = d.planId || d.picked.length
            ? action(d.planId ? "send-invite" : "edit",inviteButton(d),"pl-primary","",!d.picked.length || d.picked.length > selectionLimit(d)) : "";
        paint(s,d.planId ? "Invite friends" : "Make a plan",peopleView(d,s.api,s.plan,s.user),
            async () => {
                if (d.planId) { s.draft = null; return returnToPlan(s); }
                if (d.first || d.fromEmpty) return exit(s);
                if (hasContent(d) && !await discard(s)) return;
                if (!valid(s)) return;
                s.draft = null;
                return list(s);
            }, button,keep,false,d.planId ? 0 : 1);
        if (valid(s) && d.search) {
            const field = screen.querySelector("[name=search]");
            if (field) { field.value = d.search; input(s,field); }
        }
        if (valid(s) && d.planId && !d.contacts) void inviteContacts(s,d);
    }
    // "Invite from contacts", under the friends. It keeps its own state, so
    // a friend can be picked while a contact's invite is on its way.
    async function inviteContacts(s,d) {
        const current = () => valid(s) && s.draft === d;
        const { createContactInvites } = await import("./contact-invites.js").catch(() => ({}));
        if (!createContactInvites || !contactsHost || !current() || d.contacts) return;
        d.contacts = createContactInvites({host:contactsHost,api:s.api,user:s.user,signal:s.abort.signal,current,haptic,
            path:"/users/"+encode(s.user)+"/"+planPath(d.planId,"/contact-invites"),redraw:() => drawContacts(s,d)});
        await d.contacts.load();
    }
    function drawContacts(s,d) {
        const slot = valid(s) && s.draft === d && screen.querySelector(".pl-contacts");
        if (!slot) return;
        const focused = slot.contains(document.activeElement) ? document.activeElement.dataset.id : null;
        slot.innerHTML = d.contacts.markup(d.search);
        if (focused != null) slot.querySelector(`[data-id="${focused}"]`)?.focus({preventScroll:true});
    }
    async function pick(s,id) {
        const d = s.draft;
        const p = d.people.find(person => person.user_id === id);
        if (!p?.eligible || d.unavailable.includes(id)) return;
        const picked = d.picked.includes(id);
        if (!picked && d.picked.length >= selectionLimit(d)) return;
        if (!picked && p.needs_known_check && !await confirmSheet({title:"Do you know "+p.first_name+"?",confirmLabel:"Yes"})) return;
        await fit(s,d,picked ? d.picked.filter(value => value !== id) : [...d.picked,id]);
        if (d.open) edit(s,true); else drawPeople(s,true);
    }
    function edit(s,keep = false) {
        const d = s.draft;
        if (!d.open) return step(s,d.seeded ? "when" : "what");
        paint(s,"Who's down?",editor(d,s.api),() => d.camera && !d.cameraFailed ? shoot(s) : exit(s),
            action("send","Send","pl-primary"),keep);
    }
    // PlanComposerModel.Step: Who, What, When, one question at a time.
    const canSend = d => !!d.activity && !!d.kind && (d.kind !== "exact" || !!d.exact);
    function step(s,name) {
        const d = s.draft;
        if (name === "who") return drawPeople(s);
        const button = name === "when" ? action("send",inviteButton(d),"pl-primary","",!canSend(d))
            : action("next-step","Next","pl-primary","",!d.custom?.trim());
        paint(s,name === "when" ? "When?" : "What do you want to do?",name === "when" ? whenStep(d) : whatStep(d),
            () => step(s,name === "when" && !d.seeded ? "what" : "who"),button,false,false,name === "when" ? 3 : 2);
        if (name === "what") screen.querySelector("[data-plan=next-step]").hidden = d.activity !== "other";
    }
    const introKey = s => "valid:plans-intro:"+s.user;
    function introSeen(s) { try { return localStorage.getItem(introKey(s)) === "1"; } catch { return true; } }
    function change(s,type,another = false) {
        const p = s.plan;
        s.change = {type,another,name:(p.invited_by || p.organizer).first_name,kind:"this_weekend",where:p.where || ""};
        const owner = actions(p).cancel;
        const title = another ? "Another time" : type === "time" ? owner ? p.when?.confirmed ? "Change time" : "Set a time" : "Suggest a time" : owner ? "Where" : "Suggest a place";
        paint(s,title,changeView(s.change,title),() => returnToPlan(s),
            action("save",another ? "Send this time" : !owner ? "Suggest" : type === "time" ? "Set time" : "Save","pl-primary"));
    }
    function input(s,field) {
        if (!valid(s) || field.type === "file") return;
        const d = s.change || s.draft;
        if (!d || !field.name) return;
        d[field.name] = field.type === "checkbox" ? field.checked : field.value;
        if (field.name === "custom" && d.open) screen.querySelector(".pl-review-title").textContent = reviewTitle(d);
        const next = field.name === "custom" && screen.querySelector("[data-plan=next-step]");
        if (next) next.disabled = !field.value.trim();
        if (field.name === "exact" && s.draft && !s.draft.open) screen.querySelector("[data-plan=send]").disabled = !canSend(d);
        const count = screen.querySelector('[data-count="'+field.name+'"]');
        if (count) {
            count.textContent = field.value.length+"/"+field.maxLength;
            count.hidden = !field.value;
        }
        if (field.name === "where") {
            for (const chip of screen.querySelectorAll('[data-plan="place"]')) chip.setAttribute("aria-pressed",String(chip.dataset.id === field.value));
            screen.querySelector("[data-plan=clear-place]").hidden = !field.value;
        }
        if (field.name === "search") {
            for (const row of screen.querySelectorAll(".pl-people button")) row.hidden = !row.textContent.toLowerCase().includes(field.value.trim().toLowerCase());
            const empty = screen.querySelector("[data-no-match]");
            if (empty) empty.hidden = Boolean(screen.querySelector(".pl-people button:not([hidden])"));
            if (d.contacts) drawContacts(s,d);
        }
    }
    function select(s,key,id) {
        const d = s.change || s.draft;
        if (key === "kind") d.whenTouched = true;
        d[key] = id;
        if (key === "activity" && d.open) {
            screen.querySelector(".pl-review-title").textContent = reviewTitle(d);
            if (!d.shot) screen.querySelector(".pl-shot span").textContent = activities[id][0];
        }
        for (const chip of screen.querySelectorAll(`[data-plan="${key}"]`)) chip.setAttribute("aria-pressed",String(chip.dataset.id === id));
        const field = screen.querySelector(key === "activity" ? "[name=custom]" : "[name=exact]");
        field.hidden = id !== "other" && id !== "exact";
        if (key === "activity" && s.draft && !d.open) {
            screen.querySelector("[data-plan=next-step]").hidden = id !== "other";
            // A tap answers What, so When comes next. Other says what first.
            if (id !== "other") return step(s,"when");
        }
        if (key === "kind" && s.draft && !d.open) screen.querySelector("[data-plan=send]").disabled = !canSend(d);
        if (!field.hidden) field.focus();
    }
    function setPlace(s,value) {
        const field = screen.querySelector("[name=where]");
        field.value = field.value === value ? "" : value;
        input(s,field);
    }
    async function save(s) {
        const d = s.change;
        const when = whenPayload(d.kind,d.exact);
        if (!when) return notice(s,d.kind === "exact" ? "Pick a time in the next 60 days." : "Pick when.");
        if (d.another) return answer(s,when);
        const organizer = actions(s.plan).cancel;
        const where = d.where.trim() || null;
        if (d.type === "where" && !organizer && !where) return notice(s,"Add a place.");
        return update(s,d.type+(organizer ? "" : "-suggestions"),organizer ? "PUT" : "POST",d.type === "where" ? {where} : {when});
    }
    async function update(s,path,method,body) {
        const plan = await write(s,planPath(s.planId,"/"+path),method,body);
        return showPlanResult(s,plan);
    }
    function showPlanResult(s,p) {
        if (s.cardReview) {
            if (!s.cardReview.allowed(p)) return s.cardReview.unavailable();
            s.cardReview.reconcile(p);
        }
        clearShot(s.draft);
        s.plan = p;
        s.room = p.chat_id;
        s.planId = p.id;
        s.fromStrip = false;
        s.draft = s.change = null;
        paint(s,"Plan",detail(p,s.history,s.api,s.user),s.linkPlanId === p.id ? null : parent(s),"",false,safetyPeople(p,s.user).length > 0);
        if (s.history && !s.cardReview) void drawHome(s,p);
    }
    // PlanHangoutHomeModel: the plan's own page shows its first pics. The
    // page is already usable, so a failed read just leaves "See all pics".
    async function drawHome(s,p) {
        const slot = screen.querySelector(".pl-home-album");
        if (!slot) return;
        try {
            const page = await request(s,planPath(p.id,"/hangout"));
            if (!valid(s) || !slot.isConnected || s.plan !== p || page?.plan_id !== p.id || !isMember(page)) return;
            s.album = page;
            slot.innerHTML = homeAlbum(page,s.api);
        } catch { /* The button still opens the Hangout. */ }
    }
    async function write(s,path,method = "POST",body) {
        s.writing = true;
        notice(s,"Sending…");
        try {
            const result = await request(s,path,method,body);
            if (!valid(s)) throw new DOMException("Closed","AbortError");
            const consumed = /\/(accept|leave|pass|cancel)$/.test(path);
            if (consumed || path === "plans" || path.startsWith("whos-down/") || path.startsWith("plan-mutes/")) {
                s.changed = true;
                // The all-plans sheet retains its own snapshot behind the
                // detail screen. Back must not offer a consumed card again.
                if (s.strip && consumed) {
                    s.strip.plans = s.strip.plans.filter(card => card.plan_id !== s.planId);
                }
                getDiscovery()?.invalidate();
            }
            if (!path.endsWith("/accept")) haptic();
            return result;
        } finally { s.writing = false; }
    }
    async function invite(s,d) {
        if (d.planId !== s.planId || !d.picked.length || d.picked.length > selectionLimit(d)) return;
        try {
            return await update(s,"invites","POST",{recipient_user_ids:d.picked});
        } catch (error) {
            if (!valid(s) || s.draft !== d) return;
            const code = error?.detail?.code;
            const daily = code === "plan_daily_limit" && error.status === 429;
            const full = code === "plan_full" && error.status === 409;
            const unavailable = code === "plan_recipient_unavailable" && error.status === 403;
            if (!daily && !full && !unavailable) throw error;
            // The server checks the whole group. A smaller pick might still
            // fit either limit. Recheck only reads, never resend a subset.
            const id = d.planId;
            s.draft = null;
            s.loading = async () => {
                paint(s,"Invite friends","Loading…",null);
                const plan = await request(s,planPath(id));
                if (!valid(s)) return;
                if (!actions(plan).invite) return showPlanResult(s,plan);
                s.plan = plan;
                await compose(s,{planId:id});
                if (!valid(s) || s.draft?.planId !== id) return;
                const limit = selectionLimit(s.draft);
                if (!limit) return;
                if (unavailable) notice(s,"Someone you picked can't be invited. Pick again.");
                else if (daily && limit === s.draft.daily_invites_left) {
                    notice(s,`Your daily limit allows ${limit} more ${limit === 1 ? "invite" : "invites"}. Pick again.`);
                } else notice(s,`You can invite ${limit} more ${limit === 1 ? "friend" : "friends"} right now. Pick again.`);
            };
            return s.loading();
        }
    }
    // PlanComposerModel.perform: nothing was sent, so only the reason shows.
    // Someone who can't be asked is read again and unpicked; the rest stays.
    async function keepUnsent(s,error) {
        const d = s.draft, unavailable = !s.attachment && error?.detail?.code === "plan_recipient_unavailable";
        if (unavailable) {
            try { await readPicks(s,d); } catch { /* Send asks the server again. */ }
            if (!valid(s) || s.draft !== d) return;
            if (d.open) edit(s,true);
            else step(s,d.picked.length ? "when" : "who");
        }
        // Each composer's own words (PlansCopy, WhosDownReviewModel.failureMessage).
        notice(s,unavailable && !d.open ? "You can't invite them right now. Nothing was sent."
            : userMessage(error,s.attachment ? "That didn't go through. Try again." : d.open ? "It didn't send. Try again." : "Your plan wasn't sent. Try again."));
    }
    async function readPicks(s,d) {
        const ids = d.people.map(p => p.user_id), found = [];
        for (let i = 0; i < ids.length; i += 50) {
            const data = await request(s,"plans/eligibility","POST",{user_ids:ids.slice(i,i+50)});
            if (!valid(s) || s.draft !== d) return;
            found.push(...data.people);
            const {people,spots_left,...limits} = data;
            Object.assign(d,limits);
        }
        // Someone the server no longer names can't stay picked either.
        const now = new Map(found.map(p => [p.user_id,p]));
        d.people = d.people.map(p => now.get(p.user_id) || {...p,eligible:false});
        await fit(s,d,d.picked.filter(id => now.get(id)?.eligible));
    }
    async function send(s) {
        const d = s.draft;
        if (d.planId) return invite(s,d);
        const body = createPayload(d);
        if (!body.when) return notice(s,d.kind === "exact" ? "Pick a time in the next 60 days." : "Pick when.");
        if (d.activity === "other" && !body.activity_text) return notice(s,"Say what you're doing.");
        if (d.open && !getConfig().plans_whos_down_enabled) return;
        const form = screen.querySelector(".pl-main");
        const buttons = screen.querySelectorAll(".pl-top button,.pl-dock button");
        s.writing = s.busy.sending = true;
        form.inert = true;
        for (const button of buttons) button.disabled = true;
        notice(s,"Sending…");
        let p;
        try {
            // An ambiguous plan write must still be retryable with its original
            // ID even if the successful first request used up the last slot.
            if (d.open && (!d.requestId || (d.shot && !d.shot.asset))) {
                const left = await capacity(s);
                if (!valid(s) || d !== s.draft) return;
                if (!(left > 0)) return notice(s,left === 0
                    ? "You have no open plans left. Try again when one ends."
                    : "Couldn't check your plans. Try again.");
            }
            if (d.open && d.shot) {
                body.shot_media_asset_id = await uploadShot(s,d.shot);
                if (!valid(s) || d !== s.draft) return;
            }
            const fingerprint = JSON.stringify(body);
            if (fingerprint !== d.fingerprint) {
                d.requestId = crypto.randomUUID();
                d.fingerprint = fingerprint;
            }
            p = await write(s,"plans","POST",{...body,client_request_id:d.requestId});
        } finally {
            s.writing = false;
            form.inert = false;
            for (const button of buttons) button.disabled = false;
        }
        clearShot(d);
        s.draft = null;
        if (d.open) {
            const message = sentNotice(body,p);
            reset(false);
            return showToast(message);
        }
        s.plan = p;
        s.planId = p.id;
        s.room = p.chat_id;
        s.fromStrip = false;
        paint(s,"Sent!",sentView(p),null,action("done","Done","pl-primary")+(actions(p).invite ? action("invite","Invite friends","pl-quiet","",false,"person-badge-plus") : ""));
        screen.classList.add("pl-was-sent");
    }
    async function answer(s,suggested_when) {
        if (s.fromStrip && !live(s.plan)) return afterRemoval(s,0);
        if (!s.fromStrip && !actions(s.plan).answer) return returnToPlan(s);
        const result = await write(s,planPath(s.planId,"/accept"),"POST",{timezone:timeZone(),suggested_when});
        if (!valid(s)) return;
        const room = acceptedRoom(result,s.planId,s.user);
        if (!room) return paint(s,"Plans",linkMessage("This plan isn't available"),null,action("exit","Done","pl-primary"));
        haptic();
        reset();
        return openChat(room);
    }
    // PlanEndCopy: the same question from the plan's page and from a swiped row.
    const confirmEnd = (p,key) => confirmSheet({
        title:key === "leave" ? "Can't make it?" : "Cancel this plan?",
        message:key === "leave" ? "You stay in the chat."
            : p.status === "pending" ? "It just ends. Nobody's told why." : "Everyone in the chat sees it was cancelled. The chat stays.",
        confirmLabel:key === "leave" ? "I can't make it" : "Cancel plan",cancelLabel:"Keep it",destructive:true});
    // PlansListModel.perform: a swiped row leaves the list once the server
    // agrees. A plan that was already over has nothing left to end.
    async function endRow(s,key,id) {
        const p = s.plans?.find(row=>row.id === id);
        if (!p || rowAction(p) !== key || !await confirmEnd(p,key) || !valid(s)) return;
        s.planId = id;
        try { await write(s,planPath(id,"/"+key)); }
        catch (error) {
            if (!valid(s)) return;
            if (!["plan_unavailable","plan_not_found"].includes(error?.detail?.code)) return notice(s,userMessage(error,"That didn't go through. Try again."));
        }
        notice(s,"");
        s.plans = s.plans.filter(row=>row.id !== id);
        const section = screen.querySelector(".pl-plans");
        if (section) section.innerHTML = planRows(s.plans,s.user);
    }
    async function end(s,key) {
        const p = s.plan;
        // Not now is one private tap; ending or leaving a plan asks first.
        if (key !== "pass" && !await confirmEnd(p,key)) return;
        if (s.fromStrip) {
            if (!valid(s)) return;
            const index = friendCards(s.strip.plans,p.organizer.user_id).indexOf(p);
            if (index < 0) return afterRemoval(s,0);
            try { await write(s,"whos-down/"+encode(s.planId)+"/hide"); }
            catch (error) {
                if (error.status !== 404 || !valid(s)) throw error;
                getDiscovery()?.invalidate();
                s.changed = true;
            }
            s.strip.plans = s.strip.plans.filter(c=>c.plan_id !== s.planId);
            showToast("Hidden. They won't know.");
            return afterRemoval(s,index);
        }
        await write(s,planPath(s.planId,"/"+key));
        s.cardReview?.reconcile(null);
        if (s.linkPlanId === s.planId) return reset(false);
        return list(s);
    }
    async function school(s,remove) {
        const a = s.album;
        if (!isMember(a) || (remove && !(a.role === "organizer" && a.school_card_post_id))) return;
        const show = !a.show_on_school;
        const title = remove ? "Take this Hangout off School?" : show ? "Show my pics on School?" : "Take my pics off School?";
        const message = remove ? "This permanently removes the card from the School feed. The pics stay in the Hangout." : show
            ? "Your school sees them on the Hangout card once they're checked. Where stays private." : "Your pics stay in the Hangout.";
        if (!await confirmSheet({title,message,confirmLabel:remove ? "Take down" : show ? "Show" : "Take off",destructive:remove})) return;
        await write(s,planPath(a.plan_id,remove ? "/school-card" : "/school-choice"),remove ? "DELETE" : "PUT",remove ? undefined : {show});
        s.loading = () => showAlbum(s,a.plan_id);
        return s.loading();
    }
    async function safetyMenu(s,photoOwner) {
        const safety = await import("../safety/index.js");
        if (!valid(s)) return;
        const p = s.plan;
        const people = photoOwner ? [photoOwner] : s.fromStrip ? [p.organizer] : safetyPeople(p,s.user);
        if (!people.length || people.some(person=>!person?.user_id || person.user_id === s.user)) return;
        const signal = s.abort.signal;
        const rows = [];
        const names = people.map(shortName);
        if (names.length === 2 && names[0].toLowerCase() === names[1].toLowerCase()) {
            names[0] += " (organizer)";
            names[1] += " (inviter)";
        }
        // On a pending invite the server identifies a different asker.
        // After acceptance it can omit the asker but still return that
        // person's mute state. Never assign it to the organizer by default.
        const inviter = photoOwner ? null : s.fromStrip ? p.organizer :
            p.invited_by || (actions(p).answer ? p.organizer : null);
        const inviterIndex = people.findIndex(person=>person.user_id === inviter?.user_id);
        const muted = s.fromStrip ? p?.organizer_muted : p?.asker_muted;
        const canMute = inviterIndex >= 0 && typeof muted === "boolean";
        if (canMute) rows.push({value:"mute",label:(muted ? "Unmute" : "Mute")+" plans from "+names[inviterIndex]});
        for (const [i,name] of names.entries()) {
            const suffix = people.length === 1 ? "" : " "+name;
            rows.push({value:i ? "report-inviter" : "report",label:PERSON_SAFETY_COPY.report+suffix,icon:"flag-line"},
                {value:i ? "block-inviter" : "block",label:PERSON_SAFETY_COPY.block+suffix,icon:"block-line",destructive:true});
        }
        const choice = await safety.actionSheet({signal,title:names.length === 1 ? names[0] : "More",actions:rows});
        if (!valid(s) || !choice) return;
        if (choice === "mute") {
            if (!canMute || p !== s.plan) return;
            await write(s,"plan-mutes/"+encode(inviter.user_id),muted ? "DELETE" : "PUT");
            if (!s.fromStrip) return list(s);
            for (const card of s.strip.plans) if (card.organizer.user_id === inviter.user_id) card.organizer_muted = !muted;
            return returnToPlan(s);
        }
        const index = choice.endsWith("-inviter") ? 1 : 0;
        const who = people[index], firstName = names[index];
        if (choice.startsWith("report")) {
            if (!await safety.reportPerson({api:s.api,signal,viewerId:s.user,reportedUserId:who.user_id,firstName,
                photosEnabled:getConfig()?.enable_report_photos === true,userMessage})) return;
        } else if (choice.startsWith("block")) {
            if (!await confirmBlock(firstName,{signal}) || !valid(s)) return;
            await s.api.blockUser(s.user,who.user_id);
        } else return;
        if (valid(s)) reset(false);
    }

    // A separate share tap keeps the user gesture alive on iPhone Safari.
    // The server authors the share payload and omits place, names and note.
    async function link(s,revoke) {
        if (revoke && !await confirmSheet({title:"Reset the invite link?",message:"The old link stops working. Anyone who already joined stays in.",confirmLabel:"Reset link",destructive:true})) return;
        const result = await write(s,planPath(s.planId,"/invite-link"),"POST",{reset:revoke});
        if (!valid(s)) return;
        s.link = result;
        paint(s,"Share invite link",`<p class="pl-title" aria-hidden="true">Share invite link</p><section class="pl-card"><h3>${esc(result.text)}</h3>
            <p>Friends of anyone in the plan can join from it.</p></section>
            ${navigator.share ? action("share","Share link","pl-primary") : ""}
            ${navigator.clipboard?.writeText ? action("copy","Copy link","pl-secondary") : ""}
            <input readonly aria-label="Invite link" value="${esc(result.url)}">
            ${action("revoke","Reset link","pl-quiet pl-danger")}`,() => s.draft?.planId ? drawPeople(s) : returnToPlan(s));
    }
    async function click(s,key,id) {
        switch (key) {
        case "retry": s.loading = s.retry; return s.retry();
        case "row-cancel": case "row-leave": return endRow(s,key.slice(4),id);
        case "more-history": return history(s,true);
        case "plan": {
            // A row of the list goes to the plan's chat once it has one.
            const row = s.plans?.find(p=>p.id === id);
            if (screen.querySelector(".pl-history") && row?.chat_id && actions(row).manage) {
                reset();
                return openChat(row.chat_id);
            }
            return showPlan(s,id);
        }
        case "friend": {
            const card = s.strip?.plans.find(p => p.plan_id === id);
            if (card) return showPlan(s,id,card);
            return;
        }
        case "previous-plan": case "next-plan": return pageFriend(s,key === "next-plan" ? 1 : -1);
        case "swap-photo": {
            const photo = screen.querySelector(".pl-friend-photo");
            return photo.prepend(photo.lastElementChild);
        }
        case "hangout": return showAlbum(s,id);
        case "more-album": return showAlbum(s,s.album.plan_id,true);
        case "photo": {
            // From the plan's own page the full page comes first, for its cursor.
            const at = media(s.album).findIndex(pic => pic.item_id === id);
            return at < 0 ? undefined : viewPic(s,at);
        }
        case "prev": case "next": return pagePic(s,key === "prev" ? -1 : 1);
        case "plan-later":
            stopCamera(s);
            chooseShot(s.draft,null);
            return edit(s);
        case "shot": return shoot(s);
        case "audience":
            if (!s.draft.peopleLoaded) return people(s,s.draft,false,true);
            s.draft.showAudience = !s.draft.showAudience;
            return edit(s,true);
        case "more-audience": return people(s,s.draft,true,true);
        case "ping":
            s.draft.showPing = !s.draft.showPing;
            return s.draft.peopleLoaded ? edit(s,true) : people(s,s.draft);
        case "place": return setPlace(s,id);
        case "clear-place": return setPlace(s,"");
        case "next-step": return step(s,"when");
        case "done": return reset(false);
        case "got-it":
            try { localStorage.setItem(introKey(s),"1"); } catch { /* Shows again next time. */ }
            s.draft.intro = false;
            return drawPeople(s,true);
        case "take": case "library": return screen.querySelector(`[name="${key}"]`).click();
        case "send-media": return sendMedia(s);
        case "share-school":
            if (s.draft?.schoolChoice?.enabled) {
                s.draft.school = !s.draft.school;
                screen.querySelector("[name=school]").setAttribute("aria-checked",String(s.draft.school));
            }
            return;
        case "school": case "remove": return school(s,key === "remove");
        case "compose": return compose(s);
        case "safety": return safetyMenu(s);
        case "photo-safety": {
            const photo = media(s.album)[s.index];
            return photo && !photo.mine ? safetyMenu(s,photo) : undefined;
        }
        case "link": case "revoke": return link(s,key === "revoke");
        case "copy": await navigator.clipboard.writeText(s.link.url); return notice(s,"Link copied");
        case "share":
            try { await navigator.share({text:s.link.text,url:s.link.url}); }
            catch (error) { if (error?.name !== "AbortError") throw error; }
            return;
        case "invite": return compose(s,{planId:s.planId});
        case "more-people": return people(s,s.draft,true);
        case "pick": return pick(s,id);
        case "contact-text": return void s.draft?.contacts?.text(id);
        case "edit": return edit(s);
        case "activity": case "kind": return select(s,key,id);
        case "send": case "send-invite": return send(s);
        case "accept": return answer(s);
        case "pass": case "cancel": case "leave": return end(s,key);
        case "another": return change(s,"time",true);
        case "time": case "where": return change(s,key);
        case "save": return save(s);
        case "use-time": case "use-where": return update(s,key.slice(4),"PUT",{suggestion_id:id});
        case "chat": {
            const room = s.room;
            if (!room) return;
            reset();
            return openChat(room);
        }
        }
    }
    function closeDiscovery() {
        if (session && (session.readingList || (!session.draft && (session.plans || session.strip || session.down)))) reset(false);
    }
    return {open,reset,sync,closeDiscovery};
}
