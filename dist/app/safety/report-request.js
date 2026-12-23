// What a report's request carries. Apart from report-model.js because api.js
// loads at startup and needs only these, not the report screens' words.

/** Query for report-question and reports/users: `reason` only when typed, `category`, `photo_id`. */
export function reportQuery({ reason, category, photoId } = {}) {
    const params = new URLSearchParams();
    const text = String(reason || "").trim();
    if (text) params.set("reason", text);
    if (category) params.set("category", category);
    if (photoId) params.set("photo_id", photoId);
    return params;
}

/** JSON body for chats/{id}/report. */
export function chatReportBody({ reason, category, photoId } = {}) {
    const body = { reason: String(reason || "").trim().slice(0, 500) };
    if (category) body.category = category;
    if (photoId) body.photo_id = photoId;
    return body;
}
