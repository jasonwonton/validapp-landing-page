import{a as f,b as y,e as $,g as S}from"./chunk-2SIHOVAC.js";import{a as s,b as m,c as v}from"./chunk-IO3VQPKV.js";import{c as b}from"./chunk-W5UKPUJ5.js";function p({className:c="",label:o,html:r,onReady:l=()=>{}}){let t=document.createElement("dialog");t.className=`ui-sheet fy-sheet ${c}`.trim(),t.setAttribute("aria-label",o),t.innerHTML=r;let e=document.activeElement;return new Promise(i=>{let d=null,u=a=>{d=a,t.open&&t.close()};t.addEventListener("click",a=>{if(a.target!==t)return;let n=t.getBoundingClientRect();(a.clientX<n.left||a.clientX>n.right||a.clientY<n.top||a.clientY>n.bottom)&&u(null)}),t.addEventListener("close",()=>{t.remove(),e instanceof HTMLElement&&e.isConnected&&e.focus({preventScroll:!0}),i(d)},{once:!0}),document.body.append(t),t.showModal(),t.tabIndex=-1,t.focus({preventScroll:!0}),l({dialog:t,done:u})})}function g({submit:c}){let o=m.map(r=>`<button class="fy-sheet-row fy-report-reason" type="button" data-fy-reason="${r.value}">${b(r.icon)}<span>${f(r.label)}</span><i class="fy-row-spinner" aria-hidden="true"></i>${r.value==="other"?b("next"):""}</button>`).join("");return p({className:"fy-report-sheet",label:s.reportTitle,html:`<div class="fy-sheet-body" data-fy-step="reasons">
            <header class="fy-report-heading">
                <div>
                    <h2>${s.reportTitle}</h2>
                    <p class="fy-sheet-subtitle">${s.reportSubtitle}</p>
                </div>
                <button class="fy-sheet-text-button" type="button" data-fy-close>${s.cancel}</button>
            </header>
            <div class="fy-report-reasons">${o}</div>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
        </div>
        <form class="fy-sheet-body" data-fy-step="details" hidden>
            <div class="fy-sheet-header">
                <button class="fy-icon-button" type="button" data-fy-back aria-label="${s.reportBack}">${y.back}</button>
                <h2>${f(m.at(-1).label)}</h2>
                <span></span>
            </div>
            <textarea class="fy-report-details" maxlength="${v}" rows="4" placeholder="${s.reportDetailsPlaceholder}" aria-label="${s.reportDetailsPlaceholder}"></textarea>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
            <button class="danger-button fy-report-send" type="submit">${s.reportSend}</button>
        </form>`,onReady:({dialog:r,done:l})=>{let[t,e]=r.querySelectorAll("[data-fy-step]"),i=!1,d=(a,n)=>{let h=a.querySelector("[data-fy-error]");h.textContent=n||"",h.hidden=!n},u=async(a,n,h)=>{if(!i){i=!0,h?.classList.add("is-sending"),d(t,""),d(e,"");try{await c(a,n),l(a)}catch(k){d(a==="other"?e:t,k?.userMessage||s.reportFailed)}finally{i=!1,h?.classList.remove("is-sending")}}};r.addEventListener("click",a=>{if(a.target.closest("[data-fy-close]"))return l(null);if(a.target.closest("[data-fy-back]"))return e.hidden=!0,t.hidden=!1,t.querySelector("[data-fy-reason]")?.focus({preventScroll:!0});let n=a.target.closest("[data-fy-reason]");if(n){if(n.dataset.fyReason==="other"){t.hidden=!0,e.hidden=!1,e.querySelector("textarea").focus({preventScroll:!0});return}u(n.dataset.fyReason,"",n)}}),e.addEventListener("submit",a=>{a.preventDefault(),u("other",e.querySelector("textarea").value,e.querySelector("button[type=submit]"))})}})}function L({reason:c,blockLabel:o=null}){return p({className:"fy-thanks-sheet",label:s.reportThanks,html:`<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${s.reportThanks}</h2>
            ${c==="self_harm"?`<p class="fy-sheet-subtitle">${s.reportSelfHarm}</p>`:""}
            ${o?`<button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${y.hand}<span>${f(o)}</span></button>`:""}
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${o?s.cancel:s.ok}</button>
        </div>`,onReady:({dialog:r,done:l})=>{r.addEventListener("click",t=>{let e=t.target.closest("[data-fy-choice]");e&&l(e.dataset.fyChoice||null)})}})}function R(c){let o="Followers only";return p({className:"fy-thanks-sheet",label:o,html:`<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${o}</h2>
            <p class="fy-sheet-subtitle">To like this post, follow the creator from this profile or switch to one that already follows them.</p>
            <button class="primary-button" type="button" data-fy-choice="switch">Switch profile</button>
            <button class="secondary-button" type="button" data-fy-choice="creator">View creator</button>
            <button class="fy-sheet-text-button" type="button" data-fy-choice="">${s.cancel}</button>
        </div>`,onReady:({dialog:r,done:l})=>{c.followersSheet=r,r.addEventListener("click",t=>{let e=t.target.closest("[data-fy-choice]");e&&l(e.dataset.fyChoice||null)})}}).finally(()=>{c.followersSheet=null})}function T(c,{friends:o,total:r}){let l=r-o.length,t="Liked by your friends";return p({className:"fy-friends-liked",label:t,html:`<div class="fy-sheet-body">
            <div class="fy-report-heading"><div><h2>${t}</h2>
                ${l?`<small>and ${l} more ${l===1?"friend":"friends"}</small>`:""}</div>
                <button type="button" class="fy-icon-button" aria-label="Close" data-close>${y.close}</button>
            </div>
            ${o.map((e,i)=>`<button type="button" class="fy-sheet-row" data-friend="${i}" data-haptic="selection">
                ${S(e,{size:"liker"})}
                <span>${f(e.first_name||e.username||"A friend")}
                ${e.first_name&&e.username?`<small>@${f(e.username)}</small>`:""}</span>
                ${y.heart}
            </button>`).join("")}
        </div>`,onReady({dialog:e,done:i}){c.friendsSheet=e,e.addEventListener("error",$,!0),e.querySelector("[data-close]").onclick=()=>i(null),e.addEventListener("click",d=>{let u=d.target.closest("[data-friend]");u&&i(o[Number(u.dataset.friend)])})}})}export{p as a,g as b,L as c,R as d,T as e};
//# sourceMappingURL=chunk-YSA7NEFM.js.map
