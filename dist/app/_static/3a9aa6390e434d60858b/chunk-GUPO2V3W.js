import{M as Y,N as _,a,b as k,c as j,d as w,i as P,j as x,l as M,q as S,r as R,u as I,v as N,w as Z,x as z,y as H,z as O}from"./chunk-KWAX3VVA.js";import{a as F}from"./chunk-45MKTKV2.js";import{b as C}from"./chunk-FDS6E4FU.js";import{a as $}from"./chunk-C7ETHVEZ.js";import{h as B}from"./chunk-QTEQF5FF.js";function n(e){return String(e??"").replace(/[&<>"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[s])}var i=n,D={add:[2.7,'<circle cx="9.7" cy="6" r="4"/><path d="M10.6 20.6H3.7c-1 0-1.6-.8-1.3-1.7 1-3.2 4-5.2 7.3-5.2.9 0 1.8.1 2.6.4"/><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M18 11.6a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6Zm-1 2.6v2.2h-2.2v2H17v2.2h2v-2.2h2.2v-2H19v-2.2Z"/>'],remove:[2.3,'<path d="m1.8 1.8 20.4 20.4M1.8 22.2 22.2 1.8"/>'],addBack:[2.3,'<path d="M1.6 13.6 8.6 22.4 22.4 1.8"/>'],expand:[3.6,'<path d="m2.2 6.6 9.8 9.8 9.8-9.8"/>'],again:[2.8,'<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1L20.5 8.4M20.7 3v5.6h-5.6"/>'],clear:[0,'<path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20ZM8.6 7.2 7.2 8.6l3.4 3.4-3.4 3.4 1.4 1.4 3.4-3.4 3.4 3.4 1.4-1.4-3.4-3.4 3.4-3.4-1.4-1.4-3.4 3.4Z"/>'],clock:[0,'<path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm-1 4v6.6l4.4 2.6 1-1.7-3.4-2V6Z"/>']};function h(e){let[s,t]=D[e];return`<svg class="ui-icon" data-ui-icon="friends-${e}" viewBox="0 0 24 24" fill="none" stroke="${s?"currentColor":"none"}" stroke-width="${s}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${t}</svg>`}function y(e,{url:s=null,size:t="row",name:r=null}={}){let l=r??k(e),o=Array.from(String(l).replace(/^@/,""))[0]?.toLocaleUpperCase()||"?",d=s?B([s],{alt:"",initials:o}):"";return`<span class="friends-face friends-face-${t}" aria-hidden="true">${d||`<span>${n(o)}</span>`}</span>`}function X({label:e,count:s}){let t=_(s);return`<button class="chat-icon-button friends-header-button" type="button" data-open-friends aria-label="${i(e)}" title="${i(a.addFriendsHint)}">
        <span class="nav-icon-wrap">${$("person-badge-plus")}<span class="tab-badge friends-header-badge${t?"":" hidden"}" data-friends-badge aria-hidden="true">${n(t)}</span></span>
    </button>`}function T(e,{personId:s,act:t="data-friends-act",busy:r=!1,compact:l=!1}={}){if(!e||e.kind==="none")return"";let o=l?" friends-pill-compact":"";if(r)return`<span class="friends-pill friends-pill-busy${o}" role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></span>`;let d=i(s);switch(e.kind){case"follow":return`<button class="friends-pill friends-pill-follow${o}" type="button" ${t}="follow" data-person-id="${d}" aria-label="${i(e.ariaLabel)}"${e.disabled?` disabled aria-description="${i(e.ariaValue||"")}"`:""}>${h("add")}<span>${n(e.label)}</span></button>`;case"follow_back":return`<button class="friends-pill friends-pill-accept${o}" type="button" ${t}="follow-back" data-person-id="${d}" aria-label="${i(e.ariaLabel)}">${$("check")}<span>${n(e.label)}</span></button>`;default:return`<span class="friends-pill friends-pill-quiet${e.kind==="unavailable"?" friends-pill-unavailable":""}">${n(e.label)}</span>`}}function ee(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-action="close" aria-label="Back" data-focus-on-open>${$("back")}</button>
        <h1 id="friendsScreenTitle">${n(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page">
        <label class="friends-search"><span aria-hidden="true">${$("search")}</span><input type="search" data-friends-search placeholder="${i(a.searchPrompt)}" aria-label="${i(a.searchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"><button class="friends-search-clear" type="button" data-friends-action="clear-search" aria-label="${i(a.clearSearch)}" hidden>${h("clear")}</button></label>
        <div class="friends-notices" data-friends-notices></div>
        <div class="friends-content" data-friends-content aria-live="polite"></div>
    </div>`}function ae({limit:e,error:s}){let t=e?`<p class="friends-limit" data-friends-limit>${h("clock")}<span>${n(e)}</span></p>`:"",r=s&&s!==e?`<button class="friends-error" type="button" data-friends-action="dismiss-error" aria-description="${i(a.dismissesMessage)}"><span class="friends-error-mark" aria-hidden="true">!</span><span>${n(s)}</span>${$("close")}</button>`:"";return t+r}function q(){return`<div class="friends-loading" role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`}function A({icon:e,title:s,detail:t=null,retry:r=!1}){return`<div class="friends-empty-card">
        <span class="friends-empty-icon" aria-hidden="true">${$(e)}</span>
        <strong>${n(s)}</strong>
        ${t?`<p>${n(t)}</p>`:""}
        ${r?`<button class="secondary-button friends-retry" type="button" data-friends-action="retry">${n(a.tryAgain)}</button>`:""}
    </div>`}function g(e,s=null,{red:t=!1,label:r=null}={}){let l=s==null?"":t?`<span class="tab-badge friends-count-badge" aria-hidden="true">${n(_(s))}</span>`:`<span class="friends-count-plain" aria-hidden="true">${n(String(s))}</span>`;return`<h2 class="friends-section-title"${r?` aria-label="${i(r)}"`:""}>${n(e)}${l}</h2>`}function E(e){return e.length?`<div class="friends-warning" role="note">${e.map(s=>`<p>${n(s)}</p>`).join("")}</div>`:""}function se(e,{face:s,busy:t=!1,now:r=new Date,badge:l="",acceptLabel:o=a.addBack,warns:d=!0}){let u=i(e.user_id),c=z(e),p=I(e),f=p&&e.latest_message_at?N(e.latest_message_at,r):null;return`<article class="friends-card friends-request" data-friends-request="${u}">
        <button class="friends-request-person" type="button" data-friends-person="${u}">
            ${y(e,{url:s,size:"large",name:c})}
            <span class="friends-person-text">
                <strong class="friends-name">${n(c)}${l}</strong>
                ${Z(e).map(v=>`<small>${n(v)}</small>`).join("")}
                ${p?`<span class="friends-preview"><span class="friends-preview-text">${n(p)}</span>${f?`<span class="friends-preview-time"> · ${n(f)}</span>`:""}</span>`:""}
            </span>
        </button>
        ${E(d?M(e):[])}
        <div class="friends-request-actions">
            <button class="friends-decision friends-decision-remove" type="button" data-friends-act="remove-request" data-person-id="${u}" aria-label="${i(`${a.remove} ${c}`)}" ${t?"disabled":""}>${h("remove")}<span>${n(a.remove)}</span></button>
            <button class="friends-decision friends-decision-accept" type="button" data-friends-act="follow-back" data-person-id="${u}" aria-label="${i(`${o} ${c}`)}" ${t?'disabled aria-busy="true"':""}>${t?'<span class="friends-spinner" aria-hidden="true"></span>':`${h("addBack")}<span>${n(o)}</span>`}</button>
            <button class="friends-more" type="button" data-friends-act="more" data-person-id="${u}" aria-label="${i(a.moreFor(c))}">${$("more")}</button>
        </div>
    </article>`}function ne({rows:e,mixed:s=!1,expanded:t}){let r=Y(e.length,t);if(!r.shown)return"";let l=s?a.requestsMixedTitle:a.requestsTitle;return`<section class="friends-section friends-requests" aria-label="${i(l)}">
        ${g(l,e.length,{red:!0,label:a.requestsLabel(l,e.length)})}
        ${e.slice(0,r.shown).map(o=>o()).join("")}
        ${r.seeAll?`<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-all"><span>${n(a.seeAll(r.seeAll))}</span>${h("expand")}</button>`:""}
    </section>`}function te(e,s){return`<section class="friends-section friends-suggestions" aria-label="${i(a.findFriends)}">
        ${g(a.findFriends)}${e}
        ${s?`<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-suggestions"><span>${n(a.seeAll(s))}</span>${h("expand")}</button>`:""}
    </section>`}var ie=()=>'<div class="friends-contacts-slot" data-friends-contacts></div>';function re({friends:e,total:s,faceOf:t,busyOf:r,openingId:l,chatAvailable:o,more:d,failed:u,opensList:c=!1}){let p=n(R(s));return`<section class="friends-section friends-inline">
        <h2 class="friends-section-title">${c?`<button type="button" class="friends-inline-title" data-friends-action="open-list" aria-description="${i(a.opensFriendsList)}">${p}</button>`:p}</h2>
        ${e.map(f=>W(f,{face:t(f),busy:r(f),chatAvailable:o,opening:l===f.user_id})).join("")}
        ${d?u?`<button class="friends-see-all" type="button" data-friends-action="more-friends"><span>${n(`${a.loadMoreFailed} ${a.tryAgain}`)}</span>${h("again")}</button>`:`<div class="friends-loading" data-friends-more role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`:""}
    </section>`}function L(e,{face:s,subtitle:t=null,trailing:r="",opens:l=!0,extraClass:o=""}){let d=i(e.user_id),u=k(e),c=String(e.school_name||"").trim(),p=t??w(e)??c,f=`${y(e,{url:s})}<span class="friends-person-text"><strong class="friends-name">${n(u)}</strong>${p?`<small>${n(p)}</small>`:""}${!t&&c&&c!==p?`<small class="friends-school">${n(c)}</small>`:""}</span>`;return`<div class="friends-card friends-row ${o}" data-friends-row="${d}">
        ${l?`<button class="friends-row-person" type="button" data-friends-person="${d}" aria-description="${i(a.opensTheirProfile)}">${f}</button>`:`<span class="friends-row-person">${f}</span>`}
        <span class="friends-row-trailing">${r}</span>
    </div>`}function le({people:e,faceOf:s}){return e.length?`<section class="friends-section friends-sent" aria-label="${i(`${a.sentRequestsTitle}, ${e.length}`)}">
        ${g(a.sentRequestsTitle,e.length)}
        ${e.map(t=>L(t,{face:s(t),trailing:`<span class="friends-pill friends-pill-quiet">${n(a.requested)}</span>`})).join("")}
    </section>`:""}function oe(e,{face:s,pill:t,busy:r}){let l=i(e.user_id),o=k(e),d=H(e),u=S(e.mutual_count),c=String(e.school_name||"").trim();return`<div class="friends-card friends-row friends-suggestion" data-friends-row="${l}">
        <button class="friends-row-person" type="button" data-friends-person="${l}" aria-description="${i(a.opensTheirProfile)}">
            ${y(e,{url:s})}
            <span class="friends-person-text">
                <strong class="friends-name">${n(o)}</strong>
                ${u||d?`<small>${n(u||d)}</small>`:""}
                ${c?`<small class="friends-school">${n(c)}</small>`:""}
            </span>
        </button>
        <span class="friends-row-trailing">
            ${T(t,{personId:e.user_id,busy:r})}
            ${r?"":`<button class="friends-dismiss" type="button" data-friends-act="dismiss" data-person-id="${l}" aria-label="${i(a.hideSuggestion(o))}">${$("close")}</button>`}
        </span>
    </div>`}function W(e,{face:s,busy:t,opening:r,chatAvailable:l}){let o=k(e),d=i(e.user_id),u=`<button class="friends-pill friends-pill-chat" type="button" data-friends-act="chat" data-person-id="${d}" aria-label="${i(a.chatWith(o))}" ${r?'disabled aria-busy="true"':""}>${r?'<span class="friends-spinner" aria-hidden="true"></span>':`${$("message-fill")}<span>${n(a.chat)}</span>`}</button>`,c=t?'<span class="friends-more-busy" role="status"><span class="friends-spinner" aria-hidden="true"></span></span>':`<button class="friends-more" type="button" data-friends-act="more" data-person-id="${d}" aria-label="${i(a.moreFor(o))}">${$("more")}</button>`;return L(e,{face:s,trailing:(l?u:"")+c})}function de({friends:e,people:s,loading:t,hasMore:r,directoryFailed:l,query:o,usernameNotFound:d,faceOf:u,pillOf:c,busyOf:p,openingId:f,chatAvailable:v}){let m="";return e.length&&(m+=g(a.friendsSection),m+=e.map(b=>W(b,{face:u(b),busy:p(b),chatAvailable:v,opening:f!=null&&String(f)===String(b.user_id)})).join("")),s.length&&(m+=g(a.peopleSection),m+=s.map(b=>L(b,{face:u(b),subtitle:w(b)??(String(b.school_name||"").trim()||null),trailing:T(c(b),{personId:b.user_id,busy:p(b)}),extraClass:"friends-found"})).join("")),r&&(m+='<button class="secondary-button friends-retry" type="button" data-friends-action="more-matches">Load more</button>'),l&&(m+=`<button class="secondary-button friends-retry" type="button" data-friends-action="retry-directory">${n(a.tryAgain)}</button>`),!e.length&&!s.length&&!l&&(m+=t?q():A({icon:"search",title:a.noMatches,detail:d?a.usernameNotFound(d):a.noFriendsMatch(o)})),`<div class="friends-search-results">${m}</div>`}function ce(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-list-action="close" aria-label="Back" data-focus-on-open>${$("back")}</button>
        <h1>${n(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page friends-list-page">
        <div class="friends-segments friends-follow-tabs" role="tablist" aria-label="${i(a.title)}" data-friends-list-tabs hidden></div>
        <p class="friends-explainer" data-friends-list-explainer>${n(a.friendsExplainer)}</p>
        <label class="friends-search"><span aria-hidden="true">${$("search")}</span><input type="search" data-friends-list-search placeholder="${i(a.listSearchPrompt)}" aria-label="${i(a.listSearchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-notices" data-friends-list-notices></div>
        <div class="friends-content" data-friends-list-content aria-live="polite"></div>
    </div>`}function V(e,{faceOf:s,pillOf:t,busyOf:r,intro:l=!1}){let o=i(e.user_id),[d,u]=O(e),c=t(e);return`<article class="quick-add-card" data-quick-add-card="${o}">
        ${l?'<div class="quick-add-person">':`<button class="quick-add-person" type="button" data-quick-add-act="open" data-person-id="${o}" aria-description="${i(a.opensTheirProfile)}">`}
            ${y(e,{url:s(e),size:"quick"})}
            <strong class="friends-name">${n(j(e))}</strong>
            <small>${n(d)}</small>
            <small class="quick-add-second">${n(u)}</small>
        ${l?"</div>":"</button>"}
        ${T(c,{personId:e.user_id,act:"data-quick-add-act",busy:r(e)})}
        ${l?"":`<button class="quick-add-dismiss" type="button" data-quick-add-act="dismiss" data-person-id="${o}" aria-label="${i(a.hideSuggestion(k(e)))}">${$("close")}</button>`}
    </article>`}function ue({cards:e,limit:s,error:t,faceOf:r,pillOf:l,busyOf:o}){let d=u=>V(u,{faceOf:r,pillOf:l,busyOf:o});return`<header class="quick-add-header">
            <h2>${n(a.quickAdd)}</h2>
            <button class="quick-add-hide" type="button" data-quick-add-act="hide" aria-label="${i(a.hideQuickAdd)}" aria-description="${i(a.hidesForAWeek)}">${n(a.hide)}</button>
        </header>
        ${s?`<p class="quick-add-limit">${h("clock")}<span>${n(s)}</span></p>`:""}
        ${t?`<p class="quick-add-error" role="status">${n(t)}</p>`:""}
        <div class="quick-add-rail">
            ${e.map(d).join("")}
            <button class="quick-add-card quick-add-see-all" type="button" data-quick-add-act="see-all" aria-label="${i(a.seeAllSuggestions)}">
                <span class="quick-add-see-all-icon" aria-hidden="true">${$("group")}</span>
                <span>${n(a.seeAllShort)}</span>
            </button>
        </div>`}function pe({action:e,request:s,name:t,isPublic:r=!1,busy:l=!1,chatAvailable:o=!1,opening:d=!1,error:u=null}){let c=P(e,{isPublic:r}),p='<span class="friends-spinner" aria-hidden="true"></span>',f=u?`<p class="friend-profile-error" role="status">${n(u)}</p>`:"";switch(e){case"loading":return`<div class="friend-profile-actions"><span class="friend-profile-placeholder" role="status" aria-label="${i(a.loading)}">${p}</span></div>`;case"add":return`<div class="friend-profile-actions"><button class="primary-button friend-profile-button is-add" type="button" data-friend-profile-act="add" aria-label="${i(x(e,t,{isPublic:r}))}" ${l?'disabled aria-busy="true"':""}>${l?p:`${$(r?"plus":"person-badge-plus")}<span>${n(c)}</span>`}</button></div>${f}`;case"requested":case"following":return`<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="${e==="following"?"unfollow":"cancel"}" aria-description="${i(e==="following"?a.unfollow:a.cancelYourRequest)}" ${l?'disabled aria-busy="true"':""}>${l?p:`${$(e==="following"?"check":"clock")}<span>${n(c)}</span>`}</button></div>${f}`;case"accept":return`${s?E(M(s)):""}<div class="friend-profile-actions is-pair">
            <button class="secondary-button friend-profile-button is-remove" type="button" data-friend-profile-act="remove" aria-label="${i(a.removeLabel(t))}" ${l?"disabled":""}>${n(a.remove)}</button>
            <button class="primary-button friend-profile-button is-accept" type="button" data-friend-profile-act="accept" aria-label="${i(x(e,t))}" ${l?'disabled aria-busy="true"':""}>${l?p:`${$("check")}<span>${n(c)}</span>`}</button>
        </div>${f}`;case"friends":return`<div class="friend-profile-actions is-friends">
            <span class="friend-profile-badge">${$("check")}<span>${n(a.friendsBadge)}</span></span>
            ${o?`<button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="chat" aria-label="${i(a.chatWith(t))}" ${d?'disabled aria-busy="true"':""}>${d?p:`${$("message-fill")}<span>${n(a.chat)}</span>`}</button>`:""}
        </div>${f}`;case"unblock":return`<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-block-classmate>${F.unblock}<span>${C.unblock}</span></button></div>`;case"unavailable":return`<div class="friend-profile-actions"><span class="friend-profile-button is-unavailable" aria-disabled="true">${n(c)}</span></div>`;default:return""}}function fe({isFriend:e,connection:s}){let t=[S(s?.mutual_count),s?.same_school===!0?"Same school":null].filter(Boolean);return[e&&`<b>✓ ${n(a.friendsBadge)}</b>`,...t.map(n)].filter(Boolean).join(" · ")}function $e({tabs:e,selected:s}){return e.map(({tab:t,title:r})=>`<button class="friends-segment${t===s?" is-selected":""}" type="button" role="tab" aria-selected="${t===s}" data-friends-list-tab="${i(t)}">${n(r)}</button>`).join("")}function be(e,{face:s,detail:t,label:r,busy:l,followBack:o}){let d=e.person,u=i(d.user_id),c=k(d),p=t??w(d)??(String(d.school_name||"").trim()||null),f=o?`<button class="friends-name-link" type="button" data-friends-list-act="follow-back" data-person-id="${u}" aria-label="${i(a.followBackLabel(c))}">· ${n(a.followBack)}</button>`:"",v=l?'<span class="friends-spinner" aria-hidden="true"></span>':r?`<button class="friends-pill friends-pill-quiet friends-pill-button" type="button" data-friends-list-act="row" data-person-id="${u}" aria-label="${i(`${r}, ${c}`)}">${n(r)}</button>`:"";return`<div class="friends-card friends-row friends-follow-row" data-friends-row="${u}" data-follow-kind="${i(e.kind)}">
        <button class="friends-row-person" type="button" data-friends-person="${u}" aria-description="${i(a.opensTheirProfile)}">${y(d,{url:s})}<span class="friends-person-text"><strong class="friends-name">${n(c)}</strong>${p?`<small>${n(p)}</small>`:""}</span></button>
        ${f?`<span class="friends-follow-back">${f}</span>`:""}
        <span class="friends-row-trailing">${v}</span>
    </div>`}function he({phase:e,rows:s,empty:t,failedText:r,query:l,noMatchesText:o,rowOf:d,hasMore:u,moreFailed:c,loadingMore:p}){if(e==="loading"&&!s.length)return q();if(e==="failed"&&!s.length)return`<div class="friends-empty-card">
            <span class="friends-empty-icon" aria-hidden="true">${$("person")}</span>
            <strong>${n(r)}</strong>
            <button class="secondary-button friends-retry" type="button" data-friends-list-action="retry">${n(a.tryAgain)}</button>
        </div>`;if(!s.length)return l&&u&&!c?q():A(l?{icon:"search",title:a.noMatches,detail:o}:t);let f=u&&!l?p?q():c?`<p class="friends-more-failed">${n(a.loadMoreFailed)} <button class="friends-link-button" type="button" data-friends-list-action="more">${n(a.tryAgain)}</button></p>`:'<div class="friends-sentinel" data-friends-list-sentinel aria-hidden="true"></div>':"";return`<div class="friends-list friends-follows-list">${s.map(d).join("")}</div>${f}`}export{n as a,h as b,y as c,X as d,T as e,ee as f,ae as g,q as h,A as i,se as j,ne as k,te as l,ie as m,re as n,le as o,oe as p,de as q,ce as r,V as s,ue as t,pe as u,fe as v,$e as w,be as x,he as y};
//# sourceMappingURL=chunk-GUPO2V3W.js.map
