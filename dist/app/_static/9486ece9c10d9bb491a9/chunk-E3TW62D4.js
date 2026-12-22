import"./chunk-3ANLFJ5F.js";var o='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10.5H6.5A1.5 1.5 0 0 0 5 12v7.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16"/></svg>',i='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>',a='<img src="../assets/pwa/icon-192.png" alt="" width="28" height="28" decoding="async">';function l({onClose:n}={}){document.querySelector(".ios-install-sheet")?.remove();let e=document.createElement("dialog");return e.className="ui-sheet ios-install-sheet",e.setAttribute("aria-labelledby","iosInstallTitle"),e.innerHTML=`<form method="dialog" class="ui-sheet-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <h2 id="iosInstallTitle">Add Valid to your Home Screen</h2>
        <p class="ui-sheet-message">Open Valid like an app and get notified when someone picks you.</p>
        <ol class="ios-install-steps">
            <li><span class="ios-install-icon">${o}</span><span>Tap <strong>Share</strong> in Safari’s toolbar</span></li>
            <li><span class="ios-install-icon">${i}</span><span>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong></span></li>
            <li><span class="ios-install-icon">${a}</span><span>Open <strong>Valid</strong> from your Home Screen</span></li>
        </ol>
        <p class="ios-install-note">On iPhone, notifications work only in the Home Screen app.</p>
        <div class="ui-sheet-actions"><button class="primary-button" type="submit">Got it</button></div>
    </form>`,e.addEventListener("click",t=>{if(t.target!==e)return;let s=e.getBoundingClientRect();(t.clientX<s.left||t.clientX>s.right||t.clientY<s.top||t.clientY>s.bottom)&&e.close()}),e.addEventListener("close",()=>{e.remove(),n?.()},{once:!0}),document.body.append(e),e.showModal(),e.querySelector("button[type=submit]").focus({preventScroll:!0}),e}export{l as openIOSInstallSheet};
//# sourceMappingURL=chunk-E3TW62D4.js.map
