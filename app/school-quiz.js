import { mediaImageMarkup } from './media-url.js';
import { count, mount } from '../quiz/game.js';

// The member's chats, for the quiz: where a rematch can go, and the sheet a score is sent from.
function quizFriends({api, open, me, config}) {
    let parts, reading, pages = 0, all = false, busy = false;
    const seen = new Map();
    const load = () => parts ||= Promise.all([import('./for-you/share.js'),import('./for-you/api.js'),import('./for-you/post-editor-style.js')])
        .then(async([share,{createForYouAPI},{feedStyles}])=>{
            await feedStyles();
            return {...share,feed:createForYouAPI({getAPI:()=>api,getUserId:()=>api.user?.id || null,getConfig:config})};
        }).catch(err=>{ parts = null; throw err; });
    // Two pages of the newest chats at most: the whole list is a heavy read, and a rematch is with someone recent.
    const read = async ({feed}) => {
        const page = await feed.chats(seen.size);
        for (const chat of page) if (chat?.id) seen.set(String(chat.id),chat);
        all = ++pages === 2 || page.length < 50;
    };
    return {
        me,
        /** The chat a rematch goes to: `room` itself, else the one with only `user` in it. */
        async find({room, user}) {
            if (!room && !user) return null;
            const parts = await load();
            const {feed, sendableChats, isGroup} = parts;
            if (!feed.chatsEnabled()) return null;
            const other = chat => !isGroup(chat) && (chat.member_previews || []).some(m=>String(m?.user_id) === String(user));
            for (;;) {
                const chats = sendableChats([...seen.values()]);
                const chat = room && chats.find(c=>String(c.id) === String(room)) || user && (all || !room) && chats.find(other);
                if (chat) {
                    const group = isGroup(chat), name = String(chat.pair_display_name || chat.display_name || chat.name || '').trim();
                    return {id:chat.id,name:group ? name : name.split(/\s+/)[0],
                        profile_picture_url:group ? chat.chat_photo_url : chat.pair_profile_picture_url || chat.member_previews[0]?.profile_picture_url};
                }
                if (all) return null;
                await (reading ||= read(parts).finally(()=>{ reading = null; }));
            }
        },
        /** False when the sheet couldn't be opened, so the link can go out another way. */
        async send({score, url, text, picture, to, sent}) {
            if (busy) return true;
            busy = true;
            try {
                const {shareSheet, feed} = await load();
                if (!open()) return true;
                await shareSheet({api:feed,chatsEnabled:feed.chatsEnabled(),challenge:{score,url,text,picture,first:to?.id,sent}});
                return true;
            } catch { return !open(); } finally { busy = false; }
        }
    };
}

// What home was told last time, so that it opens as it will stay. One member at a time.
let known = {};
export function openQuiz({api, profile, destination, challenge, room, me = () => null, config = () => null}) {
    const dialog = document.createElement('dialog');
    dialog.className = 'sq';
    dialog.setAttribute('aria-label','Smartest School');
    if (!document.querySelector('link[href="/quiz/style.css"]')) {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = '/quiz/style.css';
        document.head.append(css);
    }
    document.body.append(dialog);
    if (known.member !== api.user?.id) known = {member:api.user?.id};
    const friends = quizFriends({api, me, config, open:()=>dialog.open});
    const stop = mount(dialog, {member:true, photo:mediaImageMarkup, destination, challenge, room, friends, known, profile, request:api.request.bind(api), close:()=>dialog.close()});
    dialog.addEventListener('close',()=>{stop(); dialog.remove();},{once:true});
    dialog.showModal();
    return dialog;
}

// Only a successful registration can bind a guest to a new member. A sign-in
// or account switch must not consume another player's guest history.
export async function claimGuestElo(api, created = false) {
    const slot = 'valid:quiz-claim';
    const user = api.user?.id;
    if (!user) return;
    try {
        const pending = JSON.parse(sessionStorage.getItem(slot));
        if (created) count('account', pending?.link === true);
        if (!/^[a-f0-9]{64}$/.test(pending?.key || '')) return;
        if (!pending.user && created) {
            pending.user = user;
            sessionStorage.setItem(slot, JSON.stringify(pending));
        }
        if (pending.user !== user) {
            sessionStorage.removeItem(slot);
            return;
        }
        const result = await api.request('/school-quiz/claim', {
            method:'POST', headers:{'X-Quiz-Guest':pending.key}, quietDiagnostics:true,
            silentAuthFailure:true, timeoutMs:4000
        });
        if (result.claimed && localStorage.getItem('valid:quiz-guest') === pending.key) {
            localStorage.removeItem('valid:quiz-guest');
        }
        if (sessionStorage.getItem(slot) === JSON.stringify(pending)) sessionStorage.removeItem(slot);
    } catch { /* Retry the bound claim on the next quiz open without interrupting signup. */ }
}
