import test from "node:test";
import assert from "node:assert/strict";
import { actions, acceptedRoom, ownPhoto, storyTitle, safetyPeople, createPayload, selectionLimit, mergePage, schoolChoice, whenPayload, canShowHangout } from "../../app/plans/model.js";

test("no stale invite, passed invite, or expired plan can be accepted", () => {
    const pending = { viewer_role: "invitee", viewer_invite_state: "pending", status: "active" };
    assert.equal(actions(pending).answer, true);
    for (const change of [{viewer_invite_state:"left"}, {viewer_invite_state:"passed"}, {status:"expired"}, {status:"cancelled"}, {invite_expires_at:"2001-01-01T00:00:00Z"}]) {
        assert.equal(actions({...pending, ...change}).answer, false);
    }
    assert.equal(actions({status:"pending",viewer_role:"organizer"}).cancel,true);
    const joined = actions({status:"active",viewer_role:"member",viewer_invite_state:"accepted"});
    assert.equal(joined.leave,true);
    assert.equal(joined.cancel,false);
});

test("one group uses a single waiting slot, but the organizer and daily quota count", () => {
    const limits = {max_recipients:50,daily_invites_left:17,pending_asks_left:1};
    assert.equal(selectionLimit(limits),17);
    assert.equal(selectionLimit({...limits,spots_left:2}),2);
    assert.equal(selectionLimit({...limits,pending_asks_left:0}),0);
    assert.equal(selectionLimit({...limits,daily_invites_left:55}),49);
});

test("School sharing is opt-in and exact times are future times with a zone", () => {
    assert.equal(whenPayload("exact","2020-01-01T08:00"),null);
    const draft = {activity:"boba",kind:"this_weekend",picked:["f"],where:"  School  ",note:" ",open:true};
    const payload = createPayload(draft);
    assert.equal(payload.whos_down,true);
    assert.equal(payload.post_hangout_to_school,false);
    assert.equal(payload.where,"School");
    assert.equal(payload.note,null);
    assert.ok(payload.when.timezone);
    assert.equal(createPayload({...draft,open:false,school:true}).post_hangout_to_school,false);
    assert.equal(canShowHangout({plans_enabled:false,plans_hangout_enabled:true}),false);
});

test("pagination never merges member media into a School view", () => {
    const first = {view:"member", plan_id:"a", pics:[{item_id:"1"}], videos:[]};
    const next = {view:"member", plan_id:"a", pics:[{item_id:"1"},{item_id:"2"}], videos:[]};
    assert.equal(mergePage(first,next).pics.length,2);
    assert.equal(mergePage(first,{...next,view:"school",pics:[]}).pics.length,0);
    assert.equal(mergePage(first,{...next,plan_id:"b",pics:[]}).pics.length,0);
});

test("chat delivery binds a Hangout attachment to its plan and leaves ordinary chat alone", async () => {
    const {deliverChatMedia} = await import("../../app/media-delivery.js");
    const api = {sendChatMessage: async (user,chat,payload) => ({user,chat,...payload})};
    const record = {chat_id:"room",finalized_asset_id:"media",send_request_id:"send",view_once:false};
    const ordinary = await deliverChatMedia(api,"u",record);
    assert.equal(Object.hasOwn(ordinary,"plan_id"),false);
    const hangout = await deliverChatMedia(api,"u",{...record,plan_id:"plan"});
    assert.equal(hangout.plan_id,"plan");
    assert.equal(hangout.view_once,false);
});

test("a retried Hangout clip group posts one atomic message with stable request IDs", async () => {
    const {sendAttachment} = await import("../../app/plans/media.js");
    const calls = [];
    const api = {
        getMediaIngest:async () => ({state:"ready",segments:[{media_asset_id:"a"},{media_asset_id:"b"}]}),
        request:async (route,options) => calls.push([route,JSON.parse(options.body)]),
    };
    const record = {chat_id:"room",plan_id:"plan",send_request_id:"send",ingest:true,
        ingest_id:"ingested",ingest_finalized:true,clip_group_id:"group"};
    await sendAttachment(api,"u",record,new AbortController().signal);
    await sendAttachment(api,"u",record,new AbortController().signal);
    assert.equal(calls[0][0],"/users/u/chats/room/clip-messages");
    assert.equal(calls[0][1].segments.length,2);
    assert.equal(calls[0][1].plan_id,"plan");
    assert.deepEqual(calls[1],calls[0]);
});

