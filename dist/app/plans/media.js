import { prepareChatMedia } from "../chat/media.js";
import { deliverChatMedia } from "../media-delivery.js";
import { timeZone } from "../friends/model.js";

export async function prepareAttachment(file, page, config) {
    const prepared = await prepareChatMedia(file, { config });
    if (prepared.kind === "video") {
        if (!page.can_add_videos || !(prepared.durationMs > 0 && prepared.durationMs <= page.video_max_seconds * 1000)) {
            throw new Error("Choose a shorter video.");
        }
    } else if (prepared.kind !== "photo") throw new Error("Choose a photo or video.");
    return {
        chat_id:page.chat_id, plan_id:page.plan_id, file:prepared.file, thumbnail:prepared.thumbnail,
        duration_ms:prepared.durationMs, content_type:prepared.contentType || prepared.file.type,
        ingest:prepared.ingest, view_once:false, send_request_id:crypto.randomUUID(),
        upload_request_id:crypto.randomUUID(), clip_group_id:crypto.randomUUID(),
    };
}

// Held only while the review is visible. A retry resumes the same upload,
// without putting a private Hangout attachment into the general chat outbox.
export function sendAttachment(api, userId, record, signal, onStatus) {
    return deliverChatMedia(api,userId,record,{
        signal, onStatus,
        sendPlanClips(segments, ids) {
            return api.request(`/users/${encodeURIComponent(userId)}/chats/${encodeURIComponent(record.chat_id)}/clip-messages`,{
                method:"POST", signal, body:JSON.stringify({
                    plan_id:record.plan_id, clip_group_id:record.clip_group_id, timezone:timeZone(),
                    view_once:false, segments:segments.map(({media_asset_id}, i) => ({ media_asset_id, client_request_id:ids[i] })),
                }),
            });
        },
    });
}
