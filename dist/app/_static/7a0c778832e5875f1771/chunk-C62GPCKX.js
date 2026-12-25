import"./chunk-3ANLFJ5F.js";function o(){if(document.querySelector("link[data-target-back-styles]"))return;let e=document.createElement("link");e.rel="stylesheet",e.href=new URL("./target-back-styles-29bd6b699c.css",import.meta.url).href,e.dataset.targetBackStyles="",document.head.append(e)}function l(e,r){let a=Math.max(0,Number(e)||0),t=Math.max(0,Number(r)||0);return a>=t?{kind:"canSend"}:{kind:"needsMoreAura",missing:t-a,cost:t,balance:a}}function i({missing:e,cost:r,balance:a}){o();let t=document.createElement("dialog");return t.className="ui-sheet target-back-sheet",t.setAttribute("aria-labelledby","targetBackTitle"),t.innerHTML=`<div class="target-back-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <span class="target-back-emoji" aria-hidden="true">💘</span>
        <h2 id="targetBackTitle">Target someone back</h2>
        <strong class="target-back-missing"></strong>
        <p class="target-back-detail"></p>
        <button class="primary-button" type="button" data-target-back-play>Play to earn it</button>
        <button class="text-button target-back-close" type="button" data-target-back-close>Not now</button>
    </div>`,t.querySelector(".target-back-missing").textContent=`You need ${e} more aura`,t.querySelector(".target-back-detail").textContent=`A targeted boost costs ${r} aura. You have ${a}. Answer polls in Play to earn the rest.`,new Promise(c=>{let s=null;t.addEventListener("click",n=>{if(n.target.closest("[data-target-back-play]")){s="play",t.close();return}(n.target.closest("[data-target-back-close]")||n.target===t)&&t.close()}),t.addEventListener("close",()=>{t.remove(),c(s)},{once:!0}),document.body.append(t),t.showModal(),t.querySelector("[data-target-back-play]").focus({preventScroll:!0})})}export{i as needsMoreAuraSheet,l as targetBackOffer};
//# sourceMappingURL=chunk-C62GPCKX.js.map
