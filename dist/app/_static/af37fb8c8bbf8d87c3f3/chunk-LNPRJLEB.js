import{M as Z,N as j,a,b as g,c as v,d as x,e as A,i as U,j as B,l as M,m as C,n as D,o as W,q as H,r as O,u as Q,v as V,w as G,x as J,y as K,z as X}from"./chunk-GONBMXXW.js";import{b as R,c as Y}from"./chunk-R2YAFHHZ.js";import{a as p}from"./chunk-CU462P46.js";import{h as E}from"./chunk-QTEQF5FF.js";import{a as w}from"./chunk-AKNFXXKD.js";function ce({store:e,getAPI:n,getUserId:s,safety:l,getConfig:i,userMessage:d,onBlocked:c=null}){async function u(o,{confirmLabel:k=a.follow,source:h=null}={}){if(e.asksBefore(o)){let m=v(o);if(!await w({title:C(m),message:D(m),confirmLabel:k,cancelLabel:a.cancel}))return{ok:!1,cancelled:!0}}return e.add(o,{source:h})}function f(o){let k=e.incoming().find(y=>A(y.user_id,o.user_id)),h=e.card(o.user_id),m=h&&!h.notFound&&!h.failed&&A(h.user_id,o.user_id)?h:null;return k||(m?{...o,connection:m.connection??o.connection??null,requester_is_adult:m.requester_is_adult===!0||o.requester_is_adult===!0,requester_is_college:m.requester_is_college===!0||o.requester_is_college===!0}:o)}async function b(o,{confirmLabel:k=a.followBack}={}){let h=f(o),m=M(h);return m.length&&!await w({title:C(v(h)),message:W(m),confirmLabel:k,cancelLabel:a.cancel})?{ok:!1,cancelled:!0}:e.accept(h)}async function $(o){return await w({title:a.removeRequestTitle(g(o)),message:a.removeRequestMessage,confirmLabel:a.remove,cancelLabel:a.cancel,destructive:!0})?e.ignore(o):{ok:!1,cancelled:!0}}async function _(o){return await w({title:a.cancelTitle(g(o)),message:a.cancelMessage,confirmLabel:a.cancelRequest,cancelLabel:a.cancel})?e.cancel(o):{ok:!1,cancelled:!0}}async function ae(o){return await w({title:a.unfollowTitle(x(o)||g(o)),message:a.unfollowMessage,confirmLabel:a.unfollow,cancelLabel:a.cancel})?e.cancel(o):{ok:!1,cancelled:!0}}async function z(o,{name:k=g(o),via:h="friends"}={}){return await w({title:a.unfriendTitle(k),message:a.unfriendMessage,confirmLabel:a.removeFriend,cancelLabel:a.cancel,destructive:!0})?e.unfriend(o,{via:h}):{ok:!1,cancelled:!0}}async function te(o){let k=s();if(!k)return{ok:!1};let h=await l();if(!h)return{ok:!1,cancelled:!0};let{actionSheet:m,reportPerson:y}=h,se=e.relation(o.user_id)==="added",F=await m({title:g(o),actions:[...se?[{value:"unfriend",label:a.removeFriend}]:[],{value:"report",label:R.report,icon:"flag"},{value:"block",label:R.block,icon:"block",destructive:!0}]});if(F==="unfriend")return z(o);if(F==="report"){let L=await y({api:n(),viewerId:k,reportedUserId:o.user_id,firstName:v(o),photosEnabled:i?.()?.enable_report_photos===!0,userMessage:d});return L&&(e.forget(o.user_id),c?.(o.user_id)),{ok:!!L}}if(F==="block"){if(!await Y(v(o)))return{ok:!1,cancelled:!0};try{return await n().blockUser(k,o.user_id),e.forget(o.user_id),c?.(o.user_id),{ok:!0}}catch(L){return{ok:!1,message:d(L,"Could not block this profile.")}}}return{ok:!1,cancelled:!0}}async function ne(o){let k=e.chatId(o.user_id);if(k)return{ok:!0,chatId:k};let h=s();try{let m=await n().createChat(h,[o.user_id],null,crypto.randomUUID(),"friends"),y=m?.chat?.id||m?.id;if(!y)throw new Error("No chat.");return{ok:!0,chatId:y}}catch(m){return{ok:!1,message:d(m,a.chatFailed)}}}return{requestCard:f,follow:u,followBack:b,removeRequest:$,cancelRequest:_,unfollow:ae,unfriend:z,personMenu:te,chatRoom:ne}}function t(e){return String(e??"").replace(/[&<>"']/g,n=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[n])}var r=t;function q(e,{url:n=null,size:s="row",name:l=null}={}){let i=l??g(e),d=Array.from(String(i).replace(/^@/,""))[0]?.toLocaleUpperCase()||"?",c=n?E([n],{alt:"",initials:d}):"";return`<span class="friends-face friends-face-${s}" aria-hidden="true">${c||`<span>${t(d)}</span>`}</span>`}function $e({label:e,count:n}){let s=j(n);return`<button class="chat-icon-button friends-header-button" type="button" data-open-friends aria-label="${r(e)}" title="${r(a.addFriendsHint)}">
        <span class="nav-icon-wrap">${p("person-badge-plus")}<span class="tab-badge friends-header-badge${s?"":" hidden"}" data-friends-badge aria-hidden="true">${t(s)}</span></span>
    </button>`}function P(e,{personId:n,act:s="data-friends-act",busy:l=!1}={}){if(!e||e.kind==="none")return"";if(l)return`<span class="friends-pill friends-pill-busy" role="status" aria-label="${r(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></span>`;let i=r(n);switch(e.kind){case"follow":return`<button class="friends-pill friends-pill-follow" type="button" ${s}="follow" data-person-id="${i}" aria-label="${r(e.ariaLabel)}"${e.disabled?` disabled aria-description="${r(e.ariaValue||"")}"`:""}>${p("person-badge-plus")}<span>${t(e.label)}</span></button>`;case"follow_back":return`<button class="friends-pill friends-pill-accept" type="button" ${s}="follow-back" data-person-id="${i}" aria-label="${r(e.ariaLabel)}">${p("check")}<span>${t(e.label)}</span></button>`;default:return`<span class="friends-pill friends-pill-quiet">${t(e.label)}</span>`}}function he(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-action="close" aria-label="Back" data-focus-on-open>${p("back")}</button>
        <h1 id="friendsScreenTitle">${t(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page">
        <label class="friends-search"><span aria-hidden="true">${p("search")}</span><input type="search" data-friends-search placeholder="${r(a.searchPrompt)}" aria-label="${r(a.searchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-segments" role="tablist" aria-label="${r(a.title)}" data-friends-segments></div>
        <div class="friends-notices" data-friends-notices></div>
        <div class="friends-content" data-friends-content aria-live="polite"></div>
    </div>`}function me({segment:e,showsSuggested:n}){let s=(l,i)=>`<button class="friends-segment${e===l?" is-selected":""}" type="button" role="tab" aria-selected="${e===l}" data-friends-segment="${l}">${t(i)}</button>`;return s("friends",a.friendsSegment)+(n?s("suggested",a.suggestedSegment):"")}function ke({limit:e,error:n}){let s=e?`<p class="friends-limit" data-friends-limit>${p("clock")}<span>${t(e)}</span></p>`:"",l=n&&n!==e?`<button class="friends-error" type="button" data-friends-action="dismiss-error" aria-description="${r(a.dismissesMessage)}"><span class="friends-error-mark" aria-hidden="true">!</span><span>${t(n)}</span>${p("close")}</button>`:"";return s+l}function S(){return`<div class="friends-loading" role="status" aria-label="${r(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`}function I({icon:e,title:n,detail:s=null,retry:l=!1}){return`<div class="friends-empty-card">
        <span class="friends-empty-icon" aria-hidden="true">${p(e)}</span>
        <strong>${t(n)}</strong>
        ${s?`<p>${t(s)}</p>`:""}
        ${l?`<button class="secondary-button friends-retry" type="button" data-friends-action="retry">${t(a.tryAgain)}</button>`:""}
    </div>`}function T(e,n=null,{red:s=!1,label:l=null}={}){let i=n==null?"":s?`<span class="tab-badge friends-count-badge" aria-hidden="true">${t(j(n))}</span>`:`<span class="friends-count-plain" aria-hidden="true">${t(String(n))}</span>`;return`<h2 class="friends-section-title"${l?` aria-label="${r(l)}"`:""}>${t(e)}${i}</h2>`}function ee(e){return e.length?`<div class="friends-warning" role="note">${e.map(n=>`<p>${t(n)}</p>`).join("")}</div>`:""}function re(e,{face:n,busy:s=!1,now:l=new Date}){let i=r(e.user_id),d=J(e),c=Q(e),u=c&&e.latest_message_at?V(e.latest_message_at,l):null;return`<article class="friends-card friends-request" data-friends-request="${i}">
        <button class="friends-request-person" type="button" data-friends-person="${i}">
            ${q(e,{url:n,size:"large",name:d})}
            <span class="friends-person-text">
                <strong class="friends-name">${t(d)}</strong>
                ${G(e).map(f=>`<small>${t(f)}</small>`).join("")}
                ${c?`<span class="friends-preview"><span class="friends-preview-text">${t(c)}</span>${u?`<span class="friends-preview-time"> · ${t(u)}</span>`:""}</span>`:""}
            </span>
        </button>
        ${ee(M(e))}
        <div class="friends-request-actions">
            <button class="friends-decision friends-decision-remove" type="button" data-friends-act="remove-request" data-person-id="${i}" aria-label="${r(`${a.remove} ${d}`)}" ${s?"disabled":""}>${t(a.remove)}</button>
            <button class="friends-decision friends-decision-accept" type="button" data-friends-act="follow-back" data-person-id="${i}" aria-label="${r(`${a.followBack} ${d}`)}" ${s?'disabled aria-busy="true"':""}>${s?'<span class="friends-spinner" aria-hidden="true"></span>':t(a.followBack)}</button>
            <button class="friends-more" type="button" data-friends-act="more" data-person-id="${i}" aria-label="${r(a.moreFor(d))}">${p("more")}</button>
        </div>
    </article>`}function ge({cards:e,expanded:n,faceOf:s,busyOf:l,now:i}){let d=Z(e.length,n);return d.shown?`<section class="friends-section friends-requests" aria-label="${r(a.requestsTitle)}">
        ${T(a.requestsTitle,e.length,{red:!0,label:a.requestsLabel(e.length)})}
        ${e.slice(0,d.shown).map(c=>re(c,{face:s(c),busy:l(c),now:i})).join("")}
        ${d.seeAll?`<button class="friends-card friends-see-all" type="button" data-friends-action="see-all"><span>${t(a.seeAll(d.seeAll))}</span>${p("down")}</button>`:""}
    </section>`:""}function ye({total:e,faces:n}){let s=O(e);return`<button class="friends-card friends-link-row" type="button" data-friends-action="open-list" aria-label="${r(a.yourFriendsLabel(s))}" aria-description="${r(a.opensFriendsList)}">
        <span class="friends-faces" aria-hidden="true">${n.map(({person:l,url:i})=>q(l,{url:i,size:"stack"})).join("")}</span>
        <span class="friends-person-text"><strong>${t(a.yourFriends)}</strong><small>${t(s)}</small></span>
        <span class="friends-chevron" aria-hidden="true">${p("next")}</span>
    </button>`}function N(e,{face:n,subtitle:s=null,trailing:l="",opens:i=!0,extraClass:d=""}){let c=r(e.user_id),u=g(e),f=s??x(e)??(String(e.school_name||"").trim()||null),b=`${q(e,{url:n})}<span class="friends-person-text"><strong class="friends-name">${t(u)}</strong>${f?`<small>${t(f)}</small>`:""}</span>`;return`<div class="friends-card friends-row ${d}" data-friends-row="${c}">
        ${i?`<button class="friends-row-person" type="button" data-friends-person="${c}" aria-description="${r(a.opensTheirProfile)}">${b}</button>`:`<span class="friends-row-person">${b}</span>`}
        <span class="friends-row-trailing">${l}</span>
    </div>`}function we({people:e,faceOf:n}){return e.length?`<section class="friends-section friends-sent" aria-label="${r(`${a.sentRequestsTitle}, ${e.length}`)}">
        ${T(a.sentRequestsTitle,e.length)}
        ${e.map(s=>N(s,{face:n(s),trailing:`<span class="friends-pill friends-pill-quiet">${t(a.requested)}</span>`})).join("")}
    </section>`:""}function ve(e,{face:n,pill:s,busy:l}){let i=r(e.user_id),d=g(e),c=K(e),u=H(e.mutual_count),f=String(e.school_name||"").trim();return`<div class="friends-card friends-row friends-suggestion" data-friends-row="${i}">
        <button class="friends-row-person" type="button" data-friends-person="${i}" aria-description="${r(a.opensTheirProfile)}">
            ${q(e,{url:n})}
            <span class="friends-person-text">
                <strong class="friends-name">${t(d)}</strong>
                ${c?`<small>${t(c)}</small>`:""}
                ${u?`<small class="friends-mutual">${t(u)}</small>`:""}
                ${f?`<small class="friends-school">${t(f)}</small>`:""}
            </span>
        </button>
        <span class="friends-row-trailing">
            ${P(s,{personId:e.user_id,busy:l})}
            ${l?"":`<button class="friends-dismiss" type="button" data-friends-act="dismiss" data-person-id="${i}" aria-label="${r(a.hideSuggestion(d))}">${p("close")}</button>`}
        </span>
    </div>`}function ie(e,{face:n,busy:s,opening:l}){let i=g(e),d=r(e.user_id),c=`<button class="friends-pill friends-pill-chat" type="button" data-friends-act="chat" data-person-id="${d}" aria-label="${r(a.chatWith(i))}" ${l?'disabled aria-busy="true"':""}>${l?'<span class="friends-spinner" aria-hidden="true"></span>':`${p("chat")}<span>${t(a.chat)}</span>`}</button>`,u=s?'<span class="friends-spinner" aria-hidden="true"></span>':`<button class="friends-more" type="button" data-friends-act="more" data-person-id="${d}" aria-label="${r(a.moreFor(i))}">${p("more")}</button>`;return N(e,{face:n,trailing:c+u})}function qe({friends:e,people:n,loading:s,query:l,usernameNotFound:i,faceOf:d,pillOf:c,busyOf:u,openingId:f}){let b="";return e.length&&(b+=T(a.friendsSection),b+=e.map($=>ie($,{face:d($),busy:u($),opening:f!=null&&String(f)===String($.user_id)})).join("")),n.length&&(b+=T(a.peopleSection),b+=n.map($=>N($,{face:d($),trailing:P(c($),{personId:$.user_id,busy:u($)})})).join("")),!e.length&&!n.length&&(b+=s?S():I({icon:"search",title:a.noMatches,detail:i?a.usernameNotFound(i):a.noFriendsMatch(l)})),`<div class="friends-search-results">${b}</div>`}function _e(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-list-action="close" aria-label="Back" data-focus-on-open>${p("back")}</button>
        <h1>${t(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page friends-list-page">
        <div class="friends-segments friends-follow-tabs" role="tablist" aria-label="${r(a.title)}" data-friends-list-tabs hidden></div>
        <p class="friends-explainer" data-friends-list-explainer>${t(a.friendsExplainer)}</p>
        <label class="friends-search"><span aria-hidden="true">${p("search")}</span><input type="search" data-friends-list-search placeholder="${r(a.listSearchPrompt)}" aria-label="${r(a.listSearchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-notices" data-friends-list-notices></div>
        <div class="friends-content" data-friends-list-content aria-live="polite"></div>
    </div>`}function xe({cards:e,limit:n,error:s,faceOf:l,pillOf:i,busyOf:d}){let c=u=>{let f=r(u.user_id),[b,$]=X(u),_=i(u);return`<article class="quick-add-card" data-quick-add-card="${f}">
            <button class="quick-add-person" type="button" data-quick-add-act="open" data-person-id="${f}" aria-description="${r(a.opensTheirProfile)}">
                ${q(u,{url:l(u),size:"quick"})}
                <strong class="friends-name">${t(v(u))}</strong>
                <small>${t(b)}</small>
                <small class="quick-add-second">${t($)}</small>
            </button>
            ${P(_,{personId:u.user_id,act:"data-quick-add-act",busy:d(u)})}
            <button class="quick-add-dismiss" type="button" data-quick-add-act="dismiss" data-person-id="${f}" aria-label="${r(a.hideSuggestion(g(u)))}">${p("close")}</button>
        </article>`};return`<header class="quick-add-header">
            <h2>${t(a.quickAdd)}</h2>
            <button class="quick-add-hide" type="button" data-quick-add-act="hide" aria-label="${r(a.hideQuickAdd)}" aria-description="${r(a.hidesForAWeek)}">${t(a.hide)}</button>
        </header>
        ${n?`<p class="quick-add-limit">${p("clock")}<span>${t(n)}</span></p>`:""}
        ${s?`<p class="quick-add-error" role="status">${t(s)}</p>`:""}
        <div class="quick-add-rail">
            ${e.map(c).join("")}
            <button class="quick-add-card quick-add-see-all" type="button" data-quick-add-act="see-all" aria-label="${r(a.seeAllSuggestions)}">
                <span class="quick-add-see-all-icon" aria-hidden="true">${p("group")}</span>
                <span>${t(a.seeAllShort)}</span>
            </button>
        </div>`}function Me({action:e,request:n,name:s,isPublic:l=!1,busy:i=!1,chatAvailable:d=!1,opening:c=!1,error:u=null}){let f=U(e,{isPublic:l}),b='<span class="friends-spinner" aria-hidden="true"></span>',$=u?`<p class="friend-profile-error" role="status">${t(u)}</p>`:"";switch(e){case"loading":return`<div class="friend-profile-actions"><span class="friend-profile-placeholder" role="status" aria-label="${r(a.loading)}">${b}</span></div>`;case"add":return`<div class="friend-profile-actions"><button class="primary-button friend-profile-button is-add" type="button" data-friend-profile-act="add" aria-label="${r(B(e,s,{isPublic:l}))}" ${i?'disabled aria-busy="true"':""}>${i?b:`${p(l?"plus":"person-badge-plus")}<span>${t(f)}</span>`}</button></div>${$}`;case"requested":case"following":return`<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="${e==="following"?"unfollow":"cancel"}" aria-description="${r(e==="following"?a.unfollow:a.cancelYourRequest)}" ${i?'disabled aria-busy="true"':""}>${i?b:`${p(e==="following"?"check":"clock")}<span>${t(f)}</span>`}</button></div>${$}`;case"accept":return`${n?ee(M(n)):""}<div class="friend-profile-actions is-pair">
            <button class="secondary-button friend-profile-button is-remove" type="button" data-friend-profile-act="remove" aria-label="${r(a.removeLabel(s))}" ${i?"disabled":""}>${t(a.remove)}</button>
            <button class="primary-button friend-profile-button is-accept" type="button" data-friend-profile-act="accept" aria-label="${r(B(e,s))}" ${i?'disabled aria-busy="true"':""}>${i?b:`${p("check")}<span>${t(f)}</span>`}</button>
        </div>${$}`;case"friends":return`<div class="friend-profile-actions is-friends">
            <span class="friend-profile-badge">${p("check")}<span>${t(a.friendsBadge)}</span></span>
            ${d?`<button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="chat" aria-label="${r(a.chatWith(s))}" ${c?'disabled aria-busy="true"':""}>${c?b:`${p("chat")}<span>${t(a.chat)}</span>`}</button>`:""}
        </div>${$}`;case"unavailable":return`<div class="friend-profile-actions"><span class="friend-profile-button is-unavailable" aria-disabled="true">${t(f)}</span></div>`;default:return""}}function Le({tabs:e,selected:n}){return e.map(({tab:s,title:l})=>`<button class="friends-segment${s===n?" is-selected":""}" type="button" role="tab" aria-selected="${s===n}" data-friends-list-tab="${r(s)}">${t(l)}</button>`).join("")}function Se(e,{face:n,detail:s,label:l,busy:i,followBack:d}){let c=e.person,u=r(c.user_id),f=g(c),b=s??x(c)??(String(c.school_name||"").trim()||null),$=d?`<button class="friends-name-link" type="button" data-friends-list-act="follow-back" data-person-id="${u}" aria-label="${r(a.followBackLabel(f))}">· ${t(a.followBack)}</button>`:"",_=i?'<span class="friends-spinner" aria-hidden="true"></span>':l?`<button class="friends-pill friends-pill-quiet friends-pill-button" type="button" data-friends-list-act="row" data-person-id="${u}" aria-label="${r(`${l}, ${f}`)}">${t(l)}</button>`:"";return`<div class="friends-card friends-row friends-follow-row" data-friends-row="${u}" data-follow-kind="${r(e.kind)}">
        <button class="friends-row-person" type="button" data-friends-person="${u}" aria-description="${r(a.opensTheirProfile)}">${q(c,{url:n})}<span class="friends-person-text"><strong class="friends-name">${t(f)}</strong>${b?`<small>${t(b)}</small>`:""}</span></button>
        ${$?`<span class="friends-follow-back">${$}</span>`:""}
        <span class="friends-row-trailing">${_}</span>
    </div>`}function Te({phase:e,rows:n,empty:s,failedText:l,query:i,noMatchesText:d,rowOf:c,hasMore:u,moreFailed:f,loadingMore:b}){if(e==="loading"&&!n.length)return S();if(e==="failed"&&!n.length)return`<div class="friends-empty-card">
            <span class="friends-empty-icon" aria-hidden="true">${p("person")}</span>
            <strong>${t(l)}</strong>
            <button class="secondary-button friends-retry" type="button" data-friends-list-action="retry">${t(a.tryAgain)}</button>
        </div>`;if(!n.length)return i&&u&&!f?S():I(i?{icon:"search",title:a.noMatches,detail:d}:s);let $=u&&!i?b?S():f?`<p class="friends-more-failed">${t(a.loadMoreFailed)} <button class="friends-link-button" type="button" data-friends-list-action="more">${t(a.tryAgain)}</button></p>`:'<div class="friends-sentinel" data-friends-list-sentinel aria-hidden="true"></div>':"";return`<div class="friends-list friends-follows-list">${n.map(c).join("")}</div>${$}`}export{ce as a,t as b,q as c,$e as d,he as e,me as f,ke as g,S as h,I as i,re as j,ge as k,ye as l,we as m,ve as n,qe as o,_e as p,xe as q,Me as r,Le as s,Se as t,Te as u};
//# sourceMappingURL=chunk-LNPRJLEB.js.map
