// The camera reader in a worker of its own, so a slow look never holds up the picture.
import { watch } from './tracker-watch.js';

watch(self, () => new OffscreenCanvas(1, 1));
