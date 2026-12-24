import { TRACKER_PAGE_URL, TRACKER_URL } from './tracker-asset.js';
import { ChipTrial, chipFor, keepChip, lastTry, middle, readerKind, reviewRound } from './reader-chip.js';
import { wantsReadout } from './readout.js';

export class WristContinuity {
    constructor() { this.last = null; }
    observe(pair, timestamp) {
        if (!pair || pair.length !== 4 || !pair.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) return {pair:null,hardBreak:false};
        if (pair[2] - pair[0] <= 0.12) { this.last = null; return {pair:null,hardBreak:true}; }
        let hardBreak = false;
        if (this.last) {
            const dt = (timestamp - this.last.timestamp) / 1000;
            hardBreak = dt <= 0 || dt > 0.15 || pair.some((v,i) => Math.abs(v-this.last.pair[i]) > (i%2 ? Math.min(0.3,0.05+dt*4) : Math.min(0.18,0.025+dt*1.5)));
        }
        this.last = {pair,timestamp}; return {pair,hardBreak};
    }
}

// Every detected wrist (0–2), screen-sorted, for games that play with one hand.
export function detectedHands(hands) {
    return Array.isArray(hands) && [0,2,4].includes(hands.length) && hands.every(v => Number.isFinite(v) && v >= 0 && v <= 1) ? hands : [];
}

