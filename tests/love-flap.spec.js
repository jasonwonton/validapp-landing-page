import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const release=JSON.parse(readFileSync('tests/fixtures/love-flap/release.json'));
const runId='12345678-1234-4234-8234-123456789abc';
test.use({serviceWorkers:'block'});
async function open(page,{failSave=false}={}){
    await page.goto('/app/?signin=1');
    await page.evaluate(async({release,runId,failSave})=>{
        window.gameCalls=[];window.failSave=failSave;
        const api={user:{id:'love-flap-test'},getWeeklyGame:async()=>({release}),unlockWeeklyGame:async()=>{gameCalls.push({type:'unlock'});return{unlocked:true};},startWeeklyGameRun:async(id)=>{gameCalls.push({type:'start',id});return{run_id:runId,release_id:id,version:1,seed:67};},finishWeeklyGameRun:async(id,runId,evidence)=>{gameCalls.push({type:'finish',id,runId,evidence});if(window.failSave)throw Error('Connection lost');return{score:0};},getWeeklyGameLeaderboard:async()=>({entries:[{rank:1,name:'Taylor <script>',score:12}]})};
        const {createWeeklyGame}=await import('/app/weekly-game/index.js');window.gameApi=api;window.weeklyGame=createWeeklyGame({api});await weeklyGame.open({launch:true});
    },{release,runId,failSave});
    await expect(page.locator('[data-status]')).toHaveText('Tap or press space to flap through the pipes.',{timeout:20000});
}
async function finish(page){const game=page.frameLocator('iframe[title^="Love Flap"]');await flap(page);await expect(page.locator('[data-result]')).toBeVisible({timeout:15000});await expect(page.locator('[data-share]')).toBeEnabled({timeout:15000});return game;}
const home=page=>page.getByRole('dialog',{name:'Game of the Week'});
// Chromium's phone emulation lays the sandboxed (out-of-process) game frame out
// as if the device pixel ratio applied twice (a 368px frame reports
// innerWidth 140) and routes no pointer or touch input into it (locator
// click, locator tap and page.touchscreen.tap at the frame all reach nothing). On the
// emulated phone, start the round with Space, which the game also accepts
// ("space starts a real round"); everywhere else, click the canvas.
async function flap(page){
    if(test.info().project.use.hasTouch){await page.locator('iframe[title^="Love Flap"]').focus();await page.keyboard.press('Space');}
    else await page.frameLocator('iframe[title^="Love Flap"]').locator('canvas').click();
}
test('published Love Flap plays, saves once, shares its real poster and replays',async({page})=>{
    await open(page);await finish(page);await expect(page.locator('[data-score]')).toHaveText('Score: 0');
    // EasterEggWebGameView's result: score, Share on Snapchat + More…, then [Leaderboard] [Play again].
    await expect(page.locator('[data-share-snapchat]')).toBeEnabled();await expect(page.locator('.weekly-game-result-actions button')).toHaveText(['Leaderboard','Play again']);
    expect(await page.evaluate(()=>gameCalls.filter(c=>c.type==='finish').length)).toBe(1);
    expect(await page.evaluate(()=>gameCalls.find(c=>c.type==='finish').evidence.taps)).toEqual([1]);
    const img=await page.locator('[data-poster]').evaluate(async img=>{await img.decode();return {width:img.naturalWidth,height:img.naturalHeight};});expect(img).toEqual({width:1080,height:1920});
    await page.screenshot({path:`output/love-flap/result-${test.info().project.name}.png`});
    await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true}));await page.locator('[data-share]').click();await expect(page.locator('[data-status]')).toContainText('Saved your image');
    await page.locator('[data-again]').click();await expect(page.locator('[data-status]')).toContainText('Tap or press space');expect(await page.evaluate(()=>gameCalls.filter(c=>c.type==='start').length)).toBe(2);
    await finish(page);await page.locator('[data-leaderboard]').click();await expect(page.locator('iframe[title^="Love Flap"]')).toHaveCount(0);await expect(home(page).locator('[data-ranking-list]')).toContainText('Taylor <script>');await expect(home(page).locator('[data-ranking-list] script')).toHaveCount(0);
    await home(page).getByRole('button',{name:'Play',exact:true}).click();await expect(page.locator('[data-status]')).toContainText('Tap or press space');await page.getByRole('button',{name:'Close game'}).click();await expect(page.locator('iframe[title^="Love Flap"]')).toHaveCount(0);await expect(home(page)).toBeVisible();
});
test('opaque sandbox blocks authenticated storage, network, and forged results',async({page})=>{
    await open(page);const frame=page.frames().find(f=>f.url().includes('/assets/weekly-game/web/'));
    const isolated=await frame.evaluate(async()=>{let storage=false,parentRead=false,network=false;try{localStorage.getItem('token');}catch(_){storage=true;}try{parent.document.body;}catch(_){parentRead=true;}try{await fetch('/api/v1/profile');}catch(_){network=true;}return{storage,parentRead,network};});expect(isolated).toEqual({storage:true,parentRead:true,network:true});
    await page.evaluate(()=>window.postMessage({bridge:'valid-weekly-web',type:'complete',token:document.querySelector('iframe').src.split('#')[1],evidence:{frames:1,taps:[]}},'*'));expect(await page.evaluate(()=>gameCalls.some(c=>c.type==='finish'))).toBe(false);
});
test('pause, keyboard control, and backgrounding preserve the round',async({page})=>{
    await open(page);const canvas=page.frameLocator('iframe[title^="Love Flap"]').locator('canvas');await canvas.click();await page.getByRole('button',{name:'Pause game'}).click();await expect(page.locator('[data-status]')).toContainText('Paused');await page.waitForTimeout(1500);expect(await page.evaluate(()=>gameCalls.some(c=>c.type==='finish'))).toBe(false);await canvas.click();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await expect(page.locator('[data-status]')).toContainText('Paused');await page.waitForTimeout(1200);expect(await page.evaluate(()=>gameCalls.some(c=>c.type==='finish'))).toBe(false);
});
test('failed score resumes with the same evidence and run after closing',async({page})=>{
    await open(page,{failSave:true});await flap(page);await expect(page.locator('[data-retry]')).toHaveText('Retry saving score',{timeout:15000});const original=await page.evaluate(()=>gameCalls.find(c=>c.type==='finish'));await page.getByRole('button',{name:'Close game'}).click();await page.waitForTimeout(100);await page.evaluate(async()=>{window.failSave=false;await weeklyGame.open({launch:true});});await expect(page.locator('[data-share]')).toBeEnabled({timeout:20000});expect(await page.evaluate(()=>gameCalls.filter(c=>c.type==='start').length)).toBe(1);expect(await page.evaluate(()=>gameCalls.filter(c=>c.type==='finish'))).toEqual([original,original]);expect(await page.evaluate(()=>localStorage.getItem('valid.web-game.pending.v1.love-flap-test'))).toBeNull();
});
test('real feed routes web releases to Love Flap without loading camera tracking',async({page})=>{
    const camera=[];page.on('request',r=>{if(/mediapipe|tracker-.*\.js/.test(r.url()))camera.push(r.url());});await page.goto('/app/?demo=1&signin=1');await page.evaluate(async({release,runId})=>{const{DemoAPI}=await import('/app/demo-api.js');DemoAPI.prototype.getWeeklyGame=async()=>({release});DemoAPI.prototype.unlockWeeklyGame=async()=>({unlocked:true});DemoAPI.prototype.startWeeklyGameRun=async()=>({run_id:runId,release_id:release.id,version:1,seed:67});}, {release,runId});await page.getByRole('button',{name:/^sign in$/i}).click();await expect(page.locator('#weeklyGameRoot [data-weekly-game-open]')).toContainText('Rose Flight');await page.locator('#weeklyGameRoot [data-weekly-game-open]').click();await home(page).getByRole('button',{name:'Play',exact:true}).click();await expect(page.locator('[data-status]')).toContainText('Tap or press space');expect(camera).toEqual([]);
});
test('web game API uses the native release run and evidence contracts',async({page})=>{
    const requests=[];await page.route('**/api/v1/easter-egg/**',r=>{requests.push({url:r.request().url(),method:r.request().method(),body:r.request().postDataJSON()});return r.fulfill({json:{}});});await page.goto('/app/?signin=1');await page.evaluate(async({id,runId})=>{const{ValidAPI}=await import('/app/api.js');const api=new ValidAPI();await api.startWeeklyGameRun(id);await api.finishWeeklyGameRun(id,runId,{frames:60,taps:[1]});},{id:release.id,runId});expect(requests.map(r=>r.method)).toEqual(['POST','POST']);expect(requests[0].url).toContain(`/releases/${release.id}/runs`);expect(requests[1].body).toEqual({run_id:runId,evidence:{frames:60,taps:[1]}});
});
test('space starts a real round and only the server-confirmed score is shown',async({page})=>{
    await open(page);await page.evaluate(()=>{gameApi.finishWeeklyGameRun=async(id,runId,evidence)=>{gameCalls.push({type:'finish',id,runId,evidence});return{score:23};};});await page.locator('iframe[title^="Love Flap"]').focus();await page.keyboard.press('Space');await expect(page.locator('[data-share]')).toBeEnabled({timeout:15000});await expect(page.locator('[data-score]')).toHaveText('Score: 23');expect(await page.evaluate(()=>document.querySelector('.web-game-dialog').shareFile.name)).toBe('love-flap-23.png');expect(await page.evaluate(()=>gameCalls.find(c=>c.type==='finish').evidence.taps)).toEqual([1]);
});
test('unsupported package stops before opening a ranked run',async({page})=>{
    // A build the web has no host for opens the friendly app-only state instead of loading it.
    await page.goto('/app/?signin=1');await page.evaluate(async release=>{window.writes=0;const {createWeeklyGame}=await import('/app/weekly-game/index.js');const api={user:{id:'test'},getWeeklyGame:async()=>({release:{...release,bundle:{...release.bundle,sha256:'0'.repeat(64)}}}),getWeeklyGameLeaderboard:async()=>({unlocked:true,entries:[]}),unlockWeeklyGame:async()=>{writes++;},startWeeklyGameRun:async()=>{writes++;}};await createWeeklyGame({api}).open({launch:true});},{...release});
    // The game home says where to play it instead of offering Play.
    await expect(home(page)).toContainText(/Valid (iPhone )?app/);await expect(home(page).getByRole('button',{name:'Play',exact:true})).toBeHidden();expect(await page.evaluate(()=>window.writes)).toBe(0);await expect(page.locator('iframe[title^="Love Flap"]')).toHaveCount(0);
});
test('profile destination crosses the game boundary only as a small image',async({page})=>{
    await open(page);await page.evaluate(()=>weeklyGame.close());await page.waitForTimeout(100);await page.evaluate(async()=>{const {createWeeklyGame}=await import('/app/weekly-game/index.js');window.weeklyGame=createWeeklyGame({api:gameApi,getProfilePhoto:()=>location.origin+'/assets/weekly-game/rose.png'});await weeklyGame.open({launch:true});});await expect(page.frameLocator('iframe[title^="Love Flap"]').locator('canvas')).toHaveAttribute('aria-label',/Your photo awaits/,{timeout:15000});
});
test('an unsavable round can be explicitly discarded without resubmitting it',async({page})=>{
    await open(page,{failSave:true});await flap(page);await expect(page.locator('[data-discard]')).toBeVisible({timeout:15000});await page.locator('[data-discard]').click();await expect(page.locator('[data-status]')).toContainText('Tap or press space');expect(await page.evaluate(()=>gameCalls.filter(c=>c.type==='finish').length)).toBe(1);expect(await page.evaluate(()=>gameCalls.filter(c=>c.type==='start').length)).toBe(2);expect(await page.evaluate(()=>localStorage.getItem('valid.web-game.pending.v1.love-flap-test'))).toBeNull();
});
