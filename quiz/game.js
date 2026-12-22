import {crest} from './identity.js';
// Shared by the public link and the authenticated PWA. Only the server grades an answer.
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const btn = (id, text, type = '') => `<button type="button" data-action="${id}" class="${type}">${esc(text)}</button>`;
const flag = (code, label) => `<img class="sq-flag" alt="${esc(label)}" src="/api/v1/school-quiz/flags/${esc(code)}.png">`;
const mark = (school, fallback) => {
    const src = school?.logo;
    if (!school?.name) return `<span class="sq-mark">${esc(fallback)}</span>`;
    const {base,trim,letters,path,star} = crest(school.name);
    return `<span class="sq-mark"><svg aria-hidden="true" viewBox="0 0 100 100">
        <path d="${path}" fill="${base}" stroke="#14152a" stroke-width="5"/>
        <path d="${path}" fill="none" stroke="${trim}" stroke-width="4" transform="translate(8 8) scale(.84)"/>
        <path d="${star}" fill="${trim}"/>
        <text x="50" y="60" font-size="39" fill="${trim}" text-anchor="middle">${esc(letters)}</text></svg>
        ${src && /^(https:\/\/|\/[^/])/.test(src) ? `<img src="${esc(src)}" alt="">` : ''}</span>`;
};
const nativeEntry = 'https://api.validappcdn.com/api/v1/school-quiz/open';
const logo = '<img width="88" height="88" alt="" src="/quiz/brain.svg">';
const tabs = (items, selected) => `<div class="sq-tabs segmented-control">${Object.entries(items).map(([id,label]) =>
    `<button class="segment${selected===id?' active':''}" data-action="${id}" aria-pressed="${selected===id}">${label}</button>`).join('')}</div>`;

