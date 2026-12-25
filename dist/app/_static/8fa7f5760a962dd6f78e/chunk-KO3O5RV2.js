import{a,b as _,c as g}from"./chunk-P34GCOCJ.js";import{c as t}from"./chunk-W5UKPUJ5.js";var i={username:t("at","privacy-glyph"),add:t("person-circle-plus","privacy-glyph"),message:t("chat-pair","privacy-glyph"),posts:t("play-box-stack","privacy-glyph"),comments:t("chat","privacy-glyph"),polls:t("tap","privacy-glyph"),activity:t("radio-on","privacy-glyph"),hand:t("hand-filled","privacy-glyph"),blocked:t("person-circle-x","privacy-glyph"),devices:t("devices","privacy-glyph"),picks:t("chat","privacy-glyph"),reminders:t("bell-badge-line","privacy-glyph"),info:t("info-circle","privacy-glyph"),chevron:t("next","privacy-glyph"),back:t("back","privacy-glyph"),check:t("check","privacy-glyph")},S={friends:t("person-2-fill","privacy-glyph"),school_contacts:t("bank-filled","privacy-glyph"),everyone:t("globe","privacy-glyph")},I={friends:"Friends",school_contacts:"School & contacts",everyone:"Everyone"};function f({id:s,title:r,subtitle:c,checked:o,disabled:p,info:n=!0}){return`<div class="privacy-toggle-tile">
        <button class="privacy-toggle" type="button" role="switch" aria-checked="${o}" data-privacy-toggle="${s}"${p?" disabled":""}>
            <span class="privacy-row-icon">${i[s]}</span>
            <span class="privacy-row-text"><strong>${a(r)}</strong><small>${a(c)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        ${n?`<button class="privacy-info-button" type="button" data-privacy-info="${s}" aria-label="About ${a(r)}">${i.info}</button>`:""}
    </div>`}function M(s,r){let c=s?.settings;return c?.available?`<section class="privacy-section" aria-labelledby="privacyTexts">
            <h3 id="privacyTexts" class="privacy-section-title">${a(r.header)}</h3>
            <div class="privacy-card">
                ${f({id:"picks",title:r.pickTitle,subtitle:r.pickSubtitle,checked:c.pick_texts===!0,disabled:s.saving,info:!1})}
                ${f({id:"reminders",title:r.meTitle,subtitle:r.meSubtitle,checked:c.texts_to_me===!0,disabled:s.saving,info:!1})}
                <p class="privacy-card-note">${a(r.meTerms)}</p>
                ${s.error?`<p class="privacy-error" role="alert">${a(s.error)}</p>`:""}
            </div>
        </section>`:""}function R({copy:s,pollsCopy:r,lockedText:c,rows:o,polls:p,activity:n,profiles:u=null,username:y=null,discoveryError:h="",school:d=null,forYouBlocks:k=!1,texts:m=null,textsCopy:l=null,devices:b=null,parentAccess:$=null}){let w=o.length?`<section class="privacy-section" aria-labelledby="privacyWhoCan">
            <h3 id="privacyWhoCan" class="privacy-section-title">${a(s.whoCan)}</h3>
            <div class="privacy-card">${o.map(e=>`
                <button class="privacy-row" type="button" data-who-can="${e.kind}" aria-haspopup="dialog">
                    <span class="privacy-row-icon">${i[e.kind]}</span>
                    <span class="privacy-row-text"><strong>${a(e.title)}</strong><small>${e.subtitle===s.saving?"":`<span class="privacy-tier-icon">${S[e.audience]}</span>`}${a(e.subtitle)}</small></span>
                    <span class="privacy-row-chevron">${i.chevron}</span>
                </button>
                ${e.error?`<p class="privacy-error" role="alert">${a(e.error)}</p>`:""}`).join("")}
            </div>
        </section>`:"",v=p.settings,T=v?.available?f({id:"polls",title:r.title,subtitle:p.saving?s.saving:v.in_polls!==!1?r.onSubtitle:r.offSubtitle,checked:v.in_polls!==!1,disabled:p.saving||v.locked_by_parent})+(v.locked_by_parent?g(c,"polls"):"")+(p.error?`<p class="privacy-error" role="alert">${a(p.error)}</p>`:""):"",x="";if(n){let e=n.settings;x=e?f({id:"activity",title:s.activityTitle,subtitle:n.saving?s.saving:e.enabled?s.activityOn:s.activityOff,checked:e.enabled===!0,disabled:n.saving||e.locked_by_parent})+(e.locked_by_parent?g(c,"activity"):""):n.failed?"":`<p class="privacy-loading" role="status">${a(s.loading)}</p>`,n.error&&(x+=`<div class="privacy-error-row"><p class="privacy-error" role="alert">${a(n.error)}</p>${n.failed?`<button class="secondary-button" type="button" data-activity-retry>${a(s.tryAgain)}</button>`:""}</div>`)}return`<div class="privacy-screen-frame">
        <header class="privacy-screen-header">
            <button class="privacy-back" type="button" data-privacy-back aria-label="Back to profile">${i.back}</button>
            <h2 id="privacyScreenTitle" tabindex="-1">${a(s.title)}</h2>
            <span class="privacy-header-spacer" aria-hidden="true"></span>
        </header>
        <div class="privacy-screen-body">
            ${w}
            <section class="privacy-section">
                <div class="privacy-card">
                    ${u?`<button class="privacy-row" type="button" data-privacy-profiles aria-haspopup="dialog">
                        <span class="privacy-row-icon">${S.friends}</span>
                        <span class="privacy-row-text"><strong>${a(u.title)}</strong><small>${a(u.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${i.chevron}</span>
                    </button>`:""}
                    ${d?`<button class="privacy-row" type="button" data-privacy-school aria-haspopup="dialog">
                        <span class="privacy-row-icon">${d.icon}</span>
                        <span class="privacy-row-text"><strong>${a(d.title)}</strong><small>${a(d.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${i.chevron}</span>
                    </button>`:""}
                    ${y?`<button class="privacy-row" type="button" data-privacy-username aria-haspopup="dialog"${y.busy?' disabled aria-busy="true"':""}>
                        <span class="privacy-row-icon">${i.username}</span>
                        <span class="privacy-row-text"><strong>${a(y.title)}</strong><small>${a(y.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${y.locked?_.lock:i.chevron}</span>
                    </button>`:""}
                    ${h?`<p class="privacy-error" role="alert">${a(h)}</p>`:""}
                    ${T}
                    ${x}
                    <button class="privacy-row" type="button" data-privacy-blocked>
                        <span class="privacy-row-icon">${i.blocked}</span>
                        <span class="privacy-row-text"><strong>${a(s.blockedTitle)}</strong><small>${a(s.blockedSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${i.chevron}</span>
                    </button>
                    ${k?`<button class="privacy-row" type="button" data-privacy-for-you-blocks>
                        <span class="privacy-row-icon">${i.hand}</span>
                        <span class="privacy-row-text"><strong>${a(s.forYouBlocksTitle)}</strong><small>${a(s.forYouBlocksSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${i.chevron}</span>
                    </button>`:""}
                    ${b?`<button class="privacy-row" type="button" data-privacy-devices>
                        <span class="privacy-row-icon">${i.devices}</span>
                        <span class="privacy-row-text"><strong>${a(b.title)}</strong><small>${a(b.rowSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${i.chevron}</span>
                    </button>`:""}
                    ${$?`<button class="privacy-row" type="button" data-privacy-parent aria-haspopup="dialog">
                        <span class="privacy-row-icon">${_.parent}</span>
                        <span class="privacy-row-text"><strong>${a($.title)}</strong><small>${a($.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${i.chevron}</span>
                    </button>`:""}
                </div>
                <p class="privacy-footer">${a(`${s.schoolSeesYouFooter} ${s.adultsFooter}`)}</p>
            </section>
            ${l?M(m,l):""}
        </div>
    </div>`}function j({title:s,kind:r,choices:c,selected:o,locked:p,lockedByParent:n,lockedByAge:u=!1,lockedText:y,saving:h,error:d,footers:k,doneLabel:m}){return`<div class="privacy-audience-content">
        <h2 id="privacyAudienceTitle" tabindex="-1">${a(s)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="privacyAudienceTitle">
                ${c.map(({audience:l,detail:b,label:$,icon:w,note:v})=>`
                <button class="privacy-choice${l===o?" is-selected":""}" type="button" role="radio" aria-checked="${l===o}" data-audience="${l}"${r==="username"?' data-haptic="manual"':""} data-who-can-choice="${r}-${l}"${p||h?" disabled":""}>
                    <span class="privacy-choice-icon">${S[w||l]}</span>
                    <span class="privacy-row-text"><strong>${a($||I[l])}</strong><small>${a(b)}${v?`<br>${a(v)}`:""}</small></span>
                    <span class="privacy-choice-check">${l===o?i.check:""}</span>
                </button>`).join("")}
                ${n||u?g(y,r,u):""}
                ${d?`<p class="privacy-error" role="alert">${a(d)}</p>`:""}
            </div>
            <div class="privacy-sheet-footers">${k.map(l=>`<p>${a(l)}</p>`).join("")}</div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${a(m)}</button>
    </div>`}function Y({title:s,info:r,doneLabel:c}){return`<div class="privacy-audience-content">
        <h2 id="privacyInfoTitle" tabindex="-1">${a(s)}</h2>
        <div class="privacy-audience-body privacy-info-body">${r.map(o=>`<p>${a(o)}</p>`).join("")}</div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${a(c)}</button>
    </div>`}export{i as a,S as b,R as c,j as d,Y as e};
//# sourceMappingURL=chunk-KO3O5RV2.js.map
