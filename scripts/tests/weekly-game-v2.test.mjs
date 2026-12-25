import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {verifyPackage,validateRelease} from '../../app/weekly-game/package.js';
import {webPlayable,weeklyGameEntry,setCameraGames,nameFiles,MIRRORED_PACKAGES,CAMERA_MODES,SCRIPT_HASHES} from '../../app/weekly-game/compat.js';
import {CAMERA_HOSTS,OPEN_HOST} from '../../app/weekly-game/camera-hosts.js';
import {CHALLENGES} from '../../app/weekly-game/challenges-list.js';
import {DEMO_RELEASE} from '../../app/weekly-game/demo-release.js';
import {parseOutput,parseSprite,advanceSprite} from '../../app/weekly-game/package-engine.js';
import {CameraEvidence} from '../../app/weekly-game/scoring.js';
import {WristContinuity} from '../../app/weekly-game/tracker.js';

const root=new URL('../../',import.meta.url);
const release=JSON.parse(await readFile(new URL('tests/fixtures/weekly-game-v2/release.json',root)));
const bytes=await readFile(new URL(`assets/weekly-game/packages/${release.bundle.sha256}.six7game.json`,root));
const hex=b=>createHash('sha256').update(b).digest('hex');
const files=new Map(await Promise.all(CHALLENGES.map(async({release:{bundle}})=>[bundle.sha256,await readFile(new URL(`assets/weekly-game/packages/${bundle.sha256}.six7game.json`,root))])));
const b64=b=>createHash('sha256').update(b).digest('base64');

test('the live Scuba Challenge (hand-package-v2) is mirrored, reviewed and playable on the web',()=>{
    assert.equal(release.id,'2e0f74ae08171f189fcdcf32bc954a0ae45ce7fe768f3255eca9f8681f3f57a4');
    assert.ok(MIRRORED_PACKAGES.has(release.bundle.sha256));
    assert.equal(webPlayable(release),true);assert.equal(weeklyGameEntry(release),'play');
    assert.deepEqual(CAMERA_MODES,['hand-package-v1','hand-package-v2','hand-package-v4']);
});

test('switched off, the web plays 67 Challenge and Scuba and points every other camera game to the iPhone app',t=>{
    t.after(()=>setCameraGames(true));
    const challenges=CHALLENGES.map(({release})=>release),on=challenges.filter(webPlayable).length;
    setCameraGames(false);
    for(const game of [DEMO_RELEASE,release])assert.equal(weeklyGameEntry(game),'play');
    for(const game of challenges)assert.equal(weeklyGameEntry(game),['67-challenge','scuba'].includes(game.game_id)?'play':'app-only',game.game_id);
    // The hand model comes only for this profile.
    assert.equal(weeklyGameEntry({...release,rules:{...release.rules,camera_tracking:{version:1,sample_rate_hz:30,profile:'hands'}}}),'app-only');
    setCameraGames(true);
    assert.ok(on>10);assert.equal(challenges.filter(webPlayable).length,on);
});

test('v2 games the web cannot run still get a friendly entry; the update notice does not',()=>{
    const id='a'.repeat(64);
    // Not mirrored/reviewed (e.g. next week's game before a web release).
    assert.equal(webPlayable({...release,id,bundle:{...release.bundle,sha256:'b'.repeat(64)}}),false);
    assert.equal(weeklyGameEntry({...release,id,bundle:{...release.bundle,sha256:'b'.repeat(64)}}),'app-only');
    // A way of following hands this player hasn't been taught.
    assert.equal(weeklyGameEntry({...release,rules:{...release.rules,camera_tracking:{version:1,sample_rate_hz:30,profile:'feet'}}}),'app-only');
    // A game that can only be played by naming a sound; one that watches the face too still plays.
    const listening=game=>webPlayable({...release,rules:{...release.rules,game}});
    assert.equal(listening({hands:0,sound:true,listen:['cow_moo']}),false);assert.equal(listening({hands:0,face:true,sound:true,listen:['laughter']}),true);
    // Touch games run in the iOS web view only.
    assert.equal(weeklyGameEntry({id,runtime:'web-v1',renderer_version:1,game_id:'tap-rush',title:'Tap Rush',score_validator:'self-reported-v1'}),'app-only');
    assert.equal(weeklyGameEntry({id,runtime:'web-v1',renderer_version:1,game_id:'update-required',title:'Update Valid',score_validator:'update-required-v1'}),null);
    assert.equal(weeklyGameEntry({...release,id,bundle:{...release.bundle,sha256:'b'.repeat(64)},title:' '}),null);
    assert.equal(weeklyGameEntry(null),null);
});

