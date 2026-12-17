import{a as p,b as V,d as P,f as g,g as C,h as y,i as N,j as _,k as j,l as S,m as T,n as Q}from"./chunk-4PZT2DSU.js";function i(t){return String(t??"").replace(/[&<>"']/g,r=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[r])}function B({title:t,subtitle:r,expiry:o,share:u,imageURL:f}){return`<button class="votes-entry" type="button" data-votes-are-in-entry aria-label="${i(`${t}. ${r}. ${o}`)}">
        <span class="votes-entry-thumb" aria-hidden="true">${f?`<img src="${i(f)}" alt="" decoding="async" width="1080" height="1920">`:""}</span>
        <span class="votes-entry-copy">
            <strong>${i(t)}</strong>
            <span class="votes-entry-subtitle">${i(r)}</span>
            <small><svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.5"/><path d="M8 3.5V8H5"/></svg>${i(o)}</small>
            <span class="votes-entry-share">${i(u)}</span>
        </span>
    </button>`}function H(t,r){let o=r?"share-reveal":"share-card",u=t.sharing&&t.sharingReveal===r?t.sharing:null;return`<div class="votes-share-tray" role="group" aria-label="${i(t.copy.share)}">
        <span class="votes-share-tab" aria-hidden="true">${i(t.copy.share)}</span>
        ${t.shareMethods.map(f=>`<button class="votes-share-option" type="button" data-votes-action="${o}" data-method="${i(f)}" ${t.sharing?"disabled":""} ${u===f?'aria-busy="true"':""}>
            <span class="votes-share-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="${f==="save"?"M12 3v13m-5-5 5 5 5-5M4 21h16":"M12 15V2m-4 4 4-4 4 4M7.5 9H5v12h14V9h-2.5"}"/>
                </svg>
            </span>
            <span>${i(f==="save"?t.copy.save:t.copy.share)}</span>
        </button>`).join("")}
    </div>`}function x(t,r){return`<p class="votes-note" role="status">${t.notePlace===r&&t.note?i(t.note):""}</p>`}function ne(t){let{copy:r}=t,o=t.hasRevealPage?`<button class="votes-step ${t.sharedCard?"primary":""}" type="button" data-votes-action="next">${i(r.seeWhoPickedYou)}</button>`:`<button class="votes-step ${t.sharedCard?"primary":""}" type="button" data-votes-action="done">${i(r.done)}</button>`;return`<div class="votes-page votes-page-card">
        <div class="votes-card-group">
            <figure class="votes-card-hero" aria-label="${i(r.cardTitle)}">
                ${t.cardImageURL?`<img src="${i(t.cardImageURL)}" alt="" decoding="async" width="1080" height="1920">`:""}
            </figure>
            ${H(t,!1)}
            ${x(t,"shares")}
            ${o}
        </div>
    </div>`}var I="M24 40C19 37 4 27 4 16C4 5 17 2 23 12C30 1 44 5 44 16C44 26 31 36 24 40Z";function re(t){return`<div class="votes-envelope sealed">
        <svg aria-hidden="true" class="votes-flap" viewBox="0 0 332 109" preserveAspectRatio="none">
            <path d="M-5-5H337V3L176 83Q166 89 156 83L-5 3Z" fill="#ffb15e" stroke="#000" stroke-width="3"/>
        </svg>
        <span class="votes-seal" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 48 48">
            <path d="${I}" fill="#ffb6d5" stroke="#000" stroke-width="4.5" stroke-linejoin="round"/>
        </svg></span>
        <strong>${i(t)}</strong>
    </div>`}function se(t){let r=t.photoURL?`<img src="${i(t.photoURL)}" alt="" decoding="async" width="98" height="98">`:`<svg viewBox="0 0 100 100" aria-hidden="true">
            <g fill="#ffb6d5"><ellipse cx="27" cy="57" rx="8" ry="4"/><ellipse cx="73" cy="57" rx="8" ry="4"/></g>
            <ellipse cx="35" cy="45" rx="3.4" ry="5"/><ellipse cx="65" cy="45" rx="3.4" ry="5"/>
            <path d="M37 55Q50 72 64 55" fill="none" stroke="#000" stroke-width="3.5" stroke-linecap="round"/>
        </svg>`,o=t.voterName;return`<div class="votes-envelope opened">
        <svg class="votes-envelope-layer" viewBox="0 0 338 288" preserveAspectRatio="none" aria-hidden="true">
            <path d="M4 155L157 6Q169-4 181 6L333 155V270Q333 282 319 282H18Q4 282 4 270Z"
                fill="#ffb15e" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
        </svg>
        <div class="votes-letter">
            <span class="votes-voter-photo" aria-hidden="true">${r}</span>
            <strong class="votes-voter-name${o.length>18?" votes-name-long":o.length>13?" votes-name-medium":""}">${i(o)}</strong>
            <span class="votes-picked-line">${i(t.pickedLine)}</span>
        </div>
        <svg class="votes-envelope-layer" viewBox="0 0 338 288" preserveAspectRatio="none" aria-hidden="true">
            <path d="M7 182L162 243Q170 246 178 243L336 182V272Q336 287 321 287H22Q7 287 7 272Z"/>
            <path d="M2 177L160 239Q168 242 176 239L332 177V265Q332 281 316 281H18Q2 281 2 265Z"
                fill="#ffbf7e" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
            <path d="M15 272L126 226M319 272L209 226" stroke="#d68b45" stroke-width="2"/>
            <svg x="156" y="238" width="26" height="26" viewBox="0 0 48 48">
                <path d="${I}" fill="#ffb6d5" stroke="#000" stroke-width="3.7" stroke-linejoin="round"/>
            </svg>
        </svg>
    </div>`}function oe(t){let{copy:r,envelope:o}=t;return o.kind==="sealed"?`<div class="votes-page votes-page-reveal">
            ${re(r.whoPicked)}
            <button class="votes-open" type="button" data-votes-action="open" ${t.isRevealing?'disabled aria-busy="true"':""}>${i(r.openEnvelope)}</button>
            ${x(t,"envelope")}
        </div>`:`<div class="votes-page votes-page-reveal">
        ${se(o)}
        ${H(t,!0)}
        ${x(t,"envelope")}
        ${t.chatAvailable?`<button class="votes-step votes-chat" type="button" data-votes-action="chat" ${t.isOpeningChat?'disabled aria-busy="true"':""}>${i(o.chatLabel)}</button>`:""}
        <button class="votes-done" type="button" data-votes-action="done">${i(r.done)}</button>
    </div>`}function Z(t){let{copy:r}=t,o=t.phase==="loaded"&&t.page==="reveal"?`<button class="votes-round-button" type="button" data-votes-action="back" aria-label="${i(r.back)}">‹</button>`:`<button class="votes-round-button" type="button" data-votes-action="close" aria-label="${i(r.close)}">×</button>`,u;return t.phase==="loading"?u='<div class="votes-status" aria-busy="true"></div>':t.phase==="failed"||t.phase==="unavailable"?u=`<div class="votes-status"><p>${i(t.phase==="failed"?r.loadFailed:r.notAvailable)}</p>
            ${t.phase==="failed"?`<button class="votes-open" type="button" data-votes-action="retry">${i(r.retry)}</button>`:""}</div>`:u=t.page==="reveal"?oe(t):ne(t),`<div class="votes-screen-inner"><header class="votes-header">${o}</header>${u}</div>`}var ie=3e3;function K(){let t=document.querySelector("link[data-votes-are-in-styles]");if(t)return t.sheet?Promise.resolve():new Promise(u=>t.addEventListener("load",u,{once:!0}));let r=document.createElement("link");r.rel="stylesheet",r.href=new URL("./votes-are-in-styles-c576dbf611.css",import.meta.url).href,r.dataset.votesAreInStyles="";let o=new Promise(u=>{r.addEventListener("load",u,{once:!0}),r.addEventListener("error",u,{once:!0})});return document.head.append(r),o}var le="votesAreInScreen";function ce(t){let r=URL.createObjectURL(t),o=document.createElement("a");o.href=r,o.download=t.name,document.body.append(o),o.click(),o.remove(),setTimeout(()=>URL.revokeObjectURL(r),1e3)}function pe({getAPI:t,getUserId:r,getConfig:o,getInstallId:u,openScreen:f,closeScreen:m,openChat:Y,chatsEnabled:D,shareCards:F,storage:w=globalThis.localStorage}){let c={recap:null,key:null,imageURL:null,generation:0},d=null,s=null,R=()=>o?.()?.votes_are_in_enabled!==!1;function k(e,n=null){try{let a=S(e,n,u?.());a&&Promise.resolve(t().sendOnboardingEvents?.(a)).catch(()=>null)}catch{}}async function L(e){let n=JSON.stringify(e);if(c.key===n&&c.imageURL)return{url:c.imageURL,file:c.file};let a=await(await F()).createVotesAreInCardFile(e);return c.imageURL&&URL.revokeObjectURL(c.imageURL),Object.assign(c,{key:n,file:a,imageURL:URL.createObjectURL(a)}),{url:c.imageURL,file:a}}async function q(e){if(!e)return;let n=++c.generation,a=r();if(!R()||!a){c.recap=null,await M(e);return}try{let l=await t().getVotesAreIn(a);if(n!==c.generation)return;c.recap=l}catch(l){if(n!==c.generation)return;l?.status===404&&(c.recap=null)}await M(e)}async function M(e){let n=c.generation,a=g(c.recap);if(!a){e.replaceChildren(),e.hidden=!0;return}let l=null;try{l=(await L(a)).url}catch{}n===c.generation&&(await K(),n===c.generation&&(e.hidden=!1,e.innerHTML=B({title:p.entryTitle(a.year),subtitle:p.entrySubtitle,expiry:p.entryExpiry,share:p.share,imageURL:l})))}function J(){return d||(d=document.createElement("section"),d.id=le,d.className="detail-screen votes-are-in-screen hidden",d.setAttribute("role","dialog"),d.setAttribute("aria-modal","true"),d.setAttribute("aria-label",p.cardTitle),d.addEventListener("click",ee),document.body.append(d),d)}function W(e,n){let a=g(e);return{source:n,phase:a?"loaded":"loading",page:"card",recap:a?e:null,reveal:a?C(e.reveal):null,cardImageURL:null,cardFile:null,revealFile:null,revealFileKey:null,sharing:null,sharingReveal:!1,isRevealing:!1,isOpeningChat:!1,sharedCard:!1,sharedReveal:!1,note:null,notePlace:"shares"}}async function U({source:e="settings",initial:n=c.recap}={}){let a=r();a&&(await K(),r()===a&&(s=W(n,e),J(),v(),f(d),k("votes_are_in.opened",e),j(w,a),E()))}function O(){d&&!d.classList.contains("hidden")&&m(d)}async function E(){let e=s;e.recap||(e.phase="loading"),v();try{let n=await t().getVotesAreIn(r());if(e!==s)return;g(n)?(e.recap=n,e.reveal?.state!=="used"&&(e.reveal=C(n.reveal)),e.phase="loaded"):e.recap||(e.phase="unavailable")}catch(n){if(e!==s||e.recap)return;e.phase=n?.status===404?"unavailable":"failed"}v(),z()}async function z(){let e=s,n=g(e?.recap);if(n)try{let{url:a,file:l}=await L(n);if(e!==s)return;e.cardImageURL=a,e.cardFile=l,v()}catch{}}async function $(){let e=s,n=g(e?.recap),a=y(e?.reveal);if(!n||a.kind!=="opened")return null;let l=JSON.stringify([n,a.voter,a.picks]);if(e.revealFileKey===l&&e.revealFile)return e.revealFile;let h=a.voter.profilePictureURL?t().assetURL(a.voter.profilePictureURL):null,b=await(await F()).createVotesAreInRevealFile(n,{voterName:a.voter.fullName,photoURL:h,picks:a.picks});return e===s&&Object.assign(e,{revealFile:b,revealFileKey:l}),b}async function A(e,n){let a=s;if(!a||a.sharing)return;a.sharing=n,a.sharingReveal=e,a.note=null,a.notePlace=e?"envelope":"shares",v();let l=t().shareVotesAreIn(r());l.catch(()=>null);try{let h=e?a.revealFile&&a.revealFileKey?a.revealFile:await $():a.cardFile||(await L(g(a.recap))).file;if(!h)throw new Error("Could not render image.");let b=await Q(h,{method:n,save:ce});b==="saved"&&k(e?"votes_are_in.reveal_share":"votes_are_in.card_share","save"),b!=="cancelled"&&(a.note=b==="saved"?p.saved:p.sharedNote,e?a.sharedReveal=!0:a.sharedCard=!0,await l.catch(()=>t().shareVotesAreIn(r()).catch(()=>null)))}catch{a.note=p.shareFailed}finally{a.sharing=null,a.sharingReveal=!1,a===s&&v()}}async function G(){let e=s;if(!(!e||e.isRevealing||y(e.reveal).kind!=="sealed")){e.isRevealing=!0,e.note=null,e.notePlace="envelope",v();try{e.reveal=N(await t().revealVotesAreIn(r())),y(e.reveal).kind==="opened"&&(k("votes_are_in.reveal_opened"),$().catch(()=>null))}catch(n){n?.status===409||n?.detail?.code==="no_real_voter"?e.reveal={state:"unavailable",voter:null,picks:null}:e.note=p.revealFailed}finally{e.isRevealing=!1,e===s&&v()}}}async function X(){let e=s,n=y(e?.reveal);if(!(!e||e.isOpeningChat||n.kind!=="opened")){e.isOpeningChat=!0,e.note=null,e.notePlace="envelope",v();try{let a=await t().createChat(r(),[n.voter.userId]),l=a?.chat?.id||a?.id;if(!l)throw new Error("No chat.");k("votes_are_in.chat_opened"),e.isOpeningChat=!1,m(d,{leaving:!0}),Y(l);return}catch{e.note=p.chatFailed}e.isOpeningChat=!1,e===s&&v()}}function ee(e){let n=e.target.closest("[data-votes-action]");if(!n||n.disabled||!s)return;let a=n.dataset.votesAction;if(a==="close"||a==="done")O();else if(a==="back")s.page="card",s.note=null,v();else if(a==="next"){if(y(s.reveal).kind==="hidden")return;s.page="reveal",s.note=null,v(),y(s.reveal).kind==="opened"&&$().catch(()=>null)}else a==="retry"?E():a==="share-card"?A(!1,n.dataset.method):a==="share-reveal"?A(!0,n.dataset.method):a==="open"?G():a==="chat"&&X()}function v(){if(!d||!s)return;let e=g(s.recap),n=y(s.reveal),a=s.cardFile||new File([new Blob],"card.png",{type:"image/png"}),l=T(globalThis.navigator,a),h=e?.year??2026;d.innerHTML=Z({copy:p,phase:s.phase,page:n.kind==="hidden"?"card":s.page,card:e,cardImageURL:s.cardImageURL,hasRevealPage:n.kind!=="hidden",envelope:n.kind==="opened"?{kind:"opened",voterName:n.voter.fullName,photoURL:n.voter.profilePictureURL?t().assetURL(n.voter.profilePictureURL):null,pickedLine:V(n.picks,h),chatLabel:P(n.voter.fullName)}:{kind:n.kind},shareMethods:l,sharing:s.sharing,sharingReveal:s.sharingReveal,sharedCard:s.sharedCard,sharedReveal:s.sharedReveal,isRevealing:s.isRevealing,isOpeningChat:s.isOpeningChat,chatAvailable:D?.()===!0,note:s.note,notePlace:s.notePlace})}async function ae({isBusy:e=()=>!1,delayMs:n=ie}={}){let a=r();if(!a||!R()||!_(w,a))return!1;await new Promise(h=>setTimeout(h,n));let l;try{l=await t().getVotesAreIn(a)}catch{return!1}return!g(l)||r()!==a||!R()||!_(w,a)||e()?!1:(c.recap=l,await U({source:"auto",initial:l}),!0)}function te(){c.generation++,c.recap=null,s=null,d&&!d.classList.contains("hidden")&&m(d,{leaving:!0})}return{refreshEntry:q,open:U,close:O,maybeAutoOpen:ae,reset:te,get screen(){return d}}}export{pe as createVotesAreIn};
//# sourceMappingURL=chunk-36KT3H6D.js.map
