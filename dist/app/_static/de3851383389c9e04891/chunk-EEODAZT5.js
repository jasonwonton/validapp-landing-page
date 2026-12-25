import{L as s,M as o,U as a}from"./chunk-W3QUFKZQ.js";import"./chunk-3ANLFJ5F.js";var d='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5.5 3 3 5-2.5 2.5c1.6 2.8 3.7 4.9 6.5 6.5L15 14.5l5 3-1 3.5C10.5 21.5 2.5 13.5 2 5Z"/><path d="M15 4.5v5M18 2.5v9M21 5v4"/></svg>';function u(){a("edit");let e=document.createElement("dialog");return e.className="ui-sheet chat-phone-warning",e.setAttribute("aria-labelledby","chatPhoneWarningTitle"),e.setAttribute("aria-describedby","chatPhoneWarningMessage"),e.dataset.phoneWarning="",e.innerHTML=`<form method="dialog" class="ui-sheet-content chat-phone-warning-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <span class="chat-phone-warning-icon">${d}</span>
        <h2 id="chatPhoneWarningTitle"></h2>
        <p id="chatPhoneWarningMessage" class="ui-sheet-message"></p>
        <div class="chat-phone-warning-actions">
            <button type="submit" value="edit" class="primary-button" data-phone-warning-edit>Edit</button>
            <button type="submit" value="send" class="chat-phone-warning-send" data-phone-warning-send>Send anyway</button>
        </div>
    </form>`,e.querySelector("h2").textContent=s,e.querySelector("p").textContent=o,new Promise(r=>{e.addEventListener("click",n=>{if(n.target!==e)return;let t=e.getBoundingClientRect();n.clientX>=t.left&&n.clientX<=t.right&&n.clientY>=t.top&&n.clientY<=t.bottom||e.close("edit")}),e.addEventListener("cancel",()=>{e.returnValue="edit"});let i=()=>a();window.addEventListener("valid:session-expired",i),e.addEventListener("close",()=>{window.removeEventListener("valid:session-expired",i),r(e.returnValue==="send"?"send":e.returnValue==="edit"?"edit":null),e.remove()},{once:!0}),document.body.append(e),e.showModal(),e.querySelector("[data-phone-warning-edit]").focus({preventScroll:!0})})}export{u as askAboutPhoneNumber};
//# sourceMappingURL=chunk-EEODAZT5.js.map
