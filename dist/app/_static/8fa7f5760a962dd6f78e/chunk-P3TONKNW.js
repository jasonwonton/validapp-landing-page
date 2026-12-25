import{c as e}from"./chunk-W5UKPUJ5.js";var l=a=>String(a??"").replace(/[&<>"']/g,r=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[r]),p={"flag-line":e("flag","report-glyph"),"block-line":e("hand","report-glyph"),flag:e("flag-filled","report-glyph"),block:e("hand-filled","report-glyph"),unblock:e("hand-slash-filled","report-glyph"),"person-minus":e("person-badge-minus","report-glyph"),trash:e("trash","report-glyph"),send:e("paperplane-line","report-glyph"),reply:e("reply-line","report-glyph"),dismiss:e("close-circle","report-glyph"),mute:e("bell-slash","report-glyph"),copy:e("copy","report-glyph"),refresh:e("refresh","report-glyph"),leave:e("leave","report-glyph"),accept:e("checkmark-circle","report-glyph"),read:e("mail-open","report-glyph"),unread:e("mail-badge","report-glyph"),unmute:e("bell","report-glyph"),video:e("video-plus","report-glyph")};function i({title:a,message:r,actions:o,cancelLabel:s}){let n=o.map(t=>`
        <li${t.divider?' class="safety-action-divided"':""}><button class="safety-action-row${t.destructive?" is-destructive":""}" type="button" data-sheet-action="${l(t.value)}">
            ${t.icon&&p[t.icon]?`<span class="safety-action-icon">${p[t.icon]}</span>`:""}
            <span class="safety-action-label">${l(t.label)}</span>
        </button></li>`).join("");return`<div class="safety-action-content">
        <header class="safety-action-header">
            <h2 id="safetyActionSheetTitle" tabindex="-1">${l(a)}</h2>
            ${r?`<p class="safety-action-message">${l(r)}</p>`:""}
        </header>
        <ul class="safety-action-list" role="list">${n}</ul>
        <button class="secondary-button safety-action-cancel" type="button" data-sheet-cancel>${l(s)}</button>
    </div>`}export{p as a,i as b};
//# sourceMappingURL=chunk-P3TONKNW.js.map
