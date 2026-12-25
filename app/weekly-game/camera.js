import { isSandboxed } from './compat.js';
import { downloadPackage } from './package.js';
import { CameraPackageSandbox, advanceSprite, MIN_SPRITE_ALPHA } from './package-engine.js';
import { createCameraGame, CameraEvidence } from './scoring.js';
import { WristTracker, cameraPart, watching } from './tracker.js';
import { Ear, RoundSenses } from './senses.js';
import { cameraGameSupport } from './support.js';
import { GameRecording } from './recording.js';
import { uiIcon } from '../ui-icons-more.js';
import { shareResultFile, snapchatGlyph } from './share.js';
import { keepBest } from './bests.js';
import { FULL, effortFor } from './effort.js';
import { Readout, wantsReadout } from './readout.js';
import { openChallengeBoard } from './challenge-board.js';
import { createBoardRound, placeAtSchool, neighbors } from './score-outbox.js';
import { nearMarkup, spoken } from './leaderboard.js';

const cssURL=new URL('./styles.css',import.meta.url).href;
const text=(root,selector,value)=>{ root.querySelector(selector).textContent=String(value ?? ''); };
const show=(root,selector,visible)=>{ root.querySelector(selector).hidden=!visible; };
const color=(v,fallback)=>/^#[a-fA-F0-9]{6}$/.test(v||'')?v:fallback;
// The picture is laid out on 720 by 1280, whatever size it is drawn and recorded at.
const WIDTH=720,HEIGHT=1280;
const clamp=(v,lo,hi,fallback)=>Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):fallback;

/** Under a challenge's video, as iOS CameraGameEnding: your place, which opens the leaderboard, then Play again and Share. */
const challengeEnding=`<div class="weekly-game-panel"><div class="weekly-game-card" aria-live="polite"><button type="button" data-board disabled><b data-final-score></b><i data-opens hidden>${uiIcon('chevron-down')}</i><span class="weekly-game-near" data-near hidden></span></button><small data-readout hidden></small><p data-save-error hidden></p><button type="button" data-save hidden>Retry saving score</button></div><div class="weekly-game-pair"><button type="button" class="weekly-game-quiet" data-again>Play again</button><button type="button" class="weekly-game-primary" data-places>Share</button></div></div>
<dialog class="weekly-game-places" aria-label="Share"><button type="button" data-send hidden><i>${uiIcon('send')}</i>Send</button><button type="button" data-share-snapchat><i class="weekly-game-snapchat">${snapchatGlyph()}</i>Snapchat</button><a data-download download><i>${uiIcon('download')}</i>Save video</a><button type="button" data-share><i>${uiIcon('share')}</i>More</button></dialog>`;

/** `onVideo` takes a finished challenge video to where it can be sent; without it there is no Send.
 *  `boards`: our server, for a challenge's leaderboard. Without it there is none, and a score stays on this device. */
