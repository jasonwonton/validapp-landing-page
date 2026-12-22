import{M as ee,N as j,a,b as k,c as q,d as S,e as B,i as D,j as C,l as T,m as P,n as W,o as H,q as O,r as Q,u as V,v as G,w as J,x as K,y as X,z as Z}from"./chunk-GONBMXXW.js";import{b as A,c as U}from"./chunk-QSNIIVXE.js";import{a as p}from"./chunk-KN6RWWCD.js";import{h as Y}from"./chunk-QTEQF5FF.js";import{a as v}from"./chunk-VZ7JOUDD.js";function de({store:e,getAPI:t,getUserId:s,safety:i,getConfig:l,userMessage:d,onBlocked:u=null}){async function c(o,{confirmLabel:m=a.follow,source:g=null}={}){if(e.asksBefore(o)){let h=q(o);if(!await v({title:P(h),message:W(h),confirmLabel:m,cancelLabel:a.cancel}))return{ok:!1,cancelled:!0}}return e.add(o,{source:g})}async function f(o,{confirmLabel:m=a.followBack}={}){let g=e.incoming().find(w=>B(w.user_id,o.user_id)),h=e.card(o.user_id),y=h&&!h.notFound&&!h.failed&&B(h.user_id,o.user_id)?h:null,L=g||(y?{...o,connection:y.connection??o.connection??null,requester_is_adult:y.requester_is_adult===!0||o.requester_is_adult===!0,requester_is_college:y.requester_is_college===!0||o.requester_is_college===!0}:o),_=T(L);return _.length&&!await v({title:P(q(L)),message:H(_),confirmLabel:m,cancelLabel:a.cancel})?{ok:!1,cancelled:!0}:e.accept(L)}async function b(o){return await v({title:a.removeRequestTitle(k(o)),message:a.removeRequestMessage,confirmLabel:a.remove,cancelLabel:a.cancel,destructive:!0})?e.ignore(o):{ok:!1,cancelled:!0}}async function $(o){return await v({title:a.cancelTitle(k(o)),message:a.cancelMessage,confirmLabel:a.cancelRequest,cancelLabel:a.cancel})?e.cancel(o):{ok:!1,cancelled:!0}}async function M(o){return await v({title:a.unfollowTitle(S(o)||k(o)),message:a.unfollowMessage,confirmLabel:a.unfollow,cancelLabel:a.cancel})?e.cancel(o):{ok:!1,cancelled:!0}}async function E(o,{name:m=k(o),via:g="friends"}={}){return await v({title:a.unfriendTitle(m),message:a.unfriendMessage,confirmLabel:a.removeFriend,cancelLabel:a.cancel,destructive:!0})?e.unfriend(o,{via:g}):{ok:!1,cancelled:!0}}async function ae(o){let m=s();if(!m)return{ok:!1};let g=await i();if(!g)return{ok:!1,cancelled:!0};let{actionSheet:h,reportPerson:y}=g,L=e.relation(o.user_id)==="added",_=await h({title:k(o),actions:[...L?[{value:"unfriend",label:a.removeFriend}]:[],{value:"report",label:A.report,icon:"flag"},{value:"block",label:A.block,icon:"block",destructive:!0}]});if(_==="unfriend")return E(o);if(_==="report"){let w=await y({api:t(),viewerId:m,reportedUserId:o.user_id,firstName:q(o),photosEnabled:l?.()?.enable_report_photos===!0,userMessage:d});return w&&(e.forget(o.user_id),u?.(o.user_id)),{ok:!!w}}if(_==="block"){if(!await U(q(o)))return{ok:!1,cancelled:!0};try{return await t().blockUser(m,o.user_id),e.forget(o.user_id),u?.(o.user_id),{ok:!0}}catch(w){return{ok:!1,message:d(w,"Could not block this profile.")}}}return{ok:!1,cancelled:!0}}async function te(o){let m=e.chatId(o.user_id);if(m)return{ok:!0,chatId:m};let g=s();try{let h=await t().createChat(g,[o.user_id],null,crypto.randomUUID(),"friends"),y=h?.chat?.id||h?.id;if(!y)throw new Error("No chat.");return{ok:!0,chatId:y}}catch(h){return{ok:!1,message:d(h,a.chatFailed)}}}return{follow:c,followBack:f,removeRequest:b,cancelRequest:$,unfollow:M,unfriend:E,personMenu:ae,chatRoom:te}}function n(e){return String(e??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t])}var r=n;function x(e,{url:t=null,size:s="row",name:i=null}={}){let l=i??k(e),d=Array.from(String(l).replace(/^@/,""))[0]?.toLocaleUpperCase()||"?",u=t?Y([t],{alt:"",initials:d}):"";return`<span class="friends-face friends-face-${s}" aria-hidden="true">${u||`<span>${n(d)}</span>`}</span>`}function be({label:e,count:t}){let s=j(t);return`<button class="chat-icon-button friends-header-button" type="button" data-open-friends aria-label="${r(e)}" title="${r(a.addFriendsHint)}">
        <span class="nav-icon-wrap">${p("person-badge-plus")}<span class="tab-badge friends-header-badge${s?"":" hidden"}" data-friends-badge aria-hidden="true">${n(s)}</span></span>
    </button>`}function N(e,{personId:t,act:s="data-friends-act",busy:i=!1}={}){if(!e||e.kind==="none")return"";if(i)return`<span class="friends-pill friends-pill-busy" role="status" aria-label="${r(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></span>`;let l=r(t);switch(e.kind){case"follow":return`<button class="friends-pill friends-pill-follow" type="button" ${s}="follow" data-person-id="${l}" aria-label="${r(e.ariaLabel)}"${e.disabled?` disabled aria-description="${r(e.ariaValue||"")}"`:""}>${p("person-badge-plus")}<span>${n(e.label)}</span></button>`;case"follow_back":return`<button class="friends-pill friends-pill-accept" type="button" ${s}="follow-back" data-person-id="${l}" aria-label="${r(e.ariaLabel)}">${p("check")}<span>${n(e.label)}</span></button>`;default:return`<span class="friends-pill friends-pill-quiet">${n(e.label)}</span>`}}function $e(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-action="close" aria-label="Back" data-focus-on-open>${p("back")}</button>
        <h1 id="friendsScreenTitle">${n(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page">
        <label class="friends-search"><span aria-hidden="true">${p("search")}</span><input type="search" data-friends-search placeholder="${r(a.searchPrompt)}" aria-label="${r(a.searchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-segments" role="tablist" aria-label="${r(a.title)}" data-friends-segments></div>
        <div class="friends-notices" data-friends-notices></div>
        <div class="friends-content" data-friends-content aria-live="polite"></div>
    </div>`}function he({segment:e,showsSuggested:t}){let s=(i,l)=>`<button class="friends-segment${e===i?" is-selected":""}" type="button" role="tab" aria-selected="${e===i}" data-friends-segment="${i}">${n(l)}</button>`;return s("friends",a.friendsSegment)+(t?s("suggested",a.suggestedSegment):"")}function me({limit:e,error:t}){let s=e?`<p class="friends-limit" data-friends-limit>${p("clock")}<span>${n(e)}</span></p>`:"",i=t&&t!==e?`<button class="friends-error" type="button" data-friends-action="dismiss-error" aria-description="${r(a.dismissesMessage)}"><span class="friends-error-mark" aria-hidden="true">!</span><span>${n(t)}</span>${p("close")}</button>`:"";return s+i}function F(){return`<div class="friends-loading" role="status" aria-label="${r(a.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`}function I({icon:e,title:t,detail:s=null,retry:i=!1}){return`<div class="friends-empty-card">
        <span class="friends-empty-icon" aria-hidden="true">${p(e)}</span>
        <strong>${n(t)}</strong>
        ${s?`<p>${n(s)}</p>`:""}
        ${i?`<button class="secondary-button friends-retry" type="button" data-friends-action="retry">${n(a.tryAgain)}</button>`:""}
    </div>`}function R(e,t=null,{red:s=!1,label:i=null}={}){let l=t==null?"":s?`<span class="tab-badge friends-count-badge" aria-hidden="true">${n(j(t))}</span>`:`<span class="friends-count-plain" aria-hidden="true">${n(String(t))}</span>`;return`<h2 class="friends-section-title"${i?` aria-label="${r(i)}"`:""}>${n(e)}${l}</h2>`}function ne(e){return e.length?`<div class="friends-warning" role="note">${e.map(t=>`<p>${n(t)}</p>`).join("")}</div>`:""}function se(e,{face:t,busy:s=!1,now:i=new Date}){let l=r(e.user_id),d=K(e),u=V(e),c=u&&e.latest_message_at?G(e.latest_message_at,i):null;return`<article class="friends-card friends-request" data-friends-request="${l}">
        <button class="friends-request-person" type="button" data-friends-person="${l}" aria-description="${r(a.opensTheirProfile)}">
            ${x(e,{url:t,size:"large",name:d})}
            <span class="friends-person-text">
                <strong class="friends-name">${n(d)}</strong>
                ${J(e).map(f=>`<small>${n(f)}</small>`).join("")}
                ${u?`<span class="friends-preview"><span class="friends-preview-text">${n(u)}</span>${c?`<span class="friends-preview-time"> · ${n(c)}</span>`:""}</span>`:""}
            </span>
        </button>
        ${ne(T(e))}
        <div class="friends-request-actions">
            <button class="friends-decision friends-decision-remove" type="button" data-friends-act="remove-request" data-person-id="${l}" aria-label="${r(`${a.remove} ${d}`)}" ${s?"disabled":""}>${n(a.remove)}</button>
            <button class="friends-decision friends-decision-accept" type="button" data-friends-act="follow-back" data-person-id="${l}" aria-label="${r(`${a.followBack} ${d}`)}" ${s?'disabled aria-busy="true"':""}>${s?'<span class="friends-spinner" aria-hidden="true"></span>':n(a.followBack)}</button>
            <button class="friends-more" type="button" data-friends-act="more" data-person-id="${l}" aria-label="${r(a.moreFor(d))}">${p("more")}</button>
        </div>
    </article>`}function ke({cards:e,expanded:t,faceOf:s,busyOf:i,now:l}){let d=ee(e.length,t);return d.shown?`<section class="friends-section friends-requests" aria-label="${r(a.requestsTitle)}">
        ${R(a.requestsTitle,e.length,{red:!0,label:a.requestsLabel(e.length)})}
        ${e.slice(0,d.shown).map(u=>se(u,{face:s(u),busy:i(u),now:l})).join("")}
        ${d.seeAll?`<button class="friends-card friends-see-all" type="button" data-friends-action="see-all"><span>${n(a.seeAll(d.seeAll))}</span>${p("down")}</button>`:""}
    </section>`:""}function ge({total:e,faces:t}){let s=Q(e);return`<button class="friends-card friends-link-row" type="button" data-friends-action="open-list" aria-label="${r(a.yourFriendsLabel(s))}" aria-description="${r(a.opensFriendsList)}">
        <span class="friends-faces" aria-hidden="true">${t.map(({person:i,url:l})=>x(i,{url:l,size:"stack"})).join("")}</span>
        <span class="friends-person-text"><strong>${n(a.yourFriends)}</strong><small>${n(s)}</small></span>
        <span class="friends-chevron" aria-hidden="true">${p("next")}</span>
    </button>`}function z(e,{face:t,subtitle:s=null,trailing:i="",opens:l=!0,extraClass:d=""}){let u=r(e.user_id),c=k(e),f=s??S(e)??(String(e.school_name||"").trim()||null),b=`${x(e,{url:t})}<span class="friends-person-text"><strong class="friends-name">${n(c)}</strong>${f?`<small>${n(f)}</small>`:""}</span>`;return`<div class="friends-card friends-row ${d}" data-friends-row="${u}">
        ${l?`<button class="friends-row-person" type="button" data-friends-person="${u}" aria-description="${r(a.opensTheirProfile)}">${b}</button>`:`<span class="friends-row-person">${b}</span>`}
        <span class="friends-row-trailing">${i}</span>
    </div>`}function ye({people:e,faceOf:t}){return e.length?`<section class="friends-section friends-sent" aria-label="${r(`${a.sentRequestsTitle}, ${e.length}`)}">
        ${R(a.sentRequestsTitle,e.length)}
        ${e.map(s=>z(s,{face:t(s),trailing:`<span class="friends-pill friends-pill-quiet">${n(a.requested)}</span>`})).join("")}
    </section>`:""}function we(e,{face:t,pill:s,busy:i}){let l=r(e.user_id),d=k(e),u=X(e),c=O(e.mutual_count),f=String(e.school_name||"").trim();return`<div class="friends-card friends-row friends-suggestion" data-friends-row="${l}">
        <button class="friends-row-person" type="button" data-friends-person="${l}" aria-description="${r(a.opensTheirProfile)}">
            ${x(e,{url:t})}
            <span class="friends-person-text">
                <strong class="friends-name">${n(d)}</strong>
                ${u?`<small>${n(u)}</small>`:""}
                ${c?`<small class="friends-mutual">${n(c)}</small>`:""}
                ${f?`<small class="friends-school">${n(f)}</small>`:""}
            </span>
        </button>
        <span class="friends-row-trailing">
            ${N(s,{personId:e.user_id,busy:i})}
            ${i?"":`<button class="friends-dismiss" type="button" data-friends-act="dismiss" data-person-id="${l}" aria-label="${r(a.hideSuggestion(d))}">${p("close")}</button>`}
        </span>
    </div>`}function re(e,{face:t,busy:s,opening:i}){let l=k(e),d=r(e.user_id),u=`<button class="friends-pill friends-pill-chat" type="button" data-friends-act="chat" data-person-id="${d}" aria-label="${r(a.chatWith(l))}" ${i?'disabled aria-busy="true"':""}>${i?'<span class="friends-spinner" aria-hidden="true"></span>':`${p("chat")}<span>${n(a.chat)}</span>`}</button>`,c=s?'<span class="friends-spinner" aria-hidden="true"></span>':`<button class="friends-more" type="button" data-friends-act="more" data-person-id="${d}" aria-label="${r(a.moreFor(l))}">${p("more")}</button>`;return z(e,{face:t,trailing:u+c})}function ve({friends:e,people:t,loading:s,query:i,usernameNotFound:l,faceOf:d,pillOf:u,busyOf:c,openingId:f}){let b="";return e.length&&(b+=R(a.friendsSection),b+=e.map($=>re($,{face:d($),busy:c($),opening:f!=null&&String(f)===String($.user_id)})).join("")),t.length&&(b+=R(a.peopleSection),b+=t.map($=>z($,{face:d($),trailing:N(u($),{personId:$.user_id,busy:c($)})})).join("")),!e.length&&!t.length&&(b+=s?F():I({icon:"search",title:a.noMatches,detail:l?a.usernameNotFound(l):a.noFriendsMatch(i)})),`<div class="friends-search-results">${b}</div>`}function qe(){return`<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-list-action="close" aria-label="Back" data-focus-on-open>${p("back")}</button>
        <h1>${n(a.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page friends-list-page">
        <div class="friends-segments friends-follow-tabs" role="tablist" aria-label="${r(a.title)}" data-friends-list-tabs hidden></div>
        <p class="friends-explainer" data-friends-list-explainer>${n(a.friendsExplainer)}</p>
        <label class="friends-search"><span aria-hidden="true">${p("search")}</span><input type="search" data-friends-list-search placeholder="${r(a.listSearchPrompt)}" aria-label="${r(a.listSearchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-notices" data-friends-list-notices></div>
        <div class="friends-content" data-friends-list-content aria-live="polite"></div>
    </div>`}function _e({cards:e,limit:t,error:s,faceOf:i,pillOf:l,busyOf:d}){let u=c=>{let f=r(c.user_id),[b,$]=Z(c),M=l(c);return`<article class="quick-add-card" data-quick-add-card="${f}">
            <button class="quick-add-person" type="button" data-quick-add-act="open" data-person-id="${f}" aria-description="${r(a.opensTheirProfile)}">
                ${x(c,{url:i(c),size:"quick"})}
                <strong class="friends-name">${n(q(c))}</strong>
                <small>${n(b)}</small>
                <small class="quick-add-second">${n($)}</small>
            </button>
            ${N(M,{personId:c.user_id,act:"data-quick-add-act",busy:d(c)})}
            <button class="quick-add-dismiss" type="button" data-quick-add-act="dismiss" data-person-id="${f}" aria-label="${r(a.hideSuggestion(k(c)))}">${p("close")}</button>
        </article>`};return`<header class="quick-add-header">
            <h2>${n(a.quickAdd)}</h2>
            <button class="quick-add-hide" type="button" data-quick-add-act="hide" aria-label="${r(a.hideQuickAdd)}" aria-description="${r(a.hidesForAWeek)}">${n(a.hide)}</button>
        </header>
        ${t?`<p class="quick-add-limit">${p("clock")}<span>${n(t)}</span></p>`:""}
        ${s?`<p class="quick-add-error" role="status">${n(s)}</p>`:""}
        <div class="quick-add-rail">
            ${e.map(u).join("")}
            <button class="quick-add-card quick-add-see-all" type="button" data-quick-add-act="see-all" aria-label="${r(a.seeAllSuggestions)}">
                <span class="quick-add-see-all-icon" aria-hidden="true">${p("group")}</span>
                <span>${n(a.seeAllShort)}</span>
            </button>
        </div>`}function xe({action:e,name:t,isPublic:s=!1,busy:i=!1,chatAvailable:l=!1,opening:d=!1,error:u=null}){let c=D(e,{isPublic:s}),f='<span class="friends-spinner" aria-hidden="true"></span>',b=u?`<p class="friend-profile-error" role="status">${n(u)}</p>`:"";switch(e){case"loading":return`<div class="friend-profile-actions"><span class="friend-profile-placeholder" role="status" aria-label="${r(a.loading)}">${f}</span></div>`;case"add":return`<div class="friend-profile-actions"><button class="primary-button friend-profile-button is-add" type="button" data-friend-profile-act="add" aria-label="${r(C(e,t,{isPublic:s}))}" ${i?'disabled aria-busy="true"':""}>${i?f:`${p(s?"plus":"person-badge-plus")}<span>${n(c)}</span>`}</button></div>${b}`;case"requested":case"following":return`<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="${e==="following"?"unfollow":"cancel"}" aria-description="${r(e==="following"?a.unfollow:a.cancelYourRequest)}" ${i?'disabled aria-busy="true"':""}>${i?f:`${p(e==="following"?"check":"clock")}<span>${n(c)}</span>`}</button></div>${b}`;case"accept":return`<div class="friend-profile-actions is-pair">
            <button class="secondary-button friend-profile-button is-remove" type="button" data-friend-profile-act="remove" aria-label="${r(a.removeLabel(t))}" ${i?"disabled":""}>${n(a.remove)}</button>
            <button class="primary-button friend-profile-button is-accept" type="button" data-friend-profile-act="accept" aria-label="${r(C(e,t))}" ${i?'disabled aria-busy="true"':""}>${i?f:`${p("check")}<span>${n(c)}</span>`}</button>
        </div>${b}`;case"friends":return`<div class="friend-profile-actions is-friends">
            <span class="friend-profile-badge">${p("check")}<span>${n(a.friendsBadge)}</span></span>
            ${l?`<button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="chat" aria-label="${r(a.chatWith(t))}" ${d?'disabled aria-busy="true"':""}>${d?f:`${p("chat")}<span>${n(a.chat)}</span>`}</button>`:""}
        </div>${b}`;case"unavailable":return`<div class="friend-profile-actions"><span class="friend-profile-button is-unavailable" aria-disabled="true">${n(c)}</span></div>`;default:return""}}function Me({tabs:e,selected:t}){return e.map(({tab:s,title:i})=>`<button class="friends-segment${s===t?" is-selected":""}" type="button" role="tab" aria-selected="${s===t}" data-friends-list-tab="${r(s)}">${n(i)}</button>`).join("")}function Le(e,{face:t,detail:s,label:i,busy:l,followBack:d}){let u=e.person,c=r(u.user_id),f=k(u),b=s??S(u)??(String(u.school_name||"").trim()||null),$=d?`<button class="friends-name-link" type="button" data-friends-list-act="follow-back" data-person-id="${c}" aria-label="${r(a.followBackLabel(f))}">· ${n(a.followBack)}</button>`:"",M=l?'<span class="friends-spinner" aria-hidden="true"></span>':i?`<button class="friends-pill friends-pill-quiet friends-pill-button" type="button" data-friends-list-act="row" data-person-id="${c}" aria-label="${r(`${i}, ${f}`)}">${n(i)}</button>`:"";return`<div class="friends-card friends-row friends-follow-row" data-friends-row="${c}" data-follow-kind="${r(e.kind)}">
        <button class="friends-row-person" type="button" data-friends-person="${c}" aria-description="${r(a.opensTheirProfile)}">${x(u,{url:t})}<span class="friends-person-text"><strong class="friends-name">${n(f)}</strong>${b?`<small>${n(b)}</small>`:""}</span></button>
        ${$?`<span class="friends-follow-back">${$}</span>`:""}
        <span class="friends-row-trailing">${M}</span>
    </div>`}function Se({phase:e,rows:t,empty:s,failedText:i,query:l,noMatchesText:d,rowOf:u,hasMore:c,moreFailed:f,loadingMore:b}){if(e==="loading"&&!t.length)return F();if(e==="failed"&&!t.length)return`<div class="friends-empty-card">
            <span class="friends-empty-icon" aria-hidden="true">${p("person")}</span>
            <strong>${n(i)}</strong>
            <button class="secondary-button friends-retry" type="button" data-friends-list-action="retry">${n(a.tryAgain)}</button>
        </div>`;if(!t.length)return l&&c&&!f?F():I(l?{icon:"search",title:a.noMatches,detail:d}:s);let $=c&&!l?b?F():f?`<p class="friends-more-failed">${n(a.loadMoreFailed)} <button class="friends-link-button" type="button" data-friends-list-action="more">${n(a.tryAgain)}</button></p>`:'<div class="friends-sentinel" data-friends-list-sentinel aria-hidden="true"></div>':"";return`<div class="friends-list friends-follows-list">${t.map(u).join("")}</div>${$}`}export{de as a,n as b,x as c,be as d,$e as e,he as f,me as g,F as h,I as i,se as j,ke as k,ge as l,ye as m,we as n,ve as o,qe as p,_e as q,xe as r,Me as s,Le as t,Se as u};
//# sourceMappingURL=chunk-ILIBLHIW.js.map