export function mount(root, {request, member = false, photo, close, profile, destination = 'home', challenge: memberChallenge}) {
    let timer, clock, rivalTimer, generation = 0, last, active, schools = [], scope = 'school', board;
    const code = member ? memberChallenge : new URL(location.href).searchParams.get('c');
    const challenge = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(code) ? code : null;
    const appleGuest = !member && /iPhone|iPad|iPod/i.test(navigator.userAgent);
    // A return to web play suppresses the entry prompt, but rankings are a separate destination.
    const offerApp = appleGuest && new URL(location.href).searchParams.get('web') !== '1';
    const signupLink = '<a class="sq-main" data-quiz-rankings href="/app/?signup=1&quiz=rankings">Open Valid</a>';
    const endpoint = '/school-quiz/' + (member ? 'play' : 'guest');
    const post = body => request(endpoint, {
        method:'POST',body:JSON.stringify(body),
        headers:body.op==='join'?{'X-Easter-Egg-Features':'school-quiz-cpu-elo-v1'}:{}
    });
    const cancelRequests = () => { clearTimeout(timer); clearTimeout(rivalTimer); generation++; };
    const stopClock = () => { clearInterval(clock?.ticker); clock = null; };
    let storyURL, previewingClassmates=false;
    const stop = () => {
        cancelRequests();
        stopClock();
        if(storyURL)URL.revokeObjectURL(storyURL);
        storyURL=null;
        previewingClassmates=false;
    };
    const later = (fn, ms) => { timer = setTimeout(fn, ms); };
    const head = title => `<header>${esc(title)}${member || title !== 'Smartest School' ?
        '<button type="button" data-action="close" aria-label="Close">×</button>' : ''}</header>`;
    const screen = (title, body) => {
        stopClock();
        root.innerHTML = head(title) + `<section class="sq-panel">${body}</section>`;
        root.scrollTop = 0;
    };
    const home = () => {
        stop();
        screen('Smartest School', `<div class="sq-center sq-hero"><div class="sq-emblem">${logo}</div>
            <h1>${challenge ? 'Beat my score' : 'Which school is the smartest?'}</h1>
            ${challenge ? '' : `<p class="sq-pitch">Represent your school in Trivia!</p>`}</div>
            ${challenge && !member ? '' : '<div class="sq-current"></div>'}
            <small>5 questions · 10 seconds each</small>
            ${btn('join',challenge ? 'Play challenge' : 'Play 1v1','sq-main')}
            ${member && !challenge ? btn('board','Rankings') : ''}`);
        if (challenge && !offerApp && !member) return;
        const token = generation;
        const current = root.querySelector('.sq-current');
        post(member && challenge ? {op:'rating',challenge} : {op:'rating'}).then(data=>{
            if (generation !== token) return;
            if (member && challenge && data.challenger?.name?.trim()) {
                const hero = root.querySelector('.sq-hero');
                hero.querySelector('h1').textContent = 'Beat ' + data.challenger.name.trim() + '’s score';
                if (data.challenger.profile_picture_url) {
                    hero.querySelector('.sq-emblem').outerHTML = avatar(data.challenger);
                }
            }
            if (offerApp && data.app_links) {
                const link = document.createElement('a');
                link.href = nativeEntry + (challenge ? '?c=' + challenge : '');
                link.textContent = 'Open Valid';
                root.querySelector('.sq-panel').append(link);
            }
            if (!current || !Number.isInteger(data.rating)) return;
            current.textContent = (member ? 'Your Elo ' : 'Guest Elo ') + data.rating;
            if (member && challenge && data.challenger?.name?.trim() && Number.isInteger(data.challenger.rating)) {
                current.textContent += ' · ' + data.challenger.name.trim() + '’s Elo ' + data.challenger.rating;
            }
        }).catch(()=>{ /* Play remains available if the optional rating read fails. */ });
    };
    function error(err, retry) {
        if (err.status === 409) {
            screen('Smartest School','<div class="sq-center"><h2>Match in progress</h2></div>'+btn('again','Resume match','sq-main'));
            return;
        }
        const missing = err.status === 404;
        if (missing && retry==='sync') retry='again';
        screen('Smartest School',`<div class="sq-center"><h2>${missing ? 'Quiz unavailable' :
            err.status === 403 ? 'Join a school to play' : 'Couldn’t connect'}</h2></div>` +
            (missing && challenge ? btn('again','New match','sq-main') : btn(retry,'Try again','sq-main')));
    }
    function avatar(person) {
        const url = person?.profile_picture_url;
        const image = member && photo && /^(https:\/\/|\/[^/])/.test(url) ?
            photo(url,{initials:person.name?.slice(0,1)}) : '';
        return `<span class="sq-avatar" aria-hidden="true">${image}</span>`;
    }
    function contestant(person, school, fallback, elo, award) {
        const gender = {male:'Boy',female:'Girl','non-binary':'Non-binary'}[person?.gender];
        const grade = person?.grade;
        const year = Number.isInteger(grade) && grade >= 6 && grade <= 12 ? grade+'th' : '';
        const label = fallback === 'You' ? fallback : [gender,year].filter(Boolean).join(' · ') || fallback;
        const detail = school?.name ? `<small>${esc(label)}</small>` : '';
        return `<div>${award || (school ? mark(school,'V') : avatar())}<span>${esc(school?.name || label)}</span>${detail}${elo}</div>`;
    }
    function classmate(person, fallback, elo, award) {
        return `<div>${award || avatar(person)}<span>${esc(person.name || fallback)}</span>${elo}</div>`;
    }
    function scores(data) {
        const intro = data.phase === 'matched' && data.matchup;
        const simulated = data.mode === 'bot';
        const elo = n => (data.mode === 'human' || simulated) && data.phase !== 'result' && Number.isInteger(n)
            ? `<small class="sq-elo">${n} Elo</small>` : '';
        const mine = elo(data.starting_rating);
        const theirs = elo(simulated ? data.bot_level : data.rival_rating);
        const opponent = member && data.mode === 'human' ? data.opponent : null;
        const label = data.mode === 'friend' ? 'Friend' : 'Rival';
        const classmates = member && data.mode === 'human' && data.school?.id != null &&
            data.school.id === data.rival?.id && data.player && opponent;
        const award = n => data.phase === 'reveal' && Number.isInteger(n)
            ? `<div class="sq-award">+${n} pts</div>` : '';
        const left = classmates ? classmate(data.player,'You',mine,award(data.points))
            : contestant(member ? data.player : null,data.school,'You',mine,award(data.points));
        const right = classmates ? classmate(opponent,label,theirs,award(data.rival_points))
            : contestant(opponent,data.rival,label,theirs,award(data.rival_points));
        return `<div class="sq-scores${intro ? ' sq-matchup' : ''}">${left}
            <div class="sq-total"><strong>${intro ? 'VS' : `${data.score} – ${data.rival_score}`}</strong></div>
            ${right}</div>`;
    }
    function watchRival(data, deadline) {
        const token = generation;
        const markLocked = () => {
            if (token !== generation || performance.now() >= deadline) return;
            root.querySelector('.sq-scores>div:last-child').insertAdjacentHTML('beforeend',
                '<i class="sq-locked" role="img" aria-label="Rival answered"></i>');
        };
        if (data.rival_locked) return markLocked();
        if (data.rival_in != null) {
            rivalTimer = setTimeout(markLocked, data.rival_in);
            return;
        }
        if (data.mode !== 'human') return;
        const schedule = () => {
            if (deadline - performance.now() <= 1500) return;
            rivalTimer = setTimeout(async () => {
                try {
                    const status = await post({op:'status',match:data.match});
                    if (token !== generation || status.index !== data.index) return;
                    if (status.rival_locked) markLocked();
                    else schedule();
                } catch { /* An optional indicator must never interrupt an answer. */ }
            },1500);
        };
        schedule();
    }
    function startClock(data) {
        const time = root.querySelector('.sq-time'), progress = root.querySelector('progress');
        clock = {match:data.match, index:data.index, deadline:performance.now()+data.remaining};
        const tick = () => {
            const left = Math.max(0,clock.deadline-performance.now());
            const label = '0:' + String(Math.ceil(left/1000)).padStart(2,'0');
            if (time.textContent !== label) time.textContent = label;
            progress.value = left;
            if (!left) clearInterval(clock.ticker);
        };
        clock.ticker = setInterval(tick,50);
        tick();
    }
    function round(data) {
        const q = data.question, reveal = data.phase === 'reveal';
        const locked = reveal || data.selected != null;
        const feedback = reveal ? (data.points ? '100 base + ' + (data.points - 100) + ' speed' :
            (data.selected == null ? 'Time’s up' : 'Incorrect') + ' · ' + data.answer) : locked ? 'Answer locked' : '';
        const cards = scores(data);
        if (!clock || clock.match !== data.match || clock.index !== data.index) {
            stopClock();
            const caption = q.category + ' · ' + (data.index + 1) + ' of 5';
            const options = [0,1,2,3].map(i => {
                const accessory = q.option_flags?.[i] ? flag(q.option_flags[i],'') : '';
                const label = q.flags[i+1] ? flag(q.flags[i+1],'Flag ' + (i+1)) : esc(q.options[i]);
                return `<button data-pick="${i}">${accessory}${label}</button>`;
            }).join('');
            root.innerHTML = head(caption) + cards + `<section class="sq-panel">
                <div class="sq-clock"><span class="sq-time"></span><progress max="10000"></progress></div>
                <div class="sq-prompt"><h2>${esc(q.prompt)}</h2>${q.flags[0] ? flag(q.flags[0],q.category==='Flags'?'Mystery flag':'') : ''}</div>
                <div class="sq-grid">${options}</div><div role="status"></div></section>`;
            startClock(data);
            clock.cards = cards;
        } else {
            // A late acknowledgement cannot give back time. Scoring uses the server's recorded pick.
            clock.deadline = Math.min(clock.deadline,performance.now()+data.remaining);
            if (cards !== clock.cards) {
                root.querySelector('.sq-scores').outerHTML = cards;
                clock.cards = cards;
            }
        }
        if (reveal) {
            stopClock();
            root.querySelector('.sq-time').textContent = '0:00';
            root.querySelector('progress').value = 0;
            root.querySelector('.sq-locked')?.remove();
        } else if (!locked && 'rival_locked' in data) watchRival(data,clock.deadline);
        const status = root.querySelector('[role=status]');
        if (status.textContent !== feedback) status.textContent = feedback;
        root.querySelectorAll('[data-pick]').forEach((button,i) => {
            const mine = i === data.selected, theirs = i === data.rival_selected;
            button.disabled = locked;
            button.className = reveal && i === data.key ? 'right' : mine ? (reveal ? 'wrong' : 'picked') : '';
            if (reveal && 'rival_selected' in data && (mine || theirs)) {
                const you = mine ? '<span class="sq-pick sq-you">You</span>' : '';
                const rival = theirs ? '<span class="sq-pick">Rival</span>' : '';
                button.insertAdjacentHTML('beforeend',`<span class="sq-picks">${you}${rival}</span>`);
            }
        });
        later(() => send('sync'), Math.max(30, Math.min(data.remaining+20, !reveal && locked ? (data.sync_in != null ? data.sync_in+20 : 650) : Infinity)));
    }
    function result(data) {
        last = data;
        const repSchool = appleGuest && data.app_links
            ? `<a class="sq-main" data-quiz-rankings href="${nativeEntry}-rankings">Rep my school</a>`
            : btn('lookup','Rep my school','sq-main');
        const verdict = data.result || (data.score > data.rival_score ? 'win' : data.score === data.rival_score ? 'draw' : 'loss');
        const title = {win:'You won! 🎉',loss:'You lost',draw:'Draw'}[verdict];
        const margin = data.tiebreak_ms ? `<p>${verdict === 'win' ? 'Faster' : 'Slower'} by ${Number(data.tiebreak_ms)} ms on correct answers</p>` : '';
        const rated = ['human','bot'].includes(data.mode) && Number.isInteger(data.starting_rating) &&
            Number.isInteger(data.rating) && Number.isInteger(data.change);
        const rating = data.mode === 'human' ? `${member ? '' : 'Guest '}Elo ${data.rating} (${data.change>0 ? '+' : ''}${data.change})` : 'Unranked';
        const direction = data.change > 0 ? 'gain' : data.change < 0 ? 'loss' : '';
        const delta = data.change > 0 ? '+' + data.change : data.change < 0 ? '−' + Math.abs(data.change) : '0';
        const rank = member && rated && data.school_counted && data.school_rank;
        const from = rank && rank.before && rank.before !== rank.after ? '#' + rank.before + ' → ' : '';
        const movement = rank && Number.isInteger(rank.after) ? `<button class="sq-move" data-action="nearby">
            ${mark(data.school,'V')}<span>${esc(data.school.name)}<small>Within 50 mi</small></span>
            <strong>${esc(from)}#${rank.after}</strong> ›</button>` : '';
        screen('Smartest School',`<div class="sq-center sq-outcome"><h1>${title}</h1>
            <p>${data.correct} of 5 correct${rated ? '' : ' · ' + rating}</p>
            ${scores(data)}${margin}
            ${rated ? `<div class="sq-summary">
                <div class="sq-change ${direction}"><span>${member ? 'Your Elo' : 'Guest Elo'}
                <small>${data.starting_rating} → ${data.rating}</small></span><strong>${delta} Elo</strong></div>
                ${movement}</div>` : ''}</div>
            <div class="sq-result-actions">
                ${member ? '' : repSchool}
                <button data-action="again" class="${member?'sq-main':''}">
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M20 10a8 8 0 1 0-.8 6M20 4v6h-6"/>
                    </svg>Play again</button>
                ${member ? `<button data-action="board">
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M5 2h14v2h4v3a7 7 0 0 1-6.6 7 7 7 0 0 1-3 1.8V19H17v3H7v-3h3.6v-3.2a7 7 0 0 1-3-1.8A7 7 0 0 1 1 7V4h4V2Zm0 4H3v1c0 2 1.2 3.8 3.1 4.6A14 14 0 0 1 5 6Zm14 0c0 2-.4 4-1.1 5.6A5 5 0 0 0 21 7V6Z" fill-rule="evenodd"/>
                    </svg>Rankings</button>` : ''}
            </div>
            <div class="sq-share">
                ${btn('share','Challenge a friend')}
                <button type="button" data-action="copy" aria-label="Copy link" title="Copy link">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true">
                        <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19"/>
                    </svg>
                </button>
            </div>
            <div role="status"></div>`);
    }
    async function send(op, extra = {}, retries = 0) {
        if(op==='join')stop();
        else cancelRequests();
        const token = generation;
        const payload = op === 'join' ? {op,...extra} : {op,match:active.match,...extra};
        if (op === 'join' && !retries) {
            last = active = null;
            screen('Smartest School','<div class="sq-center"><h2>Finding a rival…</h2></div>');
        }
        try {
            const data = await post(payload);
            if (token !== generation) return;
            active = data;
            if (data.phase === 'waiting') {
                screen('Smartest School','<div class="sq-center"><h2>Finding a rival…</h2></div>'+btn('cancel','Cancel'));
                later(() => send('sync'),Math.min(data.remaining+10,250));
            } else if (data.phase === 'matched') {
                screen('Smartest School','<div class="sq-center">'+scores(data)+'</div>');
                later(()=>send('sync'),data.remaining+10);
            } else if (data.phase === 'cancelled') home();
            else if (data.phase === 'result') result(data);
            else round(data);
        } catch (err) {
            if (token !== generation) return;
            if (op === 'join' && err.status === 429) {
                // The member API parses Retry-After. Guest requests keep the raw header.
                const wait = String(err.retryAfterSeconds ?? err.retryAfter);
                const full = () => screen('Smartest School',
                    '<div class="sq-center"><h2>' + (wait === '60' ?
                        'Try again in a minute.' : 'All matches are full.') + '</h2></div>' +
                    btn(extra.challenge ? 'join' : 'again','Try again','sq-main'));
                // Only retry a refused start. Answers and ambiguous network failures
                // must never be replayed, and school-wide minute limits need time.
                if (wait !== '1' || retries >= 2) return full();
                screen('Smartest School','<div class="sq-center"><h2 role="status">Lots of players. Retrying…</h2></div>' +
                    btn('leave-queue','Cancel'));
                later(() => {
                    if (document.hidden) return full();
                    send('join',extra,retries+1);
                },(1000 + Math.random()*1200) * (retries+1));
                return;
            }
            error(err,op === 'join' ? 'join' : 'sync');
        }
    }
    function lookup() {
        stop();
        screen('Your school',`<h2>Find your school</h2><input type="search" aria-label="School, city or ZIP" placeholder="School, city or ZIP">
            <div class="sq-list"></div>${signupLink}`);
        const input = root.querySelector('input'), list = root.querySelector('.sq-list');
        input.focus();
        input.oninput = () => {
            stop();
            const query = input.value.trim(), token = generation;
            list.replaceChildren();
            if (query.length < 2) return;
            later(async () => {
                try {
                    const res = await request('/highschools/search?limit=8&q='+encodeURIComponent(query));
                    if (generation !== token) return;
                    schools = res.schools;
                    list.innerHTML = schools.map((s,i)=>`<button class="sq-row" data-action="select-${i}">${mark({...s,logo:s.logo_url},'V')}<span>${esc(s.name)}<small>${esc([s.city,s.state].filter(Boolean).join(', '))}</small></span></button>`).join('') || 'No schools found';
                } catch { if (generation === token) list.textContent = 'Search unavailable'; }
            },250);
        };
    }
    const loadBoard=tab=>request('/school-quiz/rankings?scope='+tab+'&average=true&window=all');
    async function rankings() {
        stop();
        const token = generation;
        const local = scope === 'school';
        // Never combine a previous board's rank with a newly selected comparison group.
        board = null;
        const list = root.querySelector('.sq-panel .sq-board-home ~ .sq-list');
        if (list) {
            list.textContent = 'Loading rankings…';
            root.querySelector('[data-action="rank-share"]')?.remove();
            for (const tab of root.querySelectorAll('.sq-tabs button')) {
                tab.classList.toggle('active', tab.dataset.action === scope);
                tab.setAttribute('aria-pressed', String(tab.dataset.action === scope));
            }
        } else screen('Rankings',`<div class="sq-center"><span role="status">Loading rankings…</span></div>`);
        try {
            const data = await loadBoard(scope);
            if (token !== generation) return;
            board = data;
            const minimum = !local && Number.isInteger(data.minimum_players) && data.minimum_players > 0
                ? data.minimum_players : 0;
            const rows = data.entries.map((r,i) => {
                const tag = local && !r.me ? 'button' : 'div';
                return `<${tag} class="sq-row${r.me ? ' me' : ''}" data-action="row-${i}">
                    <span>#${r.rank}</span>${local ? avatar(r) : mark(r,'V')}<span>${esc(r.me && local ? 'You' : r.name)}
                    ${local || minimum || r.games == null || r.accuracy == null ? '' : `<small>${r.games} ${r.games === 1 ? 'game' : 'games'} · ${r.accuracy}% correct</small>`}</span>
                    <strong>${r.rating}</strong></${tag}>`;
            }).join('');
            const title = data.locked ? 'Classmates' : local ? 'Take the first spot' :
                scope === 'state' ? 'No schools ranked in your state yet' : 'No schools ranked nearby yet';
            const description = data.locked ? 'Unlock Classmates to see your school’s players.' :
                local ? 'Play a ranked match to get on your school’s board.' :
                minimum ? `Schools rank by average Elo once ${minimum === 1 ? '1 student plays' : minimum+' students play'}.` : '';
            const empty = `<div class="sq-board-empty"><img src="/quiz/trophy.svg" width="78" height="78" alt="">
                <h2>${title}</h2><p>${description}</p></div>`;
            screen('Rankings',`<div class="sq-board-home">${mark(data.school,'V')}<h2>${esc(data.school.name)}</h2>
                    <span><small>You</small>${esc(data.rating)} Elo</span></div>
                ${tabs({school:'My school',nearby:'Within 50 mi',state:'State'},scope)}
                <div class="sq-list">${rows && minimum ? '<small class="sq-average">Average Elo</small>' : ''}${rows || empty}</div>
                ${data.entries.some(r=>r.me) ? btn('rank-share',local?'Share my rank':'Share school rank') : ''}
                ${btn('again','Play 1v1','sq-main')}<div role="status"></div>`);
        } catch (err) { if (token === generation) error(err,'board'); }
    }
    async function previewRank(button) {
        if(!member || !board?.entries.some(r=>r.me))return;
        previewingClassmates=scope==='school';
        const token=generation;
        button.disabled=true;
        try {
            // Classmates access or blocks may have changed since the board opened.
            const [{rankStory}, current]=await Promise.all([
                import('./rank-story.js'),scope==='school'?loadBoard(scope):board
            ]);
            if(token!==generation)return;
            const index=current.entries.findIndex(r=>r.me);
            // Different schools can share a name. Older boards may omit both IDs.
            if(current.locked || index<0 || current.school.id!==board.school.id ||
                current.school.name!==board.school.name)return rankings();
            const mine=current.entries[index];
            const personal=scope==='school';
            const average=!personal && Number.isInteger(current.minimum_players) && current.minimum_players>0;
            const visible=current.share_standings===true && (personal?current.locked===false:average);
            // Keep server ranks, including ties and gaps after the visible leaders.
            const start=Math.max(0,Math.min(index-2,current.entries.length-5));
            const lines=current.entries.slice(start,start+5).filter(r=>visible||r.me).map(r=>({
                rank:r.rank,rating:r.rating,me:r.me,
                name:personal?(r.me?'Me':r.name.trim().split(/\s+/)[0]):r.name
            })).filter(r=>r.name);
            const {file,alt}=await rankStory({school:current.school.name,rank:mine.rank,rating:mine.rating,scope,lines,average,logo:current.school.logo});
            if(token!==generation || !button.isConnected)return;
            const payload={files:[file]};
            const shareable=navigator.share && navigator.canShare?.(payload);
            storyURL=URL.createObjectURL(file);
            screen('Share rank',`<div class="sq-story"><img src="${storyURL}" alt="${esc(alt)}"></div>
                ${shareable?btn('send-image','Share image','sq-main'):''}
                <a href="${storyURL}" download="smartest-school.png" class="${shareable?'':'sq-main'}">Save image</a>
                <div class="sq-other">${btn('rank-copy','Copy link')}${btn('board','Back to rankings')}</div><div role="status"></div>`);
            if(shareable)root.querySelector('[data-action=send-image]').onclick=async()=>{
                try { await navigator.share(payload); }
                catch(err){
                    if(token===generation && err.name!=='AbortError')root.querySelector('[role=status]').textContent='Save the image to share it.';
                }
            };
        } catch {
            if(token===generation && button.isConnected) {
                previewingClassmates=false;
                button.disabled=false;
                root.querySelector('[role=status]').textContent='Couldn’t create image. Try again.';
            }
        }
    }
    async function deliver(button, text, url, action, token) {
        const current = () => token === generation && button.isConnected && root.contains(button);
        const status = root.querySelector('[role=status]');
        status.replaceChildren();
        if (action === 'share' && navigator.share) {
            try {
                await navigator.share({text,url});
                return;
            } catch (err) {
                if (err.name === 'AbortError') return;
                if (err.name !== 'NotAllowedError' && err.name !== 'NotSupportedError') throw err;
            }
        }
        if (!current()) return;
        try {
            await navigator.clipboard.writeText(url);
            status.textContent = 'Link copied!';
        } catch {
            // Embedded browsers may deny both APIs. Keep the link selectable.
            if (!current()) return;
            const field = document.createElement('input');
            field.readOnly = true;
            field.setAttribute('aria-label',action==='rank-copy' ? 'Game link' : 'Challenge link');
            field.value = url;
            status.replaceChildren(field);
            field.select();
        }
    }
    async function share(button, action) {
        const token = generation;
        const status = root.querySelector('[role=status]');
        const buttons = root.querySelectorAll('[data-action=share],[data-action=copy]');
        buttons.forEach(b=>b.disabled=true);
        try {
            const url = new URL('/quiz/',location.origin);
            if (!last.challenge) {
                const data = await post({op:'share',match:last.match});
                if (generation !== token || !button.isConnected || !root.contains(button)) return;
                last.challenge = data.challenge;
            }
            url.searchParams.set('c',last.challenge);
            const text = `I got ${last.score} in Smartest School 🧠 Think you can beat me?`;
            await deliver(button,text,url.href,action,token);
        } catch { status.textContent = 'Couldn’t share. Try again.'; }
        finally { buttons.forEach(b=>b.disabled=false); }
    }
    root.addEventListener('error',e=>{ if(e.target.closest?.('.sq-mark')) e.target.remove(); },true);
    root.onclick = e => {
        const b = e.target.closest('button');
        if (!b || b.disabled) return;
        if (b.dataset.pick !== undefined) {
            root.querySelectorAll('[data-pick]').forEach(el=>el.disabled=true);
            b.classList.add('picked');
            return send('answer',{choice:Number(b.dataset.pick),index:active.index});
        }
        const id = b.dataset.action;
        if (id === 'join' || id === 'again') return send('join',id==='join' && challenge ? {challenge} : {});
        if (id === 'leave-queue') return home();
        if (id === 'cancel' || id === 'sync') return send(id);
        if (id === 'close') {
            stop();
            if (active?.phase==='waiting') post({op:'cancel',match:active.match}).catch(()=>{});
            if (member) close();
            else if (last) result(last);
            else home();
        }
        if (id === 'lookup') return lookup();
        if (id.startsWith('select-')) {
            stop();
            const school = schools[Number(id.slice(7))];
            try { sessionStorage.setItem('valid:quiz-school',JSON.stringify({id:school.id,name:school.name})); } catch {}
            screen('Your school',`<div class="sq-center sq-selected">${mark({...school,logo:school.logo_url},'V')}
                <h2>${esc(school.name)}</h2><p>${last?.can_transfer && Number.isInteger(last.rating) ? `Keep your ${last.rating} Elo when you sign up. ` : ''}Future matches can raise your school’s rank.</p></div>${signupLink}${btn('lookup','Change school')}`);
        }
        if (['share','copy'].includes(id)) return share(b,id);
        if (!member) return;
        if (id === 'rank-share') return previewRank(b);
        if (id === 'rank-copy') return deliver(b,'',new URL('/quiz/',location.origin).href,id,generation);
        if (id === 'board') return rankings();
        if (['nearby','school','state'].includes(id)) { scope=id; return rankings(); }
        if (id.startsWith('row-')) {
            const entry=board.entries[Number(id.slice(4))];
            if (scope==='school' && !entry.me && entry.user_id) {
                close();
                profile(entry.user_id,{first_name:entry.name,profile_picture_url:entry.profile_picture_url || null});
            }
        }
    };
    if (member && destination==='rankings') rankings();
    else home();
    // Do not keep an export of classmates alive across an account or privacy change.
    const discardPreview=()=>{ if(document.hidden && previewingClassmates)home(); };
    if(member)document.addEventListener('visibilitychange',discardPreview);
    return ()=>{
        document.removeEventListener('visibilitychange',discardPreview);
        stop();
    };
}
