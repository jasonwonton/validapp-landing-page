import{c as S}from"./chunk-P7J3VSCS.js";import"./chunk-3IFUP662.js";import{a as q,b as E}from"./chunk-OKP2I6QJ.js";import{r as i,s as T,t as C}from"./chunk-MKSJ4AQA.js";import{d as L}from"./chunk-LU2DW65U.js";import{d as m}from"./chunk-ZYLTTXVV.js";import{n as _}from"./chunk-PPVZEIES.js";import"./chunk-QRSTMIEO.js";import"./chunk-VZ7JOUDD.js";import"./chunk-3ANLFJ5F.js";async function z({identity:r,setupAPI:f,screens:u,screen:a,whenHidden:k,current:x}){let h="@"+i(r.username),d=new Map,g=new Set,c=null,s=!1,l=null,n=()=>x()&&a.isConnected&&!a.classList.contains("hidden");a.innerHTML=`<header class="fy-screen-bar">
            <button type="button" class="fy-setup-text-button" data-done data-focus-on-open>Done</button>
        </header>
        <div class="fy-follows-body fy-find-body">
            <div class="fy-manage-head">
                <h2 class="fy-setup-title">Find friends</h2>
                <p class="fy-setup-detail">Optional. Choose who to follow as ${h}. Only friends who chose to be suggested appear here. They’ll see ${h} in their followers and may guess it’s you.</p>
            </div>
            <div data-consent></div>
            <h3>Friends on For You</h3>
            <div data-suggestions aria-live="polite"></div>
        </div>`;let F=a.querySelector("[data-suggestions]");function p(){if(!n())return;let e=Array.from(d.values(),t=>{let w=t.following?"following":t.requested?"requested":"follow",$=q[w];return`<li class="fy-setup-card fy-blocks-row">
                <span class="fy-setup-avatar" data-size="44" aria-hidden="true">${T.person}</span>
                <span class="fy-manage-link-text">
                    <span class="fy-find-user"><b>@${i(t.username)}</b>${t.creator_badge?C:""}</span>
                    ${t.friend_first_name?`<small>Your friend ${i(t.friend_first_name)}</small>`:""}
                </span>
                <button type="button" class="fy-follows-action${w==="follow"?" is-primary":""}" data-friend="${i(t.id)}"
                    aria-label="${i($)} @${i(t.username)}" data-haptic="manual"${s?" disabled":""}>${i($)}</button>
            </li>`}),o=l?L(l,{actionLabel:"Try again",action:"retry"}):s?'<div class="fy-setup-loading" aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>':c?'<button class="fy-setup-secondary" data-more type="button">Load more</button>':e.length?"":'<p class="fy-setup-detail">No suggestions yet. You can come back to this from For You profiles.</p>';F.innerHTML=`<ul class="fy-follows-list">${e.join("")}</ul>${o}`}async function b(){let e=await f.selection();return n()?_(e)&&e.identity_id===r.id?!0:(u.closeScreen(a),!1):!1}async function y(e=!1){if(!(s||!n())){s=!0,l=null,e&&(d.clear(),g.clear(),c=null),p();try{if(!await b())return;let o=await f.friendSuggestions(r.id,c);for(let t of o.suggestions)t.id&&t.username&&!d.has(t.id)&&d.set(t.id,t);g.add(c),c=o.next_cursor&&!g.has(o.next_cursor)?o.next_cursor:null}catch{l="Couldn't load suggestions. Try again."}finally{s=!1,p()}}}async function O(e){if(!e||!n()||s)return;let o=e.following||e.requested;s=!0,l=null;try{if(o&&!await E(e,e.requested)||!n()||(p(),!await b()))return;let t=o?await f.unfollow(e.id,r.id):await f.follow(e.id,r.id);if(!n())return;e.following=!!t?.following,e.requested=!!t?.requested,u.followChanged(e.id,e),window.ValidPreferences?.haptic?.(e.following?"success":"selection")}catch(t){t?.status===404?(d.delete(e.id),l="This profile isn't available anymore."):l="Couldn't confirm that follow. Try again."}finally{s=!1,p()}}a.addEventListener("click",e=>{if(e.target.closest("[data-done]"))return u.closeScreen(a);if(e.target.closest("[data-more]"))return void y();if(e.target.closest("[data-setup=retry]"))return void y(!0);let o=e.target.closest("[data-friend]");o&&O(d.get(o.dataset.friend))});let v=()=>{n()?u.closeScreen(a):a.classList.add("hidden")};globalThis.addEventListener(m,v),u.openScreen(a);let M=k(a);a.querySelector("[data-consent]").replaceWith(S(r,f,n)),y(),await M,globalThis.removeEventListener(m,v),a.remove()}export{z as showSuggestions};
//# sourceMappingURL=chunk-RK6TUKZI.js.map
