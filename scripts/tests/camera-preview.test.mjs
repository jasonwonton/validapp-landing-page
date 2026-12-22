import {test} from "node:test";
import assert from "node:assert/strict";
import {startCameraPreview} from "../../app/camera/stream-request.js";

function preview(play) {
    const video = Object.assign(new EventTarget(),{starts:0,srcObject:null});
    video.play = () => play(++video.starts);
    return video;
}
const stalled = () => new Promise(()=>{});
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));

test("a slow first frame rebinds only the granted stream and ignores a late rejection",async ()=>{
    let reject;
    const stream = {};
    const video = preview(n=>n===1 ? new Promise((_,fail)=>{reject=fail;}) : Promise.resolve());
    const ready = startCameraPreview(video,stream,new AbortController().signal,10);
    assert.equal(await Promise.race([ready.then(()=>"ready"),delay(100)]),"ready");
    reject(new Error("retired start"));
    assert.equal(video.starts,2);
    assert.equal(video.srcObject,stream);
});

test("an actual playing frame is enough even when play does not settle",async ()=>{
    const video = preview(stalled);
    const ready = startCameraPreview(video,{},new AbortController().signal,20);
    Object.assign(video,{paused:false,readyState:3,videoWidth:360,videoHeight:480});
    video.dispatchEvent(new Event("playing"));
    assert.equal(await Promise.race([ready.then(()=>"ready"),delay(100)]),"ready");
    assert.equal(video.starts,1);
});

test("a closed preview never resurrects the stream",async ()=>{
    const video = preview(stalled);
    const controller = new AbortController();
    const ready = startCameraPreview(video,{},controller.signal,10);
    controller.abort();
    video.srcObject = null;
    const outcome = ready.then(()=>"resolved",e=>e.name);
    await delay(35);
    assert.equal(await Promise.race([outcome,delay(50)]),"AbortError");
    assert.equal(video.starts,1);
    assert.equal(video.srcObject,null);
});

test("an unresponsive preview frees Retry after one rebind",async ()=>{
    const video = preview(stalled);
    const ready = startCameraPreview(video,{},new AbortController().signal,10);
    assert.equal(await Promise.race([ready.catch(e=>e.name),delay(150)]),"TimeoutError");
    assert.equal(video.starts,2);
});

test("rejected playback does not prompt again",async ()=>{
    const video = preview(()=>Promise.reject(new DOMException("denied","NotAllowedError")));
    await assert.rejects(startCameraPreview(video,{},new AbortController().signal,10),{name:"NotAllowedError"});
    assert.equal(video.starts,1);
});
