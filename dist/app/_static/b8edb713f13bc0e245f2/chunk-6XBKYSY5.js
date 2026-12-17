import{a as b,b as $,e as g,g as k,h as M}from"./chunk-OV5JS4DV.js";var y;function m(){if(y)return y;let a=document.createElement("link");return a.rel="stylesheet",a.href=new URL("./safety-styles-81275a94d9.css",import.meta.url).href,a.dataset.safetyStyles="",y=new Promise(e=>{a.addEventListener("load",e,{once:!0}),a.addEventListener("error",e,{once:!0})}),document.head.append(a),y}var t=a=>String(a??"").replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e]),c=a=>`<svg class="privacy-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${a}</svg>`,_={handOff:c('<path d="M3 3l18 18"/><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V9"/><path d="M14 10V4.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-1 3.6"/><path d="M16.2 19.6A7 7 0 0 1 10 20h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16v-4"/>'),parent:c('<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19"/>')};function f(a,e=""){return`<p class="privacy-locked-row"${e?` data-locked="${t(e)}"`:""}>${_.parent}<span>${t(a)}</span></p>`}function w({copy:a,lockedText:e,locked:n,saving:i,error:r}){return`<section class="polls-off" aria-labelledby="pollsOffTitle">
        <span class="polls-off-icon">${_.handOff}</span>
        <h2 id="pollsOffTitle">${t(a.playTitle)}</h2>
        <p class="polls-off-message">${t(a.playMessage)}</p>
        ${n?f(e,"polls"):`<button class="primary-button polls-off-action" type="button" data-turn-polls-on${i?' disabled aria-busy="true"':""}>${t(a.playAction)}</button>`}
        ${r?`<p class="privacy-error" role="alert">${t(r)}</p>`:""}
    </section>`}var v={add:c('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>'),message:c('<path d="M3 5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-4 3V7a2 2 0 0 1 2-2Z"/><path d="M19 9h1a2 2 0 0 1 2 2v9l-4-3h-6a2 2 0 0 1-2-2v-1"/>'),posts:c('<rect x="3" y="6" width="14" height="14" rx="2.5"/><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17"/><path d="m9 10.5 4 2.5-4 2.5Z" fill="currentColor"/>'),comments:c('<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Z"/><path d="M8 9h8M8 12.5h5"/>'),polls:c('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),activity:c('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>'),blocked:c('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 9.6-5.7"/><circle cx="18" cy="17" r="4"/><path d="m15.2 19.8 5.6-5.6"/>'),info:c('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="2.6"/>'),chevron:c('<path d="m9 6 6 6-6 6"/>'),back:c('<path d="m15 5-7 7 7 7"/>'),check:c('<path d="m5 12.5 4.5 4.5L19 7.5"/>')},S={friends:c('<circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0Z" fill="currentColor"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19h-6" fill="currentColor"/>'),school_contacts:c('<path d="M3 9.5 12 4l9 5.5Z" fill="currentColor"/><path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7"/><path d="M3 20h18"/>'),everyone:c('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>')},T={friends:"Friends",school_contacts:"School & contacts",everyone:"Everyone"};function x({id:a,title:e,subtitle:n,checked:i,disabled:r}){return`<div class="privacy-toggle-tile">
        <button class="privacy-toggle" type="button" role="switch" aria-checked="${i}" data-privacy-toggle="${a}"${r?" disabled":""}>
            <span class="privacy-row-icon">${v[a]}</span>
            <span class="privacy-row-text"><strong>${t(e)}</strong><small>${t(n)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        <button class="privacy-info-button" type="button" data-privacy-info="${a}" aria-label="About ${t(e)}">${v.info}</button>
    </div>`}function L({copy:a,pollsCopy:e,lockedText:n,rows:i,polls:r,activity:l}){let u=i.length?`<section class="privacy-section" aria-labelledby="privacyWhoCan">
            <h3 id="privacyWhoCan" class="privacy-section-title">${t(a.whoCan)}</h3>
            <div class="privacy-card">${i.map(s=>`
                <button class="privacy-row" type="button" data-who-can="${s.kind}" aria-haspopup="dialog">
                    <span class="privacy-row-icon">${v[s.kind]}</span>
                    <span class="privacy-row-text"><strong>${t(s.title)}</strong><small>${s.subtitle===a.saving?"":`<span class="privacy-tier-icon">${S[s.audience]}</span>`}${t(s.subtitle)}</small></span>
                    <span class="privacy-row-chevron">${v.chevron}</span>
                </button>
                ${s.error?`<p class="privacy-error" role="alert">${t(s.error)}</p>`:""}`).join("")}
            </div>
        </section>`:"",o=r.settings,h=o?.available?x({id:"polls",title:e.title,subtitle:r.saving?a.saving:o.in_polls!==!1?e.onSubtitle:e.offSubtitle,checked:o.in_polls!==!1,disabled:r.saving||o.locked_by_parent})+(o.locked_by_parent?f(n,"polls"):"")+(r.error?`<p class="privacy-error" role="alert">${t(r.error)}</p>`:""):"",d="";if(l){let s=l.settings;d=s?x({id:"activity",title:a.activityTitle,subtitle:l.saving?a.saving:s.enabled?a.activityOn:a.activityOff,checked:s.enabled===!0,disabled:l.saving||s.locked_by_parent})+(s.locked_by_parent?f(n,"activity"):""):l.failed?"":`<p class="privacy-loading" role="status">${t(a.loading)}</p>`,l.error&&(d+=`<div class="privacy-error-row"><p class="privacy-error" role="alert">${t(l.error)}</p>${l.failed?`<button class="secondary-button" type="button" data-activity-retry>${t(a.tryAgain)}</button>`:""}</div>`)}return`<div class="privacy-screen-frame">
        <header class="privacy-screen-header">
            <button class="privacy-back" type="button" data-privacy-back aria-label="Back to profile">${v.back}</button>
            <h2 id="privacyScreenTitle" tabindex="-1">${t(a.title)}</h2>
            <span class="privacy-header-spacer" aria-hidden="true"></span>
        </header>
        <div class="privacy-screen-body">
            ${u}
            <section class="privacy-section">
                <div class="privacy-card">
                    ${h}
                    ${d}
                    <button class="privacy-row" type="button" data-privacy-blocked>
                        <span class="privacy-row-icon">${v.blocked}</span>
                        <span class="privacy-row-text"><strong>${t(a.blockedTitle)}</strong><small>${t(a.blockedSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${v.chevron}</span>
                    </button>
                </div>
                <p class="privacy-footer">${t(`${a.schoolSeesYouFooter} ${a.adultsFooter}`)}</p>
            </section>
        </div>
    </div>`}function P({title:a,kind:e,choices:n,selected:i,locked:r,lockedByParent:l,lockedText:u,saving:o,error:h,footers:d,doneLabel:s}){return`<div class="privacy-audience-content">
        <h2 id="privacyAudienceTitle" tabindex="-1">${t(a)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="privacyAudienceTitle">
                ${n.map(({audience:p,detail:C})=>`
                <button class="privacy-choice${p===i?" is-selected":""}" type="button" role="radio" aria-checked="${p===i}" data-audience="${p}" data-who-can-choice="${e}-${p}"${r||o?" disabled":""}>
                    <span class="privacy-choice-icon">${S[p]}</span>
                    <span class="privacy-row-text"><strong>${t(T[p])}</strong><small>${t(C)}</small></span>
                    <span class="privacy-choice-check">${p===i?v.check:""}</span>
                </button>`).join("")}
                ${l?f(u,e):""}
                ${h?`<p class="privacy-error" role="alert">${t(h)}</p>`:""}
            </div>
            <div class="privacy-sheet-footers">${d.map(p=>`<p>${t(p)}</p>`).join("")}</div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${t(s)}</button>
    </div>`}async function R(a,{api:e,userId:n,onTurnedOn:i}){await m();let r={locked:!1,saving:!1,error:""},l=()=>{a.isConnected&&(a.innerHTML=w({copy:b,lockedText:$,...r}),a.querySelector("[data-turn-polls-on]")?.addEventListener("click",u))};async function u(){if(r.saving||r.locked)return;r={...r,saving:!0,error:""},l();let{settings:h,error:d}=await k(e,n,!0);if(h?.in_polls!==!1&&!d)return void i();r={locked:h?.locked_by_parent===!0,saving:!1,error:d},l()}l();let o=await M(e,n);if(o&&(o.in_polls!==!1||!o.available))return g(n,!0),void i();r={...r,locked:o?.locked_by_parent===!0},l()}export{m as a,L as b,P as c,R as d};
//# sourceMappingURL=chunk-6XBKYSY5.js.map
