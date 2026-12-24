import{a,b as y,c as m,r as h,s as p}from"./chunk-MKSJ4AQA.js";function b({className:l="",label:n,html:o,onReady:c=()=>{}}){let e=document.createElement("dialog");e.className=`ui-sheet fy-sheet ${l}`.trim(),e.setAttribute("aria-label",n),e.innerHTML=o;let r=document.activeElement;return new Promise(d=>{let i=null,u=t=>{i=t,e.open&&e.close()};e.addEventListener("click",t=>{if(t.target!==e)return;let s=e.getBoundingClientRect();(t.clientX<s.left||t.clientX>s.right||t.clientY<s.top||t.clientY>s.bottom)&&u(null)}),e.addEventListener("close",()=>{e.remove(),r instanceof HTMLElement&&r.isConnected&&r.focus({preventScroll:!0}),d(i)},{once:!0}),document.body.append(e),e.showModal(),e.tabIndex=-1,e.focus({preventScroll:!0}),c({dialog:e,done:u})})}function w({submit:l}){let n=y.map(o=>`<button class="fy-sheet-row fy-report-reason" type="button" data-fy-reason="${o.value}"><span>${h(o.label)}</span><i class="fy-row-spinner" aria-hidden="true"></i></button>`).join("");return b({className:"fy-report-sheet",label:a.reportTitle,html:`<div class="fy-sheet-body" data-fy-step="reasons">
            <header class="fy-report-heading">
                <div>
                    <h2>${a.reportTitle}</h2>
                    <p class="fy-sheet-subtitle">${a.reportSubtitle}</p>
                </div>
                <button class="fy-sheet-text-button" type="button" data-fy-close>${a.cancel}</button>
            </header>
            <div class="fy-report-reasons">${n}</div>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
        </div>
        <form class="fy-sheet-body" data-fy-step="details" hidden>
            <div class="fy-sheet-header">
                <button class="fy-icon-button" type="button" data-fy-back aria-label="${a.reportBack}">${p.back}</button>
                <h2>${h(y.at(-1).label)}</h2>
                <span></span>
            </div>
            <textarea class="fy-report-details" maxlength="${m}" rows="4" placeholder="${a.reportDetailsPlaceholder}" aria-label="${a.reportDetailsPlaceholder}"></textarea>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
            <button class="danger-button fy-report-send" type="submit">${a.reportSend}</button>
        </form>`,onReady:({dialog:o,done:c})=>{let[e,r]=o.querySelectorAll("[data-fy-step]"),d=!1,i=(t,s)=>{let f=t.querySelector("[data-fy-error]");f.textContent=s||"",f.hidden=!s},u=async(t,s,f)=>{if(!d){d=!0,f?.classList.add("is-sending"),i(e,""),i(r,"");try{await l(t,s),c(t)}catch(v){i(t==="other"?r:e,v?.userMessage||a.reportFailed)}finally{d=!1,f?.classList.remove("is-sending")}}};o.addEventListener("click",t=>{if(t.target.closest("[data-fy-close]"))return c(null);if(t.target.closest("[data-fy-back]"))return r.hidden=!0,e.hidden=!1,e.querySelector("[data-fy-reason]")?.focus({preventScroll:!0});let s=t.target.closest("[data-fy-reason]");if(s){if(s.dataset.fyReason==="other"){e.hidden=!0,r.hidden=!1,r.querySelector("textarea").focus({preventScroll:!0});return}u(s.dataset.fyReason,"",s)}}),r.addEventListener("submit",t=>{t.preventDefault(),u("other",r.querySelector("textarea").value,r.querySelector("button[type=submit]"))})}})}function g({reason:l,blockLabel:n=null}){return b({className:"fy-thanks-sheet",label:a.reportThanks,html:`<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${a.reportThanks}</h2>
            ${l==="self_harm"?`<p class="fy-sheet-subtitle">${a.reportSelfHarm}</p>`:""}
            ${n?`<button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${p.hand}<span>${h(n)}</span></button>`:""}
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${n?a.cancel:a.ok}</button>
        </div>`,onReady:({dialog:o,done:c})=>{o.addEventListener("click",e=>{let r=e.target.closest("[data-fy-choice]");r&&c(r.dataset.fyChoice||null)})}})}function k(l){let n="Followers only";return b({className:"fy-thanks-sheet",label:n,html:`<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${n}</h2>
            <p class="fy-sheet-subtitle">To like this post, follow the creator from this profile or switch to one that already follows them.</p>
            <button class="primary-button" type="button" data-fy-choice="switch">Switch profile</button>
            <button class="secondary-button" type="button" data-fy-choice="creator">View creator</button>
            <button class="fy-sheet-text-button" type="button" data-fy-choice="">${a.cancel}</button>
        </div>`,onReady:({dialog:o,done:c})=>{l.followersSheet=o,o.addEventListener("click",e=>{let r=e.target.closest("[data-fy-choice]");r&&c(r.dataset.fyChoice||null)})}}).finally(()=>{l.followersSheet=null})}export{b as a,w as b,g as c,k as d};
//# sourceMappingURL=chunk-JN33MHBN.js.map
