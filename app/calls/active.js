import { serverClock } from "../server-clock.js";

// CallConflictRecoveryPolicy.canJoin. Explicit server eligibility supersedes
// the invitation state, including for a group a viewer previously left.
export function remaining(call, chatId) {
    if (!call?.id || call.chat_id !== chatId || call.setup_pending ||
        !["active", "ringing"].includes(call.state) ||
        !(call.viewer_can_join == null ? ["accepted", "invited", "missed"].includes(call.viewer_invitation_state) : call.viewer_can_join === true)) return 0;
    const maximum = call.max_ends_at == null ? Infinity : Date.parse(call.max_ends_at);
    const ringing = call.state === "ringing" ? Date.parse(call.ringing_expires_at) : Infinity;
    return Math.min(ringing, maximum) - serverClock.now();
}
