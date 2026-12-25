import{a as p}from"./chunk-6B4EHLGH.js";var o=l=>String(l??"").replace(/[&<>"']/g,a=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[a]),t={handOff:p("hand-slash-filled","privacy-glyph"),lock:p("lock-filled","privacy-glyph"),parent:p("person-2","privacy-glyph")};function r(l,a="",s=!1){return`<p class="privacy-locked-row"${a?` data-locked="${o(a)}"`:""}>${s?t.lock:t.parent}<span>${o(l)}</span></p>`}function f({copy:l,lockedText:a,locked:s,saving:n,error:e}){return`<section class="polls-off" aria-labelledby="pollsOffTitle">
        <span class="polls-off-icon">${t.handOff}</span>
        <h2 id="pollsOffTitle">${o(l.playTitle)}</h2>
        <p class="polls-off-message">${o(l.playMessage)}</p>
        ${s?r(a,"polls"):`<button class="primary-button polls-off-action" type="button" data-turn-polls-on${n?' disabled aria-busy="true"':""}>${o(l.playAction)}</button>`}
        ${e?`<p class="privacy-error" role="alert">${o(e)}</p>`:""}
    </section>`}export{o as a,t as b,r as c,f as d};
//# sourceMappingURL=chunk-JAN4Z3PL.js.map
