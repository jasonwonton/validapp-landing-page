// Profile corrections and graduation have different cooldowns. A move is
// irreversible, even when the response was lost, and must never be replayed.
import { fetchSchoolKind, fetchMajorCatalog } from "../signup/api.js";
import { COPY, collegeYearOptions, matchMajors, usableCatalog } from "../signup/model.js";
import { gradeOptionsMarkup, majorListMarkup } from "../signup/view.js";
import { sendRequest } from "../friends/api.js";
import { escapeChatHTML as esc, safeMediaURL } from "../chat/models.js";
import { userMessage } from "../user-message.js";
import { uiIcon } from "../ui-icons-more.js";

const action = (key,text,style = "primary-button") => `<button type="button" class="${style}" data-grad="${key}">${esc(text)}</button>`;
const candidate = p => p?.school_id && !p.past_school_id && (p.is_graduated === true || p.grade?.startsWith("Senior"));
const schoolUnavailable = "Couldn't check that school. Please try again.";
const moveFailed = "Couldn't move you to that school. Please try again.";
const postponed = new Set();
let styles;
function stylesheet() {
    return styles ||= new Promise((resolve,reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./graduation.css",import.meta.url).href;
        link.onload = resolve;
        link.onerror = () => { link.remove(); styles = null; reject(new Error()); };
        document.head.append(link);
    });
}

