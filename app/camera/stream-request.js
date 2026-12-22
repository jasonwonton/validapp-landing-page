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