test('v2 package bytes and script are hash-pinned before anything runs',async()=>{
    const pkg=await verifyPackage(release,bytes);
    assert.equal(pkg.host,CAMERA_HOSTS[release.bundle.sha256].host);
    assert.match(pkg.assets.instruction,/^data:image\/gif;base64,/);assert.match(pkg.assets.music,/^data:audio\/mp4;base64,/);assert.match(pkg.assets.brand_logo,/^data:image\/png;base64,/);
    assert.equal(pkg.presentation.counter.enabled,true);
    const corrupted=Buffer.from(bytes);corrupted[60]^=1;await assert.rejects(verifyPackage(release,corrupted),/incomplete/);
    // A self-consistent package (matching manifest hash) with a different script is refused.
    const json=JSON.parse(bytes);json.script+=';globalThis.extra=1';const forged=Buffer.from(JSON.stringify(json));
    await assert.rejects(verifyPackage({...release,bundle:{...release.bundle,sha256:hex(forged),byte_size:forged.length}},forged),/newer web player/);
});

test('a script whose file our server didn’t name never runs; a named one only in the frame that is handed it',async t=>{
    t.after(()=>nameFiles([]));
    const json=JSON.parse(bytes);json.script+=';globalThis.extra=1';const made=Buffer.from(JSON.stringify(json)),sha=hex(made);
    const later={...release,bundle:{...release.bundle,sha256:sha,byte_size:made.length}},refused=/newer web player/;
    assert.equal(webPlayable(later),false);await assert.rejects(verifyPackage(later,made),refused);
    nameFiles([sha]);
    assert.equal(webPlayable(later),true);
    const {host,code}=await verifyPackage(later,made);assert.equal(host,OPEN_HOST);assert.deepEqual(code,{script:json.script,style:json.style||''});
    // Naming a file changes nothing about its bytes: one bit off, or another size, and it is refused.
    const bent=Buffer.from(made);bent[60]^=1;await assert.rejects(verifyPackage(later,bent),/incomplete/);
    await assert.rejects(verifyPackage({...later,bundle:{...later.bundle,byte_size:made.length+1}},made),/incomplete/);
    // The first kind of game never runs its own script, whoever named it. Our own copies keep their own page.
    const {score_validator:_,...old}=later;assert.equal(webPlayable({...old,camera_mode:'hand-package-v1',score_validator:'hand-motion-v1'}),false);
    nameFiles([release.bundle.sha256]);assert.equal((await verifyPackage(release,bytes)).host,CAMERA_HOSTS[release.bundle.sha256].host);
    // Taken off our server's list: refused again.
    nameFiles([]);assert.equal(webPlayable(later),false);await assert.rejects(verifyPackage(later,made),refused);
});

test('the frame that is handed a script has the same locks, and starts nothing but that script',async()=>{
    const html=await readFile(new URL(OPEN_HOST.slice(1),root),'utf8');assert.equal(OPEN_HOST,`/assets/weekly-game/host/${hex(html).slice(0,20)}/index.html`);
    const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]),own=html.match(/content="([^"]+)"/)[1];assert.equal(scripts.length,1);
    assert.equal(own.match(/script-src ([^;]+)/)[1],`'sha256-${b64(scripts[0])}' blob:`);
    const prepared=(await readFile(new URL(CAMERA_HOSTS[release.bundle.sha256].host.slice(1),root),'utf8')).match(/content="([^"]+)"/)[1],rest=policy=>policy.replace(/script-src [^;]+/,'');
    assert.equal(rest(own),rest(prepared));
    assert.match(scripts[0],/if\(parent===self\|\|self\.origin!=='null'\)return;/);assert.match(scripts[0],/rule\.content="script-src 'none'"/);
});

