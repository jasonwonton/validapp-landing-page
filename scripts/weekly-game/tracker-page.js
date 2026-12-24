// The camera reader on a hidden page of ours, for browsers whose workers have no graphics
// (iPhones before iOS 17). The game hands it one end of a private channel.
import { watch } from './tracker-watch.js';

addEventListener('message', function connect({ source, origin, data, ports: [port] }) {
    if (source !== parent || origin !== location.origin || data !== 'valid-camera-reader' || !port) return;
    removeEventListener('message', connect);
    watch(port, () => document.createElement('canvas'));
});
