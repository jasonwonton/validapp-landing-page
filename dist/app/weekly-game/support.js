// What this browser needs before a camera game asks for the camera, whatever its
// name. Full rounds have been played in Chrome's, Safari's and Firefox's engines.
import { cameraGamesOn } from './compat.js';
import { recordingType } from './recording.js';

export function cameraGameSupport() {
    if(!cameraGamesOn()) {
        const ua=navigator.userAgent;
        if(/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints>1))return {supported:false,ios:true,message:'Play camera challenges in the Valid iOS app. You can still view the leaderboard here.'};
        if(!/Chrome\/|Chromium\/|Edg\//.test(ua))return {supported:false,message:'To play camera challenges on the web, open Valid in Chrome. You can still view the leaderboard here.'};
    }
    const watches=Boolean(navigator.mediaDevices?.getUserMedia && window.Worker && window.createImageBitmap && recordingType());
    return watches?{supported:true}:{supported:false,message:'Update your browser to play camera challenges.'};
}
