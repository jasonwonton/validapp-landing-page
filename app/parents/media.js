// The child's photos and videos, in this page's memory only. A For You
// profile's file needs its media key as a header, so it is read here as
// bytes and shown from a blob; everything else is the server's signed link.
// Nothing goes to the service worker: not the key, not the picture (dom.js
// loadPhoto).

import { avatar as avatarElement, loadPhoto } from "./dom.js";

export function createMedia({ api, client }) {
    let files = new Map();
    const absolute = (url) => (api.assetURL ? api.assetURL(url) : url);

    function keep(key, read) {
        const held = files;
        if (!held.has(key)) {
            const loading = read().then((blob) => (blob ? URL.createObjectURL(blob) : null)).then((url) => {
                // The child or the session changed while it was on its way.
                if (url && files !== held) URL.revokeObjectURL(url);
                return files === held ? url : null;
            });
            held.set(key, loading);
            loading.catch(() => held.delete(key));
        }
        return held.get(key);
    }

    return {
        /** A link this page can show, or null: `{ url, headers }`. */
        async source({ url, headers = {} }) {
            if (!url) return null;
            if (!Object.keys(headers || {}).length) return absolute(url);
            return keep(url, () => client.keyedMedia(url, headers));
        },
        /** A For You profile’s photo in its circle; the plain person until it arrives, or when it has none. */
        profilePhoto(childId, profile, size) {
            const shell = avatarElement({ title: profile.username, size });
            if (!profile.has_avatar) return shell;
            void keep(`avatar:${profile.id}`, () => client.avatar(childId, profile.id))
                .then((url) => (url ? loadPhoto(url) : null)).then((image) => { if (image) shell.replaceChildren(image); }).catch(() => null);
            return shell;
        },
        /** The last child’s files go: their blobs are released and late ones dropped. */
        forget() {
            const old = files;
            files = new Map();
            for (const loading of old.values()) loading.then((url) => { if (url) URL.revokeObjectURL(url); }).catch(() => null);
        },
    };
}