test('v2 releases are bounded before the package loads',()=>{
    assert.equal(validateRelease(release),release);
    for(const override of [{score_validator:'hand-motion-v1'},{max_score:undefined},{max_score:0},{camera_mode:'hand-package-v3'},
        {rules:{...release.rules,game:[]}},{rules:{...release.rules,game:{blob:'x'.repeat(17000)}}},{rules:{...release.rules,duration_seconds:99}},
        {rules:{...release.rules,camera_tracking:{version:1,sample_rate_hz:60,profile:'responsive'}}},{rules:{...release.rules,instructions:'x'.repeat(300)}}])
        assert.throws(()=>validateRelease({...release,...override}),/newer web player/);
});

test('the sandbox host admits exactly the reviewed script and bridge, nothing else',async()=>{
    const {host,script}=CAMERA_HOSTS[release.bundle.sha256];
    const html=await readFile(new URL(host.slice(1),root),'utf8');
    assert.equal(host,`/assets/weekly-game/camera/${hex(html).slice(0,20)}/index.html`);
    const pkg=JSON.parse(bytes);assert.equal(hex(pkg.script),script);
    const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
    assert.equal(scripts.length,2);assert.equal(scripts[1],pkg.script.replace(/<\/script/gi,'<\\/script'));
    const csp=html.match(/content="([^"]+)"/)[1];
    assert.equal(csp.match(/script-src ([^;]+)/)[1],scripts.map(s=>`'sha256-${b64(s)}'`).join(' '));
    for(const directive of ["connect-src 'none'","media-src 'none'","frame-src 'none'","worker-src 'none'","default-src 'none'","form-action 'none'"])assert.ok(csp.includes(directive),directive);
});

test('package responses are held to the native host bounds',()=>{
    const ok=JSON.stringify({score:3,prompt:'Wave!',targets:[],sprites:[['water',5000,5000,1000,0,100],['bubble',100,9800,80,0,55,10,-20,0,90]]});
    const state=parseOutput(ok,2);assert.equal(state.score,3);assert.equal(state.sprites.length,2);
    assert.equal(parseOutput(ok,4),null,'score may never go down');
    assert.equal(parseOutput(JSON.stringify({score:13,prompt:'',targets:[]}),2),null,'at most ten points per response');
    assert.equal(parseOutput(JSON.stringify({score:0,prompt:'x'.repeat(49),targets:[]})),null);
    assert.equal(parseOutput(JSON.stringify({score:0,prompt:'',targets:[],sprites:[['Water',0,0,100,0,100]]})),null,'one malformed sprite rejects the response');
    assert.equal(parseOutput(JSON.stringify({score:0,prompt:'',targets:[],sprites:Array(97).fill(['a',0,0,100,0,100])})),null);
    assert.equal(parseOutput(JSON.stringify({score:0,prompt:'',targets:[{hand:'screen_left',x_min:0,x_max:10,y_min:0,y_max:10}]})).targets.length,1);
    assert.equal(parseOutput(JSON.stringify({score:0,prompt:'',targets:[{hand:'nose',x_min:0,x_max:10,y_min:0,y_max:10}]})),null);
    assert.equal(parseOutput('x'.repeat(16385)),null);assert.equal(parseOutput('not json'),null);
    assert.equal(parseSprite(['fish',0,0,9,0,100]),null);assert.equal(parseSprite(['fish',0,0,100,0,101]),null);
    const moving=parseSprite(['fish',5000,5000,100,0,100,10000,0,0,0]);
    assert.equal(advanceSprite(moving,1).x,.75,'extrapolates at most 0.25 s');assert.equal(advanceSprite(moving,-1).x,.5);
});

