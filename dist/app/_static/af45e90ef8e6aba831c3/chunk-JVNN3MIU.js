function s(e){return String(e??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t])}function y({title:e,subtitle:t,expiry:o,share:a,imageURL:n}){return`<button class="votes-entry" type="button" data-votes-are-in-entry aria-label="${s(`${e}. ${t}. ${o}`)}">
        <span class="votes-entry-thumb" aria-hidden="true">${n?`<img src="${s(n)}" alt="" decoding="async" width="1080" height="1920">`:""}</span>
        <span class="votes-entry-copy">
            <strong>${s(e)}</strong>
            <span class="votes-entry-subtitle">${s(t)}</span>
            <small><svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.5"/><path d="M8 3.5V8H5"/></svg>${s(o)}</small>
            <span class="votes-entry-share">${s(a)}</span>
        </span>
    </button>`}function h({label:e,shareLabel:t,saveLabel:o,methods:a,sharing:n,busyMethod:c,action:p,extraAttributes:l=""}){return`<div class="votes-share-tray" role="group" aria-label="${s(e)}">
        <span class="votes-share-tab" aria-hidden="true">${s(e)}</span>
        ${a.map(r=>`<button class="votes-share-option" type="button" data-votes-action="${s(p)}" data-method="${s(r)}" ${n?"disabled":""} ${c===r?'aria-busy="true"':""}${l?` ${l}`:""}>
            <span class="votes-share-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="${r==="save"?"M12 3v13m-5-5 5 5 5-5M4 21h16":"M12 15V2m-4 4 4-4 4 4M7.5 9H5v12h14V9h-2.5"}"/>
                </svg>
            </span>
            <span>${s(r==="save"?o:t)}</span>
        </button>`).join("")}
    </div>`}function d(e,t){return h({label:e.copy.share,shareLabel:e.copy.share,saveLabel:e.copy.save,methods:e.shareMethods,sharing:!!e.sharing,busyMethod:e.sharing&&e.sharingReveal===t?e.sharing:null,action:t?"share-reveal":"share-card"})}function i(e,t){return`<p class="votes-note" role="status">${e.notePlace===t&&e.note?s(e.note):""}</p>`}function u(e){let{copy:t}=e,o=e.hasRevealPage?`<button class="votes-step ${e.sharedCard?"primary":""}" type="button" data-votes-action="next">${s(t.seeWhoPickedYou)}</button>`:`<button class="votes-step ${e.sharedCard?"primary":""}" type="button" data-votes-action="done">${s(t.done)}</button>`;return`<div class="votes-page votes-page-card">
        <div class="votes-card-group">
            <figure class="votes-card-hero" aria-label="${s(t.cardTitle)}">
                ${e.cardImageURL?`<img src="${s(e.cardImageURL)}" alt="" decoding="async" width="1080" height="1920">`:""}
            </figure>
            ${d(e,!1)}
            ${i(e,"shares")}
            ${o}
        </div>
    </div>`}var v="M24 40C19 37 4 27 4 16C4 5 17 2 23 12C30 1 44 5 44 16C44 26 31 36 24 40Z";function g(e){return`<div class="votes-envelope sealed">
        <svg aria-hidden="true" class="votes-flap" viewBox="0 0 332 109" preserveAspectRatio="none">
            <path d="M-5-5H337V3L176 83Q166 89 156 83L-5 3Z" fill="#ffb15e" stroke="#000" stroke-width="3"/>
        </svg>
        <span class="votes-seal" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 48 48">
            <path d="${v}" fill="#ffb6d5" stroke="#000" stroke-width="4.5" stroke-linejoin="round"/>
        </svg></span>
        <strong>${s(e)}</strong>
    </div>`}function b(e){let t=e.photoURL?`<img src="${s(e.photoURL)}" alt="" decoding="async" width="98" height="98">`:`<svg viewBox="0 0 100 100" aria-hidden="true">
            <g fill="#ffb6d5"><ellipse cx="27" cy="57" rx="8" ry="4"/><ellipse cx="73" cy="57" rx="8" ry="4"/></g>
            <ellipse cx="35" cy="45" rx="3.4" ry="5"/><ellipse cx="65" cy="45" rx="3.4" ry="5"/>
            <path d="M37 55Q50 72 64 55" fill="none" stroke="#000" stroke-width="3.5" stroke-linecap="round"/>
        </svg>`,o=e.voterName;return`<div class="votes-envelope opened">
        <svg class="votes-envelope-layer" viewBox="0 0 338 288" preserveAspectRatio="none" aria-hidden="true">
            <path d="M4 155L157 6Q169-4 181 6L333 155V270Q333 282 319 282H18Q4 282 4 270Z"
                fill="#ffb15e" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
        </svg>
        <div class="votes-letter">
            <span class="votes-voter-photo" aria-hidden="true">${t}</span>
            <strong class="votes-voter-name${o.length>18?" votes-name-long":o.length>13?" votes-name-medium":""}">${s(o)}</strong>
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
    </div>`}function $(e){let{copy:t,envelope:o}=e;return o.kind==="sealed"?`<div class="votes-page votes-page-reveal">
            ${g(t.whoPicked)}
            <button class="votes-open" type="button" data-votes-action="open" ${e.isRevealing?'disabled aria-busy="true"':""}>${s(t.openEnvelope)}</button>
            ${i(e,"envelope")}
        </div>`:`<div class="votes-page votes-page-reveal">
        ${b(o)}
        ${d(e,!0)}
        ${i(e,"envelope")}
        ${e.chatAvailable?`<button class="votes-step votes-chat" type="button" data-votes-action="chat" ${e.isOpeningChat?'disabled aria-busy="true"':""}>${s(o.chatLabel)}</button>`:""}
        <button class="votes-done" type="button" data-votes-action="done">${s(t.done)}</button>
    </div>`}function f(e){let{copy:t}=e,o=e.phase==="loaded"&&e.page==="reveal"?`<button class="votes-round-button" type="button" data-votes-action="back" aria-label="${s(t.back)}">‹</button>`:`<button class="votes-round-button" type="button" data-votes-action="close" aria-label="${s(t.close)}">×</button>`,a;return e.phase==="loading"?a='<div class="votes-status" aria-busy="true"></div>':e.phase==="failed"||e.phase==="unavailable"?a=`<div class="votes-status"><p>${s(e.phase==="failed"?t.loadFailed:t.notAvailable)}</p>
            ${e.phase==="failed"?`<button class="votes-open" type="button" data-votes-action="retry">${s(t.retry)}</button>`:""}</div>`:a=e.page==="reveal"?$(e):u(e),`<div class="votes-screen-inner"><header class="votes-header">${o}</header>${a}</div>`}export{y as a,h as b,f as c};
//# sourceMappingURL=chunk-JVNN3MIU.js.map
