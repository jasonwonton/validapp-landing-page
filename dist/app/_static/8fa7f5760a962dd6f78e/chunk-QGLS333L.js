import{M as W,N as _,a,b as k,c as C,d as w,i as P,j as x,l as M,q as S,r as R,u as I,v as N,w as z,x as O,y as Y,z as E}from"./chunk-KWAX3VVA.js";import{a as j}from"./chunk-P3TONKNW.js";import{b as F}from"./chunk-MTGHDQ6P.js";import{h as B}from"./chunk-QTEQF5FF.js";import{c as $}from"./chunk-W5UKPUJ5.js";function s(e){return String(e??"").replace(/[&<>"']/g,n=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[n])}var i=s,Q={add:"person-badge-plus",remove:"close",addBack:"check",expand:"chevron-down",again:"refresh",clear:"close-circle-filled",clock:"clock-filled"},h=e=>$(Q[e]);function y(e,{url:n=null,size:t="row",name:r=null}={}){let l=r??k(e),d=Array.from(String(l).replace(/^@/,""))[0]?.toLocaleUpperCase()||"?",o=n?B([n],{alt:"",initials:d}):"";return`<span class="friends-face friends-face-${t}" aria-hidden="true">${o||`<span>${s(d)}</span>`}</span>`}function Z({label:e,count:n}){let t=_(n);return`<button class="chat-icon-button friends-header-button" type="button" data-open-friends aria-label="${i(e)}" title="${i(a.addFriendsHint)}">
        <span class="nav-icon-wrap">${$("person-badge-plus")}<span class="tab-badge friends-header-badge${t?"":" hidden"}" data-friends-badge aria-hidden="true">${s(t)}</span></span>
    </button>`}function T(e,{personId:n,act:t="data-friends-act",busy:r=!1,compact:l=!1}={}){if(!e||e.kind==="none")return"";let d=l?" friends-pill-compact":"";if(r)return`<span class="friends-pill friends-pill-busy${d}" role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></span>`;let o=i(n);switch(e.kind){case"follow":return`<button class="friends-pill friends-pill-follow${d}" type="button" ${t}="follow" data-person-id="${o}" aria-label="${i(e.ariaLabel)}"${e.disabled?` disabled aria-description="${i(e.ariaValue||"")}"`:""}>${h("add")}<span>${s(e.label)}</span></button>`;case"follow_back":return`<button class="friends-pill friends-pill-accept${d}" type="button" ${t}="follow-back" data-person-id="${o}" aria-label="${i(e.ariaLabel)}">${$("check")}<span>${s(e.label)}</span></button>`;default:return`<span class="friends-pill friends-pill-quiet${e.kind==="unavailable"?" friends-pill-unavailable":""}">${s(e.label)}</span>`}}function ee(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-action="close" aria-label="Back" data-focus-on-open>${$("back")}</button>
        <h1 id="friendsScreenTitle">${s(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page">
        <label class="friends-search"><span aria-hidden="true">${$("search")}</span><input type="search" data-friends-search placeholder="${i(a.searchPrompt)}" aria-label="${i(a.searchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"><button class="friends-search-clear" type="button" data-friends-action="clear-search" aria-label="${i(a.clearSearch)}" hidden>${h("clear")}</button></label>
        <div class="friends-notices" data-friends-notices></div>
        <div class="friends-content" data-friends-content aria-live="polite"></div>
    </div>`}function ae({limit:e,error:n}){let t=e?`<p class="friends-limit" data-friends-limit>${h("clock")}<span>${s(e)}</span></p>`:"",r=n&&n!==e?`<button class="friends-error" type="button" data-friends-action="dismiss-error" aria-description="${i(a.dismissesMessage)}">${$("alert-circle-filled","friends-error-mark")}<span>${s(n)}</span>${$("close")}</button>`:"";return t+r}function q(){return`<div class="friends-loading" role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`}function A({icon:e,title:n,detail:t=null,retry:r=!1}){return`<div class="friends-empty-card">
        <span class="friends-empty-icon" aria-hidden="true">${$(e)}</span>
        <strong>${s(n)}</strong>
        ${t?`<p>${s(t)}</p>`:""}
        ${r?`<button class="secondary-button friends-retry" type="button" data-friends-action="retry">${s(a.tryAgain)}</button>`:""}
    </div>`}function v(e,n=null,{red:t=!1,label:r=null}={}){let l=n==null?"":t?`<span class="tab-badge friends-count-badge" aria-hidden="true">${s(_(n))}</span>`:`<span class="friends-count-plain" aria-hidden="true">${s(String(n))}</span>`;return`<h2 class="friends-section-title"${r?` aria-label="${i(r)}"`:""}>${s(e)}${l}</h2>`}function D(e){return e.length?`<div class="friends-warning" role="note">${e.map(n=>`<p>${s(n)}</p>`).join("")}</div>`:""}function se(e,{face:n,busy:t=!1,now:r=new Date,badge:l="",acceptLabel:d=a.addBack,warns:o=!0}){let u=i(e.user_id),c=O(e),p=I(e),f=p&&e.latest_message_at?N(e.latest_message_at,r):null;return`<article class="friends-card friends-request" data-friends-request="${u}">
        <button class="friends-request-person" type="button" data-friends-person="${u}">
            ${y(e,{url:n,size:"large",name:c})}
            <span class="friends-person-text">
                <strong class="friends-name">${s(c)}${l}</strong>
                ${z(e).map(g=>`<small>${s(g)}</small>`).join("")}
                ${p?`<span class="friends-preview"><span class="friends-preview-text">${s(p)}</span>${f?`<span class="friends-preview-time"> · ${s(f)}</span>`:""}</span>`:""}
            </span>
        </button>
        ${D(o?M(e):[])}
        <div class="friends-request-actions">
            <button class="friends-decision friends-decision-remove" type="button" data-friends-act="remove-request" data-person-id="${u}" aria-label="${i(`${a.remove} ${c}`)}" ${t?"disabled":""}>${h("remove")}<span>${s(a.remove)}</span></button>
            <button class="friends-decision friends-decision-accept" type="button" data-friends-act="follow-back" data-person-id="${u}" aria-label="${i(`${d} ${c}`)}" ${t?'disabled aria-busy="true"':""}>${t?'<span class="friends-spinner" aria-hidden="true"></span>':`${h("addBack")}<span>${s(d)}</span>`}</button>
            <button class="friends-more" type="button" data-friends-act="more" data-person-id="${u}" aria-label="${i(a.moreFor(c))}">${$("more")}</button>
        </div>
    </article>`}function ne({rows:e,mixed:n=!1,expanded:t}){let r=W(e.length,t);if(!r.shown)return"";let l=n?a.requestsMixedTitle:a.requestsTitle;return`<section class="friends-section friends-requests" aria-label="${i(l)}">
        ${v(l,e.length,{red:!0,label:a.requestsLabel(l,e.length)})}
        ${e.slice(0,r.shown).map(d=>d()).join("")}
        ${r.seeAll?`<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-all"><span>${s(a.seeAll(r.seeAll))}</span>${h("expand")}</button>`:""}
    </section>`}function te(e,n){return`<section class="friends-section friends-suggestions" aria-label="${i(a.findFriends)}">
        ${v(a.findFriends)}${e}
        ${n?`<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-suggestions"><span>${s(a.seeAll(n))}</span>${h("expand")}</button>`:""}
    </section>`}var ie=()=>'<div class="friends-contacts-slot" data-friends-contacts></div>';function re({friends:e,total:n,faceOf:t,busyOf:r,openingId:l,chatAvailable:d,more:o,failed:u,opensList:c=!1}){let p=s(R(n));return`<section class="friends-section friends-inline">
        <h2 class="friends-section-title">${c?`<button type="button" class="friends-inline-title" data-friends-action="open-list" aria-description="${i(a.opensFriendsList)}">${p}</button>`:p}</h2>
        ${e.map(f=>H(f,{face:t(f),busy:r(f),chatAvailable:d,opening:l===f.user_id})).join("")}
        ${o?u?`<button class="friends-see-all" type="button" data-friends-action="more-friends"><span>${s(`${a.loadMoreFailed} ${a.tryAgain}`)}</span>${h("again")}</button>`:`<div class="friends-loading" data-friends-more role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`:""}
    </section>`}function L(e,{face:n,subtitle:t=null,trailing:r="",opens:l=!0,extraClass:d=""}){let o=i(e.user_id),u=k(e),c=String(e.school_name||"").trim(),p=t??w(e)??c,f=`${y(e,{url:n})}<span class="friends-person-text"><strong class="friends-name">${s(u)}</strong>${p?`<small>${s(p)}</small>`:""}${!t&&c&&c!==p?`<small class="friends-school">${s(c)}</small>`:""}</span>`;return`<div class="friends-card friends-row ${d}" data-friends-row="${o}">
        ${l?`<button class="friends-row-person" type="button" data-friends-person="${o}" aria-description="${i(a.opensTheirProfile)}">${f}</button>`:`<span class="friends-row-person">${f}</span>`}
        <span class="friends-row-trailing">${r}</span>
    </div>`}function le({people:e,faceOf:n}){return e.length?`<section class="friends-section friends-sent" aria-label="${i(`${a.sentRequestsTitle}, ${e.length}`)}">
        ${v(a.sentRequestsTitle,e.length)}
        ${e.map(t=>L(t,{face:n(t),trailing:`<span class="friends-pill friends-pill-quiet">${s(a.requested)}</span>`})).join("")}
    </section>`:""}function de(e,{face:n,pill:t,busy:r}){let l=i(e.user_id),d=k(e),o=Y(e),u=S(e.mutual_count),c=String(e.school_name||"").trim();return`<div class="friends-card friends-row friends-suggestion" data-friends-row="${l}">
        <button class="friends-row-person" type="button" data-friends-person="${l}" aria-description="${i(a.opensTheirProfile)}">
            ${y(e,{url:n})}
            <span class="friends-person-text">
                <strong class="friends-name">${s(d)}</strong>
                ${u||o?`<small>${s(u||o)}</small>`:""}
                ${c?`<small class="friends-school">${s(c)}</small>`:""}
            </span>
        </button>
        <span class="friends-row-trailing">
            ${T(t,{personId:e.user_id,busy:r})}
            ${r?"":`<button class="friends-dismiss" type="button" data-friends-act="dismiss" data-person-id="${l}" aria-label="${i(a.hideSuggestion(d))}">${$("close")}</button>`}
        </span>
    </div>`}function H(e,{face:n,busy:t,opening:r,chatAvailable:l}){let d=k(e),o=i(e.user_id),u=`<button class="friends-pill friends-pill-chat" type="button" data-friends-act="chat" data-person-id="${o}" aria-label="${i(a.chatWith(d))}" ${r?'disabled aria-busy="true"':""}>${r?'<span class="friends-spinner" aria-hidden="true"></span>':`${$("message-fill")}<span>${s(a.chat)}</span>`}</button>`,c=t?'<span class="friends-more-busy" role="status"><span class="friends-spinner" aria-hidden="true"></span></span>':`<button class="friends-more" type="button" data-friends-act="more" data-person-id="${o}" aria-label="${i(a.moreFor(d))}">${$("more")}</button>`;return L(e,{face:n,trailing:(l?u:"")+c})}function oe({friends:e,people:n,loading:t,hasMore:r,directoryFailed:l,query:d,usernameNotFound:o,faceOf:u,pillOf:c,busyOf:p,openingId:f,chatAvailable:g}){let m="";return e.length&&(m+=v(a.friendsSection),m+=e.map(b=>H(b,{face:u(b),busy:p(b),chatAvailable:g,opening:f!=null&&String(f)===String(b.user_id)})).join("")),n.length&&(m+=v(a.peopleSection),m+=n.map(b=>L(b,{face:u(b),subtitle:w(b)??(String(b.school_name||"").trim()||null),trailing:T(c(b),{personId:b.user_id,busy:p(b)}),extraClass:"friends-found"})).join("")),r&&(m+='<button class="secondary-button friends-retry" type="button" data-friends-action="more-matches">Load more</button>'),l&&(m+=`<button class="secondary-button friends-retry" type="button" data-friends-action="retry-directory">${s(a.tryAgain)}</button>`),!e.length&&!n.length&&!l&&(m+=t?q():A({icon:"search",title:a.noMatches,detail:o?a.usernameNotFound(o):a.noFriendsMatch(d)})),`<div class="friends-search-results">${m}</div>`}function ce(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-list-action="close" aria-label="Back" data-focus-on-open>${$("back")}</button>
        <h1>${s(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page friends-list-page">
        <div class="friends-segments friends-follow-tabs" role="tablist" aria-label="${i(a.title)}" data-friends-list-tabs hidden></div>
        <p class="friends-explainer" data-friends-list-explainer>${s(a.friendsExplainer)}</p>
        <label class="friends-search"><span aria-hidden="true">${$("search")}</span><input type="search" data-friends-list-search placeholder="${i(a.listSearchPrompt)}" aria-label="${i(a.listSearchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-notices" data-friends-list-notices></div>
        <div class="friends-content" data-friends-list-content aria-live="polite"></div>
    </div>`}function U(e,{faceOf:n,pillOf:t,busyOf:r,intro:l=!1}){let d=i(e.user_id),[o,u]=E(e),c=t(e);return`<article class="quick-add-card" data-quick-add-card="${d}">
        ${l?'<div class="quick-add-person">':`<button class="quick-add-person" type="button" data-quick-add-act="open" data-person-id="${d}" aria-description="${i(a.opensTheirProfile)}">`}
            ${y(e,{url:n(e),size:"quick"})}
            <strong class="friends-name">${s(C(e))}</strong>
            <small>${s(o)}</small>
            <small class="quick-add-second">${s(u)}</small>
        ${l?"</div>":"</button>"}
        ${T(c,{personId:e.user_id,act:"data-quick-add-act",busy:r(e)})}
        ${l?"":`<button class="quick-add-dismiss" type="button" data-quick-add-act="dismiss" data-person-id="${d}" aria-label="${i(a.hideSuggestion(k(e)))}">${$("close")}</button>`}
    </article>`}function ue({cards:e,limit:n,error:t,faceOf:r,pillOf:l,busyOf:d}){let o=u=>U(u,{faceOf:r,pillOf:l,busyOf:d});return`<header class="quick-add-header">
            <h2>${s(a.quickAdd)}</h2>
            <button class="quick-add-hide" type="button" data-quick-add-act="hide" aria-label="${i(a.hideQuickAdd)}" aria-description="${i(a.hidesForAWeek)}">${s(a.hide)}</button>
        </header>
        ${n?`<p class="quick-add-limit">${h("clock")}<span>${s(n)}</span></p>`:""}
        ${t?`<p class="quick-add-error" role="status">${s(t)}</p>`:""}
        <div class="quick-add-rail">
            ${e.map(o).join("")}
            <button class="quick-add-card quick-add-see-all" type="button" data-quick-add-act="see-all" aria-label="${i(a.seeAllSuggestions)}">
                <span class="quick-add-see-all-icon" aria-hidden="true">${$("group")}</span>
                <span>${s(a.seeAllShort)}</span>
            </button>
        </div>`}function pe({action:e,request:n,name:t,isPublic:r=!1,busy:l=!1,chatAvailable:d=!1,opening:o=!1,error:u=null}){let c=P(e,{isPublic:r}),p='<span class="friends-spinner" aria-hidden="true"></span>',f=u?`<p class="friend-profile-error" role="status">${s(u)}</p>`:"";switch(e){case"loading":return`<div class="friend-profile-actions"><span class="friend-profile-placeholder" role="status" aria-label="${i(a.loading)}">${p}</span></div>`;case"add":return`<div class="friend-profile-actions"><button class="primary-button friend-profile-button is-add" type="button" data-friend-profile-act="add" aria-label="${i(x(e,t,{isPublic:r}))}" ${l?'disabled aria-busy="true"':""}>${l?p:`${$(r?"plus":"person-badge-plus")}<span>${s(c)}</span>`}</button></div>${f}`;case"requested":case"following":return`<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="${e==="following"?"unfollow":"cancel"}" aria-description="${i(e==="following"?a.unfollow:a.cancelYourRequest)}" ${l?'disabled aria-busy="true"':""}>${l?p:`${$(e==="following"?"check":"clock")}<span>${s(c)}</span>`}</button></div>${f}`;case"accept":return`${n?D(M(n)):""}<div class="friend-profile-actions is-pair">
            <button class="secondary-button friend-profile-button is-remove" type="button" data-friend-profile-act="remove" aria-label="${i(a.removeLabel(t))}" ${l?"disabled":""}>${s(a.remove)}</button>
            <button class="primary-button friend-profile-button is-accept" type="button" data-friend-profile-act="accept" aria-label="${i(x(e,t))}" ${l?'disabled aria-busy="true"':""}>${l?p:`${$("check")}<span>${s(c)}</span>`}</button>
        </div>${f}`;case"friends":return`<div class="friend-profile-actions is-friends">
            <span class="friend-profile-badge">${$("checkmark-circle-filled")}<span>${s(a.friendsBadge)}</span></span>
            ${d?`<button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="chat" aria-label="${i(a.chatWith(t))}" ${o?'disabled aria-busy="true"':""}>${o?p:`${$("message-fill")}<span>${s(a.chat)}</span>`}</button>`:""}
        </div>${f}`;case"unblock":return`<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-block-classmate>${j.unblock}<span>${F.unblock}</span></button></div>`;case"unavailable":return`<div class="friend-profile-actions"><span class="friend-profile-button is-unavailable" aria-disabled="true">${s(c)}</span></div>`;default:return""}}function fe({isFriend:e,connection:n}){let t=[S(n?.mutual_count),n?.same_school===!0?"Same school":null].filter(Boolean);return[e&&`<b>✓ ${s(a.friendsBadge)}</b>`,...t.map(s)].filter(Boolean).join(" · ")}function $e({tabs:e,selected:n}){return e.map(({tab:t,title:r})=>`<button class="friends-segment${t===n?" is-selected":""}" type="button" role="tab" aria-selected="${t===n}" data-friends-list-tab="${i(t)}">${s(r)}</button>`).join("")}function be(e,{face:n,detail:t,label:r,busy:l,followBack:d}){let o=e.person,u=i(o.user_id),c=k(o),p=t??w(o)??(String(o.school_name||"").trim()||null),f=d?`<button class="friends-name-link" type="button" data-friends-list-act="follow-back" data-person-id="${u}" aria-label="${i(a.followBackLabel(c))}">· ${s(a.followBack)}</button>`:"",g=l?'<span class="friends-spinner" aria-hidden="true"></span>':r?`<button class="friends-pill friends-pill-quiet friends-pill-button" type="button" data-friends-list-act="row" data-person-id="${u}" aria-label="${i(`${r}, ${c}`)}">${s(r)}</button>`:"";return`<div class="friends-card friends-row friends-follow-row" data-friends-row="${u}" data-follow-kind="${i(e.kind)}">
        <button class="friends-row-person" type="button" data-friends-person="${u}" aria-description="${i(a.opensTheirProfile)}">${y(o,{url:n})}<span class="friends-person-text"><strong class="friends-name">${s(c)}</strong>${p?`<small>${s(p)}</small>`:""}</span></button>
        ${f?`<span class="friends-follow-back">${f}</span>`:""}
        <span class="friends-row-trailing">${g}</span>
    </div>`}function he({phase:e,rows:n,empty:t,failedText:r,query:l,noMatchesText:d,rowOf:o,hasMore:u,moreFailed:c,loadingMore:p}){if(e==="loading"&&!n.length)return q();if(e==="failed"&&!n.length)return`<div class="friends-empty-card">
            <span class="friends-empty-icon" aria-hidden="true">${$("person")}</span>
            <strong>${s(r)}</strong>
            <button class="secondary-button friends-retry" type="button" data-friends-list-action="retry">${s(a.tryAgain)}</button>
        </div>`;if(!n.length)return l&&u&&!c?q():A(l?{icon:"search",title:a.noMatches,detail:d}:t);let f=u&&!l?p?q():c?`<p class="friends-more-failed">${s(a.loadMoreFailed)} <button class="friends-link-button" type="button" data-friends-list-action="more">${s(a.tryAgain)}</button></p>`:'<div class="friends-sentinel" data-friends-list-sentinel aria-hidden="true"></div>':"";return`<div class="friends-list friends-follows-list">${n.map(o).join("")}</div>${f}`}export{s as a,h as b,y as c,Z as d,T as e,ee as f,ae as g,q as h,A as i,se as j,ne as k,te as l,ie as m,re as n,le as o,de as p,oe as q,ce as r,U as s,ue as t,pe as u,fe as v,$e as w,be as x,he as y};
//# sourceMappingURL=chunk-QGLS333L.js.map
