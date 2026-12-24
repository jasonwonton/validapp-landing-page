import{a as f,b as h,e as v,f as $}from"./chunk-ZWWPGZNQ.js";import{a as r,b,c as m}from"./chunk-RQHAXJRR.js";function p({className:c="",label:s,html:o,onReady:l=()=>{}}){let t=document.createElement("dialog");t.className=`ui-sheet fy-sheet ${c}`.trim(),t.setAttribute("aria-label",s),t.innerHTML=o;let e=document.activeElement;return new Promise(i=>{let d=null,u=a=>{d=a,t.open&&t.close()};t.addEventListener("click",a=>{if(a.target!==t)return;let n=t.getBoundingClientRect();(a.clientX<n.left||a.clientX>n.right||a.clientY<n.top||a.clientY>n.bottom)&&u(null)}),t.addEventListener("close",()=>{t.remove(),e instanceof HTMLElement&&e.isConnected&&e.focus({preventScroll:!0}),i(d)},{once:!0}),document.body.append(t),t.showModal(),t.tabIndex=-1,t.focus({preventScroll:!0}),l({dialog:t,done:u})})}function E({submit:c}){let s=b.map(o=>`<button class="fy-sheet-row fy-report-reason" type="button" data-fy-reason="${o.value}"><span>${f(o.label)}</span><i class="fy-row-spinner" aria-hidden="true"></i></button>`).join("");return p({className:"fy-report-sheet",label:r.reportTitle,html:`<div class="fy-sheet-body" data-fy-step="reasons">
            <header class="fy-report-heading">
                <div>
                    <h2>${r.reportTitle}</h2>
                    <p class="fy-sheet-subtitle">${r.reportSubtitle}</p>
                </div>
                <button class="fy-sheet-text-button" type="button" data-fy-close>${r.cancel}</button>
            </header>
            <div class="fy-report-reasons">${s}</div>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
        </div>
        <form class="fy-sheet-body" data-fy-step="details" hidden>
            <div class="fy-sheet-header">
                <button class="fy-icon-button" type="button" data-fy-back aria-label="${r.reportBack}">${h.back}</button>
                <h2>${f(b.at(-1).label)}</h2>
                <span></span>
            </div>
            <textarea class="fy-report-details" maxlength="${m}" rows="4" placeholder="${r.reportDetailsPlaceholder}" aria-label="${r.reportDetailsPlaceholder}"></textarea>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
            <button class="danger-button fy-report-send" type="submit">${r.reportSend}</button>
        </form>`,onReady:({dialog:o,done:l})=>{let[t,e]=o.querySelectorAll("[data-fy-step]"),i=!1,d=(a,n)=>{let y=a.querySelector("[data-fy-error]");y.textContent=n||"",y.hidden=!n},u=async(a,n,y)=>{if(!i){i=!0,y?.classList.add("is-sending"),d(t,""),d(e,"");try{await c(a,n),l(a)}catch(S){d(a==="other"?e:t,S?.userMessage||r.reportFailed)}finally{i=!1,y?.classList.remove("is-sending")}}};o.addEventListener("click",a=>{if(a.target.closest("[data-fy-close]"))return l(null);if(a.target.closest("[data-fy-back]"))return e.hidden=!0,t.hidden=!1,t.querySelector("[data-fy-reason]")?.focus({preventScroll:!0});let n=a.target.closest("[data-fy-reason]");if(n){if(n.dataset.fyReason==="other"){t.hidden=!0,e.hidden=!1,e.querySelector("textarea").focus({preventScroll:!0});return}u(n.dataset.fyReason,"",n)}}),e.addEventListener("submit",a=>{a.preventDefault(),u("other",e.querySelector("textarea").value,e.querySelector("button[type=submit]"))})}})}function g({reason:c,blockLabel:s=null}){return p({className:"fy-thanks-sheet",label:r.reportThanks,html:`<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${r.reportThanks}</h2>
            ${c==="self_harm"?`<p class="fy-sheet-subtitle">${r.reportSelfHarm}</p>`:""}
            ${s?`<button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${h.hand}<span>${f(s)}</span></button>`:""}
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${s?r.cancel:r.ok}</button>
        </div>`,onReady:({dialog:o,done:l})=>{o.addEventListener("click",t=>{let e=t.target.closest("[data-fy-choice]");e&&l(e.dataset.fyChoice||null)})}})}function x(c){let s="Followers only";return p({className:"fy-thanks-sheet",label:s,html:`<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${s}</h2>
            <p class="fy-sheet-subtitle">To like this post, follow the creator from this profile or switch to one that already follows them.</p>
            <button class="primary-button" type="button" data-fy-choice="switch">Switch profile</button>
            <button class="secondary-button" type="button" data-fy-choice="creator">View creator</button>
            <button class="fy-sheet-text-button" type="button" data-fy-choice="">${r.cancel}</button>
        </div>`,onReady:({dialog:o,done:l})=>{c.followersSheet=o,o.addEventListener("click",t=>{let e=t.target.closest("[data-fy-choice]");e&&l(e.dataset.fyChoice||null)})}}).finally(()=>{c.followersSheet=null})}function L(c,{friends:s,total:o}){let l=o-s.length,t="Liked by your friends";return p({className:"fy-friends-liked",label:t,html:`<div class="fy-sheet-body">
            <div class="fy-report-heading"><div><h2>${t}</h2>
                ${l?`<small>and ${l} more ${l===1?"friend":"friends"}</small>`:""}</div>
                <button type="button" class="fy-icon-button" aria-label="Close" data-close>${h.close}</button>
            </div>
            ${s.map((e,i)=>`<button type="button" class="fy-sheet-row" data-friend="${i}" data-haptic="selection">
                ${$(e,{size:"liker"})}
                <span>${f(e.first_name||e.username||"A friend")}
                ${e.first_name&&e.username?`<small>@${f(e.username)}</small>`:""}</span>
                ${h.heart}
            </button>`).join("")}
        </div>`,onReady({dialog:e,done:i}){c.friendsSheet=e,e.addEventListener("error",v,!0),e.querySelector("[data-close]").onclick=()=>i(null),e.addEventListener("click",d=>{let u=d.target.closest("[data-friend]");u&&i(s[Number(u.dataset.friend)])})}})}export{p as a,E as b,g as c,x as d,L as e};
//# sourceMappingURL=chunk-4Y6CAFGH.js.map
