import{h as x,i as S}from"./chunk-YE4U72OO.js";import{a as s,e as f,f as p,h as k,i as w,k as h,l as y,m as _,o as M}from"./chunk-IO3VQPKV.js";import{a as v}from"./chunk-6B4EHLGH.js";var i=a=>String(a??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t]),o=a=>v(a,"fy-icon"),l={repost:o("repost"),heart:o("heart-filled"),comment:o("bubble-dots"),share:o("share"),more:o("more"),play:o("play"),muted:o("speaker-off"),plus:o("plus"),check:o("check"),person:o("person-circle-filled"),close:o("close"),back:o("back"),eye:o("eye"),flag:o("flag"),heartSlash:o("heart-slash"),hand:o("hand"),handFilled:o("hand-filled"),grid:o("grid"),stack:o("stack"),music:o("music"),seal:o("seal-check"),bell:o("bell"),bellFill:o("bell-filled"),wifiOff:o("wifi-alert"),clock:o("clock-back"),search:o("search"),personMinus:o("person-badge-minus"),lock:o("lock-filled")},L=`<span class="fy-creator-star" role="img" aria-label="Verified">${l.seal}</span>`,O='<span class="fy-c-school-mark" role="img" aria-label="School email verified"><svg class="fy-icon" viewBox="0 0 25 20" aria-hidden="true" focusable="false"><path d="M12.5 4Q7.5 .4 1.5 2V16Q7.5 14.4 12.5 18ZM12.5 4Q17.5 .4 23.5 2V16Q17.5 14.4 12.5 18Z" fill="var(--fy-c-school-pages)" stroke="var(--dark-teal)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><path d="M15 10 17.25 12 21.25 7.2" fill="none" stroke="var(--dark-teal)" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';function K({target:a}){a.matches("img[data-fy-avatar]")&&a.complete&&!a.naturalWidth&&(a.outerHTML=l.person)}function A(a,t){let e=x(a);return e?`<valid-photo ${t} aria-hidden="true" ${e.name}="${i(e.value)}"></valid-photo>`:`<span ${t} aria-hidden="true">${l.person}</span>`}S(l.person);var b=(a,{size:t="rail",className:e=""}={})=>A(a,`class="fy-avatar fy-avatar-${t} ${e}"`);function N(a,t,{tags:e=!0}={}){let n=new Set((e?t?.hashtags||[]:[]).map(r=>String(r).replace(/^#/,"").toLowerCase())),c=new Map((t?.caption_mentions||[]).filter(r=>r?.username&&r.identity_id).map(r=>[String(r.username).toLowerCase(),r.identity_id]));return String(a).split(/(#[\p{L}\p{N}_]+|@[A-Za-z0-9._]{0,29}[A-Za-z0-9_])/u).map(r=>{if(r.startsWith("#")&&n.has(r.slice(1).toLowerCase()))return`<button class="fy-caption-link is-tag" type="button" data-fy-tag="${i(r.slice(1).toLowerCase())}">${i(r)}</button>`;let d=r.startsWith("@")?c.get(r.slice(1).toLowerCase()):null;return d?`<button class="fy-caption-link" type="button" data-fy-caption-mention="${i(d)}">${i(r)}</button>`:i(r)}).join("")}function B(a,t){let e=String(a.caption||"").trim();return e?`<div class="fy-caption" data-fy-caption>
        <p class="fy-caption-text" data-fy-caption-text>${N(e,a,t)}</p>
        <button class="fy-caption-toggle" type="button" data-fy-action="caption" aria-label="${s.showCaption}" hidden>${s.more}</button>
    </div>`:""}function F(a){let t=String(a?.title||"").trim()||"original sound";return a?.owner_username?`${t} · @${a.owner_username}`:t}function R(a,{watchOnly:t=!1}={}){let e=!!a.liked_by_me,n=_(a),c=t?s.likes:e?s.unlike:s.like;return`<button class="fy-rail-button fy-like${e?" is-liked":""}" type="button" data-fy-action="like" data-haptic="manual" aria-pressed="${e}" aria-label="${c}" aria-description="${i(p(n,"like"))}"${t?" disabled":""}>${l.heart}<span class="fy-rail-count"><span data-fy-like-count>${f(n)}</span></span></button>`}function V(a){let t=M(a);return t?`<button class="fy-follow-badge${t.state==="requested"?" is-requested":""}" type="button" data-fy-action="follow" aria-label="${i(t.label)}">${t.state==="requested"?l.check:l.plus}</button>`:""}function Y(a){let t=n=>Number.isFinite(n?.width)&&n.width>0&&Number.isFinite(n.height)&&n.height>0,e=t(a)?a:a.variants?.find(t);return!!e&&e.height/e.width>=1.6}var j=2;function z(a){if(y(a)){let n=a.media[0];return`<div class="fy-media fy-media-video${Y(n)?" is-fill":""}" data-fy-media>
            <img class="fy-poster" data-fy-poster data-src="${i(n.thumbnail_url||"")}" alt="" decoding="async" width="${Number(n.width)||720}" height="${Number(n.height)||1280}">
        </div>`}let t=a.media||[],e=t.length>1?`<span class="fy-counter" data-fy-counter aria-label="Photo 1 of ${t.length}">1/${t.length}</span>`:"";return`<div class="fy-media fy-media-photos" data-fy-media>
        <div class="fy-carousel" data-fy-carousel>${t.map((n,c)=>`<div class="fy-photo-frame"><img class="fy-photo" data-fy-photo="${c}" ${c<j?`data-src="${i(n.url||n.thumbnail_url||"")}"`:"data-fy-later"} alt="" decoding="async" width="${Number(n.width)||720}" height="${Number(n.height)||960}"></div>`).join("")}</div>
        ${e}
    </div>`}function H(a){if(!a)return"";let{friends:t,total:e}=a;return`<button class="fy-liked-by" type="button" data-fy-action="friends-liked" data-haptic="light" aria-haspopup="dialog"
        aria-label="${i(h(t,e,!0))}" aria-description="Shows the friends who liked it"><span class="fy-liker-faces">${t.map(n=>b(n,{size:"liker"})).join("")}</span>${l.heart}<span>${i(h(t,e))}</span></button>`}function E(a,{watchOnlyLine:t=null,canFollow:e=!0,discover:n=!0,likes:c=null,covered:r=!1}={}){if(r)return`<article class="fy-page" data-fy-page="${i(a.id)}" aria-roledescription="post" aria-label="Post"><div class="fy-media" data-fy-media data-fy-covered></div></article>`;let d=a.owner||{},u=k(d),$=d.is_mine?null:w(a.feed_source),m=a.kind==="carousel"?(a.media||[]).length:0,P=m>1&&m<=10?`<span class="fy-dots" data-fy-dots aria-hidden="true">${a.media.map((Q,C)=>`<i${C===0?' class="is-current"':""}></i>`).join("")}</span>`:"",g=d.user_id&&(d.identity_kind==="alt"||d.identity_kind==="main"&&!d.is_mine),T=d.identity_kind==="alt"?`Open @${d.username||"For You"} profile${d.creator_badge?", Verified":""}`:u;return`<article class="fy-page" data-fy-page="${i(a.id)}" aria-roledescription="post" aria-label="${i(u?`Post by ${u}`:"Post")}">
        ${z(a)}
        <div class="fy-scrim" aria-hidden="true"></div>
        <button class="fy-tap" type="button" data-fy-tap data-haptic="manual" aria-label="${y(a)?"Video":"Photos"}"></button>
        <span class="fy-sound-hint" data-fy-sound-hint>${l.muted}<span>${s.soundFailed}</span></span>
        <span class="fy-paused" data-fy-paused aria-label="${s.videoPaused}" role="img" hidden>${l.play}</span>
        <p class="fy-pill" data-fy-pill role="status" hidden></p>
        <div class="fy-info">
            <button class="fy-repost-retry" type="button" data-fy-action="retry-repost" hidden><span role="alert"></span> <strong>${s.retryRepost}</strong></button>
            ${P}
            ${H(c)}
            <div class="fy-owner-row">
                ${g?`<button class="fy-owner" type="button" data-fy-action="profile">${i(u)}</button>`:`<span class="fy-owner">${i(u)}</span>`}
                ${d.identity_kind==="alt"&&d.creator_badge?L:""}${d.identity_kind==="alt"&&d.school_email_verified?O:""}
                ${$?`<span class="fy-relation">${i($)}</span>`:""}
            </div>
            ${B(a,{tags:n})}
            ${a.music_credit?.title?`<p class="fy-music" aria-label="Music: ${i(a.music_credit.title)}${a.music_credit.artist?` – ${i(a.music_credit.artist)}`:""}">${l.music}${i(a.music_credit.title)}${a.music_credit.artist?` – ${i(a.music_credit.artist)}`:""}</p>`:""}
            ${t?`<p class="fy-watch-only">${l.eye}<span>${i(t)}</span></p>`:""}
        </div>
        <div class="fy-rail">
            <div class="fy-rail-avatar">
                ${g?`<button class="fy-avatar-button" type="button" data-fy-action="profile" aria-label="${i(T)}">${b(d)}</button>`:b(d)}
                <span data-fy-follow-slot>${e?V(a):""}</span>
            </div>
            ${R(a,{watchOnly:!!t})}
            <button class="fy-rail-button" type="button" data-fy-action="comments" aria-label="${s.comments}" aria-description="${i(p(a.counts?.comments,"comment"))}">${l.comment}<span class="fy-rail-count">${f(a.counts?.comments)}</span></button>
            <button class="fy-rail-button fy-repost" type="button" data-fy-action="repost" hidden>${l.repost}<span class="fy-rail-count"></span></button>
            <button class="fy-rail-button fy-share" type="button" data-fy-action="share" aria-label="${s.share}" aria-description="${i(p(a.counts?.shares,"share"))}">${l.share}<span class="fy-rail-count">${Number(a.counts?.shares)>0?f(a.counts.shares):s.share}</span></button>
            ${d.is_mine?`<button class="fy-rail-button" type="button" data-fy-action="options" aria-label="Post options">${l.more}</button>`:""}
            ${n&&a.sound?.id?`<button class="fy-sound-disc" type="button" data-fy-action="sound" aria-label="${i(`Sound: ${F(a.sound)}`)}"><span class="fy-sound-disc-art">${a.sound.artwork_url?`<img src="${i(a.sound.artwork_url)}" alt="" decoding="async" loading="lazy">`:l.music}</span></button>`:""}
        </div>
        ${y(a)?`
            <button type="button" data-fy-speed data-haptic="manual">Play at double speed</button>
            <span class="fy-2x" aria-hidden="true">2×</span>
            <div class="fy-progress" role="slider" tabindex="0" aria-label="Video position" aria-valuemin="0" aria-valuenow="0">
                <span data-fy-progress></span>
                <div class="fy-seek-time" aria-hidden="true"><small></small><b></b></div>
            </div>`:""}
        <span class="fy-burst" data-fy-burst aria-hidden="true"></span>
    </article>`}function D(a,{watchOnly:t=!1}={}){if(a==="loading")return`<div class="fy-state fy-state-loading" role="status"><span class="fy-spinner" aria-hidden="true"></span><span class="visually-hidden">${s.loadingPosts}</span></div>`;let e=a==="failed",n=e?s.failedTitle:a==="pending"?s.pendingTitle:s.emptyTitle,c=e?s.failedMessage:a==="pending"?s.pendingMessage:t?s.emptyMessageWatchOnly:s.emptyMessage,r=e||a==="pending"?s.tryAgain:s.refresh;return`<div class="fy-state fy-state-card" role="status">
        <div class="fy-empty-card">
            <span class="fy-empty-icon" aria-hidden="true">${e?l.wifiOff:o("play-box-line")}</span>
            <h2>${i(n)}</h2>
            <p>${i(c)}</p>
            <button class="fy-state-button" type="button" data-fy-action="reload">${i(r)}</button>
        </div>
    </div>`}function U(a){if(a==="follow-suggest")return`<section class="fy-page fy-suggest" data-fy-card="${a}" aria-labelledby="fySuggestTitle">
        <div class="fy-suggest-card">
            <h2 id="fySuggestTitle">People to follow</h2>
            <div class="fy-suggest-list" data-fy-suggest-list></div>
            <button class="fy-suggest-dismiss" type="button" data-fy-suggest-dismiss>Don’t show again</button>
        </div>
        <button type="button" data-fy-continue hidden></button>
    </section>`;let t=a==="caught-up",e=o("star-filled");return`<section class="fy-page fy-feed-card" data-fy-card="${a}">
        <div class="fy-feed-message">
            ${t?l.seal:e}
            <h2>${t?"You're all caught up 🎉":"You've seen everything new"}</h2>
            <p>${t?"You've seen what's new from your school and friends. Here's what's popular on Valid.":"Here are some favorites while you wait."}</p>
        </div>
        <button type="button" data-fy-continue>${o("chevron-up")}Keep watching</button>
    </section>`}function G({failed:a=!1,hasMore:t=!1,loading:e=!1}={}){let n=a?s.endFailedTitle:t?s.pendingTitle:s.endTitle,c=a?s.failedMessage:t?s.pendingMessage:s.endMessage;return`<section class="fy-page fy-end" data-fy-end aria-label="${i(n)}">
        <div class="fy-end-inner">
            <span class="fy-end-icon" aria-hidden="true">${a?l.wifiOff:o("checkmark-circle")}</span>
            <h2>${i(n)}</h2>
            <p>${i(c)}</p>
            ${e?`<span class="fy-spinner" role="status" aria-label="${s.loadingMore}"></span>`:`<button class="fy-state-button" type="button" data-fy-action="${t||a?"more-posts":"reload"}">${t||a?s.tryAgain:s.refresh}</button>`}
        </div>
    </section>`}function J(a,{slots:t=!0}={}){let e=n=>`<div class="fy-header-${n}"${t?` data-fy-header-${n}`:' aria-hidden="true"'}></div>`;return`<div class="fy-header-row">${e("start")}${q(a)}${e("end")}</div>`}function q(a){let t=(e,n)=>`<button class="fy-mode${a===e?" is-selected":""}" type="button" data-haptic="selection" data-fy-mode="${e}" aria-pressed="${a===e}">${n}${e==="feed"?'<span class="fy-mode-badge" data-fy-feed-badge></span>':""}</button>`;return`<div class="fy-mode-switch" role="group" aria-label="${s.forYou} or ${s.feed}">${t("for-you",s.forYou)}${t("feed",s.feed)}</div>`}export{i as a,l as b,L as c,O as d,K as e,A as f,b as g,V as h,H as i,E as j,D as k,U as l,G as m,J as n};
//# sourceMappingURL=chunk-ECTERUZY.js.map
