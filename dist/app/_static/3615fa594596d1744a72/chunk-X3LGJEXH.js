import{a,b as y,c as b,q as p,r as h}from"./chunk-MTATQSUU.js";function m({className:i="",label:n,html:o,onReady:l=()=>{}}){let e=document.createElement("dialog");e.className=`ui-sheet fy-sheet ${i}`.trim(),e.setAttribute("aria-label",n),e.innerHTML=o;let r=document.activeElement;return new Promise(d=>{let c=null,u=t=>{c=t,e.open&&e.close()};e.addEventListener("click",t=>{if(t.target!==e)return;let s=e.getBoundingClientRect();(t.clientX<s.left||t.clientX>s.right||t.clientY<s.top||t.clientY>s.bottom)&&u(null)}),e.addEventListener("close",()=>{e.remove(),r instanceof HTMLElement&&r.isConnected&&r.focus({preventScroll:!0}),d(c)},{once:!0}),document.body.append(e),e.showModal(),e.tabIndex=-1,e.focus({preventScroll:!0}),l({dialog:e,done:u})})}function g({submit:i}){let n=y.map(o=>`<button class="fy-sheet-row fy-report-reason" type="button" data-fy-reason="${o.value}"><span>${p(o.label)}</span><i class="fy-row-spinner" aria-hidden="true"></i></button>`).join("");return m({className:"fy-report-sheet",label:a.reportTitle,html:`<div class="fy-sheet-body" data-fy-step="reasons">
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
                <button class="fy-icon-button" type="button" data-fy-back aria-label="${a.reportBack}">${h.back}</button>
                <h2>${p(y.at(-1).label)}</h2>
                <span></span>
            </div>
            <textarea class="fy-report-details" maxlength="${b}" rows="4" placeholder="${a.reportDetailsPlaceholder}" aria-label="${a.reportDetailsPlaceholder}"></textarea>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
            <button class="danger-button fy-report-send" type="submit">${a.reportSend}</button>
        </form>`,onReady:({dialog:o,done:l})=>{let[e,r]=o.querySelectorAll("[data-fy-step]"),d=!1,c=(t,s)=>{let f=t.querySelector("[data-fy-error]");f.textContent=s||"",f.hidden=!s},u=async(t,s,f)=>{if(!d){d=!0,f?.classList.add("is-sending"),c(e,""),c(r,"");try{await i(t,s),l(t)}catch(v){c(t==="other"?r:e,v?.userMessage||a.reportFailed)}finally{d=!1,f?.classList.remove("is-sending")}}};o.addEventListener("click",t=>{if(t.target.closest("[data-fy-close]"))return l(null);if(t.target.closest("[data-fy-back]"))return r.hidden=!0,e.hidden=!1,e.querySelector("[data-fy-reason]")?.focus({preventScroll:!0});let s=t.target.closest("[data-fy-reason]");if(s){if(s.dataset.fyReason==="other"){e.hidden=!0,r.hidden=!1,r.querySelector("textarea").focus({preventScroll:!0});return}u(s.dataset.fyReason,"",s)}}),r.addEventListener("submit",t=>{t.preventDefault(),u("other",r.querySelector("textarea").value,r.querySelector("button[type=submit]"))})}})}function E({reason:i,blockLabel:n=null}){return m({className:"fy-thanks-sheet",label:a.reportThanks,html:`<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${a.reportThanks}</h2>
            ${i==="self_harm"?`<p class="fy-sheet-subtitle">${a.reportSelfHarm}</p>`:""}
            ${n?`<button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${h.hand}<span>${p(n)}</span></button>`:""}
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${n?a.cancel:a.ok}</button>
        </div>`,onReady:({dialog:o,done:l})=>{o.addEventListener("click",e=>{let r=e.target.closest("[data-fy-choice]");r&&l(r.dataset.fyChoice||null)})}})}export{m as a,g as b,E as c};
//# sourceMappingURL=chunk-X3LGJEXH.js.map
