import{c as n}from"./chunk-W5UKPUJ5.js";function s(e){return String(e??"").replace(/[&<>"']/g,a=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[a])}function k({title:e,subtitle:a,expiry:t,share:o,imageURL:r}){return`<button class="votes-entry" type="button" data-votes-are-in-entry aria-label="${s(`${e}. ${a}. ${t}`)}">
        <span class="votes-entry-thumb" aria-hidden="true">${r?`<img src="${s(r)}" alt="" decoding="async" width="1080" height="1920">`:""}</span>
        <span class="votes-entry-copy">
            <strong>${s(e)}</strong>
            <span class="votes-entry-subtitle">${s(a)}</span>
            <small>${n("clock")}${s(t)}</small>
            <span class="votes-entry-share">${s(o)}</span>
        </span>
    </button>`}function h({label:e,shareLabel:a,saveLabel:t,methods:o,sharing:r,busyMethod:p,action:u,extraAttributes:d=""}){return`<div class="votes-share-tray" role="group" aria-label="${s(e)}">
        <span class="votes-share-tab" aria-hidden="true">${s(e)}</span>
        ${o.map(i=>`<button class="votes-share-option" type="button" data-votes-action="${s(u)}" data-method="${s(i)}" ${r?"disabled":""} ${p===i?'aria-busy="true"':""}${d?` ${d}`:""}>
            <span class="votes-share-icon" aria-hidden="true">
                ${n(i==="save"?"save-down":"upload")}
            </span>
            <span>${s(i==="save"?t:a)}</span>
        </button>`).join("")}
    </div>`}function c(e,a){return h({label:e.copy.share,shareLabel:e.copy.share,saveLabel:e.copy.save,methods:e.shareMethods,sharing:!!e.sharing,busyMethod:e.sharing&&e.sharingReveal===a?e.sharing:null,action:a?"share-reveal":"share-card"})}function l(e,a){return`<p class="votes-note" role="status">${e.notePlace===a&&e.note?s(e.note):""}</p>`}function b(e){let{copy:a}=e,t=e.hasRevealPage?`<button class="votes-step ${e.sharedCard?"primary":""}" type="button" data-votes-action="next">${s(a.seeWhoPickedYou)}${n("next")}</button>`:`<button class="votes-step ${e.sharedCard?"primary":""}" type="button" data-votes-action="done">${s(a.done)}</button>`;return`<div class="votes-page votes-page-card">
        <div class="votes-card-group">
            <figure class="votes-card-hero" aria-label="${s(a.cardTitle)}">
                ${e.cardImageURL?`<img src="${s(e.cardImageURL)}" alt="" decoding="async" width="1080" height="1920">`:""}
            </figure>
            ${c(e,!1)}
            ${l(e,"shares")}
            ${t}
        </div>
    </div>`}var v="M24 40C19 37 4 27 4 16C4 5 17 2 23 12C30 1 44 5 44 16C44 26 31 36 24 40Z";function $(e){return`<div class="votes-envelope sealed">
        <svg aria-hidden="true" class="votes-flap" viewBox="0 0 332 109" preserveAspectRatio="none">
            <path d="M-5-5H337V3L176 83Q166 89 156 83L-5 3Z" fill="#ffb15e" stroke="#000" stroke-width="3"/>
        </svg>
        <span class="votes-seal" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 48 48">
            <path d="${v}" fill="#ffb6d5" stroke="#000" stroke-width="4.5" stroke-linejoin="round"/>
        </svg></span>
        <strong>${s(e)}</strong>
    </div>`}function g(e){let a=e.photoURL?`<img src="${s(e.photoURL)}" alt="" decoding="async" width="98" height="98">`:`<svg viewBox="0 0 100 100" aria-hidden="true">
            <g fill="#ffb6d5"><ellipse cx="27" cy="57" rx="8" ry="4"/><ellipse cx="73" cy="57" rx="8" ry="4"/></g>
            <ellipse cx="35" cy="45" rx="3.4" ry="5"/><ellipse cx="65" cy="45" rx="3.4" ry="5"/>
            <path d="M37 55Q50 72 64 55" fill="none" stroke="#000" stroke-width="3.5" stroke-linecap="round"/>
        </svg>`,t=e.voterName;return`<div class="votes-envelope opened">
        <svg class="votes-envelope-layer" viewBox="0 0 338 288" preserveAspectRatio="none" aria-hidden="true">
            <path d="M4 155L157 6Q169-4 181 6L333 155V270Q333 282 319 282H18Q4 282 4 270Z"
                fill="#ffb15e" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
        </svg>
        <div class="votes-letter">
            <span class="votes-voter-photo" aria-hidden="true">${a}</span>
            <strong class="votes-voter-name${t.length>18?" votes-name-long":t.length>13?" votes-name-medium":""}">${s(t)}</strong>
            <span class="votes-picked-line">${s(e.pickedLine)}</span>
        </div>
        <svg class="votes-envelope-layer" viewBox="0 0 338 288" preserveAspectRatio="none" aria-hidden="true">
            <path d="M7 182L162 243Q170 246 178 243L336 182V272Q336 287 321 287H22Q7 287 7 272Z"/>
            <path d="M2 177L160 239Q168 242 176 239L332 177V265Q332 281 316 281H18Q2 281 2 265Z"
                fill="#ffbf7e" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
            <path d="M15 272L126 226M319 272L209 226" stroke="#d68b45" stroke-width="2"/>
            <svg x="156" y="238" width="26" height="26" viewBox="0 0 48 48">
                <path d="${v}" fill="#ffb6d5" stroke="#000" stroke-width="3.7" stroke-linejoin="round"/>
            </svg>
        </svg>
    </div>`}function y(e){let{copy:a,envelope:t}=e;return t.kind==="sealed"?`<div class="votes-page votes-page-reveal">
            ${$(a.whoPicked)}
            <button class="votes-open" type="button" data-votes-action="open" ${e.isRevealing?'disabled aria-busy="true"':""}>${s(a.openEnvelope)}</button>
            ${l(e,"envelope")}
        </div>`:`<div class="votes-page votes-page-reveal">
        ${g(t)}
        ${c(e,!0)}
        ${l(e,"envelope")}
        ${e.chatAvailable?`<button class="votes-step votes-chat" type="button" data-votes-action="chat" ${e.isOpeningChat?'disabled aria-busy="true"':""}>${s(t.chatLabel)}${n("next")}</button>`:""}
        <button class="votes-done" type="button" data-votes-action="done">${s(a.done)}</button>
    </div>`}function w(e){let{copy:a}=e,t=e.phase==="loaded"&&e.page==="reveal"?`<button class="votes-round-button" type="button" data-votes-action="back" aria-label="${s(a.back)}">${n("back")}</button>`:`<button class="votes-round-button" type="button" data-votes-action="close" aria-label="${s(a.close)}">${n("close")}</button>`,o;return e.phase==="loading"?o='<div class="votes-status" aria-busy="true"></div>':e.phase==="failed"||e.phase==="unavailable"?o=`<div class="votes-status"><p>${s(e.phase==="failed"?a.loadFailed:a.notAvailable)}</p>
            ${e.phase==="failed"?`<button class="votes-open" type="button" data-votes-action="retry">${s(a.retry)}</button>`:""}</div>`:o=e.page==="reveal"?y(e):b(e),`<div class="votes-screen-inner"><header class="votes-header">${t}</header>${o}</div>`}export{k as a,h as b,w as c};
//# sourceMappingURL=chunk-TUXE72VF.js.map