test('Scuba through the web host path: a real wave scores and a still pair scores zero',()=>{
    // Same batching as package-engine: evidence rows (≤10 per call) plus every detection.
    const pkg=JSON.parse(bytes);
    for(const moving of [false,true]){
        const sandbox=vm.createContext({});vm.runInContext(pkg.script,sandbox,{timeout:1000});
        const game=sandbox.Six7Camera;game.start({protocol:1,seed:7,rules:release.rules,tracking:release.rules.camera_tracking});
        const evidence=new CameraEvidence(10),continuity=new WristContinuity();let score=0;
        for(let ms=0;ms<10000;ms+=33){
            const x=moving?.72+.1*Math.sin(2*Math.PI*2.5*ms/1000):.72;const hands=[.4,.62,x,.6];
            const {pair,hardBreak}=continuity.observe(hands,ms);const row=evidence.append(ms,pair,hardBreak);
            const out=game.frame({elapsed_ms:ms,samples:row?[row]:[],hands:[[ms,2,...hands.map(v=>Math.round(v*10000))]]});
            assert.ok(out.score>=score);score=out.score;
        }
        if(moving)assert.ok(score>=45 && score<=50,`2.5 Hz wave for 10 s is ~50 flips, got ${score}`);else assert.equal(score,0);
    }
});

const published=JSON.parse(await readFile(new URL('scripts/weekly-game/published.json',root)));
test('every published camera game is here byte for byte, with a page that runs only its own script',async()=>{
    assert.ok(published.length>=25);
    for(const {game,sha256,byte_size,camera_mode,script_sha256} of published){
        const file=await readFile(new URL(`assets/weekly-game/packages/${sha256}.six7game.json`,root));
        assert.equal(hex(file),sha256,game);assert.equal(file.length,byte_size,game);assert.ok(MIRRORED_PACKAGES.has(sha256),game);
        const {script}=JSON.parse(file);assert.equal(hex(script),script_sha256,game);
        assert.doesNotMatch(script,/\bfetch\s*\(|\b(?:XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|importScripts|Worker|(?:webkit)?RTC[A-Z]\w+)\b/,`${game} mentions the network`);
        if(camera_mode==='hand-package-v1'){assert.ok(SCRIPT_HASHES.has(script_sha256),`${game}: only the reviewed v1 script is reimplemented here`);continue;}
        const {host,script:pinned}=CAMERA_HOSTS[sha256];assert.equal(pinned,script_sha256,game);
        const html=await readFile(new URL(host.slice(1),root),'utf8');assert.equal(host,`/assets/weekly-game/camera/${hex(html).slice(0,20)}/index.html`,game);
        const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);assert.equal(scripts.length,2,game);
        const csp=html.match(/content="([^"]+)"/)[1];assert.equal(csp.match(/script-src ([^;]+)/)[1],scripts.map(s=>`'sha256-${b64(s)}'`).join(' '),game);
        for(const directive of ["default-src 'none'","connect-src 'none'","media-src 'none'","frame-src 'none'","worker-src 'none'","form-action 'none'"])assert.ok(csp.includes(directive),`${game}: ${directive}`);
    }
});