export function createGraduation({api,state,$,current,profileRedesign,friendsMayShow,busy,changed,renderProfilePanel,renderProfileGradeOptions,writeAppCache,appCacheKey,refreshFriends,refreshChats}) {
    const viewer = api.user.id, prefix = "/users/"+encodeURIComponent(viewer);
    const dismissed = "valid:graduation.declined."+viewer.toLowerCase();
    let closed = false, active, timer, selection = 0, pending = 0, revision = 0;
    const kinds = new Map();
    const alive = () => !closed && current() && state.profile?.user_id === viewer;
    const enabled = () => alive() && profileRedesign() && !api.user.deletion_requested_at;
    const live = flow => alive() && active === flow && flow.dialog.open;
    const valid = flow => enabled() && live(flow) && (flow.step !== "classmates" || friendsMayShow());
    const request = (path,options) => api.request(path,options);
    const rows = () => $("#profileEditorHub .profile-editor-rows");
    const removeRows = () => rows()?.querySelectorAll("[data-college]").forEach(el => el.remove());

    function kind(id) {
        if (!id) return null;
        if (!kinds.has(id)) {
            const check = fetchSchoolKind(request,id).then(data => {
                if (String(data.school_id) !== String(id) || typeof data.is_college !== "boolean") throw new Error();
                return data.is_college;
            }).catch(() => { kinds.delete(id); return null; });
            kinds.set(id,check);
            if (kinds.size > 8) kinds.delete(kinds.keys().next().value);
        }
        return kinds.get(id);
    }

    function reset() {
        closed = true;
        clearTimeout(timer);
        document.removeEventListener("visibilitychange",prompt);
        removeRows();
        pending++;
        active?.dialog.close();
        active = null;
    }
    function sync() {
        if (!friendsMayShow()) {
            rows()?.querySelector("[data-college=classmates]")?.remove();
            if (active?.step === "classmates") active.dialog.close();
        }
        if (enabled()) return;
        clearTimeout(timer);
        pending++;
        if (!active?.saving) active?.dialog.close();
        removeRows();
    }
    function prompt() {
        clearTimeout(timer);
        const p = state.profile;
        if (!enabled() || !candidate(p) || !p.is_graduated || postponed.has(viewer)) return;
        try { if (localStorage.getItem(dismissed)) return; } catch {}
        document.addEventListener("visibilitychange",prompt);
        if (document.hidden) return;
        timer = setTimeout(async () => {
            if (!enabled() || document.hidden || postponed.has(viewer) || p.school_id !== state.profile.school_id) return;
            if (await kind(p.school_id) !== false || !enabled()) return;
            if (busy() || $(".chat-room-screen:not(.hidden)") || active) {
                timer = setTimeout(prompt,1000);
                return;
            }
            void open("prompt");
        },1000);
    }

    async function hub() {
        const p = state.profile, draft = state.profileDraft;
        removeRows();
        if (!enabled() || !draft || !p.school_id) return;
        // A billing refresh can repaint this sheet. A failed read stays
        // failed until an explicit retry or a new edit session.
        const college = draft.graduationKind === null && draft.school_id === p.school_id ? null : await kind(p.school_id);
        if (!enabled() || draft !== state.profileDraft || state.profile.school_id !== p.school_id || !$("#profileDialog").open) return;
        if (draft.school_id === p.school_id) {
            draft.graduationKind = college;
            draft.collegeYears = college ? collegeYearOptions() : null;
            if (state.profileEditor === "grade") renderProfileGradeOptions();
        }
        removeRows();
        function row(key,title,detail) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "profile-editor-row";
            button.dataset.college = key;
            button.disabled = !!changed();
            button.innerHTML = `<span class="profile-editor-row-icon"><img src="../assets/app/profile-graduation-cap.svg" alt=""></span>
                <span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${uiIcon("next")}`;
            button.onclick = () => { if (!changed()) void open(key); };
            rows().append(button);
        }
        if (college === false && candidate(p)) row("school","Moving to college?","Pick your college and keep your chats.");
        if (college) row("major","Major",p.major_label || "Not set");
        if (p.past_school_id && friendsMayShow()) row("classmates","Add old classmates",p.past_school_name || "");
    }

    // The standard correction endpoint can also move a graduate. Never
    // commit that change without the same dedicated explanation and consent.
    async function select(school,draft) {
        if (!alive() || draft !== state.profileDraft || !$("#profileDialog").open) return false;
        if (!enabled() && !candidate(state.profile)) return true;
        const turn = ++selection, p = state.profile;
        const [target,source] = await Promise.all([kind(school.id),candidate(p) ? kind(p.school_id) : null]);
        if (!alive() || turn !== selection || draft !== state.profileDraft || state.profileEditor !== "school"
            || !$("#profileDialog").open || state.profile.school_id !== p.school_id) return false;
        let error;
        if (target == null || (candidate(p) && source == null)) error = schoolUnavailable;
        else if (target && candidate(p) && !source) {
            if (!enabled()) error = "Moving to college is unavailable.";
            else if (changed()) error = "Save or discard your other edits before moving to college.";
            else { void open("year",school); return false; }
        } else if (!target && (p.is_graduated || p.past_school_id)) error = "Graduates can only change to a college.";
        if (error) { $("#profileSchoolStatus").textContent = error; return false; }
        draft.graduationKind = target;
        draft.collegeYears = target ? collegeYearOptions() : null;
        return true;
    }

    function grades() {
        const draft = state.profileDraft;
        if (draft?.graduationKind == null) {
            const failed = draft?.graduationKind === null;
            $("#profileGradeHint").textContent = failed ? schoolUnavailable : COPY.checkingSchool;
            if (failed) {
                const retry = document.createElement("button");
                retry.type = "button";
                retry.className = "secondary-button";
                retry.textContent = COPY.tryAgain;
                retry.onclick = () => { draft.graduationKind = undefined; renderProfileGradeOptions(); void hub(); };
                $("#profileGradeOptions").append(retry);
            }
            return true;
        }
        if (!draft.collegeYears) return false;
        $("#profileGradeHint").textContent = COPY.collegeTitle;
        $("#profileGradeOptions").innerHTML = gradeOptionsMarkup(draft.collegeYears,draft.grade).replaceAll("data-signup-grade=","data-profile-grade=");
        return true;
    }

    async function open(start,school) {
        if (!enabled() || active || (start === "classmates" && !friendsMayShow())) return;
        const p = state.profile, turn = ++pending, draft = state.profileDraft;
        try { await stylesheet(); }
        catch { if (enabled() && $("#profileDialog").open) $("#profileEditStatus").textContent = "Couldn't load. Try again."; return; }
        if (!enabled() || active || turn !== pending || p.school_id !== state.profile.school_id) return;
        if (start === "classmates" && !friendsMayShow()) return;
        if (start === "prompt") {
            if (busy() || $(".chat-room-screen:not(.hidden)") || document.hidden || !state.profile.is_graduated || !candidate(state.profile)) return;
        } else if (!$("#profileDialog").open || draft !== state.profileDraft || changed()) return;
        const dialog = document.createElement("dialog");
        dialog.id = "graduationDialog";
        dialog.className = "modal college-flow";
        dialog.setAttribute("aria-labelledby","collegeTitle");
        document.body.append(dialog);
        const f = active = {dialog, start, school, old:p.past_school_name || p.school_name, before:p.school_id,
            editing:start === "major", major:start === "major" ? p.major : null, abort:new AbortController()};
        postponed.add(viewer);
        dialog.addEventListener("cancel",e => { if (f.saving) e.preventDefault(); });
        dialog.addEventListener("close",() => {
            f.abort.abort();
            dialog.remove();
            if (active !== f) return;
            active = null;
            // All school-owned surfaces (including deferred Play and Stories
            // modules) start with fresh state after this one-time transition.
            if (!f.moved || !alive()) return;
            const reload = () => {
                if (!alive()) return;
                clearSchoolCache();
                location.reload();
            };
            // The shared close listener pops this sheet's history entry.
            // A reload before that traversal completes can be cancelled.
            if (history.state?.sheet === dialog.id) window.addEventListener("popstate",reload,{once:true});
            else reload();
        },{once:true});
        dialog.addEventListener("click",event => {
            const button = event.target.closest("button");
            if (button && valid(f) && !f.saving && !button.disabled) void click(f,button);
        });
        dialog.addEventListener("input",event => {
            if (event.target.name === "majors") majors(f);
            if (event.target.name === "query") {
                f.lookup++;
                f.schools = [];
                schools(f);
            }
        });
        dialog.addEventListener("submit",event => { event.preventDefault(); if (valid(f)) void lookup(f); });
        dialog.showModal();
        show(f,start);
    }

    const find = (f,key) => f.dialog.querySelector(key);
    const message = (f,text) => { if (valid(f)) find(f,"[role=alert]").textContent = text; };
    function draw(f,title,body,footer = "",back = "") {
        const d = f.dialog;
        f.back = back;
        d.innerHTML = `<header class="profile-editor-heading">
            ${back ? '<button type="button" data-grad="back" aria-label="Back">'+uiIcon("back")+'</button>' : "<span></span>"}
            <h2 id="collegeTitle" tabindex="-1">${esc(title)}</h2>
            ${action("close",f.step === "classmates" ? "Done" : "Cancel","profile-editor-cancel")}
        </header><div class="college-body">${body}</div>
        <footer><p role="alert"></p>${footer}</footer>`;
        find(f,"h2").focus({preventScroll:true});
    }
    function show(f,step) {
        if (!valid(f)) return;
        f.step = step;
        f.lookup = (f.lookup || 0) + 1;
        switch (step) {
        case "prompt":
            draw(f,"Congrats, grad",'<img class="college-cap" src="../assets/app/profile-graduation-cap.svg" alt=""><h3>Heading to college?</h3>',
                action("school","Pick my college")+action("decline","Not now","secondary-button"));
            break;
        case "school":
            f.schools = [];
            draw(f,"Pick my college",`<form><label>School, city, or ZIP<input name="query" type="search" maxlength="80" autocomplete="off"></label>
                <button type="submit" class="secondary-button">Show schools</button></form>
                <div class="college-list"></div>`,action("add","Can't find your school?","secondary-button"));
            break;
        case "add":
            draw(f,"Add school",`<label>School name<input name="schoolName" maxlength="100"></label>
                <label>City<input name="city" maxlength="80"></label>
                <label>State<input name="state" maxlength="2" autocapitalize="characters"></label>`,action("resolve","Add school"),"school");
            break;
        case "year":
            draw(f,"College year",`<h3>${COPY.collegeTitle}</h3><p>${esc(f.school.name)}</p><div class="signup-grade-options">
                ${gradeOptionsMarkup(collegeYearOptions(),f.grade)}</div>`,action("major","Continue"),"school");
            find(f,"[data-grad=major]").disabled = !f.grade;
            break;
        case "major":
            draw(f,"Major",`<h3>${COPY.majorTitle}</h3><input type="search" name="majors" placeholder="${COPY.searchMajors}" aria-label="${COPY.searchMajors}">
                <div class="college-list"></div>`,action("continue","Continue")+action("skip",f.editing ? "Not set" : "Skip","secondary-button"),f.editing ? "" : "year");
            void catalog(f);
            break;
        case "confirm": {
            const label = f.catalog?.majors.find(m => m.key === f.major)?.label;
            draw(f,"Review",`<h3>Move to ${esc(f.school.name)}?</h3><p>${esc([f.grade.split(" (")[0],label].filter(Boolean).join(" · "))}</p>
                <p>You'll leave ${esc(f.old)}'s Play, Stories and feed. Your chats stay. You'll show as a ${esc(f.old)} alum.</p>`,
                action("move","Move to college"),"major");
            break;
        }
        case "classmates":
            draw(f,"Add old classmates",`<p>Stay close with people from ${esc(f.old)}.</p><div class="college-list" aria-live="polite">Loading…</div>`);
            void classmates(f);
        }
    }

    async function lookup(f) {
        const query = find(f,"[name=query]").value.trim();
        if (query.length < 2) return message(f,"Enter at least 2 characters.");
        const turn = ++f.lookup;
        message(f,"Loading…");
        try {
            const data = /^\d{5}$/.test(query) ? await api.getNearbySchools(query,50)
                : await request("/highschools/search?q="+encodeURIComponent(query),{auth:false});
            if (!valid(f) || f.step !== "school" || f.lookup !== turn) return;
            // Search results lack a kind. Rank likely colleges first as on
            // iOS and ask the server once on selection, never once per row.
            const rank = s => s.is_college || /\b(college|university|institute|polytechnic|conservatory|seminary)\b/i.test(s.name) ? 1 : 0;
            f.schools = (data.schools || []).filter(s => s.id !== f.before && s.is_college !== false)
                .sort((a,b) => rank(b)-rank(a));
            schools(f);
            message(f,f.schools.length ? "" : "No schools found.");
        } catch {
            if (f.step === "school" && f.lookup === turn) message(f,"Couldn't load schools.");
        }
    }
    function schools(f) {
        find(f,".college-list").innerHTML = f.schools.map(s =>
            `<button type="button" data-school="${esc(s.id)}"><strong>${esc(s.name)}</strong><small>${esc([s.city,s.state].filter(Boolean).join(", "))}</small></button>`).join("");
    }
    async function pick(f,target) {
        if (!target?.id) return message(f,schoolUnavailable);
        const turn = ++f.lookup;
        message(f,COPY.checkingSchool);
        const college = await kind(target.id);
        if (!valid(f) || f.lookup !== turn) return;
        if (!college) return message(f,college === false ? "Pick a college or university" : schoolUnavailable);
        f.school = target;
        show(f,"year");
    }
    async function resolve(f) {
        const field = name => find(f,"[name="+name+"]").value.trim();
        const school_name = field("schoolName"), city = field("city"), state = field("state").toUpperCase();
        if (!school_name || !city || !/^[A-Z]{2}$/.test(state)) return message(f,"Enter the school name, city, and 2-letter state.");
        lock(f,true);
        try {
            const response = await api.resolveSchool({school_name,city,state});
            if (valid(f)) await pick(f,response.school);
        } catch (error) { message(f,userMessage(error,"Could not use that school.")); }
        finally { lock(f,false); }
    }
    async function catalog(f) {
        majors(f,"loading");
        try {
            f.catalog ||= usableCatalog(await fetchMajorCatalog(request));
            majors(f,f.catalog ? "ready" : "failed");
        } catch { majors(f,"failed"); }
    }
    function majors(f,phase = f.catalog ? "ready" : "loading") {
        if (!valid(f) || f.step !== "major") return;
        const majors = matchMajors(f.catalog,find(f,"[name=majors]").value);
        find(f,".college-list").innerHTML = majorListMarkup({phase,majors,selected:f.major,copy:COPY});
        find(f,"[data-grad=continue]").disabled = !f.catalog?.majors.some(m => m.key === f.major);
    }
    const write = (path,body,method) => request(prefix+path,{method,body:JSON.stringify(body)});
    function lock(f,saving) {
        f.saving = saving;
        f.dialog.setAttribute("aria-busy",String(saving));
        f.dialog.inert = saving;
        if (!saving && live(f) && !enabled()) f.dialog.close();
    }
    function clearSchoolCache() {
        // The logout helper also clears blocks, poll choices and the session
        // hint. All of those must still apply at the new school.
        for (const name of ["feed-personal","classmates","contact-classmates"]) {
            try { localStorage.removeItem(appCacheKey(name)); } catch {}
        }
    }
    function apply(profile) {
        revision++;
        state.profile = profile;
        writeAppCache("profile",profile);
        renderProfilePanel();
    }

    async function saveMajor(f) {
        lock(f,true);
        try {
            const profile = await write("/major",{major:f.major},"PUT");
            if (!live(f)) return;
            if (profile.user_id !== viewer || profile.school_id !== f.before) throw new Error();
            apply(profile);
            void hub();
            f.dialog.close();
        } catch (error) { message(f,userMessage(error,"Couldn't save your major.")); }
        finally { lock(f,false); }
    }

    // Keep a missing reply separate from a refusal. A later attempt checks
    // the profile before it can repeat even a user-confirmed POST.
    let uncertain = false;
    async function move(f) {
        if (!candidate(state.profile) || state.profile.school_id !== f.before || f.moved) return;
        lock(f,true);
        try {
            let profile;
            if (!uncertain) {
                try {
                    profile = await write("/school-move",{school_id:f.school.id,grade:f.grade,major:f.major},"POST");
                } catch (error) {
                    if (!live(f)) return;
                    if (error.status >= 400 && error.status < 500 && error.status !== 408) {
                        return message(f,userMessage(error,moveFailed));
                    }
                    uncertain = true;
                }
            }
            if (!live(f)) return;
            if (uncertain) profile = await api.getProfile(viewer);
            if (!live(f)) return;
            if (profile?.user_id !== viewer) throw new Error();
            uncertain = false;
            if (profile.past_school_id !== f.before || profile.school_id !== f.school.id) {
                if (profile.past_school_id || profile.school_id !== f.before) {
                    clearSchoolCache();
                    location.reload();
                } else {
                    find(f,"[data-grad=move]").textContent = "Move to college";
                    message(f,moveFailed);
                }
                return;
            }
            f.moved = true;
            f.old = profile.past_school_name || f.old;
            clearSchoolCache();
            state.classmateDirectory = state.activeClassmatesThisWeek = state.targetedBoostClassmates = null;
            state.classmates = [];
            state.firstFeedPage = null;
            state.feedGeneration++;
            apply(profile);
            if (!enabled() || !friendsMayShow()) f.dialog.close();
            else show(f,"classmates");
        } catch {
            if (!live(f)) return;
            uncertain = true;
            find(f,"[data-grad=move]").textContent = "Check again";
            message(f,"Couldn't check your move. Check your connection and try again.");
        } finally { lock(f,false); }
    }

    async function classmates(f) {
        if (!valid(f) || !friendsMayShow()) return;
        const list = find(f,".college-list");
        list.textContent = "Loading…";
        try {
            const data = await request(prefix+"/people/past-classmates",{signal:f.abort.signal});
            if (!valid(f)) return;
            if (data.past_school_id !== state.profile.past_school_id) throw new Error();
            f.people = data.people.filter(p => p?.user_id && p.user_id !== viewer).slice(0,50);
            list.innerHTML = f.people.map((p,i) => {
                const name = p.name || [p.first_name,p.last_name].filter(Boolean).join(" ") || p.username;
                const follows = p.relation === "none" || p.relation === "added_you";
                const image = safeMediaURL(p.profile_picture_url,api);
                const face = image ? `<img src="${esc(image)}" alt="">` : esc([...(name || "")][0] || "");
                return `<div class="college-person"><span class="college-face" aria-hidden="true">${face}</span><span>${esc(name)}
                    <small>${esc([p.school_name,p.grade].filter(Boolean).join(" · "))}</small></span>
                    ${follows ? `<button type="button" class="secondary-button" data-follow="${i}">${p.relation === "added_you" ? "Follow back" : "Follow"}</button>`
                        : p.relation === "requested" ? "<small>Requested</small>" : ""}</div>`;
            }).join("") || "No old classmates on Valid yet.";
        } catch {
            if (valid(f)) list.innerHTML = "<p>Couldn't load your old classmates.</p>"+action("retry",COPY.tryAgain);
        }
    }
    async function follow(f,button) {
        const person = f.people[Number(button.dataset.follow)];
        if (!person || !friendsMayShow()) return;
        button.disabled = true;
        try {
            const result = await sendRequest(request,viewer,person.user_id);
            if (!valid(f)) return;
            const label = document.createElement("small");
            label.textContent = result.relation === "added" ? "Friends" : "Requested";
            button.replaceWith(label);
            void Promise.resolve(refreshFriends()).catch(() => {});
            if (result.chat_id) void Promise.resolve(refreshChats()).catch(() => {});
        } catch (error) {
            button.disabled = false;
            message(f,userMessage(error,"Couldn't send that request. Please try again."));
        }
    }
    async function click(f,button) {
        message(f,"");
        const {grad,school,signupGrade,signupMajor,follow:index} = button.dataset;
        if (school) return pick(f,f.schools.find(s => String(s.id) === school));
        if (signupGrade) { f.grade = signupGrade; return show(f,"year"); }
        if (signupMajor) { f.major = signupMajor; return majors(f); }
        if (button.hasAttribute("data-signup-majors-retry")) return catalog(f);
        if (index != null) return follow(f,button);
        switch (grad) {
        case "close": return f.dialog.close();
        case "decline":
            try { localStorage.setItem(dismissed,"1"); } catch {}
            return f.dialog.close();
        case "back": return show(f,f.back);
        case "add": case "school": case "major": return show(f,grad);
        case "resolve": return resolve(f);
        case "skip": case "continue":
            if (grad === "skip") f.major = null;
            return f.editing ? saveMajor(f) : show(f,"confirm");
        case "move": return move(f);
        case "retry": return classmates(f);
        }
    }
    return {hub,grades,select,prompt,reset,sync,get revision() { return revision; }};
}