test("ordinary multi-clip messages retain individual delivery and cancelled plan sends stop",async () => {
    const {deliverChatMedia} = await import("../../app/media-delivery.js");
    const calls = [];
    const api = {
        getMediaIngest:async () => ({state:"ready",segments:[{media_asset_id:"a"},{media_asset_id:"b"}]}),
        sendChatMessage:async (user,room,payload) => calls.push(payload),
    };
    await deliverChatMedia(api,"u",{chat_id:"room",send_request_id:"send",ingest:true,ingest_id:"old",ingest_finalized:true});
    assert.deepEqual(calls.map(p=>p.media_asset_id),["a","b"]);
    assert.ok(calls.every(p=>!("plan_id" in p)));
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(deliverChatMedia(api,"u",{plan_id:"plan",chat_id:"room",finalized_asset_id:"media"},{signal:abort.signal}),{name:"AbortError"});
    assert.equal(calls.length,2);
});

test("School posting requires an enabled choice and explicit consent on an open plan", () => {
    const draft = {open:true,school:true,kind:"after_school",picked:[]};
    for (const choice of [undefined, {enabled:false}, schoolChoice({available:false,code:"school_post_restricted"})]) {
        assert.equal(createPayload({...draft,schoolChoice:choice}).post_hangout_to_school,false);
    }
    const ready = schoolChoice({available:true});
    assert.equal(createPayload({...draft,schoolChoice:ready}).post_hangout_to_school,true);
    assert.equal(createPayload({...draft,schoolChoice:ready,school:false}).post_hangout_to_school,false);
    assert.equal(createPayload({...draft,schoolChoice:ready,open:false}).post_hangout_to_school,false);
    assert.equal(schoolChoice({available:false,code:"school_post_no_school",message:"  "}).detail,"Add your school to post to School.");
});

test("Hangout viewer keeps Next available at a page boundary and stops at the real end", async () => {
    const { photoView } = await import("../../app/plans/view.js");
    const one = { plan_id:"a", view:"member", pics:[{item_id:"one",first_name:"Hana"}], next_cursor:"next" };
    const button = (markup,key) => markup.match(new RegExp('<button[^>]*data-plan="'+key+'"[^>]*>'))[0];
    const markup = photoView(one,0,{});
    assert.match(button(markup,"prev"),/disabled/);
    assert.doesNotMatch(button(markup,"next"),/disabled/);
    assert.match(button(photoView({...one,next_cursor:null},0,{}),"next"),/disabled/);
});

test("Hangout viewer orders media within each page, retains identity and drops all former member media", async () => {
    const { media } = await import("../../app/plans/view.js");
    const ids = page => media(page).map(item => item.item_id);
    const pic = (item_id, minute) => ({item_id,created_at:minute ? "2026-01-01T12:"+minute+":00Z" : null});
    const first = {view:"member",plan_id:"a",next_cursor:"page2",pics:[pic("one",15),pic("three",12)],videos:[pic("two",14),pic("four")]};
    assert.deepEqual(ids(first),["one","two","three","four"]);
    const second = {view:"member",plan_id:"a",pics:[pic("three",12),pic("five")],next_cursor:"page2"};
    const merged = mergePage(first,second);
    assert.deepEqual(ids(merged),["one","two","three","four","five"]);
    assert.ok(!merged.next_cursor);
    assert.deepEqual(ids(mergePage(merged,{view:"school",plan_id:"a",pics:[pic("public",13)]})),["public"]);
});

test("Hangout viewer starts with one photo and only offers a distinct alternate view",async ()=>{
    const {photoView}=await import("../../app/plans/view.js");
    const api={assetURL:path=>new URL(path,"https://validapp.lol").href};
    const draw=(second_image_url,image_url="/primary.jpg")=>photoView({
        pics:[{first_name:"Sam",item_id:"one",kind:"photo",image_url,second_image_url}],
    },0,api);
    const html=draw("/alternate.jpg");
    assert.equal(html.match(/<img /g).length,1);
    assert.match(html,/src="https:\/\/validapp.lol\/primary.jpg"/);
    assert.doesNotMatch(html,/alternate\.jpg/);
    assert.match(html,/aria-label="Show alternate Memento view"/);
    for (const url of [null,"/primary.jpg","javascript:invalid"]) assert.doesNotMatch(draw(url),/data-album-swap/);
    assert.match(draw("/alternate.jpg",null),/alternate\.jpg/);
    assert.doesNotMatch(draw("/alternate.jpg",null),/data-album-swap/);
});

