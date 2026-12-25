import{a as n}from"./chunk-6B4EHLGH.js";import"./chunk-W5UKPUJ5.js";import"./chunk-3ANLFJ5F.js";var i=n("upload"),a=n("add-box"),l='<img src="../assets/pwa/icon-192.png" alt="" width="28" height="28" decoding="async">';function c({onClose:o}={}){document.querySelector(".ios-install-sheet")?.remove();let t=document.createElement("dialog");return t.className="ui-sheet ios-install-sheet",t.setAttribute("aria-labelledby","iosInstallTitle"),t.innerHTML=`<form method="dialog" class="ui-sheet-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <h2 id="iosInstallTitle">Add Valid to your Home Screen</h2>
        <p class="ui-sheet-message">Open Valid like an app and get notified when someone picks you.</p>
        <ol class="ios-install-steps">
            <li><span class="ios-install-icon">${i}</span><span>Tap <strong>Share</strong> in Safari’s toolbar</span></li>
            <li><span class="ios-install-icon">${a}</span><span>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong></span></li>
            <li><span class="ios-install-icon">${l}</span><span>Open <strong>Valid</strong> from your Home Screen</span></li>
        </ol>
        <p class="ios-install-note">On iPhone, notifications work only in the Home Screen app.</p>
        <div class="ui-sheet-actions"><button class="primary-button" type="submit">Got it</button></div>
    </form>`,t.addEventListener("click",e=>{if(e.target!==t)return;let s=t.getBoundingClientRect();(e.clientX<s.left||e.clientX>s.right||e.clientY<s.top||e.clientY>s.bottom)&&t.close()}),t.addEventListener("close",()=>{t.remove(),o?.()},{once:!0}),document.body.append(t),t.showModal(),t.querySelector("button[type=submit]").focus({preventScroll:!0}),t}export{c as openIOSInstallSheet};
//# sourceMappingURL=chunk-MYE5G34D.js.map