export function createCameraWeeklyGame({api,onClose=()=>{},onVideo=null,boards=null}) {
    let dialog,release,challenge=false,pkg,abort,generation=0,stream,tracker,recording,raf,wakeLock,videoURL,phase='closed',engine,evidence,scene;
    let countStart=0,playStart=0,lastPair=null,lastPairTime=-Infinity,lastHandsTime=-Infinity,lastHands=[],pointTime=-Infinity,finishing=false,hadHistory=false,overlays=[];
    // hand-package-v2 and v4: the game's own script, running in its sandbox host.
    let sandbox=null;
    // The leaderboard over this challenge, while it's open.
    let board=null,boardNumber=1;
    // A challenge's rounds on our server, its leaderboard as last read, and what the card after a round says.
    let ranked=null,lastBoard=null,ending=null;
    // What this game watches and listens to, and this round's face and sound (v4).
    let asks=null,senses=null,ear=null,facing='user',readout=null,effort=FULL,drawnAt=-Infinity,screenMs=0,loopedAt=0;
    const game=()=>sandbox?sandbox.state:scene;
    // rules.game.hands: 0 = the game ignores hands, 1 = one hand is enough (as iOS).
    const handsNeeded=()=>!asks?.hands?0:sandbox?(release.rules.game?.hands===0?0:release.rules.game?.hands===1?1:2):2;
    let lastVisible=-Infinity;
    // One missed look between seeing Start and tapping it must not swallow the tap.
    const canStart=now=>{if(trackingVisible(now))lastVisible=now;return now-lastVisible<1000;};
    const trackingVisible=now=>{const need=handsNeeded(),fresh=tracker?.fresh(300) ?? 300;if(senses && !senses.inView(now,fresh))return false;return need===0 || (need===1?now-lastHandsTime<fresh:Boolean(lastPair) && now-lastPairTime<fresh);};
    const status=message=>dialog && text(dialog,'[data-status]',message);
    // The camera and the finished video fill the screen, with the words in a panel over them.
    const setPhase=next=>{phase=next;if(dialog){dialog.dataset.phase=next;delete dialog.dataset.said;}};
    const stopCapture=()=>{
        cancelAnimationFrame(raf); tracker?.close(); tracker=null; ear?.close(); ear=null; senses=null;
        stream?.getTracks().forEach(t=>t.stop()); stream=null;
        recording?.close(); recording=null;
        wakeLock?.release().catch(()=>{}); wakeLock=null;
        if (dialog) dialog.querySelector('[data-source]').srcObject=null;
    };
    const revoke=()=>{
        const replay=dialog?.querySelector('[data-replay]');
        if(replay){replay.pause();replay.removeAttribute('src');replay.removeAttribute('poster');replay.load();delete dialog.videoFile;}
        if (videoURL) URL.revokeObjectURL(videoURL); videoURL=null;
    };
    function close(fromHistory=false, reloading=false) {
        if (!dialog) return;
        generation++; abort?.abort(); board?.close(); board=ranked=lastBoard=ending=null; setPhase('closed'); stopCapture(); revoke(); sandbox?.close(); sandbox=null;
        const old=dialog;dialog=null;old.close();old.remove();
        document.removeEventListener('visibilitychange',visibility); window.removeEventListener('pagehide',pagehide); window.removeEventListener('popstate',popstate);
        if (!fromHistory && hadHistory && history.state?.weeklyGame) history.go(history.state.weeklyGameBoard?-2:-1);
        hadHistory=false;if(!reloading)onClose();
    }
    // The leaderboard has a step of its own, so Back closes that and leaves the game open.
    const popstate=()=>{if(board && !history.state?.weeklyGameBoard){board.close();board=null;}else close(true);};
    function openBoard() {
        if(board || !boards || !['ready','result'].includes(phase))return;
        const again=phase==='result';let leaving=false;
        const leave=()=>{if(!leaving){leaving=true;history.back();}};
        dialog.querySelector('[data-replay]').pause();history.pushState({...history.state,weeklyGameBoard:true},'');
        board=openChallengeBoard({round:serverRound(),user:boards.user?.id,title:release.title,shown:lastBoard,onRead:answer=>{lastBoard=answer;drawEnding();},parent:dialog,leave,play:()=>{if(leaving)return;leave();if(again)playAgain();}});
    }
    const serverRound=()=>ranked??=createBoardRound({api:boards,board:`challenge-${release.game_id}-v${boardNumber}`});
    const playAgain=()=>{ending=null;revoke();show(dialog,'[data-sound]',false);show(dialog,'[data-result]',false);show(dialog,'[data-intro]',true);enableCamera();};
    const pagehide=()=>close(true);
    function visibility() {
        if (document.hidden && ['preparing','ready','countdown','playing','reaction','finishing'].includes(phase)) interrupt('Round interrupted when you left the game. Tap Try again to start a fresh round.');
    }
    function interrupt(message) {
        if (!dialog || phase==='closed' || phase==='result') return;
        generation++; setPhase('error'); stopCapture();
        show(dialog,'[data-camera]',false);show(dialog,'[data-intro]',true);show(dialog,'[data-audio-label]',!asks?.sound);show(dialog,'[data-enable]',true);
        const button=dialog.querySelector('[data-enable]');button.disabled=false;button.textContent='Try again';status(message);
    }
    async function open(providedFeatured) {
        close();
        if (!document.querySelector('link[data-weekly-game-css]')) { const link=document.createElement('link');link.rel='stylesheet';link.href=cssURL;link.dataset.weeklyGameCss='';document.head.append(link); }
        const current=++generation;abort=new AbortController();setPhase('loading');
        challenge=providedFeatured?.challenge===true;boardNumber=providedFeatured?.board ?? 1;
        dialog=document.createElement('dialog');dialog.className='weekly-game-dialog';dialog.setAttribute('aria-label','Weekly game');
        // The iOS camera game: Close returns to the game home, where the leaderboard lives.
        dialog.innerHTML=`<header class="weekly-game-header"><button type="button" data-close aria-label="Close game">${uiIcon('close')}</button><strong data-header-title>Weekly game</strong><button type="button" class="weekly-game-flip" data-flip aria-label="Flip camera" hidden>${uiIcon('flip')}</button></header>
        <div class="weekly-game-content"><section data-intro class="weekly-game-intro"><span data-eyebrow class="weekly-game-eyebrow">THIS WEEK’S CHALLENGE</span><h1 data-title>Loading game…</h1><img data-instruction hidden alt="How to play the hand challenge" decoding="async" width="220" height="220"><p data-instructions></p><p data-practice class="weekly-game-practice">Practice on web · leaderboard scores stay on iOS for now</p></section>
        <div data-camera class="weekly-game-camera" hidden><video data-source class="weekly-game-source" muted playsinline></video><canvas data-canvas width="720" height="1280" aria-label="Live camera with game score"></canvas><i class="weekly-game-hand" data-hand hidden></i><i class="weekly-game-hand" data-hand hidden></i>
            <div class="weekly-game-panel"><div class="weekly-game-box" data-box><img data-how hidden alt="" decoding="async" width="180" height="180"><strong data-count hidden></strong><p data-line></p><span data-time></span><span data-recording class="weekly-game-recording" hidden>Recording</span><p data-tracking role="status">Looking for hands…</p><p data-notice class="weekly-game-notice" hidden></p></div><div class="weekly-game-pair"><button type="button" class="weekly-game-quiet" data-board hidden>Leaderboard</button><button type="button" class="weekly-game-primary" data-start disabled>Start</button></div><button type="button" class="weekly-game-primary" data-end hidden>End round</button></div></div>
        <section data-result class="weekly-game-result" hidden><video data-replay loop playsinline aria-label="Your challenge video"></video><button type="button" class="weekly-game-sound" data-sound aria-label="Turn sound on" hidden>${uiIcon('speaker')}</button>${challenge?challengeEnding:`<div class="weekly-game-panel"><div class="weekly-game-box"><span class="weekly-game-replay-label" data-replay-label>Video replay</span><h2 data-final-score></h2><small data-readout hidden></small></div><button type="button" class="weekly-game-primary" data-send hidden>Send</button><div class="weekly-game-share-row"><button type="button" class="weekly-game-snapchat" data-share-snapchat>${snapchatGlyph()}<span>Share on Snapchat</span></button></div><div class="weekly-game-share-row secondary"><a class="weekly-game-save" data-download download>Save video</a><button type="button" class="weekly-game-more" data-share>More…</button></div><div class="weekly-game-result-actions"><button type="button" data-leaderboard>Leaderboard</button><button type="button" data-again>Play again</button></div></div>`}</section>
        <p data-status class="weekly-game-status" role="status" aria-live="polite">Loading this week’s game…</p>
        <div class="weekly-game-controls"><label data-audio-label><input data-audio type="checkbox" checked> Include my microphone</label><button type="button" data-enable disabled>Enable camera</button><small data-privacy>Your camera stays on this device. You choose whether to share your video.</small></div></div>`;
        dialog.dataset.phase=phase;dialog.toggleAttribute('data-challenge',challenge);
        document.body.append(dialog);dialog.showModal();
        history.pushState({...history.state,weeklyGame:true},'');hadHistory=true;
        dialog.querySelector('[data-close]').onclick=()=>close();dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
        // Signing out closes every open dialog itself; the camera has to stop with it.
        const own=dialog;own.addEventListener('close',()=>{if(dialog===own)close();});
        dialog.querySelector('[data-enable]').onclick=enableCamera;dialog.querySelector('[data-start]').onclick=startRound;
        dialog.querySelector('[data-again]').onclick=playAgain;
        dialog.querySelector('[data-send]').onclick=()=>{const file=dialog.videoFile,{durationMs,poster}=dialog;if(file)onVideo({file,durationMs,poster,game:release.game_id});};
        dialog.querySelector('[data-share]').onclick=()=>shareVideo('more');
        dialog.querySelector('[data-share-snapchat]').onclick=()=>shareVideo('snapchat');
        dialog.querySelectorAll('[data-board]').forEach(button=>{button.onclick=openBoard;});
        if(challenge)dialog.querySelector('[data-save]').onclick=()=>void ending?.save();
        if(challenge){
            const places=dialog.querySelector('.weekly-game-places');dialog.querySelector('[data-places]').onclick=()=>places.showModal();
            // A tap on a place, or beside them, closes it.
            places.onclick=()=>places.close();
        } else dialog.querySelector('[data-leaderboard]').onclick=()=>close();
        dialog.querySelector('[data-end]').onclick=()=>interrupt('Round ended early.');
        dialog.querySelector('[data-flip]').onclick=flipCamera;
        dialog.querySelector('[data-replay]').onclick=({currentTarget:video})=>{if(video.paused)void video.play().catch(()=>{});else video.pause();};
        dialog.querySelector('[data-sound]').onclick=({currentTarget:button})=>{const video=dialog.querySelector('[data-replay]');video.muted=false;button.hidden=true;void video.play().catch(()=>{});};
        document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);window.addEventListener('popstate',popstate);
        try {
            const featured=providedFeatured || await api.getWeeklyGame({signal:abort.signal});
            if(current!==generation)return;
            release=featured.release;facing='user';
            show(dialog,'[data-eyebrow]',!challenge);show(dialog,'[data-practice]',!challenge);
            if(cameraGameSupport().supported)void import('./ahead.js').then(({loadReader})=>loadReader(watching(release))).catch(()=>{});
            text(dialog,'[data-title]',release?.title || 'Weekly game');text(dialog,'[data-header-title]',release?.title || 'Weekly game');
            pkg=await downloadPackage(release,AbortSignal.any?.([abort.signal,AbortSignal.timeout(30000)]) ?? abort.signal);
            if(current!==generation)return;
            overlays=await Promise.all((pkg.presentation.overlays || []).slice(0,4).map(async style=>{
                let image;
                if (/^data:image\/(png|jpeg);/.test(pkg.assets[style.asset] || '')) {
                    try {image=new Image();image.src=pkg.assets[style.asset];await image.decode();if(image.width>4096 || image.height>4096)image=null;} catch (_) {image=null;}
                }
                return {style,image};
            }));
            if(current!==generation)return;
            text(dialog,'[data-instructions]',release.rules.instructions);
            text(dialog,'[data-start]',pkg.presentation.copy?.start || 'Start');text(dialog,'[data-again]',pkg.presentation.copy?.replay || 'Play again');
            const instruction=dialog.querySelector('[data-instruction]');if(pkg.assets.instruction?.startsWith('data:image/')){for(const image of [instruction,dialog.querySelector('[data-how]')]){image.src=pkg.assets.instruction;image.hidden=false;}}
            const support=cameraGameSupport();
            if(!support.supported){setPhase('unsupported');show(dialog,'[data-enable]',false);show(dialog,'[data-audio-label]',false);status(support.message);if(support.ios){const link=document.createElement('a');link.href='https://apps.apple.com/us/app/valid-compliment-classmates/id6755367062';link.textContent='Open Valid in the App Store';link.className='weekly-game-ios-link';dialog.querySelector('.weekly-game-controls').prepend(link);}return;}
            asks=watching(release);
            // A game played with sound needs the microphone, so there is no choice to offer.
            show(dialog,'[data-audio-label]',!asks.sound);
            if (isSandboxed(release)) {
                // Load the game before asking for the camera, so a broken package never opens it.
                const next=new CameraPackageSandbox({host:pkg.host,code:pkg.code,rules:release.rules,duration:release.rules.duration_seconds,senses:asks.senses?asks:null,container:dialog,
                    onChange:(_,scored)=>{if(next!==sandbox)return;if(scored)pointTime=performance.now();if(next.error)interrupt(next.error);},
                    onHaptic:kind=>window.ValidPreferences?.haptic?.(kind)});
                sandbox=next;await next.load(abort.signal);
                if(current!==generation)return;
            }
            setPhase('intro');dialog.querySelector('[data-enable]').disabled=false;status(asks.hands && handsNeeded()!==1?'Prop up your phone and leave room for both hands.':'');
            // A challenge opens on its camera, as in the app. The tap that chose it was the player's go-ahead.
            // Not from behind another tab: Enable camera waits there instead.
            if(challenge && !document.hidden)void enableCamera();
        } catch(error) {
            if(current!==generation)return;
            setPhase('error');status(error.message || 'Could not load the game. Please retry.');
            dialog.querySelector('[data-enable]').textContent='Reload game';dialog.querySelector('[data-enable]').disabled=false;dialog.querySelector('[data-enable]').onclick=()=>{close(true,true);history.replaceState({...history.state,weeklyGame:false},'');void open(providedFeatured);};
        }
    }
    const cameraWanted=()=>({facingMode:facing,width:{ideal:720},height:{ideal:1280},frameRate:{ideal:30,max:30}});
    const watchCamera=current=>{
        const track=stream.getVideoTracks()[0],lost=()=>{if(current===generation && stream?.getVideoTracks()[0]===track)interrupt('The camera disconnected. Please retry.');};
        track.addEventListener('ended',lost);
        // A phone call takes the camera without ending it: the picture just freezes.
        track.addEventListener('mute',()=>setTimeout(()=>{if(track.muted)lost();},1000));
    };
    /** Swaps the camera and keeps the microphone. */
    async function flipCamera() {
        if(phase!=='ready')return;
        const current=generation,button=dialog.querySelector('[data-flip]'),video=dialog.querySelector('[data-source]'),old=stream.getVideoTracks()[0];
        button.disabled=true;facing=facing==='user'?'environment':'user';stream.removeTrack(old);old.stop();
        try {
            const next=await navigator.mediaDevices.getUserMedia({video:cameraWanted(),audio:false});
            if(current!==generation || !stream){next.getTracks().forEach(t=>t.stop());return;}
            stream.addTrack(next.getVideoTracks()[0]);watchCamera(current);video.srcObject=stream;await video.play();
        } catch(_) {if(current===generation){facing='user';interrupt('Could not start the camera. Please retry.');}}
        finally {button.disabled=false;}
    }
    async function enableCamera() {
        if (!dialog || ['preparing','countdown','playing','reaction','finishing'].includes(phase))return;
        if (document.querySelector('.call-overlay[open]')) { status('Finish your call before opening the camera game.'); return; }
        const current=++generation;setPhase('preparing');finishing=false;stopCapture();revoke();lastPair=null;lastPairTime=-Infinity;lastHandsTime=-Infinity;lastVisible=-Infinity;
        show(dialog,'.weekly-game-controls',true);show(dialog,'[data-enable]',true);show(dialog,'[data-flip]',false);
        const button=dialog.querySelector('[data-enable]');button.disabled=true;button.textContent='Preparing camera…';status(asks.hands?'Allow camera access. Hand tracking may take a moment to download the first time.':'Allow camera access.');
        const wantsAudio=asks.sound || dialog.querySelector('[data-audio]').checked;
        // Echo and noise clean-up would erase the very sounds a game listens for.
        const audio=asks.sound?{echoCancellation:false,noiseSuppression:false,autoGainControl:false}:wantsAudio;
        // Construct/resume in the user gesture for mobile audio policies.
        const nextRecording=new GameRecording();recording=nextRecording;
        let acquired;
        try {
            try { acquired=await navigator.mediaDevices.getUserMedia({video:cameraWanted(),audio}); }
            catch(error) {
                if (!wantsAudio || asks.sound || !['NotAllowedError','NotFoundError','OverconstrainedError'].includes(error.name)) throw error;
                if (current!==generation)return;
                acquired=await navigator.mediaDevices.getUserMedia({video:cameraWanted(),audio:false});
            }
            if(current!==generation){acquired.getTracks().forEach(t=>t.stop());return;}
            stream=acquired;watchCamera(current);
            const video=dialog.querySelector('[data-source]');video.srcObject=stream;await video.play();
            if(current!==generation)return;
            senses=asks.senses?new RoundSenses(asks,release.rules.duration_seconds):null;
            // A game played with sound alone never downloads the camera reader.
            if(asks.hands || asks.face)tracker=new WristTracker(sample=>receive(sample,current),error=>{if(current===generation)interrupt(error.message);},asks);
            const nextTracker=tracker;
            await Promise.all([nextTracker?.start(),nextRecording.prepare(stream,asks.sound?null:pkg.assets.music,pkg.presentation)]);
            if(current!==generation)return;
            if(asks.sound){
                if(!nextRecording.mic)throw new Error('Microphone access was denied. Allow microphone access in your browser settings, then try again.');
                ear=new Ear(nextRecording.audio,nextRecording.mic,(time,db,hz)=>{const row=senses?.hear(time,db,hz);if(row)sandbox?.sense('sound',row);});ear.start();
            }
            setPhase('ready');show(dialog,'[data-intro]',false);show(dialog,'[data-camera]',true);show(dialog,'[data-enable]',false);show(dialog,'[data-audio-label]',false);status('');
            const notice=wantsAudio && !stream.getAudioTracks().length;show(dialog,'[data-notice]',notice);if(notice)text(dialog,'[data-notice]','Microphone unavailable. Your video will use the game soundtrack.');
            navigator.mediaDevices.enumerateDevices?.().then(list=>{if(current===generation)show(dialog,'[data-flip]',list.filter(d=>d.kind==='videoinput').length>1);}).catch(()=>{});
            if(navigator.wakeLock) navigator.wakeLock.request('screen').then(lock=>{if(current===generation)wakeLock=lock;else void lock.release();}).catch(()=>{});
            effort=FULL;screenMs=loopedAt=0;loop(current);
        } catch(error) {
            if(current!==generation)return;
            interrupt(error.name==='NotAllowedError'?`Camera access was denied. Allow camera ${asks.sound?'and microphone ':''}access in your browser settings, then try again.`:error instanceof DOMException || !error.message?'Could not start the camera. Please retry.':error.message);
        }
    }
    function receive(sample,current) {
        if(current!==generation || !dialog)return;
        if(sample.face!==undefined){const row=senses?.seeFace(sample.timestamp,sample.face);if(row)sandbox?.sense('face',row);}
        if(!asks.hands)return;
        lastPair=sample.pair;lastPairTime=sample.timestamp;if(sample.hands?.length){lastHandsTime=sample.timestamp;lastHands=sample.hands;}
        if (['playing','reaction','finishing'].includes(phase)) {
            const elapsed=sample.timestamp-playStart;
            const row=evidence.append(elapsed,sample.pair,sample.hardBreak);
            // Only frames captured inside the round reach the package, as on iOS.
            if(sandbox){if(elapsed>=0 && elapsed<release.rules.duration_seconds*1000)sandbox.observe(row,sample.hands||[],elapsed);}
            else if(row){const prior=scene.score;scene=engine.frame({samples:[row]});if(scene.score>prior)pointTime=performance.now();}
        }
    }
    function startRound() {
        if(phase!=='ready' || !canStart(performance.now()) || (sandbox && !sandbox.loaded))return;
        const seed=crypto.getRandomValues(new Uint32Array(1))[0];
        if(sandbox){engine=null;scene=null;void sandbox.start(seed);}
        else {engine=createCameraGame();scene=engine.start({protocol:1,seed,rules:release.rules});}
        if(challenge && boards)void serverRound().start();
        evidence=new CameraEvidence(release.rules.duration_seconds);countStart=performance.now();setPhase('countdown');pointTime=-Infinity;
        status(pkg.presentation.copy?.countdown || 'Step back. Get ready!');show(dialog,'[data-flip]',false);
        recording.audio?.resume().catch(()=>{});
    }
    function loop(current) {
        if(current!==generation || !dialog)return;
        if(document.querySelector('.call-overlay[open]')) {interrupt('Your call interrupted the round. Play again after the call.');return;}
        // Nobody is playing behind the leaderboard, so the camera isn't read or drawn there.
        if(board){raf=requestAnimationFrame(()=>loop(current));return;}
        const now=performance.now(),rules=release.rules;
        if(phase==='countdown' && now-countStart>=rules.countdown_seconds*1000){
            try {playStart=now;effort=effortFor({lookMs:tracker?.processorMs,screenMs});Object.assign(dialog.querySelector('[data-canvas]'),{width:WIDTH*effort.size,height:HEIGHT*effort.size});tracker?.settle();readout=wantsReadout()?new Readout(tracker,now,effort.size):null;senses?.begin(now);recording.start(dialog.querySelector('[data-canvas]'),pkg.presentation,effort);setPhase('playing');status('Go!');}
            catch(error){interrupt(error.message);return;}
        }
        if(phase==='playing' && now-playStart>=rules.duration_seconds*1000){setPhase('reaction');tracker?.roundOver();if(readout){text(dialog,'[data-readout]',readout.line(now));show(dialog,'[data-readout]',true);}recording.stopMusic();status(pkg.presentation.copy?.reaction || 'Time’s up!');}
        if(phase==='playing'){sandbox?.advance(now-playStart);readout?.drew();}
        if(['reaction','finishing'].includes(phase))sandbox?.flush();
        if(phase==='reaction' && now-playStart>=(rules.duration_seconds+rules.reaction_seconds)*1000){void finishRound(current);return;}
        panel(now);
        if(['ready','countdown','playing'].includes(phase))void tracker?.capture(dialog.querySelector('[data-source]'),now,rules.camera_tracking?.sample_rate_hz || 30,facing==='user');
        if(loopedAt)screenMs+=(Math.min(100,now-loopedAt)-screenMs)*(screenMs?.1:1);loopedAt=now;
        if(now-drawnAt>=effort.drawEvery){drawnAt=now;draw(now);}
        raf=requestAnimationFrame(()=>loop(current));
    }
    /** The words under the camera, in the app's order: how to play, the countdown, then one line while it records. */
    function panel(now) {
        const box=dialog.querySelector('[data-box]'),rules=release.rules,copy=pkg.presentation.copy || {},left=(from,seconds)=>Math.max(0,Math.ceil(seconds-(now-from)/1000));
        // Games that draw across the picture keep to one line.
        const compact=Boolean(sandbox?.spriteImages.size),look=['playing','finishing'].includes(phase)?compact?'line':'playing':phase;
        const put=(selector,value)=>{const element=box.querySelector(selector),said=String(value ?? '');if(element.textContent!==said)element.textContent=said;if(element.hidden!==!said)element.hidden=!said;};
        if(box.dataset.look!==look)box.dataset.look=look;
        const visible=trackingVisible(now),needsFace=asks.face && !senses?.inView(now,tracker?.fresh(500)),hint=needsFace?'Get your face in the picture':!asks.hands?'':visible?(handsNeeded()===1?'Hand found · Ready':'Hands in view'):handsNeeded()===1?'Looking for hands…':copy.tracking || 'Looking for hands…';
        const count=phase==='countdown'?left(countStart,rules.countdown_seconds):0;
        put('[data-count]',phase==='countdown'?(count>0?count:'Get in position'):'');
        put('[data-line]',phase==='ready'?rules.instructions:phase==='countdown'?copy.countdown || 'Step back. Get ready!':phase==='reaction'?copy.reaction || 'Time’s up!':phase==='finishing'?'Finishing…':game()?.prompt || '');
        const seconds=left(playStart,rules.duration_seconds);
        put('[data-time]',phase==='playing'?(compact?`${seconds}s`:`${seconds}s left`):phase==='reaction'?`Recording your reaction · ${left(playStart,rules.duration_seconds+rules.reaction_seconds)}s`:'');
        show(box,'[data-recording]',phase==='reaction' || (phase==='playing' && !compact));
        put('[data-tracking]',['ready','countdown'].includes(phase) || (phase==='playing' && !compact)?hint:needsFace && phase==='playing'?hint:'');
        box.querySelector('[data-tracking]').classList.toggle('ready',Boolean(visible));
        const start=dialog.querySelector('[data-start]'),end=dialog.querySelector('[data-end]');
        start.hidden=phase!=='ready';start.disabled=!canStart(now);show(dialog,'.weekly-game-pair [data-board]',phase==='ready' && challenge && Boolean(boards));end.hidden=!['countdown','playing'].includes(phase);
        const ends=phase==='countdown'?'Cancel countdown':'End round';if(end.textContent!==ends)end.textContent=ends;
        // Green rings on the hands being followed: on the screen, never in the video.
        const canvas=dialog.querySelector('[data-canvas]'),scale=Math.min(canvas.clientWidth/WIDTH,canvas.clientHeight/HEIGHT),w=WIDTH*scale,h=HEIGHT*scale;
        const seen=asks.hands && ['ready','countdown','playing'].includes(phase) && now-lastHandsTime<(tracker?.fresh(300) ?? 300)?lastHands:[];
        dialog.querySelectorAll('[data-hand]').forEach((ring,i)=>{
            const x=seen[i*2],y=seen[i*2+1];ring.hidden=x===undefined;if(ring.hidden)return;
            const at=onCanvas(x,y);ring.style.transform=`translate(${canvas.offsetLeft+(canvas.clientWidth-w)/2+at.x*scale-18}px,${canvas.offsetTop+(canvas.clientHeight-h)/2+at.y*scale-18}px)`;
        });
    }
    /** The part of the camera the game sees, and where it sits on the canvas. */
    function placed() {
        const w=WIDTH,h=HEIGHT,video=dialog.querySelector('[data-source]'),part=cameraPart(video.videoWidth,video.videoHeight,asks.fill);
        const fit=video.videoWidth?Math.min(w/part.width,h/part.height):0,fw=part.width*fit,fh=part.height*fit;
        return {part,fit,fw,fh,ox:(w-fw)/2,oy:(h-fh)/2};
    }
    const onCanvas=(x,y)=>{const {fw,fh,ox,oy}=placed();return {x:ox+x*fw,y:oy+(1-y)*fh};};
    function draw(now) {
        const canvas=dialog.querySelector('[data-canvas]'),ctx=canvas.getContext('2d'),video=dialog.querySelector('[data-source]'),w=WIDTH,h=HEIGHT;
        ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
        ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
        const {part,fit,fw,fh,ox,oy}=placed();
        if(fit){ctx.save();if(facing==='user'){ctx.translate(w,0);ctx.scale(-1,1);}ctx.drawImage(video,part.x,part.y,part.width,part.height,ox,oy,fw,fh);ctx.restore();}
        const p=pkg.presentation,c=p.counter||{};
        const label=(value,x,y,size=40)=>{ctx.font=`${size}px Jua, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=5;ctx.strokeStyle='rgba(0,0,0,.65)';ctx.strokeText(value,x,y);ctx.fillText(value,x,y);};
        ctx.fillStyle=color(c.color,'#FFFFFF');
        if(['playing','reaction'].includes(phase) && sandbox && fit){
            const at=(now-playStart)/1000;let drawn=0;
            for(const placed of sandbox.state.sprites){
                const image=sandbox.spriteImages.get(placed.key);if(!image || placed.alpha<MIN_SPRITE_ALPHA)continue;
                const s=sandbox.lead.ahead(advanceSprite(placed,at-sandbox.spriteTime),at),sw=fw*s.width,sh=sw*image.naturalHeight/image.naturalWidth;
                ctx.save();ctx.globalAlpha=s.alpha;ctx.translate(ox+s.x*fw,oy+(1-s.y)*fh);ctx.rotate(s.rotation);ctx.drawImage(image,-sw/2,-sh/2,sw,sh);ctx.restore();drawn++;
            }
            if(canvas.dataset.sprites!==String(drawn))canvas.dataset.sprites=String(drawn);
        }
        const scene=game();
        if(['playing','reaction'].includes(phase)){
            if(c.enabled!==false){
                const bw=clamp(c.width,.1,.9,.44)*w,bh=bw/3,cx=clamp(c.x,.1,.9,.5)*w,cy=(1-clamp(c.y,.1,.95,.93))*h;
                ctx.save();ctx.globalAlpha=clamp(c.background_opacity,0,1,.6);ctx.fillStyle=color(c.background,'#000000');ctx.beginPath();ctx.roundRect(cx-bw/2,cy-bh/2,bw,bh,24);ctx.fill();ctx.restore();label(`${scene.score} ${release.rules.score_unit || 'points'}`,cx,cy,42);
            }
            if(p.points?.enabled!==false && now-pointTime<650){ctx.fillStyle=color(p.points?.color,'#A1FF3D');label(String(p.points?.text||'+1').slice(0,8),w/2,h*.25-(now-pointTime)*.06,70);}
            for(const t of scene.targets){ctx.strokeStyle=color(release.rules.accent,'#00E5C4');ctx.lineWidth=6;ctx.strokeRect(ox+t.x_min/10000*fw,oy+(1-t.y_max/10000)*fh,(t.x_max-t.x_min)/10000*fw,(t.y_max-t.y_min)/10000*fh);}
        }
        // The marks are for the video; before it records they'd only show through the words.
        if(['ready','countdown'].includes(phase))return;
        for(const {style,image} of overlays){
            const ow=w*clamp(style.width,.1,.6,.34),oh=style.text?ow*.2:Math.min(ow,image?ow*image.height/image.width:ow*.2),inset=w*clamp(style.inset,.02,.2,.065);
            const x=String(style.corner).endsWith('right')?w-inset-ow:inset,y=String(style.corner).startsWith('top')?inset:h-inset-oh;
            ctx.save();ctx.globalAlpha=clamp(style.opacity,0,1,.95)*clamp(style.background_opacity,0,1,.45);ctx.fillStyle=color(style.background,'#000000');ctx.beginPath();ctx.roundRect(x,y,ow,oh,10);ctx.fill();ctx.restore();
            ctx.save();ctx.globalAlpha=clamp(style.opacity,0,1,.95);const icon=oh*.75;if(image)ctx.drawImage(image,x+6,y+(oh-icon)/2,icon,icon);
            ctx.fillStyle=color(style.color,'#FFFFFF');ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`${Math.min(32,oh*.55)}px Jua, sans-serif`;ctx.fillText(String(style.text||'').slice(0,64),x+(image?icon+10:0)+(ow-(image?icon+10:0))/2,y+oh/2,ow-(image?icon+18:12));ctx.restore();
        }
        ctx.fillStyle='#FFFFFF';if(!overlays.length)label('validapp.lol',w*.26,h*.93,32);if(!challenge){ctx.font='22px Jua, sans-serif';ctx.textAlign='right';ctx.fillText('PRACTICE',w*.94,h*.94);}
    }
    async function finishRound(current) {
        if(finishing || current!==generation)return;finishing=true;setPhase('finishing');status('Finishing your video…');
        try {
            // Reaction time normally drains the one in-flight observation. A
            // slow tracker must never produce a partially finalized score.
            const deadline=performance.now()+5000,pending=()=>tracker?.busy || sandbox?.hasPendingSamples;
            while(pending() && !sandbox?.error && performance.now()<deadline){sandbox?.flush();await new Promise(resolve=>setTimeout(resolve,25));}
            if(current!==generation)return;
            if(sandbox?.error)throw new Error(sandbox.error);
            if(pending())throw new Error('Tracking could not finish. Please retry.');
            const scene=game();
            const recordedMs=Math.round(performance.now()-playStart),blob=await recording.finish();if(current!==generation)return;
            stopCapture();setPhase('result');revoke();videoURL=URL.createObjectURL(blob);
            const extension=blob.type.includes('mp4')?'mp4':'webm';dialog.videoFile=new File([blob],`valid-${release.game_id}-${scene.score}.${extension}`,{type:blob.type});
            dialog.durationMs=recordedMs;dialog.querySelector('[data-canvas]').toBlob(picture=>{if(current===generation && picture)dialog.poster=new File([picture],'chat-video-thumbnail.jpg',{type:'image/jpeg'});},'image/jpeg',.8);
            show(dialog,'[data-send]',Boolean(onVideo));
            const replay=dialog.querySelector('[data-replay]');
            // The last picture stays up until the video starts.
            replay.poster=dialog.querySelector('[data-canvas]').toDataURL('image/jpeg',.7);replay.src=videoURL;
            const download=dialog.querySelector('[data-download]');download.href=videoURL;download.download=dialog.videoFile.name;
            if(challenge)endRound(current,scene.score);else text(dialog,'[data-final-score]',`${scene.score} ${release.rules.score_unit || 'points'}`);if(!challenge)text(dialog,'[data-replay-label]','PRACTICE');
            show(dialog,'[data-camera]',false);show(dialog,'[data-result]',true);show(dialog,'.weekly-game-controls',false);status(challenge?'':'Practice complete. Your video is ready to share.');
            // Safari only starts a video with sound from a tap, so it begins silent there, with a way to turn it on.
            replay.muted=false;replay.play().catch(()=>{if(current!==generation)return;replay.muted=true;show(dialog,'[data-sound]',true);replay.play().catch(()=>{});});
        } catch(error) {if(current===generation)interrupt(error.message);}
    }
    /** The card after a challenge's round, as iOS placeCard: the score being saved, then your place at school this week with
     *  who is around you, or your best alone. */
    function endRound(current,score) {
        const best=`Best ${keepBest(release.game_id,score).toLocaleString('en-US')}`;
        // 67 is counted again from where the hands were. The other games report their score, so their hands stay here.
        const sent=release.score_validator==='hand-motion-v1'?evidence.payload:{frames:release.rules.duration_seconds*60,samples:[],score};
        const mine=ending={best,saving:false,saved:!boards,error:'',async save() {
            if(mine.saving || mine.saved)return;
            mine.saving=true;mine.error='';lastBoard=null;drawEnding();
            try {const answer=await serverRound().save(sent);if(mine===ending)lastBoard=answer;mine.saved=true;}
            catch(error) {mine.error=error?.kind?error.message:'Couldn’t save your score. Check your connection and retry.';}
            mine.saving=false;if(mine===ending && current===generation)drawEnding();
        }};
        drawEnding();void mine.save();
    }
    function drawEnding() {
        if(!ending || !dialog || phase!=='result')return;
        const {best,saving,saved,error}=ending,user=boards?.user?.id,rank=saved?placeAtSchool(lastBoard,user):null,around=rank?neighbors(lastBoard,user):[];
        const title=saving?'Saving score…':!saved?'Score not saved yet':rank?`#${rank} at your school this week`:best,card=dialog.querySelector('.weekly-game-card [data-board]');
        text(card,'[data-final-score]',title);card.disabled=!boards || !saved;show(card,'[data-opens]',!card.disabled);
        card.querySelector('[data-near]').innerHTML=nearMarkup(around,user);show(card,'[data-near]',around.length>0);
        if(around.length)card.setAttribute('aria-label',[title,...around.map(entry=>spoken(entry,user))].join('. '));else card.removeAttribute('aria-label');
        text(dialog,'[data-save-error]',error);show(dialog,'[data-save-error]',Boolean(error));show(dialog,'[data-save]',!saved && !saving);
        dialog.querySelector('[data-again]').disabled=saving;
    }
    async function shareVideo(target) {
        const file=dialog?.videoFile;if(!file)return;
        const buttons=[...dialog.querySelectorAll('[data-share],[data-share-snapchat]')];buttons.forEach(b=>{b.disabled=true;});
        try {const message=await shareResultFile(file,{target,title:release.title,text:`I got ${game().score} on ${release.title}! Play on validapp.lol`});if(message){status(message);dialog.dataset.said='';}}
        finally {if(dialog)buttons.forEach(b=>{b.disabled=false;});}
    }
    return {open,close};
}
