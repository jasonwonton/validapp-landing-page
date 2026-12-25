// A race's link goes out through the account's own chats, and to other apps too while any browser can open it
// (ForYouShareSheet, `.race`).
import { createForYouAPI } from '../for-you/api.js';
import { feedStyles } from '../for-you/post-editor-style.js';
import { shareSheet } from '../for-you/share.js';

/** @param {{ api: object, getConfig: () => object, url: string, first?: string|null, web?: boolean }} options `first`: the chat it is for, or came from */
export async function sendToChats({ api, getConfig, url, first = null, web = false }) {
    await feedStyles();
    const feed = createForYouAPI({ getAPI: () => api, getUserId: () => api.user?.id || null, getConfig });
    await shareSheet({ race: { url, first, web }, api: feed, chatsEnabled: feed.chatsEnabled() });
}
