import{a as r}from"./chunk-SOTAKWDN.js";import{a as o}from"./chunk-6B4EHLGH.js";var t=Object.freeze({title:"You're not alone",message:"It sounds like things might be really hard right now. Talking to someone can help, any time, for free.",danger:"If you're in danger right now, call 911.",close:"Close",resources:[{title:"Call 988",detail:"988 Suicide & Crisis Lifeline",href:"tel:988",icon:"phone"},{title:"Text 988",detail:"988 Suicide & Crisis Lifeline",href:"sms:988",icon:"message"},{title:"Text HOME to 741741",detail:"Crisis Text Line",href:"sms:741741?&body=HOME",icon:"bubbles"}]}),a="valid:support-prompt",p={phone:"phone",message:"message-fill",bubbles:"chat-pair-filled"},c=e=>o(p[e],"fy-icon"),s=null;function u(){return s||(s=r({className:"fy-support-sheet",label:t.title,html:`<div class="fy-sheet-body fy-support" data-testid="support-resources">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${t.title}</h2>
            <p class="fy-support-message">${t.message}</p>
            <div class="fy-support-resources">
                ${t.resources.map(e=>`<a class="fy-support-resource" href="${e.href}" aria-description="${e.detail}">${c(e.icon)}<span><strong>${e.title}</strong><small>${e.detail}</small></span></a>`).join("")}
            </div>
            <p class="fy-support-note">${t.danger}</p>
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-support-close>${t.close}</button>
        </div>`,onReady:({dialog:e,done:n})=>{e.addEventListener("click",l=>{l.target.closest("[data-fy-support-close]")&&n(null)})}}).finally(()=>{s=null}),s)}function d(e){e?.support?.kind==="self_harm"&&u()}var i=!1;function y(){i||(i=!0,addEventListener(a,e=>d({support:e.detail})))}export{u as a,d as b,y as c};
//# sourceMappingURL=chunk-2VZZRZNN.js.map