test("Memento swapping commits a decoded photo only to its current album item",async t=>{
    const {mountAlbumSwap}=await import("../../app/plans/album-swap.js");
    const loads=[],attrs={},notices=[];
    let visible="original", current=true;
    class Photo {
        replaceWith(next) { visible=next.src; }
        removeAttribute(){ this.src=""; }
        decode(){ return new Promise((resolve,reject)=>loads.push({resolve,reject})); }
    }
    globalThis.Image=Photo;
    const button={setAttribute:(key,value)=>attrs[key]=value,removeAttribute:key=>delete attrs[key]};
    const swap=mountAlbumSwap({button,image:new Photo(),views:["original","alternate"],current:()=>current,notice:text=>notices.push(text)});
    t.after(()=>{swap.dispose();delete globalThis.Image;});
    const first=button.onclick();
    await button.onclick();
    assert.equal(loads.length,1);
    assert.equal(visible,"original");
    loads[0].resolve();
    await first;
    assert.equal(visible,"alternate");
    assert.equal(attrs["aria-label"],"Show primary Memento view");
    const second=button.onclick();
    loads[1].reject();
    await second;
    assert.equal(visible,"alternate");
    assert.match(notices.at(-1),/could not be opened/);
    const third=button.onclick();
    current=false;
    loads[2].resolve();
    await third;
    assert.equal(visible,"alternate");
    assert.equal(attrs["aria-busy"],undefined);
});

test("plan safety never offers the viewer or duplicates a person and expires with eligibility", () => {
    const organizer = {user_id:"maya"};
    const ask = {viewer_role:"invitee",viewer_invite_state:"pending",status:"active",organizer};
    assert.deepEqual(safetyPeople({...ask,invited_by:{...organizer}},"me"),[organizer]);
    assert.deepEqual(safetyPeople({...ask,invited_by:{user_id:"me"}},"me"),[organizer]);
    assert.deepEqual(safetyPeople({...ask,viewer_role:"organizer"},"maya"),[]);
    assert.deepEqual(safetyPeople({...ask,viewer_role:"member",viewer_invite_state:"left"},"me"),[]);
    assert.deepEqual(safetyPeople({...ask,invite_expires_at:"2000-01-01T00:00Z"},"me"),[]);
    assert.deepEqual(safetyPeople({...ask,status:"cancelled"},"me"),[]);
});

test("plan acceptance requires matching chat and plan plus active membership", () => {
    const plan = {id:"a",chat_id:"room",status:"active",viewer_role:"member",viewer_invite_state:"accepted",participants:[{user_id:"me"}]};
    assert.equal(acceptedRoom({plan,chat_id:"room"},"a","me"),"room");
    assert.equal(acceptedRoom({plan,chat_id:"room"},"a","other"),null);
    assert.equal(acceptedRoom({plan,chat_id:"room"},"b","me"),null);
    for (const change of [{status:"expired"},{viewer_role:"invitee"},{viewer_invite_state:"left"},{chat_id:null},{participants:null}]) {
        assert.equal(acceptedRoom({plan:{...plan,...change},chat_id:"room"},"a","me"),null);
    }
});

test("a Story card is only ever offered for the viewer's own photo", () => {
    const pic = {item_id:"1",user_id:"me",mine:true,kind:"photo",image_url:"/me.jpg"};
    assert.equal(ownPhoto(pic,"me"),true);
    for (const change of [{mine:false},{user_id:"friend"},{kind:"video"},{image_url:null},{image_url:""}]) {
        assert.equal(ownPhoto({...pic,...change},"me"),false,JSON.stringify(change));
    }
    assert.equal(ownPhoto(pic,null),false);
    assert.equal(ownPhoto({...pic,user_id:undefined},undefined),false);
    assert.equal(ownPhoto(undefined,"me"),false);
});

test("a Story card's title names the activity and the day, never typed words", () => {
    assert.equal(storyTitle({key:"basketball_game",emoji:"🏀",label:"Basketball game"},"Sat"),"🏀 Basketball game · Sat");
    assert.equal(storyTitle({key:"basketball_game",emoji:"🏀",text:"Ask Sam out"},"Sat"),"📸 Hangout · Sat");
    assert.equal(storyTitle({key:"other",text:"  "},""),"✨ Other");
    // The server's label can be what somebody typed; the app's own name is used.
    assert.equal(storyTitle({key:"boba",label:"Sam's birthday"},null),"🧋 Get boba");
    assert.equal(storyTitle({key:"new_one",emoji:"🎳",label:"Sam's birthday"}," Fri "),"🎳 Other · Fri");
    assert.equal(storyTitle(null," "),"📸 Hangout");
});
