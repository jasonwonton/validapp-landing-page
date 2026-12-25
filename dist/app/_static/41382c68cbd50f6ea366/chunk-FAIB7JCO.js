import{L as r,M as s,U as i}from"./chunk-LUDCOHRG.js";import{a as o}from"./chunk-6B4EHLGH.js";import"./chunk-W5UKPUJ5.js";import"./chunk-3ANLFJ5F.js";var c=o("phone-ringing");function p(){i("edit");let e=document.createElement("dialog");return e.className="ui-sheet chat-phone-warning",e.setAttribute("aria-labelledby","chatPhoneWarningTitle"),e.setAttribute("aria-describedby","chatPhoneWarningMessage"),e.dataset.phoneWarning="",e.innerHTML=`<form method="dialog" class="ui-sheet-content chat-phone-warning-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <span class="chat-phone-warning-icon">${c}</span>
        <h2 id="chatPhoneWarningTitle"></h2>
        <p id="chatPhoneWarningMessage" class="ui-sheet-message"></p>
        <div class="chat-phone-warning-actions">
            <button type="submit" value="edit" class="primary-button" data-phone-warning-edit>Edit</button>
            <button type="submit" value="send" class="chat-phone-warning-send" data-phone-warning-send>Send anyway</button>
        </div>
    </form>`,e.querySelector("h2").textContent=r,e.querySelector("p").textContent=s,new Promise(d=>{e.addEventListener("click",n=>{if(n.target!==e)return;let t=e.getBoundingClientRect();n.clientX>=t.left&&n.clientX<=t.right&&n.clientY>=t.top&&n.clientY<=t.bottom||e.close("edit")}),e.addEventListener("cancel",()=>{e.returnValue="edit"});let a=()=>i();window.addEventListener("valid:session-expired",a),e.addEventListener("close",()=>{window.removeEventListener("valid:session-expired",a),d(e.returnValue==="send"?"send":e.returnValue==="edit"?"edit":null),e.remove()},{once:!0}),document.body.append(e),e.showModal(),e.querySelector("[data-phone-warning-edit]").focus({preventScroll:!0})})}export{p as askAboutPhoneNumber};
//# sourceMappingURL=chunk-FAIB7JCO.js.map
