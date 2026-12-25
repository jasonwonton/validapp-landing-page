// hand-package-v2 and v4 camera games run their own mechanics. Like the iOS host
// (a separate, non-persistent WKWebView), the web runs that script only inside
// an opaque-origin sandbox frame: no camera, network, storage, cookies or
// parent access. The frame's CSP admits exactly the reviewed script by hash,
// and the player re-verifies the package bytes before talking to it.
//
// One more frame comes without a game, for a file our server named after somebody
// played it in a browser (app/weekly-game/live-list.js). The player checks the
// file's size and SHA-256, then hands the script in: the same locks, and once it
// has loaded a second rule lets no other script start.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=new URL('../../',import.meta.url);
// Every game we publish that brings its own script. sync-games.mjs fills
// published.json from our own lists; the exact public bytes sit in packages/.
const PUBLISHED=JSON.parse(await readFile(new URL('scripts/weekly-game/published.json',root)))
    .filter(g=>['hand-package-v2','hand-package-v4'].includes(g.camera_mode))
    .map(g=>({game:g.game,sha:g.sha256,byteSize:g.byte_size,script:g.script_sha256}));
const hex=s=>createHash('sha256').update(s).digest('hex');
const digest=s=>createHash('sha256').update(s).digest('base64');
// JSON in, JSON text out: the sandbox never receives frames, audio or credentials.
const answers=`addEventListener('message',({source,data:m})=>{if(source!==parent||m?.bridge!==bridge||m.token!==token||!['sprites','start','frame'].includes(m.type))return;try{const game=window.Six7Camera;const value=m.type==='sprites'?(typeof game?.sprites==='function'?JSON.stringify(game.sprites(m.payload)):'{}'):JSON.stringify(game[m.type](m.payload));send({type:'result',id:m.id,value:String(value)});}catch(_){send({type:'error',id:m.id});}});`;
const bootstrap=`(()=>{const token=location.hash.slice(1),bridge='valid-weekly-camera';const send=m=>parent.postMessage({bridge,token,...m},'*');${answers}addEventListener('DOMContentLoaded',()=>send({type:'ready',loaded:typeof window.Six7Camera?.frame==='function'}));})();`;
const locks=`default-src 'none'; script-src SCRIPTS; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
const hosts={};
for(const entry of PUBLISHED){
    const bytes=await readFile(new URL(`assets/weekly-game/packages/${entry.sha}.six7game.json`,root));
    if(hex(bytes)!==entry.sha || bytes.length!==entry.byteSize)throw Error(`${entry.game} package changed`);
    const pkg=JSON.parse(bytes);
    if(pkg.format!==1 || typeof pkg.script!=='string' || hex(pkg.script)!==entry.script)throw Error(`${entry.game} script is not the published one`);
    const game=pkg.script.replace(/<\/script/gi,'<\\/script');
    const style=String(pkg.style||'').replace(/<\/style/gi,'<\\/style');
    const policy=locks.replace('SCRIPTS',`'sha256-${digest(bootstrap)}' 'sha256-${digest(game)}'`);
    const html=`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><title>${entry.game}</title><style>${style}</style></head><body><script>${bootstrap}</script><script>${game}</script></body></html>`;
    const hash=hex(html).slice(0,20);const dir=new URL(`assets/weekly-game/camera/${hash}/`,root);
    await mkdir(dir,{recursive:true});await writeFile(new URL('index.html',dir),html);
    hosts[entry.sha]={script:entry.script,host:`/assets/weekly-game/camera/${hash}/index.html`};
    console.log(`${entry.game} camera sandbox`,hash);
}
// It answers a page of this website only, and only while it is the locked frame: opened any other way this page has
// our site's origin, and must run nothing.
// The locks say nothing about a call straight to another device (WebRTC), so the window loses the means to make one.
const opener=`(()=>{
if(parent===self||self.origin!=='null')return;
const token=location.hash.slice(1),bridge='valid-weekly-camera',send=m=>parent.postMessage({bridge,token,...m},'*');
for(const name of Object.getOwnPropertyNames(self))if(/RTC|WebTransport/.test(name))delete self[name];
let open=false;
addEventListener('message',({source,origin,data:m})=>{
if(source!==parent||origin!==location.origin||m?.bridge!==bridge||m.token!==token||m.type!=='open'||open)return;open=true;
const style=document.createElement('style');style.textContent=m.style;document.head.append(style);
const script=document.createElement('script'),url=URL.createObjectURL(new Blob([m.script],{type:'text/javascript'}));
const done=loaded=>{
URL.revokeObjectURL(url);
const rule=document.createElement('meta');rule.httpEquiv='Content-Security-Policy';rule.content="script-src 'none'";document.head.append(rule);
send({type:'ready',loaded});
};
script.onload=()=>done(typeof window.Six7Camera?.frame==='function');script.onerror=()=>done(false);
script.src=url;document.body.append(script);
});
${answers}
send({type:'open'});
})();`;
const openPage=`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${locks.replace('SCRIPTS',`'sha256-${digest(opener)}' blob:`)}"><meta name="referrer" content="no-referrer"><title>Game</title></head><body><script>${opener}</script></body></html>`;
const openHash=hex(openPage).slice(0,20),openFolder=new URL(`assets/weekly-game/host/${openHash}/`,root);
await mkdir(openFolder,{recursive:true});await writeFile(new URL('index.html',openFolder),openPage);
console.log('frame for a file our server named',openHash);
await writeFile(new URL('app/weekly-game/camera-hosts.js',root),`// Generated by scripts/weekly-game/build-camera-host.mjs from published, mirrored\n// camera game packages: package SHA-256 → reviewed script SHA-256 and sandbox host.\nexport const CAMERA_HOSTS=${JSON.stringify(hosts,null,4)};\n/** The host that is handed a script: only for a file our server named, once its bytes are checked. */\nexport const OPEN_HOST='/assets/weekly-game/host/${openHash}/index.html';\n`);
