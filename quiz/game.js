import {crest} from './identity.js';
import {tileRow, tilesLine, tilesOf, tilesText} from './tiles.js';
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
// An iPhone or iPad that can run the app (iOS 18.2, as in app.js signupElsewhere) joins there. The page
// shows Open when Valid is installed. A guest's score can't follow, so nothing on it says that it does.
const inApp = (({userAgent, maxTouchPoints}) => {
    if (!/iPhone|iPad|iPod/.test(userAgent) && !(/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return false;
    const [, major, minor] = userAgent.match(/ OS (\d+)_(\d+)/) || [];
    return !(major * 100 + Number(minor) < 1802);
})(navigator);
const appLink = `<a class="sq-main" data-join href="${inApp ?
    'https://apps.apple.com/us/app/valid-compliment-classmates/id6755367062' : '/app/?signup=1&quiz=rankings'}">Join Valid</a>`;
const logo = '<img width="88" height="88" alt="" src="/quiz/brain.svg">';
const icon = (size, path, width = 2.4) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const replayIcon = icon(19,'M20 10a8 8 0 1 0-.8 6M20 4v6h-6',2.6);
// A result may bring its own words from the server. Anything but one short line is left out.
const wording = (text, most) => {
    const line = typeof text === 'string' ? text.trim() : '';
    return line && [...line].length <= most && !/[\r\n\u2028\u2029]/.test(line) ? line : null;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const UUID = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const tabs = (items, selected, type = '') => `<div class="sq-tabs segmented-control${type}">${Object.entries(items).map(([id,label]) =>
    `<button class="segment${selected===id?' active':''}" data-action="${id}" aria-pressed="${selected===id}">${label}</button>`).join('')}</div>`;

// Fire and forget. No identity goes along, and nothing on screen waits for it.
export function count(event, link = false) {
    try {
        fetch('/api/v1/school-quiz/count', {method:'POST', keepalive:true, credentials:'omit',
            headers:{'Content-Type':'application/json'}, body:JSON.stringify({event,surface:'web',link})}).catch(()=>{});
    } catch { /* Counting never gets in the way of a game. */ }
}
function buzz(right) {
    // The app's own haptics setting wins where it exists.
    if (window.ValidPreferences) return window.ValidPreferences.haptic(right ? 'success' : 'error');
    try { navigator.vibrate?.(right ? 25 : [30,50,30]); } catch {}
}
// The words on a school's weekly card, most useful line first.
function standingWords({school, rank, seats, next, you, move, scope, level}) {
    const gain = move && `You added ${move.gain}.`;
    return {
        group: ({high:'High schools',middle:'Middle schools'}[level] || 'Schools') + (scope === 'state' ? ' in your state' : ' within 50 mi'),
        mine: gain ? (move.from > rank ? `Up from #${move.from}. ` : '') + gain :
            Number.isInteger(you?.best) ? `Your best this week is ${you.best}.` : '',
        chase: !rank && !you?.hidden ? 'Take the first spot' : seats ? `${plural(seats,'spot')} open. Bring a friend.` :
            next ? `${plural(next.points,'point')} behind ${next.name}` : 'Top of the board',
        place: rank ? `${school.name} is #${rank}.` : school.name
    };
}

// friends: the member's own face and chats (app/school-quiz.js). room: the chat a challenge was opened from.
// known: what home was told the last time it was open.
export function mount(root, {request, member = false, photo, close, profile, friends, room, known = {}, destination = 'home', challenge: memberChallenge}) {
    let timer, clock, rivalTimer, generation = 0, last, active, schools = [], scope = 'school', board;
    // friend: who sent this challenge. practice: the browser's own round, when live is full.
    // told: this screen said that the challenge's maker will see the score, or 'all' for everyone with the link.
    let friend, deal, practice, owned, seen, told, drawn, buzzed;
    // sending: this game ends in the chats, with `to` picked there when it is a rematch.
    // mate, mates: the chats a rematch can go to, from this challenge and from each row of your own.
    let sending, mate, finding, mates = [];
    // campus: your school, once an answer showed that you don't hide it. A Story picture names no other.
    let campus, open;
    // side: whom home plays, 'others' or your own school. ladder: your school's board, read once.
    // inside: this game is a classmate's last one. listed: this player read that theirs can be played too.
    let side, ladder, inside, listed, line = '', dares = '';
    const code = member ? memberChallenge : new URL(location.href).searchParams.get('c');
    const challenge = destination !== 'results' && UUID.test(code) ? code : null;
    if (!challenge && UUID.test(code)) owned = code;
    const tally = event => count(event, !!challenge);
    const endpoint = '/school-quiz/' + (member ? 'play' : 'guest');
    const post = body => request(endpoint, {
        method:'POST',body:JSON.stringify(body),
        headers:body.op==='join'?{'X-Easter-Egg-Features':['school-quiz-cpu-elo-v1',
            // Without this word, the maker's list shows this player as Someone.
            ...(body.challenge&&told?['school-quiz-results-v1']:[]),
            // And without this one, no other player's list has this score.
            ...(body.challenge&&told==='all'?['school-quiz-scores-v1']:[]),
            // Five new questions, and nobody on the other side.
            ...(sending?.to?['school-quiz-solo-v1']:[]),
            // A classmate's last game, and leave to play this one.
            ...(inside?['school-quiz-classmate-v1']:[]),
            ...(listed&&!body.challenge?['school-quiz-open-v1']:[])].join(', ')}:{}
    });
    const cancelRequests = () => { clearTimeout(timer); clearTimeout(rivalTimer); generation++; };
    const stopClock = () => { clearInterval(clock?.ticker); clock = null; };
    let storyURL;
    const stop = () => {
        cancelRequests();
        stopClock();
        if(storyURL)URL.revokeObjectURL(storyURL);
        storyURL=null;
    };
    const later = (fn, ms) => { timer = setTimeout(fn, ms); };
    const head = (title, note) => `<header>${esc(title)}${note ? `<small>${note}</small>` : ''}${member || title !== 'Smartest School' ?
        '<button type="button" data-action="close" aria-label="Close">×</button>' : ''}</header>`;
    const focusTitle = () => {
        const title = root.querySelector('h1,h2');
        // The first screen belongs to the page or dialog that opened it.
        if (drawn && title) {
            title.tabIndex = -1;
            title.focus({preventScroll:true});
        }
        drawn = true;
    };
    const screen = (title, body) => {
        stopClock();
        root.innerHTML = head(title) + `<section class="sq-panel">${body}</section>`;
        root.scrollTop = 0;
        focusTitle();
    };
    const press = id => root.querySelectorAll('.sq-tabs button').forEach(tab=>{
        tab.classList.toggle('active',tab.dataset.action === id);
        tab.setAttribute('aria-pressed',String(tab.dataset.action === id));
    });
    const shareRow = (label, type = '') => `<div class="sq-share">${btn('share',label,type)}
        <button type="button" data-action="copy" aria-label="Copy link" title="Copy link">${icon(22,
        'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19',2.3)}</button></div>`;
    const small = html => `<div class="sq-share">${html}</div>`;
    const home = () => {
        stop();
        practice = sending = null;
        told = inside = false;
        side = 'others';
        line = dares = '';
        const mine = member && !challenge;
        // Until the first answer the middle is empty, so one start never turns into another.
        screen('Smartest School', `${sides()}<div class="sq-center sq-hero${mine && !known.asked ? ' sq-wait' : ''}">${middle()}</div>
            ${mine ? '<small class="sq-told"></small>' : challenge && member ? '<small class="sq-seen"></small>' : ''}
            <small>5 questions · 10 seconds each</small><div class="sq-offers">${offers(true)}</div>`);
        if (!seen) tally(challenge ? 'link_open' : 'open');
        seen = true;
        if (challenge) return dare();
        // A guest has no rating and no school to hear about.
        if (!mine) return;
        const hero = root.querySelector('.sq-hero'), token = generation;
        const put = (slot, html) => { const el = root.querySelector(slot); if (el) el.innerHTML = html; };
        const say = html => { if (token === generation) put('.sq-current',line = html); };
        const elo = data => {
            learn(data,token);
            if (Number.isInteger(data.rating)) say('Your Elo ' + data.rating);
        };
        const rating = async school => elo({school,...await post({op:'rating'})});
        // Play never waits for these. An older server only knows the rating.
        request('/school-quiz/standing').then(data=>{
            const {school, rank, you, challenge:sent} = data;
            if (you && !(you.private ?? you.hidden)) campus = school;
            const name = `<b>${esc(school.name)}</b>`;
            if (rank || !you?.hidden) say(rank ? `${name}<span> is #${esc(rank)} this week</span>` : `<span>Take the first spot for </span>${name}`);
            if (token === generation && sent?.plays && UUID.test(sent.id)) {
                owned = sent.id;
                put('.sq-dares',dares = btn('results',(sent.plays === 1 ? 'Someone' : sent.plays) + ' played your challenge'));
            }
            // Without a weekly rank this only tells of a challenge someone played.
            return 'rank' in data ? learn(data,token) : 'rating' in data ? elo(data) : rating(school).catch(()=>{});
        }).catch(err=>err.status === 403 ? say('Join a school to play') : rating())
            .catch(()=>{ /* Play remains available if the optional read fails. */ })
            .finally(()=>{
                known.asked = true;
                hero.classList.remove('sq-wait');
            });
    };
    // Whether home offers your own school too, and which school that is.
    function learn({my_school, school}, token) {
        const drawn = () => known.my_school ? known.my_school + known.school.name : '';
        const before = drawn(), name = friends?.me()?.school_name;
        const now = school || name && {name};
        if (now?.name && (now.logo || now.name !== known.school?.name)) known.school = now;
        known.my_school = known.school && ['open','locked'].includes(my_school) ? my_school : null;
        if (before !== drawn() && token === generation) redraw();
    }
    const ownSide = () => member && !challenge && known.my_school && side === 'mine';
    const isLocked = () => known.my_school === 'locked' || !!ladder?.locked;
    const sides = () => member && !challenge && known.my_school ? tabs({others:'Other schools',mine:'My school'},side,' sq-choice') : '';
    function middle() {
        const mine = member && !challenge, versus = mine && known.my_school;
        if (ownSide()) return isLocked() ? `${mark(known.school,'V')}<h2>Classmates</h2><p>${unlock}</p>` : ownSchool();
        return `${versus ? `<div class="sq-scores sq-matchup sq-start"><div>${mark(known.school,'V')}<span>${esc(known.school.name)}</span></div>
                <div class="sq-total"><strong>VS</strong></div><div>${mark({name:'?'})}<span>Rival</span></div></div>` : `<div class="sq-emblem">${logo}</div>`}
            <h1>${challenge ? '' : 'Which school is the smartest?'}</h1>
            ${mine && !versus ? `<p class="sq-pitch">Represent your school in Trivia!</p>` : ''}
            ${mine ? `<div class="sq-current">${line}</div><div class="sq-dares">${dares}</div>` : ''}`;
    }
    // Your own school takes a classmate's game to play.
    const offers = play => (play ? btn('join',challenge ? 'Play' : 'Play 1v1','sq-main') : btn('best','Challenge a friend','sq-main')) +
        (member && !challenge ? (play ? small(btn('best','Challenge a friend')) : '') + btn('board','Rankings') + '<div role="status"></div>' : '');
    // The choice itself stays in place, and with it the keyboard.
    function redraw() {
        const own = ownSide(), open = own && !isLocked(), hero = root.querySelector('.sq-hero');
        const choice = root.querySelector('.sq-choice'), now = sides();
        if (!now) choice?.remove();
        else if (choice) press(side);
        else hero.insertAdjacentHTML('beforebegin',now);
        hero.classList.toggle('sq-own',!!open);
        hero.innerHTML = middle();
        if (own) listed = open;
        root.querySelector('.sq-told').textContent = open ? 'Classmates can play your last game.' : '';
        const buttons = root.querySelector('.sq-offers'), play = !own || open && !!(ladder?.reading || ladder?.can_play);
        if (play !== !!buttons.querySelector('[data-action=join]')) buttons.innerHTML = offers(play);
        buttons.querySelector('.sq-main').disabled = !!open && !!ladder?.reading;
    }
    // Three places with you in the middle, or as near to it as the board allows.
    function ownSchool() {
        const top = `<div class="sq-campus">${mark(known.school,'V')}<h2>${esc(known.school.name)}</h2></div>`;
        if (!ladder?.entries) return top + (ladder?.failed ? `<p>Couldn’t connect.</p>${btn('mine','Try again')}` : '<p aria-live="polite">Loading…</p>');
        const me = Math.max(0,ladder.entries.findIndex(r=>r.me)), from = Math.max(0,Math.min(me-1,ladder.entries.length-3));
        const rows = ladder.entries.slice(from,from+3).map(r=>`<div class="sq-row${r.me ? ' me' : ''}"><span>#${esc(r.rank)}</span>${face(r)}
            <span>${esc(r.me ? 'You' : r.name)}</span><strong>${esc(r.rating)}</strong></div>`).join('');
        return `${top}<div class="sq-ladder">${ladder.weekly && rows ? '<small class="sq-average">Points</small>' : ''}${rows}</div>`;
    }
    async function choose(next) {
        side = next;
        const read = side === 'mine' && known.my_school === 'open' && (!ladder || ladder.failed);
        if (read) ladder = {reading:true};
        redraw();
        root.querySelector(`.sq-choice [data-action=${side}]`).focus({preventScroll:true});
        if (!read) return;
        try {
            ladder = await loadBoard('school');
            known.school = ladder.school;
        } catch { ladder = {failed:true}; }
        // Home may have been left and opened again meanwhile.
        if (root.querySelector('.sq-choice')) redraw();
    }
    async function dare() {
        const token = generation;
        const show = () => {
            if (token !== generation) return;
            const {name} = friend?.best || friend || {};
            root.querySelector('h1').textContent = `Can you beat ${name || 'me'}?`;
            const emblem = root.querySelector('.sq-emblem');
            const others = friend?.group ? friend.entries.filter(entry=>!entry.me) : [];
            if (others.length > 1 && emblem) emblem.outerHTML = `<div class="sq-faces">${others.slice(0,5).map(face).join('')}</div>`;
            else if (friend?.faces && friend.name && emblem) emblem.outerHTML = facing(friend,'VS',[],' sq-matchup sq-start');
            else if (friend?.profile_picture_url && emblem) emblem.outerHTML = avatar(friend);
            // Not for your own link, or one you already played: only a first score is kept.
            if (!Number.isInteger(friend?.target) || friend.seen === false) return;
            root.querySelector('.sq-seen').textContent = friend.group ? 'Everyone with the link will see your score.' :
                (name ? name + ' will' : 'They’ll') + ' see your score.';
            told = friend.group ? 'all' : true;
        };
        // A guest never learns whose challenge this is.
        if (!friend && member) {
            const slow = setTimeout(show,1200);
            try { friend = await look(); } catch { /* The challenge can still be played without its score. */ }
            clearTimeout(slow);
            // Your own link, once someone has played it, is a list of scores.
            if (friend?.mine && friend.plays && token === generation) {
                owned = challenge;
                return results();
            }
            // Played already, and only a first game counts: the scores, not another start.
            const me = friend?.played && friend.entries.find(entry=>entry.me);
            const rival = me && friend.entries.find(entry=>!entry.me);
            if (rival) {
                // The buttons depend on the chats, so those get a moment to load.
                await Promise.race([finding,new Promise(done=>setTimeout(done,1500))]);
                if (token !== generation) return;
                return result({phase:'result',mode:'friend',score:me.score,rival_score:rival.score,tiles:me.tiles,entries:friend.entries,fresh:true});
            }
        }
        show();
    }
    const readScores = () => request(`/school-quiz/scores?challenge=${challenge}${room ? '&room='+encodeURIComponent(room) : ''}`,{quietDiagnostics:true});
    // Who sent this challenge, and the score to beat.
    async function look() {
        const named = (challenger, rest) => {
            const name = challenger?.name?.trim();
            return {...(name && challenger),name,...rest};
        };
        try {
            const {challenger, score, seen, hidden, mine, plays, played, group, faces, entries = []} = await readScores();
            if (!Number.isInteger(score)) throw score;
            open = !hidden;
            // A rematch needs a chat to go to: the one this was opened from, or the maker's own.
            if (friends && !mine && [challenger,...entries].some(p=>p?.user_id)) {
                finding = friends.find({room,user:challenger?.user_id}).then(chat=>{ mate = chat; }).catch(()=>{});
            }
            const leader = entries.find(entry=>!entry.me);
            return named(challenger,{target:score,seen,hidden,mine,plays,played,group,faces,entries,
                best:leader && {name:leader.name?.trim()}});
        } catch { /* An older server only knows the score to beat. */ }
        const {challenger, target, seen, hidden} = await post({op:'rating',challenge});
        open = seen !== undefined && !hidden;
        return named(challenger,{target,seen,hidden});
    }
    function error(err, retry) {
        if (err.status === 409) {
            screen('Smartest School','<div class="sq-center"><h2>Match in progress</h2></div>'+btn(retry==='set'?retry:'again','Resume match','sq-main'));
            return;
        }
        const missing = err.status === 404;
        if (missing && retry==='sync') retry='again';
        const newMatch = member ? btn('again','New match','sq-main') : '<a class="sq-main" href="/quiz/">New match</a>';
        screen('Smartest School',`<div class="sq-center"><h2>${missing ? 'Quiz unavailable' :
            err.status === 403 ? 'Join a school to play' : 'Couldn’t connect'}</h2></div>` +
            (missing && (challenge || retry === 'results') ? newMatch :
            err.status === 403 ? btn('close','Close','sq-main') : btn(retry,'Try again','sq-main')));
    }
    function avatar(person) {
        const url = person?.profile_picture_url, initials = (Array.from(person?.name?.trim() || '')[0] || '').toUpperCase();
        const image = member && photo && /^(https:\/\/|\/[^/])/.test(url) ? photo(url,{initials}) : '';
        return `<span class="sq-avatar" aria-hidden="true">${image || esc(initials)}</span>`;
    }
    // A player's photo or initial. Without a name there is no face to show, only the game's own.
    const face = entry => entry.me ? avatar({name:friends?.me()?.first_name || entry.name,
        profile_picture_url:entry.profile_picture_url || friends?.me()?.profile_picture_url}) : entry.name ? avatar(entry) : '<span class="sq-avatar" aria-hidden="true"><img src="/quiz/brain.svg" alt=""></span>';
    const scoreRow = (entry, words = '', extra = '') => {
        const tiles = tilesOf(entry.tiles);
        return `<div class="sq-row${entry.me ? ' me' : ''}">${face(entry)}<span>${esc(entry.me ? 'You' : entry.name || 'Someone')}${
            tiles ? tileRow(tiles,true) : words && `<small>${words}</small>`}</span><strong>${Number(entry.score)}</strong>${extra}</div>`;
    };
    function contestant(person, school, fallback, elo, award) {
        const gender = {male:'Boy',female:'Girl','non-binary':'Non-binary'}[person?.gender];
        const grade = person?.grade;
        const year = Number.isInteger(grade) && grade >= 6 && grade <= 12 ? grade+'th' : '';
        const label = fallback === 'You' ? fallback : [gender,year].filter(Boolean).join(' · ') || fallback;
        const detail = school?.name ? `<small>${esc(label)}</small>` : '';
        return `<div>${award || (school ? mark(school,'V') : avatar())}<span>${esc(school?.name || label)}</span>${detail}${elo}</div>`;
    }
    function classmate(person, fallback, elo, award) {
        return `<div>${award || face(person)}<span>${esc(person.name || fallback)}</span>${elo}</div>`;
    }
    // Your own face beside a friend's. Both come from what this member can already see.
    const facing = (theirs, middle, awards = [], type = '', elos = ['','']) => `<div class="sq-scores${type}">
        ${classmate({me:true},'You',elos[0],awards[0])}
        <div class="sq-total"><strong>${middle}</strong></div>${classmate(theirs || {},'Someone',elos[1],awards[1])}</div>`;
    function scores(data) {
        const intro = data.phase === 'matched' && data.matchup;
        const award = n => data.phase === 'reveal' && Number.isInteger(n)
            ? `<div class="sq-award">+${n} pts</div>` : '';
        const awards = [award(data.points),award(data.rival_points)], type = intro ? ' sq-matchup' : '';
        const total = intro ? 'VS' : `${data.score} – ${data.rival_score}`;
        // The friend plays later, so there is no score to show for them yet.
        if (data.mode === 'solo') return facing(sending?.to,data.score + ' – ?',[awards[0]]);
        const duel = data.mode === 'friend' && member;
        if (duel && friends && (friend?.faces && friend.name || !data.school)) return facing(friend,total,awards,type);
        const simulated = data.mode === 'bot';
        const elo = n => member && (['human','classmate'].includes(data.mode) || simulated) && data.phase !== 'result' && Number.isInteger(n)
            ? `<small class="sq-elo">${n} Elo</small>` : '';
        const mine = elo(data.starting_rating);
        const theirs = elo(simulated ? data.bot_level : data.rival_rating);
        if (data.mode === 'classmate' && data.opponent) return facing(data.opponent,total,awards,type,[mine,theirs]);
        const opponent = member && data.mode === 'human' ? data.opponent : null;
        const label = {friend:'Friend',practice:'Computer'}[data.mode] || 'Rival';
        const classmates = member && data.mode === 'human' && data.school?.id != null &&
            data.school.id === data.rival?.id && data.player && opponent;
        const left = classmates ? classmate({...data.player,me:true},'You',mine,awards[0])
            : contestant(member ? data.player : null,data.school,'You',mine,awards[0]);
        const right = classmates ? classmate(opponent,label,theirs,awards[1])
            : duel ? classmate(friend || {},'Someone',theirs,awards[1])
            : contestant(opponent,data.rival,label,theirs,awards[1]);
        return `<div class="sq-scores${type}">${left}
            <div class="sq-total"><strong>${total}</strong></div>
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
            progress.classList.toggle('low',left > 0 && left <= 3000);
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
            root.innerHTML = head(caption,practice && 'Practice round') + cards + `<section class="sq-panel">
                <div class="sq-clock"><span class="sq-time"></span><progress max="10000"></progress></div>
                <div class="sq-prompt"><h2>${esc(q.prompt)}</h2>${q.flags[0] ? flag(q.flags[0],q.category==='Flags'?'Mystery flag':'') : ''}</div>
                <div class="sq-grid">${options}</div><div role="status"></div></section>`;
            startClock(data);
            clock.cards = cards;
            focusTitle();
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
            root.querySelector('progress').classList.remove('low');
            if (buzzed !== data.match + data.index) buzz(data.points > 0);
            buzzed = data.match + data.index;
            root.querySelector('.sq-locked')?.remove();
        } else if (!locked && 'rival_locked' in data && data.mode !== 'solo') watchRival(data,clock.deadline);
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
    const eloCard = (data, movement = '') => {
        const sign = Math.sign(data.change);
        return `<div class="sq-summary"><button class="sq-change ${sign > 0 ? 'gain' : sign < 0 ? 'loss' : ''}" data-action="board">
            <span>Your Elo<small>${data.starting_rating} → ${data.rating}</small></span>
            <strong>${signed(data.change)} Elo</strong> ›</button>${movement}</div>`;
    };
    const signed = n => n > 0 ? '+' + n : n < 0 ? '−' + -n : '0';
    const rankCard = s => {
        const {group, mine, chase, place} = standingWords(s);
        const from = s.move?.from > s.rank ? s.move.from : s.rank;
        return `<div class="sq-rank"><button class="sq-rank-open" data-action="${s.scope === 'state' ? 'state' : 'nearby'}"
                aria-label="${esc(`Rankings. ${place} ${group}. ${mine} ${chase}`)}">
            ${s.rank ? `<strong class="sq-place${from > 99 ? ' long' : ''}" data-widest="#${esc(from)}">#${esc(s.rank)}</strong>` : mark(s.school,'V')}
            <span class="sq-rank-name"><b>${esc(s.school.name)}</b><small>${group}</small></span>
            <span class="sq-rank-lines">${mine ? `<span>${esc(mine)}</span>` : ''}<span>${esc(chase)}</span></span></button>
            ${s.rank ? `<button class="sq-rank-share" data-action="card-share" aria-label="Share school rank">${icon(20,
                'M12 15V3M7.5 7 12 2.8 16.5 7M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7')}</button>` : ''}</div>`;
    };
    function climb(from, to) {
        const el = root.querySelector('.sq-place');
        if (!(from > to) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const began = performance.now();
        const step = now => {
            if (!el.isConnected) return;
            const part = Math.min(1,Math.max(0,now-began)/700);
            el.textContent = '#' + Math.round(from + (to-from)*(1-(1-part)**3));
            if (part < 1) requestAnimationFrame(step);
        };
        step(began);
    }
    const against = (mine, theirs) => mine > theirs ? 'win' : mine === theirs ? 'draw' : 'loss';
    function result(data) {
        last = data;
        const duel = data.mode === 'friend', drill = data.mode === 'practice', solo = data.mode === 'solo';
        if (duel && friend) friend.seen = false;
        if (duel) data.mate = mate;
        const auto = sending;
        if (auto) data.to = auto.to;
        sending = null;
        const tiles = tilesOf(data.tiles);
        const you = data.standing?.you;
        if (data.school && (data.school_rank || duel && open || you && !you.hidden)) campus = data.school;
        const weekly = data.weekly === true && !duel;
        // Your own game is in the list before the server's is read again.
        if (duel && friend?.group && !data.entries) data.entries = [...friend.entries.filter(entry=>!entry.me),
            {me:true,score:data.score,tiles}].sort((a,b)=>b.score-a.score);
        // Ratings and schools begin with an account: a guest reads about neither.
        const rated = member && ['human','bot','classmate'].includes(data.mode) && Number.isInteger(data.starting_rating) &&
            Number.isInteger(data.rating) && Number.isInteger(data.change);
        const unrated = data.mode === 'human' ? `Elo ${data.rating} (${data.change>0 ? '+' : ''}${data.change})` : 'Unranked';
        const rank = rated && data.school_counted && data.school_rank;
        const from = rank && rank.before && rank.before !== rank.after ? '#' + rank.before + ' → ' : '';
        const elo = rated ? eloCard(data,rank && Number.isInteger(rank.after) ? `<button class="sq-move" data-action="nearby">
            ${mark(data.school,'V')}<span>${esc(data.school.name)}<small>Within 50 mi</small></span>
            <strong>${esc(from)}#${rank.after}</strong> ›</button>` : '') : '';
        const rating = rated ? `<small>Rating ${data.rating}${data.change ? ` (${signed(data.change)})` : ''}</small>` : '';
        const live = member && weekly;
        const invite = !member && !drill && data.join_first === true;
        const detail = invite ? '<small>Join Valid to play for your school.</small>' : solo || duel && tiles ? '' :
            duel ? `<small>Challenges are for bragging.${!member || friend?.hidden ? '' : '<br>Live games count for your school.'}</small>` :
            !member ? '' : drill ? '<p>Practice doesn’t count for your school.</p>' :
            live ? `<div class="sq-slot">${data.standing ? rankCard(data.standing) : '<div class="sq-rank"></div>'}${rating}</div>
                <p class="sq-aloud" aria-live="polite"></p>` : weekly ? rating : elo;
        const line = wording(data.words?.headline,40), challengeLabel = wording(data.words?.button,24) || 'Challenge a friend';
        const outcome = () => {
            // Two players are a duel. From three on, everyone who played the link is in one list.
            const list = duel && data.entries?.length > 2 ? data.entries : null;
            const leader = list?.find(entry=>!entry.me);
            const verdict = leader ? against(data.score,leader.score) : data.result || against(data.score,data.rival_score);
            const name = leader ? leader.name : friend?.name;
            const headline = solo ? data.score : (duel ? {win:`You beat ${name || 'it'}!`,loss:name ? name + ' still has it' : 'Still standing',draw:'Dead even'} :
                {win:'You won! 🎉',loss:data.rival_score - data.score <= 60 ? 'So close' : 'You lost',draw:'Draw'})[verdict];
            const margin = data.tiebreak_ms ? `<p>${verdict === 'win' ? 'Faster' : 'Slower'} by ${Number(data.tiebreak_ms)} ms on correct answers</p>` : '';
            const right = tiles ? tilesLine(tiles) : Number.isInteger(data.correct) ? data.correct + ' of 5 correct' : '';
            return `<div class="sq-center sq-outcome${solo && !line ? ' sq-solo' : ''}"><h1>${esc(line || headline)}</h1>
                ${tiles ? tileRow(tiles) : ''}${right && `<p>${right}${rated || weekly || duel || drill || solo || !member ? '' : ' · ' + unrated}</p>`}
                ${list ? `<div class="sq-list">${list.map(entry=>scoreRow(entry)).join('')}</div>` : (solo ? '' : scores(data)) + margin + detail}</div>`;
        };
        const again = `<button type="button" data-action="again">${replayIcon}Play again</button>`;
        // A game from before has no link to make here. Your best one goes out instead.
        const send = data.match ? 'share' : 'best';
        const actions = drill ? btn('again','Try a live game','sq-main') + btn('practice','Practice again') :
            member ? data.mate ? btn('rematch','Rematch','sq-main') + small(btn(send,challengeLabel)) :
                btn(send,challengeLabel,'sq-main') + small(again) :
            invite ? appLink + small(btn('share',challengeLabel) + btn('again','Play again')) :
            duel ? btn('again','Play 1v1','sq-main') + shareRow('Send yours back') :
            `<div class="sq-result-actions">${btn('rep','Rep my school','sq-main')}${again}</div>${shareRow(challengeLabel)}`;
        let shown = outcome();
        screen(drill ? 'Practice round' : 'Smartest School',shown + actions + '<div role="status"></div>');
        const showMe = () => root.querySelector('.sq-outcome .me')?.scrollIntoView({block:'nearest'});
        showMe();
        if (auto) share(root.querySelector('[data-action=share]'),'share');
        const token = generation;
        // Someone else may have played this link meanwhile. Only the scores change, never the buttons.
        if (duel && friend?.group && !data.fresh) readScores().then(({entries})=>{
            if (!entries?.some(entry=>entry.me)) return;
            data.entries = entries;
            data.fresh = true;
            const now = outcome();
            if (token !== generation || now === shown) return;
            shown = now;
            const old = root.querySelector('.sq-outcome'), titled = old.contains(document.activeElement);
            old.outerHTML = now;
            if (titled) focusTitle();
            showMe();
        }).catch(()=>{ /* What is on screen already has your game in it. */ });
        if (!live || data.standing) return;
        const slot = root.querySelector('.sq-slot');
        request('/school-quiz/standing?match='+encodeURIComponent(data.match),{timeoutMs:8000}).then(standing=>{
            const {mine, chase, place} = standingWords(standing);
            data.standing = standing;
            if (token !== generation) return;
            slot.innerHTML = rankCard(standing) + rating;
            root.querySelector('.sq-aloud').textContent = `${place} ${mine} ${chase}`;
            climb(standing.move?.from,standing.rank);
        }).catch(()=>{
            // Weekly scores are off or out of reach. Keep the rating card in the same space.
            data.weekly = false;
            if (token === generation) slot.innerHTML = elo;
        });
    }
    const errand = () => sending ? `<p class="sq-pitch">Set your score, then send it${sending.to ? ' to ' + esc(sending.to.name) : ''}.</p>` : '';
    const wait = (text, extra = '') => screen('Smartest School',`<div class="sq-center"><h2>${text}</h2>${errand()}</div>${extra}`);
    async function send(op, extra = {}, retries = 0) {
        if (op === 'join') {
            stop();
            practice = null;
        } else cancelRequests();
        const token = generation;
        const payload = op === 'join' ? {op,...extra} : {op,match:active.match,...extra};
        if (op === 'join' && !retries) {
            last = active = null;
            // A rematch has no rival to find: its own screen stays until the questions come.
            if (sending?.to) root.querySelectorAll('button.sq-main').forEach(b=>b.disabled=true);
            else wait('Finding a rival…');
        }
        try {
            const data = await (practice || post)(payload);
            if (token !== generation) return;
            active = data;
            if (data.phase === 'waiting') {
                if (!root.querySelector('[data-action=cancel]')) wait('Finding a rival…',btn('cancel','Cancel'));
                later(() => send('sync'),Math.min(data.remaining+10,250));
            } else if (data.phase === 'matched') {
                screen(practice ? 'Practice round' : 'Smartest School',`<div class="sq-center">${scores(data)}${
                    data.mode === 'classmate' && data.opponent?.name ? `<p>${esc(data.opponent.name)}’s last game</p>` : ''}${errand()}</div>`);
                later(()=>send('sync'),data.remaining+10);
            } else if (data.phase === 'cancelled') home();
            else if (data.phase === 'result') {
                if (practice) tally('practice_finish');
                result(data);
            } else round(data);
        } catch (err) {
            if (token !== generation) return;
            if (op !== 'join') return error(err,'sync');
            // The member API parses Retry-After. Guest requests keep the raw header.
            const minute = String(err.retryAfterSeconds ?? err.retryAfter) === '60';
            const full = err.status === 429 || err.status === 503;
            const lost = !full && (!err.status || err.status === 408 || err.status > 501);
            const retry = extra.challenge ? 'join' : sending ? 'set' : 'again';
            const give = () => full ? screen('Smartest School',`<div class="sq-center"><h2>${minute ? 'Try again in a minute.' :
                'Live games are full.'}</h2></div>${btn(retry,'Try again','sq-main')}`) : error(err,retry);
            // A challenge waits for its own five questions, and a score to send has to be a real one.
            // Any other live game becomes a practice round.
            const settle = () => extra.challenge || sending ? give() : offer(full,give);
            if (!full && !(lost && !extra.challenge)) return give();
            // Only retry a refused or unanswered start. Answers must never be
            // replayed, and school-wide minute limits need time.
            if (minute || retries >= (extra.challenge ? 2 : 1)) return settle();
            if (full) wait('Lots of players. Retrying…',btn('leave-queue','Cancel'));
            later(() => document.hidden ? settle() : send('join',extra,retries+1),
                (1000 + Math.random()*(extra.challenge ? 1200 : 300)) * (retries+1));
        }
    }
    async function offer(full, give) {
        const token = generation;
        try {
            const next = await (await import('./practice.js')).load();
            if (token !== generation) return;
            deal = next;
            screen('Practice round',`<div class="sq-center"><div class="sq-emblem">${logo}</div>
                <h2>${full ? 'Live games are full.' : 'Couldn’t connect.'}</h2><p class="sq-pitch">Play a quick practice round.</p></div>
                ${btn('practice','Play','sq-main')}`);
        } catch { if (token === generation) give(); }
    }
    function startPractice() {
        stop();
        last = null;
        active = {};
        practice = deal();
        tally('practice_start');
        send('sync');
    }
    function lookup() {
        stop();
        screen('Your school',`<h2>Find your school</h2><input type="search" aria-label="School, city or ZIP" placeholder="School, city or ZIP">
            <div class="sq-list"></div>${appLink}`);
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
    function represent(school) {
        stop();
        const token = generation;
        try { sessionStorage.setItem('valid:quiz-school',JSON.stringify({id:school.id,name:school.name})); } catch {}
        screen('Your school',`<div class="sq-center sq-selected">${mark({...school,logo:school.logo_url},'V')}
            <div class="sq-claim" aria-live="polite"><h2>${esc(school.name)}</h2><p></p></div></div>${appLink}${btn('lookup','Change school')}`);
        const say = (title, text = 'Join Valid to play for your school.') => {
            if (token !== generation) return;
            root.querySelector('h2').textContent = title;
            root.querySelector('.sq-claim p').textContent = text;
        };
        request('/school-quiz/guest-standing?school='+encodeURIComponent(school.id)).then(({you, rank, move})=>{
            // Where their best game would put the school, once they join. Until then it stands at move.from.
            if (!inApp && you?.best && you.counts && rank) return say(move?.from === rank ? `Your ${you.best} helps ${school.name}` :
                `Your ${you.best} puts ${school.name} at #${rank}`,'Join Valid to make it count.');
            const now = you?.counts && move ? move.from : rank;
            say(now ? `${school.name} is #${now} this week` : `Take the first spot for ${school.name}`);
        }).catch(()=>say(school.name));
    }
    const unlock = 'Unlock Classmates to see your school’s players.';
    const loadBoard=tab=>request('/school-quiz/rankings?scope='+tab+'&average=true&window=all&weekly=true');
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
            root.querySelector('.sq-board-place')?.replaceChildren();
            press(scope);
        } else screen('Rankings',`<div class="sq-center"><span role="status">Loading rankings…</span></div>`);
        try {
            const data = await loadBoard(scope);
            if (token !== generation) return;
            board = data;
            const weekly = data.weekly === true;
            const minimum = weekly ? 0 : averageMinimum(data);
            const mine = data.entries.find(r=>r.me);
            const five = weekly && local ? data.entries.map(r=>!!r.counts).lastIndexOf(true) : -1;
            const rows = data.entries.map((r,i) => {
                const tag = local && !r.me ? 'button' : 'div';
                const note = local ? '' : weekly ? r.seats ? plural(r.seats,'spot') + ' open' : '' :
                    minimum || r.games == null || r.accuracy == null ? '' : `${plural(r.games,'game')} · ${r.accuracy}% correct`;
                return `<${tag} class="sq-row${r.me ? ' me' : ''}" data-action="row-${i}">
                    <span>#${r.rank}</span>${local ? avatar(r) : mark(r,'V')}<span>${esc(r.me && local ? 'You' : r.name)}
                    ${note && `<small>${note}</small>`}</span>
                    <strong>${r.rating}</strong></${tag}>${i === five && i < data.entries.length-1 ? '<div class="sq-five">Top 5 count</div>' : ''}`;
            }).join('');
            // Someone who hides their school cannot take a spot for it.
            const out = weekly && data.hidden;
            const title = data.locked ? 'Classmates' : out && local ? 'No games yet this week' : local || weekly && !out ? 'Take the first spot' :
                scope === 'state' ? 'No schools ranked in your state yet' : 'No schools ranked nearby yet';
            const description = data.locked ? unlock : weekly ? out ? '' : 'Live games count for your school.' :
                local ? 'Play a ranked match to get on your school’s board.' :
                minimum ? `Schools rank by average Elo once ${minimum === 1 ? '1 student plays' : minimum+' students play'}.` : '';
            const empty = `<div class="sq-board-empty"><img src="/quiz/trophy.svg" width="78" height="78" alt="">
                <h2>${title}</h2><p>${description}</p></div>`;
            const place = mine?.rank && (local ? `You’re #${mine.rank} this week` : `#${mine.rank} this week`);
            const days = Math.floor(data.ends_in/86400);
            const label = weekly ? `<div class="sq-week"><small>New week ${days ? 'in ' + plural(days,'day') : 'tonight'}</small>${rows && '<small>Points</small>'}</div>` :
                rows && minimum ? '<small class="sq-average">Average Elo</small>' : '';
            screen('Rankings',`<div class="sq-board-home">${mark(data.school,'V')}<h2>${esc(data.school.name)}</h2>
                    ${weekly ? `<small>Rating ${esc(data.rating)}</small>
                        <p class="sq-board-place">${place ? `<b>${esc(place)}</b>` : ''}${data.last && !local ? `<span>Last week #${esc(data.last)}</span>` : ''}</p>` :
                    `<span><small>You</small>${esc(data.rating)} Elo</span>`}</div>
                ${tabs({school:'My school',nearby:'Within 50 mi',state:'State'},scope)}${weekly ? label : ''}
                <div class="sq-list">${weekly ? '' : label}${rows || empty}${rows && data.locked ? `<p class="sq-note">${unlock}</p>` : ''}</div>
                ${mine ? btn('rank-share',local?'Share my rank':'Share school rank') : ''}
                ${btn('again','Play 1v1','sq-main')}<div role="status"></div>`);
            // Switching tabs keeps the keyboard where it was.
            if (list) root.querySelector(`.sq-tabs [data-action=${scope}]`).focus({preventScroll:true});
        } catch (err) { if (token === generation) error(err,'board'); }
    }
    const averageMinimum = data => scope !== 'school' && Number.isInteger(data.minimum_players) && data.minimum_players > 0
        ? data.minimum_players : 0;
    // A rank picture names schools, never another student.
    function boardPicture() {
        const {entries, school, level} = board, weekly = board.weekly === true, personal = scope === 'school';
        const average = !weekly && averageMinimum(board) > 0;
        const index = entries.findIndex(r=>r.me), mine = entries[index];
        const visible = !personal && board.share_standings === true && (weekly || average);
        // Keep server ranks, including ties and gaps after the visible leaders.
        const start = Math.max(0,Math.min(index-2,entries.length-5));
        const lines = entries.slice(start,start+5).filter(r=>visible || r.me)
            .map(r=>({rank:r.rank,rating:r.rating,me:r.me,name:personal ? 'Me' : r.name}));
        return {school:school.name,logo:school.logo,rank:mine.rank,rating:mine.rating,scope,level,weekly,average,lines};
    }
    function cardPicture({school, rank, score, scope, level}) {
        return {school:school.name,logo:school.logo,rank,rating:score,scope,level,weekly:true};
    }
    async function shareRank(button, picture, back) {
        const token=generation;
        button.disabled=true;
        try {
            const {rankStory}=await import('./rank-story.js');
            const {file,alt}=await rankStory(picture);
            if(token!==generation || !button.isConnected)return;
            const payload={files:[file]};
            const shareable=navigator.share && navigator.canShare?.(payload);
            storyURL=URL.createObjectURL(file);
            screen('Share rank',`<div class="sq-story"><img src="${storyURL}" alt="${esc(alt)}"></div>
                ${shareable?btn('send-image','Share image','sq-main'):''}
                <a href="${storyURL}" download="smartest-school.png" class="${shareable?'':'sq-main'}">Save image</a>
                <div class="sq-other">${btn('rank-copy','Copy link')}${back}</div><div role="status"></div>`);
            if(shareable)root.querySelector('[data-action=send-image]').onclick=async()=>{
                try {
                    await navigator.share(payload);
                    tally('card_share');
                } catch(err){
                    if(token===generation && err.name!=='AbortError')root.querySelector('[role=status]').textContent='Save the image to share it.';
                }
            };
        } catch {
            if(token===generation && button.isConnected) {
                button.disabled=false;
                root.querySelector('[role=status]').textContent='Couldn’t create image. Try again.';
            }
        }
    }
    async function results() {
        stop();
        const token = generation;
        screen('Your challenge','<div class="sq-center"><span role="status">Loading…</span></div>');
        try {
            const data = await request('/school-quiz/results?challenge='+encodeURIComponent(owned));
            if (token !== generation) return;
            // Sharing from here sends the same link again.
            last = {challenge:owned,link:data.link,tiles:data.tiles};
            // Every row keeps room for the button, so nothing moves once the chats are known.
            const paired = friends && data.entries.some(r=>r.user_id);
            const rows = data.entries.map(r=>scoreRow({...r,me:false},{loss:'Beat you',win:'You won',draw:'Tied'}[r.result],
                paired ? '<span class="sq-again"></span>' : '')).join('');
            screen('Your challenge',`<h2 class="sq-tally">${data.plays ? `${Number(data.plays)} played<br>` : ''}<span>${data.wins ?
                `${Number(data.wins)} couldn’t beat you` : `Your score: ${Number(data.score)}`}</span></h2>
                <div class="sq-list">${rows}</div>${btn('share','Challenge a friend','sq-main')}${
                paired ? '' : small(btn('again','Play again'))}<div role="status"></div>`);
            mates = [];
            if (paired) Promise.all(data.entries.map((r,i)=>r.user_id && friends.find({user:r.user_id}).then(chat=>{
                if (!chat || token !== generation) return;
                mates[i] = chat;
                root.querySelectorAll('.sq-again')[i].innerHTML = `<button type="button" data-action="rematch-${i}"
                    aria-label="Rematch ${esc(r.name)}">Rematch</button>`;
            }).catch(()=>{}))).then(()=>{
                // Nobody to play again after all, so that room goes too.
                if (token === generation && !mates.length) root.querySelectorAll('.sq-again').forEach(slot=>slot.remove());
            });
        } catch (err) { if (token === generation) error(err,'results'); }
    }
    // Five new questions first. The score goes to that chat afterwards, and only when Send is tapped.
    function rematch(to) {
        stop();
        inside = false;
        sending = {to};
        screen('Smartest School',`<div class="sq-center sq-hero">${facing(to,'VS',[],' sq-matchup sq-start')}
            <h1 class="sq-ask">Set your score, then send it to ${esc(to.name)}.</h1></div>
            <small>5 questions · 10 seconds each</small>${btn('set','Play','sq-main')}`);
    }
    // Your best game of the week goes out as it is. With none, one game sets the score first.
    async function best(button) {
        const token = generation;
        button.disabled = true;
        let game;
        try { game = await request('/school-quiz/best',{method:'POST',body:'{}',quietDiagnostics:true}); } catch { /* Play one first. */ }
        if (token !== generation) return;
        button.disabled = false;
        if (Number.isInteger(game?.score) && UUID.test(game.challenge)) {
            last = {tiles:game.tiles,challenge:game.challenge,link:game.link,mate:last?.mate};
            return share(button,'share');
        }
        inside = false;
        sending = {};
        send('join');
    }
    async function deliver(button, text, url, action, token) {
        const current = () => token === generation && button.isConnected && root.contains(button);
        const sent = () => { if (action !== 'rank-copy') tally('link_share'); };
        const status = root.querySelector('[role=status]');
        status.replaceChildren();
        if (action === 'share' && navigator.share) {
            try {
                await navigator.share({text,url});
                return sent();
            } catch (err) {
                if (err.name === 'AbortError') return;
                if (err.name !== 'NotAllowedError' && err.name !== 'NotSupportedError') throw err;
            }
        }
        if (!current()) return;
        try {
            await navigator.clipboard.writeText(url);
            status.textContent = 'Link copied!';
            sent();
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
        const token = generation, game = last;
        const status = root.querySelector('[role=status]');
        const buttons = root.querySelectorAll('[data-action=share],[data-action=copy]');
        const hold = on => buttons.forEach(b=>b.disabled=on);
        status.replaceChildren();
        hold(true);
        try {
            if (!game.challenge) {
                const data = await post({op:'share',match:game.match});
                if (generation !== token || !button.isConnected || !root.contains(button)) return;
                game.challenge = data.challenge;
                game.link = data.link;
            }
            const url = game.link || `${location.origin}/quiz/?c=${game.challenge}`;
            const tiles = tilesOf(game.tiles);
            const text = wording(game.words?.share,90) || (tiles ? tilesText(tiles) + ' Can you beat me?' : 'Can you beat me in Smartest School?');
            const picture = tiles && (() => import('./challenge-story.js').then(story=>story.challengeStory({tiles,school:campus})));
            hold(false);
            if (friends && await friends.send({url,text,picture,to:game.to,sent:()=>tally('link_share')})) return;
            await deliver(button,text,url,action,token);
        } catch { status.textContent = 'Couldn’t share. Try again.'; }
        finally { hold(false); }
    }
    root.addEventListener('error',e=>{ if(e.target.closest?.('.sq-mark')) e.target.remove(); },true);
    root.onclick = e => {
        const link = e.target.closest('a');
        if (link?.download) tally('card_share');
        else if (link?.matches('[data-join]')) tally('join_tap');
        const b = e.target.closest('button');
        if (!b || b.disabled) return;
        if (b.dataset.pick !== undefined) {
            root.querySelectorAll('[data-pick]').forEach(el=>el.disabled=true);
            b.classList.add('picked');
            return send('answer',{choice:Number(b.dataset.pick),index:active.index});
        }
        const id = b.dataset.action;
        if (id === 'join' || id === 'again') {
            sending = null;
            if (id === 'join') inside = !challenge && side === 'mine';
            return send('join',id==='join' && challenge ? {challenge} : {});
        }
        if (id === 'others' || id === 'mine') return choose(id);
        if (id === 'set') return send('join');
        if (id === 'leave-queue') return home();
        if (id === 'cancel' || id === 'sync') return send(id);
        if (id === 'close') {
            stop();
            if (active?.phase==='waiting') post({op:'cancel',match:active.match}).catch(()=>{});
            if (member) close();
            else if (last && !root.querySelector('.sq-outcome')) result(last);
            else home();
        }
        if (id === 'practice') return startPractice();
        if (id === 'lookup') return lookup();
        if (id === 'rep') {
            let school;
            try { school = JSON.parse(sessionStorage.getItem('valid:quiz-school')); } catch {}
            return school?.id && school.name ? represent(school) : lookup();
        }
        if (id.startsWith('select-')) return represent(schools[Number(id.slice(7))]);
        if (['share','copy'].includes(id)) return share(b,id);
        if (!member) return;
        if (id === 'rank-share') return shareRank(b,boardPicture(),btn('board','Back to rankings'));
        if (id === 'card-share') return shareRank(b,cardPicture(last.standing),btn('back','Back'));
        if (id === 'back') return result(last);
        if (id === 'best') return best(b);
        if (id === 'rematch') return rematch(last.mate);
        if (id.startsWith('rematch-')) return rematch(mates[Number(id.slice(8))]);
        if (id === 'results') return results();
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
    else if (member && owned) results();
    else home();
    return stop;
}
