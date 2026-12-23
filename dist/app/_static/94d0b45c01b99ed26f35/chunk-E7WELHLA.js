import{M as W,N as M,a,b as m,c as L,d as w,i as F,j as q,l as x,q as j,r as B,u as R,v as P,w as C,x as z,y as I,z as N}from"./chunk-BUW25YL4.js";import{a as p}from"./chunk-YDBZFA27.js";import{h as T}from"./chunk-QTEQF5FF.js";function s(e){return String(e??"").replace(/[&<>"']/g,n=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[n])}var i=s;function y(e,{url:n=null,size:t="row",name:d=null}={}){let r=d??m(e),o=Array.from(String(r).replace(/^@/,""))[0]?.toLocaleUpperCase()||"?",l=n?T([n],{alt:"",initials:o}):"";return`<span class="friends-face friends-face-${t}" aria-hidden="true">${l||`<span>${s(o)}</span>`}</span>`}function G({label:e,count:n}){let t=M(n);return`<button class="chat-icon-button friends-header-button" type="button" data-open-friends aria-label="${i(e)}" title="${i(a.addFriendsHint)}">
        <span class="nav-icon-wrap">${p("person-badge-plus")}<span class="tab-badge friends-header-badge${t?"":" hidden"}" data-friends-badge aria-hidden="true">${s(t)}</span></span>
    </button>`}function S(e,{personId:n,act:t="data-friends-act",busy:d=!1}={}){if(!e||e.kind==="none")return"";if(d)return`<span class="friends-pill friends-pill-busy" role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></span>`;let r=i(n);switch(e.kind){case"follow":return`<button class="friends-pill friends-pill-follow" type="button" ${t}="follow" data-person-id="${r}" aria-label="${i(e.ariaLabel)}"${e.disabled?` disabled aria-description="${i(e.ariaValue||"")}"`:""}>${p("person-badge-plus")}<span>${s(e.label)}</span></button>`;case"follow_back":return`<button class="friends-pill friends-pill-accept" type="button" ${t}="follow-back" data-person-id="${r}" aria-label="${i(e.ariaLabel)}">${p("check")}<span>${s(e.label)}</span></button>`;default:return`<span class="friends-pill friends-pill-quiet">${s(e.label)}</span>`}}function J(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-action="close" aria-label="Back" data-focus-on-open>${p("back")}</button>
        <h1 id="friendsScreenTitle">${s(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page">
        <label class="friends-search"><span aria-hidden="true">${p("search")}</span><input type="search" data-friends-search placeholder="${i(a.searchPrompt)}" aria-label="${i(a.searchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-notices" data-friends-notices></div>
        <div class="friends-content" data-friends-content aria-live="polite"></div>
    </div>`}function K({limit:e,error:n}){let t=e?`<p class="friends-limit" data-friends-limit>${p("clock")}<span>${s(e)}</span></p>`:"",d=n&&n!==e?`<button class="friends-error" type="button" data-friends-action="dismiss-error" aria-description="${i(a.dismissesMessage)}"><span class="friends-error-mark" aria-hidden="true">!</span><span>${s(n)}</span>${p("close")}</button>`:"";return t+d}function k(){return`<div class="friends-loading" role="status" aria-label="${i(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`}function A({icon:e,title:n,detail:t=null,retry:d=!1}){return`<div class="friends-empty-card">
        <span class="friends-empty-icon" aria-hidden="true">${p(e)}</span>
        <strong>${s(n)}</strong>
        ${t?`<p>${s(t)}</p>`:""}
        ${d?`<button class="secondary-button friends-retry" type="button" data-friends-action="retry">${s(a.tryAgain)}</button>`:""}
    </div>`}function g(e,n=null,{red:t=!1,label:d=null}={}){let r=n==null?"":t?`<span class="tab-badge friends-count-badge" aria-hidden="true">${s(M(n))}</span>`:`<span class="friends-count-plain" aria-hidden="true">${s(String(n))}</span>`;return`<h2 class="friends-section-title"${d?` aria-label="${i(d)}"`:""}>${s(e)}${r}</h2>`}function D(e){return e.length?`<div class="friends-warning" role="note">${e.map(n=>`<p>${s(n)}</p>`).join("")}</div>`:""}function Y(e,{face:n,busy:t=!1,now:d=new Date}){let r=i(e.user_id),o=z(e),l=R(e),c=l&&e.latest_message_at?P(e.latest_message_at,d):null;return`<article class="friends-card friends-request" data-friends-request="${r}">
        <button class="friends-request-person" type="button" data-friends-person="${r}">
            ${y(e,{url:n,size:"large",name:o})}
            <span class="friends-person-text">
                <strong class="friends-name">${s(o)}</strong>
                ${C(e).map(u=>`<small>${s(u)}</small>`).join("")}
                ${l?`<span class="friends-preview"><span class="friends-preview-text">${s(l)}</span>${c?`<span class="friends-preview-time"> · ${s(c)}</span>`:""}</span>`:""}
            </span>
        </button>
        ${D(x(e))}
        <div class="friends-request-actions">
            <button class="friends-decision friends-decision-remove" type="button" data-friends-act="remove-request" data-person-id="${r}" aria-label="${i(`${a.remove} ${o}`)}" ${t?"disabled":""}>${p("close")}${s(a.remove)}</button>
            <button class="friends-decision friends-decision-accept" type="button" data-friends-act="follow-back" data-person-id="${r}" aria-label="${i(`${a.addBack} ${o}`)}" ${t?'disabled aria-busy="true"':""}>${t?'<span class="friends-spinner" aria-hidden="true"></span>':p("check")+s(a.addBack)}</button>
            <button class="friends-more" type="button" data-friends-act="more" data-person-id="${r}" aria-label="${i(a.moreFor(o))}">${p("more")}</button>
        </div>
    </article>`}function X({cards:e,expanded:n,faceOf:t,busyOf:d,now:r}){let o=W(e.length,n);return o.shown?`<section class="friends-section friends-requests" aria-label="${i(a.requestsTitle)}">
        ${g(a.requestsTitle,e.length,{red:!0,label:a.requestsLabel(e.length)})}
        ${e.slice(0,o.shown).map(l=>Y(l,{face:t(l),busy:d(l),now:r})).join("")}
        ${o.seeAll?`<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-all"><span>${s(a.seeAll(o.seeAll))}</span>${p("down")}</button>`:""}
    </section>`:""}function Z(e,n){return`<section class="friends-section friends-suggestions" aria-label="${i(a.findFriends)}">
        ${g(a.findFriends)}${e}
        ${n?`<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-suggestions"><span>${s(a.seeAll(n))}</span>${p("down")}</button>`:""}
    </section>`}function O({friends:e,total:n,faceOf:t,busyOf:d,openingId:r,chatAvailable:o,more:l,failed:c,loading:u}){return`<section class="friends-section friends-inline">
        <h2 class="friends-section-title"><button type="button" class="friends-inline-title" data-friends-action="open-list" aria-description="${i(a.opensFriendsList)}">${s(B(n))}${p("next")}</button></h2>
        ${e.map(f=>H(f,{face:t(f),busy:d(f),chatAvailable:o,opening:r===f.user_id})).join("")}
        ${l?u?k():`<button class="friends-card friends-see-all" type="button" data-friends-action="more-friends">${s(c?a.loadMoreFailed+" "+a.tryAgain:a.seeAll(n))}</button>`:""}
    </section>`}function _(e,{face:n,subtitle:t=null,trailing:d="",opens:r=!0,extraClass:o=""}){let l=i(e.user_id),c=m(e),u=String(e.school_name||"").trim(),f=t??w(e)??u,$=`${y(e,{url:n})}<span class="friends-person-text"><strong class="friends-name">${s(c)}</strong>${f?`<small>${s(f)}</small>`:""}${!t&&u&&u!==f?`<small class="friends-school">${s(u)}</small>`:""}</span>`;return`<div class="friends-card friends-row ${o}" data-friends-row="${l}">
        ${r?`<button class="friends-row-person" type="button" data-friends-person="${l}" aria-description="${i(a.opensTheirProfile)}">${$}</button>`:`<span class="friends-row-person">${$}</span>`}
        <span class="friends-row-trailing">${d}</span>
    </div>`}function ee({people:e,faceOf:n}){return e.length?`<section class="friends-section friends-sent" aria-label="${i(`${a.sentRequestsTitle}, ${e.length}`)}">
        ${g(a.sentRequestsTitle,e.length)}
        ${e.map(t=>_(t,{face:n(t),trailing:`<span class="friends-pill friends-pill-quiet">${s(a.requested)}</span>`})).join("")}
    </section>`:""}function ae(e,{face:n,pill:t,busy:d}){let r=i(e.user_id),o=m(e),l=I(e),c=j(e.mutual_count),u=String(e.school_name||"").trim();return`<div class="friends-card friends-row friends-suggestion" data-friends-row="${r}">
        <button class="friends-row-person" type="button" data-friends-person="${r}" aria-description="${i(a.opensTheirProfile)}">
            ${y(e,{url:n})}
            <span class="friends-person-text">
                <strong class="friends-name">${s(o)}</strong>
                ${c||l?`<small>${s(c||l)}</small>`:""}
                ${u?`<small class="friends-school">${s(u)}</small>`:""}
            </span>
        </button>
        <span class="friends-row-trailing">
            ${S(t,{personId:e.user_id,busy:d})}
            ${d?"":`<button class="friends-dismiss" type="button" data-friends-act="dismiss" data-person-id="${r}" aria-label="${i(a.hideSuggestion(o))}">${p("close")}</button>`}
        </span>
    </div>`}function H(e,{face:n,busy:t,opening:d,chatAvailable:r}){let o=m(e),l=i(e.user_id),c=`<button class="friends-pill friends-pill-chat" type="button" data-friends-act="chat" data-person-id="${l}" aria-label="${i(a.chatWith(o))}" ${d?'disabled aria-busy="true"':""}>${d?'<span class="friends-spinner" aria-hidden="true"></span>':`${p("chat")}<span>${s(a.chat)}</span>`}</button>`,u=t?'<span class="friends-spinner" aria-hidden="true"></span>':`<button class="friends-more" type="button" data-friends-act="more" data-person-id="${l}" aria-label="${i(a.moreFor(o))}">${p("more")}</button>`;return _(e,{face:n,trailing:(r?c:"")+u})}function se({friends:e,people:n,loading:t,hasMore:d,directoryFailed:r,query:o,usernameNotFound:l,faceOf:c,pillOf:u,busyOf:f,openingId:$,chatAvailable:v}){let h="";return e.length&&(h+=g(a.friendsSection),h+=e.map(b=>H(b,{face:c(b),busy:f(b),chatAvailable:v,opening:$!=null&&String($)===String(b.user_id)})).join("")),n.length&&(h+=g(a.peopleSection),h+=n.map(b=>_(b,{face:c(b),trailing:S(u(b),{personId:b.user_id,busy:f(b)})})).join("")),d&&(h+='<button class="secondary-button friends-retry" type="button" data-friends-action="more-matches">Load more</button>'),r&&(h+=`<button class="secondary-button friends-retry" type="button" data-friends-action="retry-directory">${s(a.tryAgain)}</button>`),!e.length&&!n.length&&!r&&(h+=t?k():A({icon:"search",title:a.noMatches,detail:l?a.usernameNotFound(l):a.noFriendsMatch(o)})),`<div class="friends-search-results">${h}</div>`}function ne(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-list-action="close" aria-label="Back" data-focus-on-open>${p("back")}</button>
        <h1>${s(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page friends-list-page">
        <div class="friends-segments friends-follow-tabs" role="tablist" aria-label="${i(a.title)}" data-friends-list-tabs hidden></div>
        <p class="friends-explainer" data-friends-list-explainer>${s(a.friendsExplainer)}</p>
        <label class="friends-search"><span aria-hidden="true">${p("search")}</span><input type="search" data-friends-list-search placeholder="${i(a.listSearchPrompt)}" aria-label="${i(a.listSearchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-notices" data-friends-list-notices></div>
        <div class="friends-content" data-friends-list-content aria-live="polite"></div>
    </div>`}function E(e,{faceOf:n,pillOf:t,busyOf:d,intro:r=!1}){let o=i(e.user_id),[l,c]=N(e),u=t(e);return`<article class="quick-add-card" data-quick-add-card="${o}">
        ${r?'<div class="quick-add-person">':`<button class="quick-add-person" type="button" data-quick-add-act="open" data-person-id="${o}" aria-description="${i(a.opensTheirProfile)}">`}
            ${y(e,{url:n(e),size:"quick"})}
            <strong class="friends-name">${s(L(e))}</strong>
            <small>${s(l)}</small>
            <small class="quick-add-second">${s(c)}</small>
        ${r?"</div>":"</button>"}
        ${S(u,{personId:e.user_id,act:"data-quick-add-act",busy:d(e)})}
        ${r?"":`<button class="quick-add-dismiss" type="button" data-quick-add-act="dismiss" data-person-id="${o}" aria-label="${i(a.hideSuggestion(m(e)))}">${p("close")}</button>`}
    </article>`}function te({cards:e,limit:n,error:t,faceOf:d,pillOf:r,busyOf:o}){let l=c=>E(c,{faceOf:d,pillOf:r,busyOf:o});return`<header class="quick-add-header">
            <h2>${s(a.quickAdd)}</h2>
            <button class="quick-add-hide" type="button" data-quick-add-act="hide" aria-label="${i(a.hideQuickAdd)}" aria-description="${i(a.hidesForAWeek)}">${s(a.hide)}</button>
        </header>
        ${n?`<p class="quick-add-limit">${p("clock")}<span>${s(n)}</span></p>`:""}
        ${t?`<p class="quick-add-error" role="status">${s(t)}</p>`:""}
        <div class="quick-add-rail">
            ${e.map(l).join("")}
            <button class="quick-add-card quick-add-see-all" type="button" data-quick-add-act="see-all" aria-label="${i(a.seeAllSuggestions)}">
                <span class="quick-add-see-all-icon" aria-hidden="true">${p("group")}</span>
                <span>${s(a.seeAllShort)}</span>
            </button>
        </div>`}function ie({action:e,request:n,name:t,isPublic:d=!1,busy:r=!1,chatAvailable:o=!1,opening:l=!1,error:c=null}){let u=F(e,{isPublic:d}),f='<span class="friends-spinner" aria-hidden="true"></span>',$=c?`<p class="friend-profile-error" role="status">${s(c)}</p>`:"";switch(e){case"loading":return`<div class="friend-profile-actions"><span class="friend-profile-placeholder" role="status" aria-label="${i(a.loading)}">${f}</span></div>`;case"add":return`<div class="friend-profile-actions"><button class="primary-button friend-profile-button is-add" type="button" data-friend-profile-act="add" aria-label="${i(q(e,t,{isPublic:d}))}" ${r?'disabled aria-busy="true"':""}>${r?f:`${p(d?"plus":"person-badge-plus")}<span>${s(u)}</span>`}</button></div>${$}`;case"requested":case"following":return`<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="${e==="following"?"unfollow":"cancel"}" aria-description="${i(e==="following"?a.unfollow:a.cancelYourRequest)}" ${r?'disabled aria-busy="true"':""}>${r?f:`${p(e==="following"?"check":"clock")}<span>${s(u)}</span>`}</button></div>${$}`;case"accept":return`${n?D(x(n)):""}<div class="friend-profile-actions is-pair">
            <button class="secondary-button friend-profile-button is-remove" type="button" data-friend-profile-act="remove" aria-label="${i(a.removeLabel(t))}" ${r?"disabled":""}>${s(a.remove)}</button>
            <button class="primary-button friend-profile-button is-accept" type="button" data-friend-profile-act="accept" aria-label="${i(q(e,t))}" ${r?'disabled aria-busy="true"':""}>${r?f:`${p("check")}<span>${s(u)}</span>`}</button>
        </div>${$}`;case"friends":return`<div class="friend-profile-actions is-friends">
            <span class="friend-profile-badge">${p("check")}<span>${s(a.friendsBadge)}</span></span>
            ${o?`<button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="chat" aria-label="${i(a.chatWith(t))}" ${l?'disabled aria-busy="true"':""}>${l?f:`${p("chat")}<span>${s(a.chat)}</span>`}</button>`:""}
        </div>${$}`;case"unavailable":return`<div class="friend-profile-actions"><span class="friend-profile-button is-unavailable" aria-disabled="true">${s(u)}</span></div>`;default:return""}}function re({tabs:e,selected:n}){return e.map(({tab:t,title:d})=>`<button class="friends-segment${t===n?" is-selected":""}" type="button" role="tab" aria-selected="${t===n}" data-friends-list-tab="${i(t)}">${s(d)}</button>`).join("")}function de(e,{face:n,detail:t,label:d,busy:r,followBack:o}){let l=e.person,c=i(l.user_id),u=m(l),f=t??w(l)??(String(l.school_name||"").trim()||null),$=o?`<button class="friends-name-link" type="button" data-friends-list-act="follow-back" data-person-id="${c}" aria-label="${i(a.followBackLabel(u))}">· ${s(a.followBack)}</button>`:"",v=r?'<span class="friends-spinner" aria-hidden="true"></span>':d?`<button class="friends-pill friends-pill-quiet friends-pill-button" type="button" data-friends-list-act="row" data-person-id="${c}" aria-label="${i(`${d}, ${u}`)}">${s(d)}</button>`:"";return`<div class="friends-card friends-row friends-follow-row" data-friends-row="${c}" data-follow-kind="${i(e.kind)}">
        <button class="friends-row-person" type="button" data-friends-person="${c}" aria-description="${i(a.opensTheirProfile)}">${y(l,{url:n})}<span class="friends-person-text"><strong class="friends-name">${s(u)}</strong>${f?`<small>${s(f)}</small>`:""}</span></button>
        ${$?`<span class="friends-follow-back">${$}</span>`:""}
        <span class="friends-row-trailing">${v}</span>
    </div>`}function le({phase:e,rows:n,empty:t,failedText:d,query:r,noMatchesText:o,rowOf:l,hasMore:c,moreFailed:u,loadingMore:f}){if(e==="loading"&&!n.length)return k();if(e==="failed"&&!n.length)return`<div class="friends-empty-card">
            <span class="friends-empty-icon" aria-hidden="true">${p("person")}</span>
            <strong>${s(d)}</strong>
            <button class="secondary-button friends-retry" type="button" data-friends-list-action="retry">${s(a.tryAgain)}</button>
        </div>`;if(!n.length)return r&&c&&!u?k():A(r?{icon:"search",title:a.noMatches,detail:o}:t);let $=c&&!r?f?k():u?`<p class="friends-more-failed">${s(a.loadMoreFailed)} <button class="friends-link-button" type="button" data-friends-list-action="more">${s(a.tryAgain)}</button></p>`:'<div class="friends-sentinel" data-friends-list-sentinel aria-hidden="true"></div>':"";return`<div class="friends-list friends-follows-list">${n.map(l).join("")}</div>${$}`}export{s as a,y as b,G as c,S as d,J as e,K as f,k as g,A as h,Y as i,X as j,Z as k,O as l,ee as m,ae as n,se as o,ne as p,E as q,te as r,ie as s,re as t,de as u,le as v};
//# sourceMappingURL=chunk-E7WELHLA.js.map
