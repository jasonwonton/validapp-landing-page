import{a as $}from"./chunk-KTFJ4MAH.js";import{a as f,b as g,e as k,g as M,h as m}from"./chunk-3S4ORAPV.js";var t=a=>String(a??"").replace(/[&<>"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[s]),e=a=>`<svg class="privacy-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${a}</svg>`,x={handOff:e('<path d="M3 3l18 18"/><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V9"/><path d="M14 10V4.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-1 3.6"/><path d="M16.2 19.6A7 7 0 0 1 10 20h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16v-4"/>'),parent:e('<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19"/>')};function y(a,s=""){return`<p class="privacy-locked-row"${s?` data-locked="${t(s)}"`:""}>${x.parent}<span>${t(a)}</span></p>`}function _({copy:a,lockedText:s,locked:n,saving:o,error:r}){return`<section class="polls-off" aria-labelledby="pollsOffTitle">
        <span class="polls-off-icon">${x.handOff}</span>
        <h2 id="pollsOffTitle">${t(a.playTitle)}</h2>
        <p class="polls-off-message">${t(a.playMessage)}</p>
        ${n?y(s,"polls"):`<button class="primary-button polls-off-action" type="button" data-turn-polls-on${o?' disabled aria-busy="true"':""}>${t(a.playAction)}</button>`}
        ${r?`<p class="privacy-error" role="alert">${t(r)}</p>`:""}
    </section>`}var p={add:e('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>'),message:e('<path d="M3 5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-4 3V7a2 2 0 0 1 2-2Z"/><path d="M19 9h1a2 2 0 0 1 2 2v9l-4-3h-6a2 2 0 0 1-2-2v-1"/>'),posts:e('<rect x="3" y="6" width="14" height="14" rx="2.5"/><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17"/><path d="m9 10.5 4 2.5-4 2.5Z" fill="currentColor"/>'),comments:e('<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Z"/><path d="M8 9h8M8 12.5h5"/>'),polls:e('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),activity:e('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>'),hand:e('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14"/>'),blocked:e('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 9.6-5.7"/><circle cx="18" cy="17" r="4"/><path d="m15.2 19.8 5.6-5.6"/>'),info:e('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="2.6"/>'),chevron:e('<path d="m9 6 6 6-6 6"/>'),back:e('<path d="m15 5-7 7 7 7"/>'),check:e('<path d="m5 12.5 4.5 4.5L19 7.5"/>')},T={friends:e('<circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0Z" fill="currentColor"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19h-6" fill="currentColor"/>'),school_contacts:e('<path d="M3 9.5 12 4l9 5.5Z" fill="currentColor"/><path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7"/><path d="M3 20h18"/>'),everyone:e('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>')},C={friends:"Friends",school_contacts:"School & contacts",everyone:"Everyone"};function w({id:a,title:s,subtitle:n,checked:o,disabled:r}){return`<div class="privacy-toggle-tile">
        <button class="privacy-toggle" type="button" role="switch" aria-checked="${o}" data-privacy-toggle="${a}"${r?" disabled":""}>
            <span class="privacy-row-icon">${p[a]}</span>
            <span class="privacy-row-text"><strong>${t(s)}</strong><small>${t(n)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        <button class="privacy-info-button" type="button" data-privacy-info="${a}" aria-label="About ${t(s)}">${p.info}</button>
    </div>`}function S({copy:a,pollsCopy:s,lockedText:n,rows:o,polls:r,activity:l,school:v=null,forYouBlocks:h=!1}){let u=o.length?`<section class="privacy-section" aria-labelledby="privacyWhoCan">
            <h3 id="privacyWhoCan" class="privacy-section-title">${t(a.whoCan)}</h3>
            <div class="privacy-card">${o.map(c=>`
                <button class="privacy-row" type="button" data-who-can="${c.kind}" aria-haspopup="dialog">
                    <span class="privacy-row-icon">${p[c.kind]}</span>
                    <span class="privacy-row-text"><strong>${t(c.title)}</strong><small>${c.subtitle===a.saving?"":`<span class="privacy-tier-icon">${T[c.audience]}</span>`}${t(c.subtitle)}</small></span>
                    <span class="privacy-row-chevron">${p.chevron}</span>
                </button>
                ${c.error?`<p class="privacy-error" role="alert">${t(c.error)}</p>`:""}`).join("")}
            </div>
        </section>`:"",d=r.settings,b=d?.available?w({id:"polls",title:s.title,subtitle:r.saving?a.saving:d.in_polls!==!1?s.onSubtitle:s.offSubtitle,checked:d.in_polls!==!1,disabled:r.saving||d.locked_by_parent})+(d.locked_by_parent?y(n,"polls"):"")+(r.error?`<p class="privacy-error" role="alert">${t(r.error)}</p>`:""):"",i="";if(l){let c=l.settings;i=c?w({id:"activity",title:a.activityTitle,subtitle:l.saving?a.saving:c.enabled?a.activityOn:a.activityOff,checked:c.enabled===!0,disabled:l.saving||c.locked_by_parent})+(c.locked_by_parent?y(n,"activity"):""):l.failed?"":`<p class="privacy-loading" role="status">${t(a.loading)}</p>`,l.error&&(i+=`<div class="privacy-error-row"><p class="privacy-error" role="alert">${t(l.error)}</p>${l.failed?`<button class="secondary-button" type="button" data-activity-retry>${t(a.tryAgain)}</button>`:""}</div>`)}return`<div class="privacy-screen-frame">
        <header class="privacy-screen-header">
            <button class="privacy-back" type="button" data-privacy-back aria-label="Back to profile">${p.back}</button>
            <h2 id="privacyScreenTitle" tabindex="-1">${t(a.title)}</h2>
            <span class="privacy-header-spacer" aria-hidden="true"></span>
        </header>
        <div class="privacy-screen-body">
            ${u}
            <section class="privacy-section">
                <div class="privacy-card">
                    ${v?`<button class="privacy-row" type="button" data-privacy-school aria-haspopup="dialog">
                        <span class="privacy-row-icon">${v.icon}</span>
                        <span class="privacy-row-text"><strong>${t(v.title)}</strong><small>${t(v.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${p.chevron}</span>
                    </button>`:""}
                    ${b}
                    ${i}
                    <button class="privacy-row" type="button" data-privacy-blocked>
                        <span class="privacy-row-icon">${p.blocked}</span>
                        <span class="privacy-row-text"><strong>${t(a.blockedTitle)}</strong><small>${t(a.blockedSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${p.chevron}</span>
                    </button>
                    ${h?`<button class="privacy-row" type="button" data-privacy-for-you-blocks>
                        <span class="privacy-row-icon">${p.hand}</span>
                        <span class="privacy-row-text"><strong>${t(a.forYouBlocksTitle)}</strong><small>${t(a.forYouBlocksSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${p.chevron}</span>
                    </button>`:""}
                </div>
                <p class="privacy-footer">${t(`${a.schoolSeesYouFooter} ${a.adultsFooter}`)}</p>
            </section>
        </div>
    </div>`}function O({title:a,kind:s,choices:n,selected:o,locked:r,lockedByParent:l,lockedText:v,saving:h,error:u,footers:d,doneLabel:b}){return`<div class="privacy-audience-content">
        <h2 id="privacyAudienceTitle" tabindex="-1">${t(a)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="privacyAudienceTitle">
                ${n.map(({audience:i,detail:c})=>`
                <button class="privacy-choice${i===o?" is-selected":""}" type="button" role="radio" aria-checked="${i===o}" data-audience="${i}" data-who-can-choice="${s}-${i}"${r||h?" disabled":""}>
                    <span class="privacy-choice-icon">${T[i]}</span>
                    <span class="privacy-row-text"><strong>${t(C[i])}</strong><small>${t(c)}</small></span>
                    <span class="privacy-choice-check">${i===o?p.check:""}</span>
                </button>`).join("")}
                ${l?y(v,s):""}
                ${u?`<p class="privacy-error" role="alert">${t(u)}</p>`:""}
            </div>
            <div class="privacy-sheet-footers">${d.map(i=>`<p>${t(i)}</p>`).join("")}</div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${t(b)}</button>
    </div>`}async function I(a,{api:s,userId:n,onTurnedOn:o}){await $();let r={locked:!1,saving:!1,error:""},l=()=>{a.isConnected&&(a.innerHTML=_({copy:f,lockedText:g,...r}),a.querySelector("[data-turn-polls-on]")?.addEventListener("click",v))};async function v(){if(r.saving||r.locked)return;r={...r,saving:!0,error:""},l();let{settings:u,error:d}=await M(s,n,!0);if(u?.in_polls!==!1&&!d)return void o();r={locked:u?.locked_by_parent===!0,saving:!1,error:d},l()}l();let h=await m(s,n);if(h&&(h.in_polls!==!1||!h.available))return k(n,!0),void o();r={...r,locked:h?.locked_by_parent===!0},l()}export{S as a,O as b,I as c};
//# sourceMappingURL=chunk-2HAC4TRP.js.map
