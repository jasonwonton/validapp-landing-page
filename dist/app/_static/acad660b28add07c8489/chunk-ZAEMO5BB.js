import{n as y}from"./chunk-XIILMT3K.js";import{a,b as o,c as g,d as w}from"./chunk-NHAQ6LFU.js";import{a as L}from"./chunk-ZQVHOIVC.js";import{a as u}from"./chunk-C7ZMYIIL.js";import{f as I}from"./chunk-QTEQF5FF.js";var c={username:o('<circle cx="12" cy="12" r="4"/><path d="M16 8v6a2.5 2.5 0 0 0 5 0v-2a9 9 0 1 0-4 7.5"/>'),add:o('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>'),message:o('<path d="M3 5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-4 3V7a2 2 0 0 1 2-2Z"/><path d="M19 9h1a2 2 0 0 1 2 2v9l-4-3h-6a2 2 0 0 1-2-2v-1"/>'),posts:o('<rect x="3" y="6" width="14" height="14" rx="2.5"/><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17"/><path d="m9 10.5 4 2.5-4 2.5Z" fill="currentColor"/>'),comments:o('<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Z"/><path d="M8 9h8M8 12.5h5"/>'),polls:o('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),activity:o('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>'),hand:o('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14"/>'),blocked:o('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 9.6-5.7"/><circle cx="18" cy="17" r="4"/><path d="m15.2 19.8 5.6-5.6"/>'),picks:o('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8"/><path d="M8 12h5"/>'),reminders:o('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),info:o('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="2.6"/>'),chevron:o('<path d="m9 6 6 6-6 6"/>'),back:o('<path d="m15 5-7 7 7 7"/>'),check:o('<path d="m5 12.5 4.5 4.5L19 7.5"/>')},$={friends:o('<circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0Z" fill="currentColor"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19h-6" fill="currentColor"/>'),school_contacts:o('<path d="M3 9.5 12 4l9 5.5Z" fill="currentColor"/><path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7"/><path d="M3 20h18"/>'),everyone:o('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>')},E={friends:"Friends",school_contacts:"School & contacts",everyone:"Everyone"};function C({id:t,title:e,subtitle:s,checked:n,disabled:i,info:r=!0}){return`<div class="privacy-toggle-tile">
        <button class="privacy-toggle" type="button" role="switch" aria-checked="${n}" data-privacy-toggle="${t}"${i?" disabled":""}>
            <span class="privacy-row-icon">${c[t]}</span>
            <span class="privacy-row-text"><strong>${a(e)}</strong><small>${a(s)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        ${r?`<button class="privacy-info-button" type="button" data-privacy-info="${t}" aria-label="About ${a(e)}">${c.info}</button>`:""}
    </div>`}function H(t,e){let s=t?.settings;return s?.available?`<section class="privacy-section" aria-labelledby="privacyTexts">
            <h3 id="privacyTexts" class="privacy-section-title">${a(e.header)}</h3>
            <div class="privacy-card">
                ${C({id:"picks",title:e.pickTitle,subtitle:e.pickSubtitle,checked:s.pick_texts===!0,disabled:t.saving,info:!1})}
                ${C({id:"reminders",title:e.meTitle,subtitle:e.meSubtitle,checked:s.texts_to_me===!0,disabled:t.saving,info:!1})}
                <p class="privacy-card-note">${a(e.meTerms)}</p>
                ${t.error?`<p class="privacy-error" role="alert">${a(t.error)}</p>`:""}
            </div>
        </section>`:""}function N({copy:t,pollsCopy:e,lockedText:s,rows:n,polls:i,activity:r,profiles:p=null,username:l=null,discoveryError:k="",school:f=null,forYouBlocks:S=!1,texts:_=null,textsCopy:h=null,parentAccess:M=null}){let T=n.length?`<section class="privacy-section" aria-labelledby="privacyWhoCan">
            <h3 id="privacyWhoCan" class="privacy-section-title">${a(t.whoCan)}</h3>
            <div class="privacy-card">${n.map(d=>`
                <button class="privacy-row" type="button" data-who-can="${d.kind}" aria-haspopup="dialog">
                    <span class="privacy-row-icon">${c[d.kind]}</span>
                    <span class="privacy-row-text"><strong>${a(d.title)}</strong><small>${d.subtitle===t.saving?"":`<span class="privacy-tier-icon">${$[d.audience]}</span>`}${a(d.subtitle)}</small></span>
                    <span class="privacy-row-chevron">${c.chevron}</span>
                </button>
                ${d.error?`<p class="privacy-error" role="alert">${a(d.error)}</p>`:""}`).join("")}
            </div>
        </section>`:"",m=i.settings,x=m?.available?C({id:"polls",title:e.title,subtitle:i.saving?t.saving:m.in_polls!==!1?e.onSubtitle:e.offSubtitle,checked:m.in_polls!==!1,disabled:i.saving||m.locked_by_parent})+(m.locked_by_parent?w(s,"polls"):"")+(i.error?`<p class="privacy-error" role="alert">${a(i.error)}</p>`:""):"",V="";if(r){let d=r.settings;V=d?C({id:"activity",title:t.activityTitle,subtitle:r.saving?t.saving:d.enabled?t.activityOn:t.activityOff,checked:d.enabled===!0,disabled:r.saving||d.locked_by_parent})+(d.locked_by_parent?w(s,"activity"):""):r.failed?"":`<p class="privacy-loading" role="status">${a(t.loading)}</p>`,r.error&&(V+=`<div class="privacy-error-row"><p class="privacy-error" role="alert">${a(r.error)}</p>${r.failed?`<button class="secondary-button" type="button" data-activity-retry>${a(t.tryAgain)}</button>`:""}</div>`)}return`<div class="privacy-screen-frame">
        <header class="privacy-screen-header">
            <button class="privacy-back" type="button" data-privacy-back aria-label="Back to profile">${c.back}</button>
            <h2 id="privacyScreenTitle" tabindex="-1">${a(t.title)}</h2>
            <span class="privacy-header-spacer" aria-hidden="true"></span>
        </header>
        <div class="privacy-screen-body">
            ${T}
            <section class="privacy-section">
                <div class="privacy-card">
                    ${p?`<button class="privacy-row" type="button" data-privacy-profiles aria-haspopup="dialog">
                        <span class="privacy-row-icon">${$.friends}</span>
                        <span class="privacy-row-text"><strong>${a(p.title)}</strong><small>${a(p.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                    ${f?`<button class="privacy-row" type="button" data-privacy-school aria-haspopup="dialog">
                        <span class="privacy-row-icon">${f.icon}</span>
                        <span class="privacy-row-text"><strong>${a(f.title)}</strong><small>${a(f.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                    ${l?`<button class="privacy-row" type="button" data-privacy-username aria-haspopup="dialog"${l.busy?' disabled aria-busy="true"':""}>
                        <span class="privacy-row-icon">${c.username}</span>
                        <span class="privacy-row-text"><strong>${a(l.title)}</strong><small>${a(l.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${l.locked?g.lock:c.chevron}</span>
                    </button>`:""}
                    ${k?`<p class="privacy-error" role="alert">${a(k)}</p>`:""}
                    ${x}
                    ${V}
                    <button class="privacy-row" type="button" data-privacy-blocked>
                        <span class="privacy-row-icon">${c.blocked}</span>
                        <span class="privacy-row-text"><strong>${a(t.blockedTitle)}</strong><small>${a(t.blockedSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>
                    ${S?`<button class="privacy-row" type="button" data-privacy-for-you-blocks>
                        <span class="privacy-row-icon">${c.hand}</span>
                        <span class="privacy-row-text"><strong>${a(t.forYouBlocksTitle)}</strong><small>${a(t.forYouBlocksSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                    ${M?`<button class="privacy-row" type="button" data-privacy-parent aria-haspopup="dialog">
                        <span class="privacy-row-icon">${g.parent}</span>
                        <span class="privacy-row-text"><strong>${a(M.title)}</strong><small>${a(M.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${c.chevron}</span>
                    </button>`:""}
                </div>
                <p class="privacy-footer">${a(`${t.schoolSeesYouFooter} ${t.adultsFooter}`)}</p>
            </section>
            ${h?H(_,h):""}
        </div>
    </div>`}function Z({title:t,kind:e,choices:s,selected:n,locked:i,lockedByParent:r,lockedByAge:p=!1,lockedText:l,saving:k,error:f,footers:S,doneLabel:_}){return`<div class="privacy-audience-content">
        <h2 id="privacyAudienceTitle" tabindex="-1">${a(t)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="privacyAudienceTitle">
                ${s.map(({audience:h,detail:M,label:T,icon:m,note:x})=>`
                <button class="privacy-choice${h===n?" is-selected":""}" type="button" role="radio" aria-checked="${h===n}" data-audience="${h}"${e==="username"?' data-haptic="manual"':""} data-who-can-choice="${e}-${h}"${i||k?" disabled":""}>
                    <span class="privacy-choice-icon">${$[m||h]}</span>
                    <span class="privacy-row-text"><strong>${a(T||E[h])}</strong><small>${a(M)}${x?`<br>${a(x)}`:""}</small></span>
                    <span class="privacy-choice-check">${h===n?c.check:""}</span>
                </button>`).join("")}
                ${r||p?w(l,e,p):""}
                ${f?`<p class="privacy-error" role="alert">${a(f)}</p>`:""}
            </div>
            <div class="privacy-sheet-footers">${S.map(h=>`<p>${a(h)}</p>`).join("")}</div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${a(_)}</button>
    </div>`}function j({title:t,info:e,doneLabel:s}){return`<div class="privacy-audience-content">
        <h2 id="privacyInfoTitle" tabindex="-1">${a(t)}</h2>
        <div class="privacy-audience-body privacy-info-body">${e.map(n=>`<p>${a(n)}</p>`).join("")}</div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${a(s)}</button>
    </div>`}var v=t=>`<svg class="privacy-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${t}</svg>`,R={chats:c.message,hand:c.hand,flag:L.flag,parent:g.parent,lock:g.lock,back:c.back,chevron:c.chevron,check:c.check,username:c.username,friendReach:c.add,messageRequests:c.message,contentAudience:c.posts,commentAudience:c.comments,pollParticipation:c.polls,activityStatus:c.activity,feed:v('<path d="M3.5 11 12 3.8l8.5 7.2"/><path d="M6 9.4V20h4.2v-5.4h3.6V20H18V9.4"/>'),eye:v('<path d="M12 5.5c4.6 0 8.3 3.3 9.5 6.5-1.2 3.2-4.9 6.5-9.5 6.5S3.7 15.2 2.5 12C3.7 8.8 7.4 5.5 12 5.5Z"/><circle cx="12" cy="12" r="3"/>'),personCheck:v('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 11-4.7"/><path d="m15 18.5 2.3 2.3 4.2-4.6"/>'),personMinus:v('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 11h6"/>'),parentKey:v('<circle cx="8.5" cy="8" r="3.4" fill="currentColor"/><path d="M2.5 19.5a6 6 0 0 1 10.6-3.8" fill="currentColor"/><path d="M2.5 19.5h9.2" /><circle cx="17.2" cy="12.4" r="2.9"/><path d="M17.2 15.3v5.9m0-2.4h2.2"/>'),forYouFeed:v('<rect x="4" y="8" width="16" height="12.5" rx="2.5"/><path d="M6.5 5h11M8.5 2.5h7"/><path d="m10.3 11.5 4.6 2.8-4.6 2.8Z" fill="currentColor"/>'),settings:v('<circle cx="12" cy="12" r="3.2"/><path d="M10.4 2.8h3.2l.6 2.5 1.9.8 2.2-1.3 2.2 2.2-1.3 2.2.8 1.9 2.5.6v3.2l-2.5.6-.8 1.9 1.3 2.2-2.2 2.2-2.2-1.3-1.9.8-.6 2.5h-3.2l-.6-2.5-1.9-.8-2.2 1.3-2.2-2.2 1.3-2.2-.8-1.9-2.5-.6v-3.2l2.5-.6.8-1.9L3.5 7l2.2-2.2 2.2 1.3 1.9-.8Z" transform="translate(.6 -.6) scale(.95)"/>'),play:v('<path d="m8 5 11 7-11 7Z" fill="currentColor"/>'),heart:v('<path d="M12 20.5 4.3 12.8C.4 8.8 5.6 2.9 10.2 6.6L12 8.3l1.8-1.7c4.6-3.7 9.8 2.2 5.9 6.2Z" fill="currentColor"/>'),stack:v('<rect x="8" y="8" width="12" height="12" rx="2.5" fill="currentColor"/><path d="M4 16V6.5A2.5 2.5 0 0 1 6.5 4H16"/>'),grid:v('<path d="M4 4h4.5v4.5H4zM9.8 4h4.5v4.5H9.8zM15.5 4H20v4.5h-4.5zM4 9.8h4.5v4.5H4zM9.8 9.8h4.5v4.5H9.8zM15.5 9.8H20v4.5h-4.5zM4 15.5h4.5V20H4zM9.8 15.5h4.5V20H9.8zM15.5 15.5H20V20h-4.5z"/>'),offline:v('<path d="M3 9.5a13 13 0 0 1 18 0M6.2 12.8a8.5 8.5 0 0 1 11.6 0"/><path d="M12 15v3"/><path d="M12 20.5v.01" stroke-width="2.8"/>'),friends:$.friends,school_contacts:$.school_contacts,everyone:$.everyone,hourglass:u("hourglass"),close:y.close,more:u("more"),smile:u("smile"),seal:u("seal-check"),harassment:y.harassment,sexual:y.sexual,self_harm:y.self_harm,hate:y.hate,spam:y.spam,other:y.other,"tab-chats":u("tab-chats"),"tab-chats-filled":u("tab-chats-filled"),"tab-feed":u("tab-feed"),"tab-feed-filled":u("tab-feed-filled"),"tab-profile":u("tab-profile"),"tab-profile-filled":u("tab-profile-filled"),"tab-settings-filled":u("gear")};function X(t){let e=document.createElement("template");e.innerHTML=R[t];let s=e.content.firstElementChild;if(!s)throw new Error(`Unknown icon: ${t}`);return s}function b(t,e={},...s){let n=document.createElement(t);for(let[i,r]of Object.entries(e||{}))if(!(r==null||r===!1))if(i==="class")n.className=r;else if(i==="text")n.textContent=r;else if(i==="on")for(let[p,l]of Object.entries(r))n.addEventListener(p,l);else i==="data"?Object.assign(n.dataset,r):n.setAttribute(i,r===!0?"":String(r));return n.append(...s.flat(1/0).filter(i=>i!=null&&i!==!1&&i!=="")),n}var K=(t,...e)=>b("button",{type:"button",...t},...e),D=t=>b("div",{class:"parents-loading",role:"status"},b("span",{class:"feed-load-more-spinner","aria-hidden":"true"}),b("span",{class:"visually-hidden",text:t})),G=t=>b("p",{class:"parents-error-line",role:"alert",text:t});function z(t,{alt:e=""}={}){let s=I([t]);return new Promise((n,i)=>{let r=new Image;r.alt=e,r.decoding="async",r.referrerPolicy="no-referrer";let p=()=>{let l=s.shift();l?r.src=l:i(new Error("photo"))};r.onload=()=>n(r),r.onerror=p,p()})}function J({url:t=null,title:e="",size:s="row",api:n=null}){let i=String(e).trim().split(/\s+/).slice(0,2).map(l=>Array.from(l)[0]||"").join("").toUpperCase()||"V",r=b("span",{class:`parents-avatar is-${s}`,"aria-hidden":"true"},b("span",{text:i})),p=t?n?.assetURL?n.assetURL(t):t:null;return p&&z(p).then(l=>r.replaceChildren(l)).catch(()=>null),r}var O;function Q(){return O||=import("./chunk-R7M353DT.js").then(({ensureSafetyStylesheet:t})=>t()).then(()=>new Promise(t=>{let e=b("link",{rel:"stylesheet",href:new URL("./parents-styles-6740f0dd96.css",import.meta.url).href,"data-parents-styles":!0});e.addEventListener("load",t,{once:!0}),e.addEventListener("error",t,{once:!0}),document.head.append(e)})),O}function tt(t,e=()=>!0){t.addEventListener("click",s=>{if(s.target!==t||!e())return;let n=t.getBoundingClientRect();(s.clientX<n.left||s.clientX>n.right||s.clientY<n.top||s.clientY>n.bottom)&&t.close()})}function at(t,{onClose:e}={}){let s=document.activeElement;return new Promise(n=>{t.addEventListener("close",()=>{t.remove(),s instanceof HTMLElement&&s.isConnected&&s.focus({preventScroll:!0}),e?.(),n()},{once:!0}),document.body.append(t),t.showModal(),t.querySelector("[data-first-focus]")?.focus({preventScroll:!0})})}export{N as a,Z as b,j as c,X as d,b as e,K as f,D as g,G as h,z as i,J as j,Q as k,tt as l,at as m};
//# sourceMappingURL=chunk-ZAEMO5BB.js.map
