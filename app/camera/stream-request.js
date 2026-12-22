// Ask for the camera inside the tap itself. iOS (notably an installed web app)
// can refuse a getUserMedia made after awaiting the camera module; the camera
// then adopts this stream. Constraints match live-camera.js cameraConstraints.
export function cameraStreamRequest(facing) {
    if (!navigator.mediaDevices?.getUserMedia) return null;
    const request = navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
    request.catch(() => null);
    return request;
}
export function releaseStreamRequest(request) {
    request?.then((stream) => stream?.getTracks().forEach((track) => track.stop())).catch(() => null);
}

// Permission is already granted here. WebKit can leave play() pending even
// after attaching a live track. Never request a second camera to recover.
export async function startCameraPreview(video, stream, signal, timeoutMs = 2000) {
    for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        let timer, abort;
        const playing = () => !video.paused && video.readyState >= 2 && video.videoWidth && video.videoHeight;
        let frame;
        try {
            const ready = new Promise((resolve,reject) => {
                frame = () => { if (playing()) resolve(true); };
                abort = () => reject(signal.reason);
                video.addEventListener("playing",frame);
                signal.addEventListener("abort",abort,{once:true});
                timer = setTimeout(() => resolve(Boolean(playing())),timeoutMs);
            });
            video.srcObject = stream;
            if (await Promise.race([ready,video.play().then(()=>true)])) return;
        } finally {
            clearTimeout(timer);
            video.removeEventListener("playing",frame);
            signal.removeEventListener("abort",abort);
        }
        signal.throwIfAborted();
        video.srcObject = null;
    }
    throw new DOMException("Camera preview did not start","TimeoutError");
}
