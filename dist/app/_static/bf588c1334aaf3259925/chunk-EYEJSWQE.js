import{a,b as s,c as x,d as g}from"./chunk-NHAQ6LFU.js";var c={username:s('<circle cx="12" cy="12" r="4"/><path d="M16 8v6a2.5 2.5 0 0 0 5 0v-2a9 9 0 1 0-4 7.5"/>'),add:s('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>'),message:s('<path d="M3 5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-4 3V7a2 2 0 0 1 2-2Z"/><path d="M19 9h1a2 2 0 0 1 2 2v9l-4-3h-6a2 2 0 0 1-2-2v-1"/>'),posts:s('<rect x="3" y="6" width="14" height="14" rx="2.5"/><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17"/><path d="m9 10.5 4 2.5-4 2.5Z" fill="currentColor"/>'),comments:s('<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Z"/><path d="M8 9h8M8 12.5h5"/>'),polls:s('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),activity:s('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>'),hand:s('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14"/>'),blocked:s('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 9.6-5.7"/><circle cx="18" cy="17" r="4"/><path d="m15.2 19.8 5.6-5.6"/>'),devices:s('<path d="M12.5 14.5H5A1.5 1.5 0 0 1 3.5 13V6.5A1.5 1.5 0 0 1 5 5h11a1.5 1.5 0 0 1 1.5 1.5V8M1.5 18h11"/><rect x="15.5" y="10.5" width="6.5" height="10.5" rx="1.6"/>'),picks:s('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8"/><path d="M8 12h5"/>'),reminders:s('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),info:s('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="2.6"/>'),chevron:s('<path d="m9 6 6 6-6 6"/>'),back:s('<path d="m15 5-7 7 7 7"/>'),check:s('<path d="m5 12.5 4.5 4.5L19 7.5"/>')},_={friends:s('<circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0Z" fill="currentColor"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19h-6" fill="currentColor"/>'),school_contacts:s('<path d="M3 9.5 12 4l9 5.5Z" fill="currentColor"/><path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7"/><path d="M3 20h18"/>'),everyone:s('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>')},T={friends:"Friends",school_contacts:"School & contacts",everyone:"Everyone"};function m({id:t,title:r,subtitle:i,checked:o,disabled:p,info:n=!0}){return`<div class="privacy-toggle-tile">
        <button class="privacy-toggle" type="button" role="switch" aria-checked="${o}" data-privacy-toggle="${t}"${p?" disabled":""}>
            <span class="privacy-row-icon">${c[t]}</span>
            <span class="privacy-row-text"><strong>${a(r)}</strong><small>${a(i)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        ${n?`<button class="privacy-info-button" type="button" data-privacy-info="${t}" aria-label="About ${a(r)}">${c.info}</button>`:""}
    </div>`}function V(t,r){let i=t?.settings;return i?.available?`<section class="privacy-section" aria-labelledby="privacyTexts">
            <h3 id="privacyTexts" class="privacy-section-title">${a(r.header)}</h3>
            <div class="privacy-card">
                ${m({id:"picks",title:r.pickTitle,subtitle:r.pickSubtitle,checked:i.pick_texts===!0,disabled:t.saving,info:!1})}
                ${m({id:"reminders",title:r.meTitle,subtitle:r.meSubtitle,checked:i.texts_to_me===!0,disabled:t.saving,info:!1})}
                <p class="privacy-card-note">${a(r.meTerms)}</p>
                ${t.error?`<p class="privacy-error" role="alert">${a(t.error)}</p>`:""}
            </div>
        </section>`:""}function I({copy:t,pollsCopy:r,lockedText:i,rows:o,polls:p,activity:n,profiles:u=null,username:d=null,discoveryError:$="",school:h=null,forYouBlocks:f=!1,texts:M=null,textsCopy:l=null,devices:y=null,parentAccess:b=null}){let k=o.length?`<section class="privacy-section" aria-labelledby="privacyWhoCan">
            <h3 id="privacyWhoCan" class="privacy-section-title">${a(t.whoCan)}</h3>
            <div class="privacy-card">${o.map(e=>`
                <button class="privacy-row" type="button" data-who-can="${e.kind}" aria-haspopup="dialog">
                    <span class="privacy-row-icon">${c[e.kind]}</span>
                    <span class="privacy-row-text"><strong>${a(e.title)}</strong><small>${e.subtitle===t.saving?"":`<span class="privacy-tier-icon">${_[e.audience]}</span>`}${a(e.subtitle)}</small></span>
                    <span class="privacy-row-chevron">${c.chevron}</span>
                </button>
                ${e.error?`<p class="privacy-error" role="alert">${a(e.error)}</p>`:""}`).join("")}
            </div>
        </section>`:"",v=p.settings,S=v?.available?m({id:"polls",title:r.title,subtitle:p.saving?t.saving:v.in_polls!==!1?r.onSubtitle:r.offSubtitle,checked:v.in_polls!==!1,disabled:p.saving||v.locked_by_parent})+(v.locked_by_parent?g(i,"polls"):"")+(p.error?`<p class="privacy-error" role="alert">${a(p.error)}</p>`:""):"",w="";if(n){let e=n.settings;w=e?m({id:"activity",title:t.activityTitle,subtitle:n.saving?t.saving:e.enabled?t.activityOn:t.activityOff,checked:e.enabled===!0,disabled:n.saving||e.locked_by_parent})+(e.locked_by_parent?g(i,"activity"):""):n.failed?"":`<p class="privacy-loading" role="status">${a(t.loading)}</p>`,n.error&&(w+=`<div class="privacy-error-row"><p class="privacy-error" role="alert">${a(n.error)}</p>${n.failed?`<button class="secondary-button" type="button" data-activity-retry>${a(t.tryAgain)}</button>`:""}</div>`)}return`<div class="privacy-screen-frame">
        <header class="privacy-screen-header">
            <button class="privacy-back" type="button" data-privacy-back aria-label="Back to profile">${c.back}</button>
            <h2 id="privacyScreenTitle" tabindex="-1">${a(t.title)}</h2>
            <span class="privacy-header-spacer" aria-hidden="true"></span>
        </header>
        <div class="privacy-screen-body">
            ${k}
            <section class="privacy-section">
                <div class="privacy-card">
                    ${u?`<button class="privacy-row" type="button" data-privacy-profiles aria-haspopup="dialog">
                        <span class="privacy-row-icon">${_.friends}</span>
                        <span class="privacy-row-text"><strong>${a(u.title)}</strong><small>${a(u.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                    ${h?`<button class="privacy-row" type="button" data-privacy-school aria-haspopup="dialog">
                        <span class="privacy-row-icon">${h.icon}</span>
                        <span class="privacy-row-text"><strong>${a(h.title)}</strong><small>${a(h.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                    ${d?`<button class="privacy-row" type="button" data-privacy-username aria-haspopup="dialog"${d.busy?' disabled aria-busy="true"':""}>
                        <span class="privacy-row-icon">${c.username}</span>
                        <span class="privacy-row-text"><strong>${a(d.title)}</strong><small>${a(d.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${d.locked?x.lock:c.chevron}</span>
                    </button>`:""}
                    ${$?`<p class="privacy-error" role="alert">${a($)}</p>`:""}
                    ${S}
                    ${w}
                    <button class="privacy-row" type="button" data-privacy-blocked>
                        <span class="privacy-row-icon">${c.blocked}</span>
                        <span class="privacy-row-text"><strong>${a(t.blockedTitle)}</strong><small>${a(t.blockedSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>
                    ${f?`<button class="privacy-row" type="button" data-privacy-for-you-blocks>
                        <span class="privacy-row-icon">${c.hand}</span>
                        <span class="privacy-row-text"><strong>${a(t.forYouBlocksTitle)}</strong><small>${a(t.forYouBlocksSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                    ${y?`<button class="privacy-row" type="button" data-privacy-devices>
                        <span class="privacy-row-icon">${c.devices}</span>
                        <span class="privacy-row-text"><strong>${a(y.title)}</strong><small>${a(y.rowSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                    ${b?`<button class="privacy-row" type="button" data-privacy-parent aria-haspopup="dialog">
                        <span class="privacy-row-icon">${x.parent}</span>
                        <span class="privacy-row-text"><strong>${a(b.title)}</strong><small>${a(b.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                </div>
                <p class="privacy-footer">${a(`${t.schoolSeesYouFooter} ${t.adultsFooter}`)}</p>
            </section>
            ${l?V(M,l):""}
        </div>
    </div>`}function L({title:t,kind:r,choices:i,selected:o,locked:p,lockedByParent:n,lockedByAge:u=!1,lockedText:d,saving:$,error:h,footers:f,doneLabel:M}){return`<div class="privacy-audience-content">
        <h2 id="privacyAudienceTitle" tabindex="-1">${a(t)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="privacyAudienceTitle">
                ${i.map(({audience:l,detail:y,label:b,icon:k,note:v})=>`
                <button class="privacy-choice${l===o?" is-selected":""}" type="button" role="radio" aria-checked="${l===o}" data-audience="${l}"${r==="username"?' data-haptic="manual"':""} data-who-can-choice="${r}-${l}"${p||$?" disabled":""}>
                    <span class="privacy-choice-icon">${_[k||l]}</span>
                    <span class="privacy-row-text"><strong>${a(b||T[l])}</strong><small>${a(y)}${v?`<br>${a(v)}`:""}</small></span>
                    <span class="privacy-choice-check">${l===o?c.check:""}</span>
                </button>`).join("")}
                ${n||u?g(d,r,u):""}
                ${h?`<p class="privacy-error" role="alert">${a(h)}</p>`:""}
            </div>
            <div class="privacy-sheet-footers">${f.map(l=>`<p>${a(l)}</p>`).join("")}</div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${a(M)}</button>
    </div>`}function A({title:t,info:r,doneLabel:i}){return`<div class="privacy-audience-content">
        <h2 id="privacyInfoTitle" tabindex="-1">${a(t)}</h2>
        <div class="privacy-audience-body privacy-info-body">${r.map(o=>`<p>${a(o)}</p>`).join("")}</div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${a(i)}</button>
    </div>`}export{c as a,_ as b,I as c,L as d,A as e};
//# sourceMappingURL=chunk-EYEJSWQE.js.map
