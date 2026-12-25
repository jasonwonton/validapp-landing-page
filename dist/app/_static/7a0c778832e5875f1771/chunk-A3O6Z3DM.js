import{b as n}from"./chunk-MTGHDQ6P.js";import"./chunk-NMT5H3NV.js";import"./chunk-CCHX7S4Q.js";import"./chunk-W5UKPUJ5.js";import"./chunk-3ANLFJ5F.js";var f="The user could not be blocked. Please try again.";function p({firstName:d,perform:b}){let e=document.createElement("dialog");e.className="ui-sheet chat-block-sheet",e.dataset.destructive="true",e.setAttribute("aria-labelledby","chatBlockTitle"),e.setAttribute("aria-describedby","chatBlockMessage"),e.innerHTML=`<form method="dialog" class="ui-sheet-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <h2 id="chatBlockTitle"></h2>
        <p id="chatBlockMessage" class="ui-sheet-message"></p>
        <p class="chat-block-error" role="alert" hidden></p>
        <div class="ui-sheet-actions">
            <button type="button" value="cancel" class="secondary-button ui-sheet-cancel">Cancel</button>
            <button type="submit" value="confirm" class="danger-button ui-sheet-confirm"></button>
        </div>
    </form>`,e.querySelector("h2").textContent=n.blockTitle(d),e.querySelector("#chatBlockMessage").textContent=n.blockMessage;let r=e.querySelector(".ui-sheet-confirm"),l=e.querySelector(".ui-sheet-cancel"),s=e.querySelector(".chat-block-error");r.textContent=n.block;let i=document.activeElement,c=!1,a=!1;return new Promise(h=>{let u=t=>{c=t,r.disabled=t,l.disabled=t,e.toggleAttribute("aria-busy",t)};l.addEventListener("click",()=>{c||e.close("cancel")}),e.addEventListener("cancel",t=>{c&&t.preventDefault()}),e.addEventListener("click",t=>{if(c||t.target!==e)return;let o=e.getBoundingClientRect();t.clientX>=o.left&&t.clientX<=o.right&&t.clientY>=o.top&&t.clientY<=o.bottom||e.close("cancel")}),e.querySelector("form").addEventListener("submit",async t=>{if(t.preventDefault(),!c){u(!0),s.hidden=!0;try{await b(),a=!0,e.close("confirm")}catch{s.textContent=f,s.hidden=!1,u(!1)}}}),e.addEventListener("close",()=>{e.remove(),i instanceof HTMLElement&&i.isConnected&&i.focus({preventScroll:!0}),h(a)},{once:!0}),document.body.append(e),e.showModal(),r.focus({preventScroll:!0})})}export{f as BLOCK_FAILED,p as confirmAndBlock};
//# sourceMappingURL=chunk-A3O6Z3DM.js.map
