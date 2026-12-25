import{c as o}from"./chunk-W5UKPUJ5.js";var l=Object.freeze({harassment:{title:"Bullying or harassment",icon:"harassment"},threat:{title:"Threats or feeling unsafe",icon:"threat",safetyNote:"If you're in danger right now, call 911 and tell an adult you trust."},self_harm:{title:"Self-harm or suicide",icon:"self_harm",safetyNote:"If someone might be in danger right now, call 911. You can call or text 988 any time to talk to someone.",crisisLine:!0},sexual:{title:"Nudity or sexual content",icon:"sexual",safetyNote:"We'll review what was shared on Valid. Don't screenshot or forward nude images, even as proof.",noPhoto:!0},hate:{title:"Hate speech or slurs",icon:"hate"},impersonation:{title:"Pretending to be someone",icon:"impersonation"},spam:{title:"Spam or scam",icon:"spam"},other:{title:"Something else",icon:"other"}}),p=Object.freeze({user:["harassment","threat","self_harm","sexual","hate","impersonation","spam","other"],chat:["harassment","threat","self_harm","sexual","hate","spam","other"],question:["harassment","sexual","hate","threat","self_harm","spam","other"]}),g=1600,a=Object.freeze({whatsGoingOn:"What's going on?",detailsPlaceholder:"Add details (optional)",addPhoto:"Add a photo (optional)",photoAdded:"Photo added",removePhoto:"Remove the photo",photoFinePrint:"Only Valid's safety team sees it, and it's deleted when your report is closed.",photoFailed:"That photo couldn't be added. Try another one.",photoUploadFailed:"The photo couldn't be added. Try again, or remove it to report without it.",userReportFailed:"The user could not be reported. Please try again.",back:"Back to categories",cancel:"Cancel",callCrisisLine:"Call 988",textCrisisLine:"Text 988"});function w(e){return{title:e?`Report ${e}`:"Report",message:"A human will review your report, and this account will be blocked for you.",categories:p.user,submitTitle:"Report & Block",allowsPhoto:!0}}function y(e){return{title:e?`Report ${e}`:"Report chat",message:"Your report is sent for review. After reporting, you can choose whether to leave this chat.",categories:p.chat,submitTitle:"Send Report",allowsPhoto:!0}}var v=Object.freeze({title:"Report this question",message:"Report only if this question is unsafe or breaks the rules. It's hidden across your feeds and sent for review.",categories:p.question,submitTitle:"Send Report",allowsPhoto:!1}),R=Object.freeze({title:"Report this question",message:"Report only if this question is unsafe or breaks the rules. If you just don't want to answer it, use Skip instead.",categories:p.question,submitTitle:"Send Report",allowsPhoto:!1});function O(e,t="",r=null){if(!l[e])throw new Error(`Unknown report category: ${e}`);let i=String(t||"").trim().slice(0,500);return{category:e,details:i||null,photo:l[e].noPhoto?null:r}}function T(e){let t=e.details||"";return t.length>=3?t:l[e.category].title}function $(e,t,r){return!!(e.allowsPhoto&&r&&!l[t]?.noPhoto)}var x=Object.freeze([{value:"bullying",label:"Bullying or harassment"},{value:"hate",label:"Hate"},{value:"violence",label:"Threats or violence"},{value:"self_harm",label:"Self-harm or suicide"},{value:"nudity",label:"Sexual content"},{value:"minor_safety",label:"Child safety"},{value:"spam",label:"Spam or scam"},{value:"other",label:"Something else"}]),P=Object.freeze({title:"Why are you reporting this?",message:e=>e>0?"You won't see this comment or its replies again. Your report is anonymous.":"You won't see this comment again. Your report is anonymous.",reportedTitle:"Thanks for reporting",reportedDetail:"You won't see this comment again. We'll review it.",failedTitle:"Couldn't send your report",limited:"You've sent a lot of reports. Try again in a little while."}),_=Object.freeze([{value:"harassment",label:"Harassment or bullying"},{value:"sexual_content",label:"Sexual content"},{value:"threat",label:"Threat or violence"},{value:"personal_information",label:"Personal information"},{value:"spam",label:"Spam"},{value:"other",label:"Another safety issue"}]),S=Object.freeze({title:"Report a safety issue",message:e=>e?"Only report unsafe messages or rule violations. The question will be removed, sent for review, and the hidden asker will be blocked.":"Only report unsafe messages or rule violations. The question will be removed and sent for review. There is no Valid member account to block.",removeInstead:"Remove from inbox instead"});var s=e=>String(e??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t]),n={harassment:o("chat-pair-alert","report-glyph"),threat:o("shield-alert","report-glyph"),self_harm:o("heart-square","report-glyph"),sexual:o("eye-slash","report-glyph"),hate:o("megaphone-line","report-glyph"),impersonation:o("person-circle-question","report-glyph"),spam:o("mail-badge","report-glyph"),other:o("ellipsis-circle","report-glyph"),chevronRight:o("next","report-glyph"),chevronLeft:o("back","report-glyph"),close:o("close","report-glyph"),photo:o("photo-plus","report-glyph"),phone:o("phone","report-glyph"),message:o("message-fill","report-glyph")},d=()=>`<button class="report-flow-icon-button report-flow-close" type="button" data-report-cancel aria-label="${a.cancel}">${n.close}</button>`;function I(e){let t=e.categories.map(r=>`
        <li><button class="report-flow-category" type="button" data-report-category="${s(r)}" aria-describedby="reportFlowHint">
            <span class="report-flow-category-icon">${n[l[r].icon]}</span>
            <span class="report-flow-category-title">${s(l[r].title)}</span>
            <span class="report-flow-chevron">${n.chevronRight}</span>
        </button></li>`).join("");return`<div class="report-flow-step" data-step="categories">
        <header class="report-flow-header">
            <div class="report-flow-heading">
                <h2 id="reportFlowTitle" tabindex="-1">${s(e.title)}</h2>
                <p class="report-flow-subtitle">${a.whatsGoingOn}</p>
            </div>
            ${d()}
        </header>
        <span id="reportFlowHint" class="visually-hidden">Then you can add details</span>
        <ul class="report-flow-categories" role="list">${t}</ul>
    </div>`}function N({photo:e,preparing:t,sending:r}){return`${e?`<div class="report-flow-photo-added">
                <img src="${s(e.url)}" alt="The photo you're adding">
                <span>${a.photoAdded}</span>
                <button class="report-flow-icon-button" type="button" data-report-photo-remove aria-label="${a.removePhoto}"${r?" disabled":""}>${n.close}</button>
            </div>`:`<label class="report-flow-photo-add"${t?' aria-busy="true"':""}>
                <input class="visually-hidden" type="file" accept="image/*" data-report-photo-input${r||t?" disabled":""}>
                <span class="report-flow-category-icon">${t?'<span class="report-flow-spinner" aria-hidden="true"></span>':n.photo}</span>
                <span>${a.addPhoto}</span>
            </label>`}<p class="report-flow-fineprint">${a.photoFinePrint}</p>`}function f(e){let t=l[e];if(!t.safetyNote)return"";let r=t.crisisLine?`<div class="report-flow-crisis">
                <a class="report-flow-crisis-link" href="tel:988">${n.phone}<span>${a.callCrisisLine}</span></a>
                <a class="report-flow-crisis-link" href="sms:988">${n.message}<span>${a.textCrisisLine}</span></a>
            </div>`:"";return`<div class="report-flow-note" data-report-safety-note><p>${s(t.safetyNote)}</p>${r}</div>`}function F({configuration:e,category:t,details:r,photoRow:i,error:c,sending:u}){let h=l[t];return`<div class="report-flow-step" data-step="details">
        <header class="report-flow-header report-flow-header-nav">
            <button class="report-flow-icon-button" type="button" data-report-back aria-label="${a.back}"${u?" disabled":""}>${n.chevronLeft}</button>
            ${d()}
        </header>
        <div class="report-flow-fields">
            <div class="report-flow-heading">
                <h2 id="reportFlowTitle" class="report-flow-chosen" tabindex="-1"><span class="report-flow-category-icon">${n[h.icon]}</span><span>${s(h.title)}</span></h2>
                <p class="report-flow-message">${s(e.message)}</p>
            </div>
            ${f(t)}
            <label class="report-flow-details">
                <span class="visually-hidden">${a.detailsPlaceholder}</span>
                <textarea data-report-details rows="3" maxlength="500" placeholder="${a.detailsPlaceholder}">${s(r)}</textarea>
            </label>
            ${i?`<div class="report-flow-photo" data-report-photo-slot>${i}</div>`:""}
            <p class="report-flow-error" data-report-error role="alert"${c?"":" hidden"}>${s(c)}</p>
        </div>
        <button class="danger-button report-flow-submit" type="button" data-report-submit>${s(e.submitTitle)}</button>
    </div>`}export{g as a,a as b,w as c,y as d,v as e,R as f,O as g,T as h,$ as i,x as j,P as k,_ as l,S as m,n,I as o,N as p,F as q};
//# sourceMappingURL=chunk-AFUEYKSF.js.map