test('the Challenges list offers every challenge the web can play, in our order',()=>{
    assert.equal(CHALLENGES.length,18);assert.deepEqual(CHALLENGES.slice(0,3).map(({release})=>release.game_id),['67-challenge','scuba','hand-ninja']);
    // Deleted 12-24: not in the list, and none of its files here.
    assert.ok(![...CHALLENGES.map(({release})=>release.game_id),...published.map(p=>p.game)].includes('dont-laugh'));
    const missing=CHALLENGES.filter(({release})=>!webPlayable(release)).map(({release})=>release.game_id);
    assert.deepEqual(missing,['zoo-tryouts'],'waits until the web can name a sound');
    for(const {dare,uses,sheet,release} of CHALLENGES){
        assert.equal(validateRelease(release),release,release.game_id);assert.ok(dare && ['voice','face','hands'].includes(uses),release.game_id);
        assert.match(sheet.url,/^https:\/\/validappcdn\.com\/games\/challenges\//);assert.ok(sheet.frames<=sheet.columns*sheet.rows);
    }
});

test('every challenge starts and answers inside the player’s limits',()=>{
    for(const {release} of CHALLENGES){
        const sandbox=vm.createContext({}),pkg=JSON.parse(files.get(release.bundle.sha256));vm.runInContext(pkg.script,sandbox,{timeout:2000});
        const game=sandbox.Six7Camera,{face,sound}=release.rules.game??{};
        const first=game.start({protocol:1,seed:7,rules:release.rules,tracking:release.rules.camera_tracking});assert.ok(parseOutput(JSON.stringify(first)),release.game_id);
        let score=0;
        for(let ms=33;ms<4000;ms+=33){
            const out=parseOutput(JSON.stringify(game.frame({elapsed_ms:ms,samples:[],hands:[[ms,2,3000,6000,7000,6000]],...(face?{face:[[ms,5000,5500,4000,0,0,500,300,200,1000]]}:{}),...(sound?{sound:[[ms,400,220]],heard:[]}:{})})),score);
            assert.ok(out,`${release.game_id} at ${ms} ms`);score=out.score;
        }
    }
});

test('the hand games in the Feed’s row score from the hands the web sees',async()=>{
    // One full round, with a hand put where `at` says from the last picture; returns the score,
    // or null when the player would stop the game for an answer outside its limits.
    const play=async(name,at,file='')=>{
        const {sha256}=published.find(p=>p.game===name && p.sha256.startsWith(file)),pkg=JSON.parse(await readFile(new URL(`assets/weekly-game/packages/${sha256}.six7game.json`,root))),sandbox=vm.createContext({});vm.runInContext(pkg.script,sandbox,{timeout:2000});
        let out=sandbox.Six7Camera.start({protocol:1,seed:7,rules:{duration_seconds:20,game:{}}});
        for(let ms=33;ms<20_000;ms+=33){const hand=at(ms,out);const was=out.score;out=sandbox.Six7Camera.frame({elapsed_ms:ms,samples:[],hands:hand?[[ms,1,...hand.map(Math.round)]]:[]});if(!parseOutput(JSON.stringify(out),was))return null;}
        return out.score;
    };
    const fly=(_,out)=>{const spot=out.sprites.find(([name])=>String(name).startsWith('fly_'));return spot?[spot[1],spot[2]]:null;};
    const caught=await play('firefly',fly);assert.ok(caught>100);assert.ok(await play('firefly',()=>[500,500])<caught/4);
    const circle=(squash=1)=>ms=>{const a=ms/2500*Math.PI*2;return[5000+2200*Math.cos(a),5800+2200*Math.sin(a)*9/16*squash];};
    // The first file stops at the first finished circle, here and on the iPhone, so it's hidden. The one published 12-24 plays.
    assert.equal(await play('air-circle',circle(),'e8aa'),null);
    const round=await play('air-circle',circle(),'b645');assert.ok(round>80,String(round));assert.ok(await play('air-circle',circle(.5),'b645')<round/2);
    const offered=start=>{const {sha256}=published.find(p=>p.game==='air-circle' && p.sha256.startsWith(start));const release={id:'a'.repeat(64),runtime:'camera-v1',renderer_version:1,camera_mode:'hand-package-v2',score_validator:'self-reported-v1',max_score:100,title:'Air Circle',game_id:'air-circle',bundle:{sha256},rules:{}};return[webPlayable(release),weeklyGameEntry(release)];};
    assert.deepEqual(offered('e8aa'),[false,null]);assert.deepEqual(offered('b645'),[true,'play']);
});
