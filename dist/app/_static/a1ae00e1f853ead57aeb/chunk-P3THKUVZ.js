import{a as k}from"./chunk-UM2NM2QY.js";import{b as M,c as m,f as _,h as w,i as x}from"./chunk-CCRW3U2J.js";var t=a=>String(a??"").replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e]),s=a=>`<svg class="privacy-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${a}</svg>`,T={handOff:s('<path d="M3 3l18 18"/><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V9"/><path d="M14 10V4.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-1 3.6"/><path d="M16.2 19.6A7 7 0 0 1 10 20h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16v-4"/>'),parent:s('<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19"/>')};function y(a,e=""){return`<p class="privacy-locked-row"${e?` data-locked="${t(e)}"`:""}>${T.parent}<span>${t(a)}</span></p>`}function S({copy:a,lockedText:e,locked:c,saving:o,error:r}){return`<section class="polls-off" aria-labelledby="pollsOffTitle">
        <span class="polls-off-icon">${T.handOff}</span>
        <h2 id="pollsOffTitle">${t(a.playTitle)}</h2>
        <p class="polls-off-message">${t(a.playMessage)}</p>
        ${c?y(e,"polls"):`<button class="primary-button polls-off-action" type="button" data-turn-polls-on${o?' disabled aria-busy="true"':""}>${t(a.playAction)}</button>`}
        ${r?`<p class="privacy-error" role="alert">${t(r)}</p>`:""}
    </section>`}var p={add:s('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>'),message:s('<path d="M3 5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-4 3V7a2 2 0 0 1 2-2Z"/><path d="M19 9h1a2 2 0 0 1 2 2v9l-4-3h-6a2 2 0 0 1-2-2v-1"/>'),posts:s('<rect x="3" y="6" width="14" height="14" rx="2.5"/><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17"/><path d="m9 10.5 4 2.5-4 2.5Z" fill="currentColor"/>'),comments:s('<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Z"/><path d="M8 9h8M8 12.5h5"/>'),polls:s('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),activity:s('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>'),hand:s('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14"/>'),blocked:s('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 9.6-5.7"/><circle cx="18" cy="17" r="4"/><path d="m15.2 19.8 5.6-5.6"/>'),picks:s('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8"/><path d="M8 12h5"/>'),reminders:s('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),info:s('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="2.6"/>'),chevron:s('<path d="m9 6 6 6-6 6"/>'),back:s('<path d="m15 5-7 7 7 7"/>'),check:s('<path d="m5 12.5 4.5 4.5L19 7.5"/>')},C={friends:s('<circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0Z" fill="currentColor"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19h-6" fill="currentColor"/>'),school_contacts:s('<path d="M3 9.5 12 4l9 5.5Z" fill="currentColor"/><path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7"/><path d="M3 20h18"/>'),everyone:s('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>')},O={friends:"Friends",school_contacts:"School & contacts",everyone:"Everyone"};function b({id:a,title:e,subtitle:c,checked:o,disabled:r,info:i=!0}){return`<div class="privacy-toggle-tile">
        <button class="privacy-toggle" type="button" role="switch" aria-checked="${o}" data-privacy-toggle="${a}"${r?" disabled":""}>
            <span class="privacy-row-icon">${p[a]}</span>
            <span class="privacy-row-text"><strong>${t(e)}</strong><small>${t(c)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        ${i?`<button class="privacy-info-button" type="button" data-privacy-info="${a}" aria-label="About ${t(e)}">${p.info}</button>`:""}
    </div>`}function V(a,e){let c=a?.settings;return c?.available?`<section class="privacy-section" aria-labelledby="privacyTexts">
            <h3 id="privacyTexts" class="privacy-section-title">${t(e.header)}</h3>
            <div class="privacy-card">
                ${b({id:"picks",title:e.pickTitle,subtitle:e.pickSubtitle,checked:c.pick_texts===!0,disabled:a.saving,info:!1})}
                ${b({id:"reminders",title:e.meTitle,subtitle:e.meSubtitle,checked:c.texts_to_me===!0,disabled:a.saving,info:!1})}
                <p class="privacy-card-note">${t(e.meTerms)}</p>
                ${a.error?`<p class="privacy-error" role="alert">${t(a.error)}</p>`:""}
            </div>
        </section>`:""}function L({copy:a,pollsCopy:e,lockedText:c,rows:o,polls:r,activity:i,school:d=null,forYouBlocks:v=!1,texts:h=null,textsCopy:u=null}){let $=o.length?`<section class="privacy-section" aria-labelledby="privacyWhoCan">
            <h3 id="privacyWhoCan" class="privacy-section-title">${t(a.whoCan)}</h3>
            <div class="privacy-card">${o.map(n=>`
                <button class="privacy-row" type="button" data-who-can="${n.kind}" aria-haspopup="dialog">
                    <span class="privacy-row-icon">${p[n.kind]}</span>
                    <span class="privacy-row-text"><strong>${t(n.title)}</strong><small>${n.subtitle===a.saving?"":`<span class="privacy-tier-icon">${C[n.audience]}</span>`}${t(n.subtitle)}</small></span>
                    <span class="privacy-row-chevron">${p.chevron}</span>
                </button>
                ${n.error?`<p class="privacy-error" role="alert">${t(n.error)}</p>`:""}`).join("")}
            </div>
        </section>`:"",l=r.settings,f=l?.available?b({id:"polls",title:e.title,subtitle:r.saving?a.saving:l.in_polls!==!1?e.onSubtitle:e.offSubtitle,checked:l.in_polls!==!1,disabled:r.saving||l.locked_by_parent})+(l.locked_by_parent?y(c,"polls"):"")+(r.error?`<p class="privacy-error" role="alert">${t(r.error)}</p>`:""):"",g="";if(i){let n=i.settings;g=n?b({id:"activity",title:a.activityTitle,subtitle:i.saving?a.saving:n.enabled?a.activityOn:a.activityOff,checked:n.enabled===!0,disabled:i.saving||n.locked_by_parent})+(n.locked_by_parent?y(c,"activity"):""):i.failed?"":`<p class="privacy-loading" role="status">${t(a.loading)}</p>`,i.error&&(g+=`<div class="privacy-error-row"><p class="privacy-error" role="alert">${t(i.error)}</p>${i.failed?`<button class="secondary-button" type="button" data-activity-retry>${t(a.tryAgain)}</button>`:""}</div>`)}return`<div class="privacy-screen-frame">
        <header class="privacy-screen-header">
            <button class="privacy-back" type="button" data-privacy-back aria-label="Back to profile">${p.back}</button>
            <h2 id="privacyScreenTitle" tabindex="-1">${t(a.title)}</h2>
            <span class="privacy-header-spacer" aria-hidden="true"></span>
        </header>
        <div class="privacy-screen-body">
            ${$}
            <section class="privacy-section">
                <div class="privacy-card">
                    ${d?`<button class="privacy-row" type="button" data-privacy-school aria-haspopup="dialog">
                        <span class="privacy-row-icon">${d.icon}</span>
                        <span class="privacy-row-text"><strong>${t(d.title)}</strong><small>${t(d.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${p.chevron}</span>
                    </button>`:""}
                    ${f}
                    ${g}
                    <button class="privacy-row" type="button" data-privacy-blocked>
                        <span class="privacy-row-icon">${p.blocked}</span>
                        <span class="privacy-row-text"><strong>${t(a.blockedTitle)}</strong><small>${t(a.blockedSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${p.chevron}</span>
                    </button>
                    ${v?`<button class="privacy-row" type="button" data-privacy-for-you-blocks>
                        <span class="privacy-row-icon">${p.hand}</span>
                        <span class="privacy-row-text"><strong>${t(a.forYouBlocksTitle)}</strong><small>${t(a.forYouBlocksSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${p.chevron}</span>
                    </button>`:""}
                </div>
                <p class="privacy-footer">${t(`${a.schoolSeesYouFooter} ${a.adultsFooter}`)}</p>
            </section>
            ${u?V(h,u):""}
        </div>
    </div>`}function A({title:a,kind:e,choices:c,selected:o,locked:r,lockedByParent:i,lockedText:d,saving:v,error:h,footers:u,doneLabel:$}){return`<div class="privacy-audience-content">
        <h2 id="privacyAudienceTitle" tabindex="-1">${t(a)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="privacyAudienceTitle">
                ${c.map(({audience:l,detail:f})=>`
                <button class="privacy-choice${l===o?" is-selected":""}" type="button" role="radio" aria-checked="${l===o}" data-audience="${l}" data-who-can-choice="${e}-${l}"${r||v?" disabled":""}>
                    <span class="privacy-choice-icon">${C[l]}</span>
                    <span class="privacy-row-text"><strong>${t(O[l])}</strong><small>${t(f)}</small></span>
                    <span class="privacy-choice-check">${l===o?p.check:""}</span>
                </button>`).join("")}
                ${i?y(d,e):""}
                ${h?`<p class="privacy-error" role="alert">${t(h)}</p>`:""}
            </div>
            <div class="privacy-sheet-footers">${u.map(l=>`<p>${t(l)}</p>`).join("")}</div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${t($)}</button>
    </div>`}async function Y(a,{api:e,userId:c,onTurnedOn:o}){await k();let r={locked:!1,saving:!1,error:""},i=()=>{a.isConnected&&(a.innerHTML=S({copy:M,lockedText:m,...r}),a.querySelector("[data-turn-polls-on]")?.addEventListener("click",d))};async function d(){if(r.saving||r.locked)return;r={...r,saving:!0,error:""},i();let{settings:h,error:u}=await w(e,c,!0);if(h?.in_polls!==!1&&!u)return void o();r={locked:h?.locked_by_parent===!0,saving:!1,error:u},i()}i();let v=await x(e,c);if(v&&(v.in_polls!==!1||!v.available))return _(c,!0),void o();r={...r,locked:v?.locked_by_parent===!0},i()}export{L as a,A as b,Y as c};
//# sourceMappingURL=chunk-P3THKUVZ.js.map
