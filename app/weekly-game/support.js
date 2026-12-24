// What this browser needs before a camera game asks for the camera, whatever its
// name. Full rounds have been played in Chrome's, Safari's and Firefox's engines.
import { recordingType } from './recording.js';

export function cameraGameSupport() {
    const watches=Boolean(navigator.mediaDevices?.getUserMedia && window.Worker && window.createImageBitmap && recordingType());
    return watches?{supported:true}:{supported:false,message:'Update your browser to play camera challenges.'};
}
