var s=e=>String(e??"").replace(/[&<>"']/g,h=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[h]),t=e=>`<svg class="report-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${e}</svg>`,o={flag:t('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'),block:t('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),unblock:t('<path d="M3 3l18 18"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M17 13V6a1.5 1.5 0 0 1 3 0v7"/><path d="M8 12V8"/><path d="M18.4 18.4A7 7 0 0 1 13 20h-.5a6 6 0 0 1-5-2.7L5 14"/>'),trash:t('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>'),send:t('<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4Z"/>'),reply:t('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),copy:t('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),video:t('<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3"/><path d="M9 9.5v5M6.5 12h5"/>')};function d({title:e,message:h,actions:n,cancelLabel:l}){let c=n.map(a=>`
        <li><button class="safety-action-row${a.destructive?" is-destructive":""}" type="button" data-sheet-action="${s(a.value)}">
            ${a.icon&&o[a.icon]?`<span class="safety-action-icon">${o[a.icon]}</span>`:""}
            <span class="safety-action-label">${s(a.label)}</span>
        </button></li>`).join("");return`<div class="safety-action-content">
        <header class="safety-action-header">
            <h2 id="safetyActionSheetTitle" tabindex="-1">${s(e)}</h2>
            ${h?`<p class="safety-action-message">${s(h)}</p>`:""}
        </header>
        <ul class="safety-action-list" role="list">${c}</ul>
        <button class="secondary-button safety-action-cancel" type="button" data-sheet-cancel>${s(l)}</button>
    </div>`}export{o as a,d as b};
//# sourceMappingURL=chunk-ZQVHOIVC.js.map
