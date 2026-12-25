import{e as S,f as P}from"./chunk-GCLZOPDU.js";import{a as s,e as y,f as h,h as w,i as _,k as b,l as $,m as M,o as x}from"./chunk-ZI7NH746.js";import{a as k}from"./chunk-6B4EHLGH.js";var i=a=>String(a??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t]),o=a=>k(a,"fy-icon"),d={repost:o("repost"),filters:o("filters"),heart:o("heart-filled"),comment:o("bubble-dots"),share:o("share"),more:o("more"),play:o("play"),muted:o("speaker-off"),plus:o("plus"),check:o("check"),person:o("person-circle-filled"),close:o("close"),back:o("back"),eye:o("eye"),flag:o("flag"),heartSlash:o("heart-slash"),hand:o("hand"),handFilled:o("hand-filled"),grid:o("grid"),stack:o("stack"),music:o("music"),seal:o("seal-check"),bell:o("bell"),bellFill:o("bell-filled"),wifiOff:o("wifi-alert"),clock:o("clock-back"),search:o("search"),personMinus:o("person-badge-minus"),lock:o("lock-filled")},O=`<span class="fy-creator-star" role="img" aria-label="Verified">${d.seal}</span>`,A='<span class="fy-c-school-mark" role="img" aria-label="School email verified"><svg class="fy-icon" viewBox="0 0 25 20" aria-hidden="true" focusable="false"><path d="M12.5 4Q7.5 .4 1.5 2V16Q7.5 14.4 12.5 18ZM12.5 4Q17.5 .4 23.5 2V16Q17.5 14.4 12.5 18Z" fill="var(--fy-c-school-pages)" stroke="var(--dark-teal)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><path d="M15 10 17.25 12 21.25 7.2" fill="none" stroke="var(--dark-teal)" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';function G({target:a}){a.matches("img[data-fy-avatar]")&&a.complete&&!a.naturalWidth&&(a.outerHTML=d.person)}function B(a,t){let e=S(a);return e?`<valid-photo ${t} aria-hidden="true" ${e.name}="${i(e.value)}"></valid-photo>`:`<span ${t} aria-hidden="true">${d.person}</span>`}P(d.person);var m=(a,{size:t="rail",className:e=""}={})=>B(a,`class="fy-avatar fy-avatar-${t} ${e}"`);function N(a,t,{tags:e=!0}={}){let n=new Set((e?t?.hashtags||[]:[]).map(r=>String(r).replace(/^#/,"").toLowerCase())),c=new Map((t?.caption_mentions||[]).filter(r=>r?.username&&r.identity_id).map(r=>[String(r.username).toLowerCase(),r.identity_id]));return String(a).split(/(#[\p{L}\p{N}_]+|@[A-Za-z0-9._]{0,29}[A-Za-z0-9_])/u).map(r=>{if(r.startsWith("#")&&n.has(r.slice(1).toLowerCase()))return`<button class="fy-caption-link is-tag" type="button" data-fy-tag="${i(r.slice(1).toLowerCase())}">${i(r)}</button>`;let f=r.startsWith("@")?c.get(r.slice(1).toLowerCase()):null;return f?`<button class="fy-caption-link" type="button" data-fy-caption-mention="${i(f)}">${i(r)}</button>`:i(r)}).join("")}function F(a){let[t,e,...n]=a.split(`

`).map(r=>r.trim());if(!e||n.length||!t.endsWith("..."))return a;let c=t.slice(0,-3).trim();return c&&e.startsWith(c)&&e.length>c.length?e:a}function R(a){let t=a.sound?"":String(a.music_credit?.title||"").trim(),e=String(a.music_credit?.artist||"").trim();return t&&(e?`${t} – ${e}`:t)}function J(a,t,e){return e&&t?.camera_filter_made_with_enabled===!0&&t.camera_filter_directory_enabled===!0&&t.enable_web_make_a_filter===!0&&a.made_with?.filter_id&&a.made_with.name?a.made_with:null}var V=a=>`<button class="fy-made-with" type="button" data-fy-action="made-with" data-haptic="manual" aria-description="Puts this filter on in your camera"><span class="fy-made-with-art">${d.filters}</span><span>${i(a)}</span></button>`;function j(a,{tags:t=!0,likes:e=null,madeWith:n=null,open:c=!1}={}){let r=F(String(a.caption||"").trim()),f=R(a),l=n&&`Made with ${n.name}`,u=[f&&{line:`♫ ${f}`,markup:`<p class="fy-music" aria-label="Music: ${i(f)}">♫ ${i(f)}</p>`},l&&{line:l,markup:V(l)},e&&{line:b(e.friends,e.total),markup:Z(e)}].filter(Boolean);return!r&&!u.length?"":`<div class="fy-caption${c?" is-open":""}" data-fy-caption>
        <button class="fy-caption-toggle" type="button" data-fy-action="caption" data-haptic="manual" aria-label="${c?s.collapseCaption:s.showCaption}"${u.length?"":" hidden"}></button>
        <p class="fy-caption-text${r?"":" is-stand-in"}" data-fy-caption-text>${r?N(r,a,{tags:t}):i(u[0].line)}${r&&u.length?'<span class="fy-caption-more"> …</span>':""}</p>
        ${u.length?`<div class="fy-caption-extras">${u.map(({markup:p})=>p).join("")}</div>`:""}
    </div>`}function W(a){let t=String(a?.title||"").trim()||"original sound";return a?.owner_username?`${t} · @${a.owner_username}`:t}function Y(a,{watchOnly:t=!1}={}){let e=!!a.liked_by_me,n=M(a),c=t?s.likes:e?s.unlike:s.like;return`<button class="fy-rail-button fy-like${e?" is-liked":""}" type="button" data-fy-action="like" data-haptic="manual" aria-pressed="${e}" aria-label="${c}" aria-description="${i(h(n,"like"))}"${t?" disabled":""}>${d.heart}<span class="fy-rail-count"><span data-fy-like-count>${y(n)}</span></span></button>`}function z(a){let t=x(a);return t?`<button class="fy-follow-badge${t.state==="requested"?" is-requested":""}" type="button" data-fy-action="follow" aria-label="${i(t.label)}">${t.state==="requested"?d.check:d.plus}</button>`:""}function H(a){let t=n=>Number.isFinite(n?.width)&&n.width>0&&Number.isFinite(n.height)&&n.height>0,e=t(a)?a:a.variants?.find(t);return!!e&&e.height/e.width>=1.6}var q=2;function Q(a){if($(a)){let n=a.media[0];return`<div class="fy-media fy-media-video${H(n)?" is-fill":""}" data-fy-media>
            <img class="fy-poster" data-fy-poster data-src="${i(n.thumbnail_url||"")}" alt="" decoding="async" width="${Number(n.width)||720}" height="${Number(n.height)||1280}">
        </div>`}let t=a.media||[],e=t.length>1?`<span class="fy-counter" data-fy-counter aria-label="Photo 1 of ${t.length}">1/${t.length}</span>`:"";return`<div class="fy-media fy-media-photos" data-fy-media>
        <div class="fy-carousel" data-fy-carousel>${t.map((n,c)=>`<div class="fy-photo-frame"><img class="fy-photo" data-fy-photo="${c}" ${c<q?`data-src="${i(n.url||n.thumbnail_url||"")}"`:"data-fy-later"} alt="" decoding="async" width="${Number(n.width)||720}" height="${Number(n.height)||960}"></div>`).join("")}</div>
        ${e}
    </div>`}function Z({friends:a,total:t}){return`<button class="fy-liked-by" type="button" data-fy-action="friends-liked" data-haptic="light" aria-haspopup="dialog"
        aria-label="${i(b(a,t,!0))}" aria-description="Shows the friends who liked it"><span class="fy-liker-faces">${a.map(e=>m(e,{size:"liker"})).join("")}</span>${d.heart}<span>${i(b(a,t))}</span></button>`}function X(a,{watchOnlyLine:t=null,canFollow:e=!0,discover:n=!0,likes:c=null,madeWith:r=null,covered:f=!1}={}){if(f)return`<article class="fy-page" data-fy-page="${i(a.id)}" aria-roledescription="post" aria-label="Post"><div class="fy-media" data-fy-media data-fy-covered></div></article>`;let l=a.owner||{},u=w(l),p=l.is_mine?null:_(a.feed_source),g=a.kind==="carousel"?(a.media||[]).length:0,C=g>1&&g<=10?`<span class="fy-dots" data-fy-dots aria-hidden="true">${a.media.map((K,L)=>`<i${L===0?' class="is-current"':""}></i>`).join("")}</span>`:"",v=l.user_id&&(l.identity_kind==="alt"||l.identity_kind==="main"&&!l.is_mine),T=l.identity_kind==="alt"?`Open @${l.username||"For You"} profile${l.creator_badge?", Verified":""}`:u;return`<article class="fy-page" data-fy-page="${i(a.id)}" aria-roledescription="post" aria-label="${i(u?`Post by ${u}`:"Post")}">
        ${Q(a)}
        <div class="fy-scrim" aria-hidden="true"></div>
        <button class="fy-tap" type="button" data-fy-tap data-haptic="manual" aria-label="${$(a)?"Video":"Photos"}"></button>
        <span class="fy-sound-hint" data-fy-sound-hint>${d.muted}<span>${s.soundFailed}</span></span>
        <span class="fy-paused" data-fy-paused aria-label="${s.videoPaused}" role="img" hidden>${d.play}</span>
        <p class="fy-pill" data-fy-pill role="status" hidden></p>
        <div class="fy-info">
            <button class="fy-repost-retry" type="button" data-fy-action="retry-repost" hidden><span role="alert"></span> <strong>${s.retryRepost}</strong></button>
            ${C}
            <div class="fy-owner-row">
                ${v?`<button class="fy-owner" type="button" data-fy-action="profile">${i(u)}</button>`:`<span class="fy-owner">${i(u)}</span>`}
                ${l.identity_kind==="alt"&&l.creator_badge?O:""}${l.identity_kind==="alt"&&l.school_email_verified?A:""}
                ${p?`<span class="fy-relation">${i(p)}</span>`:""}
            </div>
            ${a.camera_challenge?.game&&!t?"<div data-fy-challenge hidden></div>":""}
            ${j(a,{tags:n,likes:c,madeWith:r})}
            ${t?`<p class="fy-watch-only">${d.eye}<span>${i(t)}</span></p>`:""}
        </div>
        <div class="fy-rail">
            <div class="fy-rail-avatar">
                ${v?`<button class="fy-avatar-button" type="button" data-fy-action="profile" aria-label="${i(T)}">${m(l)}</button>`:m(l)}
                <span data-fy-follow-slot>${e?z(a):""}</span>
            </div>
            ${Y(a,{watchOnly:!!t})}
            <button class="fy-rail-button" type="button" data-fy-action="comments" aria-label="${s.comments}" aria-description="${i(h(a.counts?.comments,"comment"))}">${d.comment}<span class="fy-rail-count">${y(a.counts?.comments)}</span></button>
            <button class="fy-rail-button fy-repost" type="button" data-fy-action="repost" hidden>${d.repost}<span class="fy-rail-count"></span></button>
            <button class="fy-rail-button fy-share" type="button" data-fy-action="share" aria-label="${s.share}" aria-description="${i(h(a.counts?.shares,"share"))}">${d.share}<span class="fy-rail-count">${Number(a.counts?.shares)>0?y(a.counts.shares):s.share}</span></button>
            ${l.is_mine?`<button class="fy-rail-button" type="button" data-fy-action="options" aria-label="Post options">${d.more}</button>`:""}
            ${n&&a.sound?.id?`<button class="fy-sound-disc" type="button" data-fy-action="sound" aria-label="${i(`Sound: ${W(a.sound)}`)}"><span class="fy-sound-disc-art">${a.sound.artwork_url?`<img src="${i(a.sound.artwork_url)}" alt="" decoding="async" loading="lazy">`:d.music}</span></button>`:""}
        </div>
        ${$(a)?`
            <button type="button" data-fy-speed data-haptic="manual">Play at double speed</button>
            <span class="fy-2x" aria-hidden="true">2×</span>
            <div class="fy-progress" role="slider" tabindex="0" aria-label="Video position" aria-valuemin="0" aria-valuenow="0">
                <span data-fy-progress></span>
                <div class="fy-seek-time" aria-hidden="true"><small></small><b></b></div>
            </div>`:""}
        <span class="fy-burst" data-fy-burst aria-hidden="true"></span>
    </article>`}function aa(a,{watchOnly:t=!1}={}){if(a==="loading")return`<div class="fy-state fy-state-loading" role="status"><span class="fy-spinner" aria-hidden="true"></span><span class="visually-hidden">${s.loadingPosts}</span></div>`;let e=a==="failed",n=e?s.failedTitle:a==="pending"?s.pendingTitle:s.emptyTitle,c=e?s.failedMessage:a==="pending"?s.pendingMessage:t?s.emptyMessageWatchOnly:s.emptyMessage,r=e||a==="pending"?s.tryAgain:s.refresh;return`<div class="fy-state fy-state-card" role="status">
        <div class="fy-empty-card">
            <span class="fy-empty-icon" aria-hidden="true">${e?d.wifiOff:o("play-box-line")}</span>
            <h2>${i(n)}</h2>
            <p>${i(c)}</p>
            <button class="fy-state-button" type="button" data-fy-action="reload">${i(r)}</button>
        </div>
    </div>`}function ta(a){if(a==="follow-suggest")return`<section class="fy-page fy-suggest" data-fy-card="${a}" aria-labelledby="fySuggestTitle">
        <div class="fy-suggest-card">
            <h2 id="fySuggestTitle">People to follow</h2>
            <div class="fy-suggest-list" data-fy-suggest-list></div>
            <button class="fy-suggest-dismiss" type="button" data-fy-suggest-dismiss>Don’t show again</button>
        </div>
        <button type="button" data-fy-continue hidden></button>
    </section>`;let t=a==="caught-up",e=o("star-filled");return`<section class="fy-page fy-feed-card" data-fy-card="${a}">
        <div class="fy-feed-message">
            ${t?d.seal:e}
            <h2>${t?"You're all caught up 🎉":"You've seen everything new"}</h2>
            <p>${t?"You've seen what's new from your school and friends. Here's what's popular on Valid.":"Here are some favorites while you wait."}</p>
        </div>
        <button type="button" data-fy-continue>${o("chevron-up")}Keep watching</button>
    </section>`}function ea({failed:a=!1,hasMore:t=!1,loading:e=!1}={}){let n=a?s.endFailedTitle:t?s.pendingTitle:s.endTitle,c=a?s.failedMessage:t?s.pendingMessage:s.endMessage;return`<section class="fy-page fy-end" data-fy-end aria-label="${i(n)}">
        <div class="fy-end-inner">
            <span class="fy-end-icon" aria-hidden="true">${a?d.wifiOff:o("checkmark-circle")}</span>
            <h2>${i(n)}</h2>
            <p>${i(c)}</p>
            ${e?`<span class="fy-spinner" role="status" aria-label="${s.loadingMore}"></span>`:`<button class="fy-state-button" type="button" data-fy-action="${t||a?"more-posts":"reload"}">${t||a?s.tryAgain:s.refresh}</button>`}
        </div>
    </section>`}function na(a,{slots:t=!0}={}){let e=n=>`<div class="fy-header-${n}"${t?` data-fy-header-${n}`:' aria-hidden="true"'}></div>`;return`<div class="fy-header-row">${e("start")}${I(a)}${e("end")}</div>`}function I(a){let t=(e,n)=>`<button class="fy-mode${a===e?" is-selected":""}" type="button" data-haptic="selection" data-fy-mode="${e}" aria-pressed="${a===e}">${n}${e==="feed"?'<span class="fy-mode-badge" data-fy-feed-badge></span>':""}</button>`;return`<div class="fy-mode-switch" role="group" aria-label="${s.forYou} or ${s.feed}">${t("for-you",s.forYou)}${t("feed",s.feed)}</div>`}export{i as a,d as b,O as c,A as d,G as e,B as f,m as g,J as h,j as i,z as j,X as k,aa as l,ta as m,ea as n,na as o};
//# sourceMappingURL=chunk-JLCR6F4P.js.map