/** The part of a camera picture a game uses. `fill` takes the tall middle, the way the iPhone fills its screen. */
export function cameraPart(width, height, fill) {
    const w = fill ? Math.min(width, height * 9 / 16) : width, h = fill ? Math.min(height, width * 16 / 9) : height;
    return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

/** What a game needs watched, from its release. Hand games follow wrists or, with the "hands" profile, hand centres. */
export function watching(release) {
    const game = release.rules.game ?? {}, senses = release.camera_mode === 'hand-package-v4';
    const centers = release.rules.camera_tracking?.profile === 'hands';
    const hands = senses && game.hands === 0 ? '' : centers ? 'centers' : 'wrists';
    const face = senses && game.face === true;
    // Wrists need the whole picture and more of its detail; the closer readers don't.
    return { hands, oneHand: game.hands === 1, face, sound: senses && game.sound === true, senses, fill: hands !== 'wrists', longSide: hands === 'wrists' ? 960 : 640 };
}

// On the page each look holds up the picture, so it looks half as often.
const PAGE_LOOKS_PER_SECOND = 15, FIRST_LOOKS = 4, KEEPS_UP_MS = 30, PLAINLY_SLOW_MS = 100;

/** The reader on its own hidden page, answering like a worker does. */
async function openReaderPage() {
    const frame = document.createElement('iframe'), { port1, port2 } = new MessageChannel();
    Object.assign(frame, { className: 'weekly-game-sandbox', title: 'Camera reader', tabIndex: -1, src: TRACKER_PAGE_URL });
    frame.setAttribute('aria-hidden', 'true');
    await new Promise(resolve => { frame.onload = resolve; (document.querySelector('.weekly-game-dialog[open]') || document.body).append(frame); });
    frame.contentWindow.postMessage('valid-camera-reader', location.origin, [port2]);
    port1.terminate = () => { port1.close(); frame.remove(); };
    return port1;
}

export class WristTracker {
    constructor(onSample, onError, asks = { hands: 'wrists', face: false, fill: false, longSide: 960 }) { this.onSample=onSample; this.onError=onError; this.asks=asks; this.closed=false; this.busy=false; this.continuity=new WristContinuity(); this.lastVideoTime=-1; this.lastCapture=-Infinity; this.lookMs=0; this.looks=[]; this.total=0; this.trial=null; this.settled=this.asked=false; this.patientUntil=0; this.kind=readerKind(asks); this.tried=lastTry(this.kind); }
    /** Face games don't read hands, so they don't blame them. */
    says(handWords, otherWords) { return new Error(this.asks.hands ? handWords : otherWords); }
    /** How long what was last seen still counts as now, by this phone's own pace. */
    fresh(least) { return Math.max(least, Math.min(1500, this.lookMs*2.5)); }
    async start() {
        if (!window.Worker || !window.createImageBitmap) throw new Error('Update your browser to play camera challenges.');
        let slow;
        // A first go downloads about 11 MB: most of a minute on a slow phone line.
        const tooSlow=new Promise((_,reject)=>{slow=setTimeout(()=>reject(this.says('Hand tracking took too long to load. Check your connection and retry.','Could not load the game. Please retry.')),120000);});
        const closed=new Promise((_,reject)=>{this.rejectStart=reject;});
        try {
            const load=async()=>{
                const {readerOnItsWay}=await import('./ahead.js');await readerOnItsWay(this.asks);
                if (chipFor(this.kind)==='GPU' && await this.load(new Worker(TRACKER_URL),{chip:'GPU'})) return;
                if (await this.load(new Worker(TRACKER_URL))) return;
                if (!await this.load(await openReaderPage(),{looksPerSecond:PAGE_LOOKS_PER_SECOND})) throw this.says('Hand tracking could not start on this browser. Please try the latest Chrome.','Could not start the camera. Please retry.');
            };
            await Promise.race([load(),tooSlow,closed]);
        } finally { clearTimeout(slow); this.rejectStart=null; }
        this.ready=true;
    }
    /** Loads the reader into a worker, or its page. False when it can't look there: no graphics, or a graphics chip that won't. */
    load(worker,{looksPerSecond=Infinity,chip='CPU'}={}) {
        if (this.closed) { worker.terminate(); throw new DOMException('Closed','AbortError'); }
        return new Promise((resolve,reject) => {
            this.use(worker,{looksPerSecond,chip},loaded=>resolve(loaded),error=>{ reject(error); this.onError(error); });
            worker.postMessage({type:'init',hands:this.asks.hands,oneHand:this.asks.oneHand,face:this.asks.face,chip});
        });
    }
    use(worker,{looksPerSecond,chip},loaded,failed) {
        this.worker=worker; this.looksPerSecond=looksPerSecond; this.chip=chip; this.looks=[];
        // The processor can always step in for the graphics chip, so a chip that fails never ends a round.
        const wrong=(error,ready)=>{ if (this.closed || this.worker!==worker) return; if (chip==='CPU') failed(error); else if (ready) void this.useProcessor(); else { keepChip(this.kind,'CPU'); worker.terminate(); loaded(false); } };
        worker.onerror=()=>wrong(this.says('Hand tracking could not start on this browser. Please try the latest Chrome.','Could not start the camera. Please retry.'),this.ready);
        worker.onmessage=({data})=>{
            if (this.closed || this.worker!==worker) return;
            if (data.type==='ready') loaded(true);
            else if (data.type==='no-graphics') { worker.terminate(); loaded(false); }
            else if (data.type==='sample') { this.sample(data); this.tryChip(); }
            else if (data.type==='error') wrong(data.loaded?this.says('Hand tracking stopped. Please retry.','Could not read the camera. Please retry.'):this.says('Hand tracking could not load. Check your connection and try again.','Could not load the game. Please retry.'),data.loaded);
        };
    }
    sample(data) {
        clearTimeout(this.frameTimeout); clearTimeout(this.trialTimeout); this.busy=false;
        this.total++; const took=performance.now()-data.timestamp; this.lookMs+=(took-this.lookMs)*(this.lookMs?.2:1);
        if (Number.isFinite(data.ms)) { this.looks.push(data.ms); if (this.looks.length>600) this.looks.shift(); this.trial?.pair(data.timestamp,'cpu',data); }
        this.onSample({...this.continuity.observe(data.pair,data.timestamp),hands:detectedHands(data.hands),face:data.face,timestamp:data.timestamp});
    }
    /** A processor that keeps up with the camera is left alone. A slower one is compared with the graphics chip, before the round. */
    tryChip() {
        if (this.trial || this.tried || this.settled || this.chip!=='CPU' || this.looksPerSecond!==Infinity || this.looks.length<2 || this.looks.length>FIRST_LOOKS) return;
        // The first look is slow on every phone. A second one this slow says enough.
        if (this.looks.length<FIRST_LOOKS && this.looks[1]<PLAINLY_SLOW_MS) return;
        if (this.asked) return; this.asked=true;
        if ((middle(this.looks)>KEEPS_UP_MS || wantsReadout()) && ChipTrial.wanted(this.asks)) this.trial=new ChipTrial(this.asks,result=>this.choose(result));
    }
    /** The trial is over. The chip takes over with its reader already loaded. */
    choose(result) {
        this.trial=null; this.tried=result;
        if (!result.worker) return;
        this.worker.terminate(); clearTimeout(this.frameTimeout); this.busy=false;
        this.use(result.worker,{looksPerSecond:Infinity,chip:'GPU'},()=>{},this.onError);
    }
    /** The round begins: whoever reads now keeps reading. */
    settle() { this.settled=true; this.trial?.stop(); this.trial=null; this.looks=[]; }
    /** How long the phone's processor takes over one look. */
    get processorMs() { return this.tried?.cpu ?? middle(this.looks.slice(-10)); }
    /** The round is over. */
    roundOver() { if (this.chip==='GPU') reviewRound(this.kind,this.looks); }
    /** The graphics chip let go or went wrong, perhaps mid-round. */
    async useProcessor() {
        keepChip(this.kind,'CPU'); this.worker.terminate(); clearTimeout(this.frameTimeout); this.ready=false; this.busy=false;
        try { this.ready=await this.load(new Worker(TRACKER_URL)); } catch (_) { /* onError has said so. */ }
    }
    async capture(video, timestamp, sampleRate=30, mirrored=true) {
        if (this.closed || !this.ready || this.busy || video.readyState<2 || video.currentTime===this.lastVideoTime || timestamp-this.lastCapture<1000/Math.min(sampleRate,this.looksPerSecond)) return;
        this.busy=true; this.lastVideoTime=video.currentTime; this.lastCapture=timestamp;
        try {
            const part=cameraPart(video.videoWidth,video.videoHeight,this.asks.fill),scale=Math.min(1,this.asks.longSide/Math.max(part.width,part.height));
            const image=await createImageBitmap(video,part.x,part.y,part.width,part.height,{resizeWidth:Math.max(1,Math.round(part.width*scale)),resizeHeight:Math.max(1,Math.round(part.height*scale))});
            if (this.closed) { image.close(); return; }
            await this.trial?.show(image,timestamp,mirrored);
            if (this.closed || !this.ready) { image.close(); return; }
            // The chip builds its programs on its first looks, which can take seconds and hold up everything else that draws.
            if (this.trial) this.trialTimeout=setTimeout(()=>{ this.patientUntil=performance.now()+20000; this.trial?.inTheWay(); },2500);
            this.frameTimeout=setTimeout(()=>this.chip==='GPU'?void this.useProcessor():this.onError(this.says('Hand tracking stopped responding. Please retry.','Could not read the camera. Please retry.')),this.trial || timestamp<this.patientUntil || (this.chip==='GPU' && this.looks.length<3)?15000:5000);
            this.worker.postMessage({type:'frame',image,timestamp,mirrored,compared:Boolean(this.trial)},[image]);
        } catch (_) { this.busy=false; if (!this.closed) this.onError(new Error('Could not read the camera. Please retry.')); }
    }
    close() { this.closed=true; clearTimeout(this.frameTimeout); clearTimeout(this.trialTimeout); this.rejectStart?.(new DOMException('Closed','AbortError')); this.rejectStart=null; this.settle(); this.worker?.terminate(); this.worker=null; this.busy=false; }
}
