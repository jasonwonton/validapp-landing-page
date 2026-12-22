import {test} from "node:test";
import assert from "node:assert/strict";
import {ValidAPI} from "../../app/api.js";

function payload(channel, options) {
    const client = Object.create(ValidAPI.prototype);
    client.request = (path, request) => {
        assert.equal(path, "/users/viewer/invites");
        assert.equal(request.method, "POST");
        return JSON.parse(request.body);
    };
    return client.createInvite("viewer", channel, options);
}

for (const surface of ["god_mode_earn", "profile_invite"]) {
    test("the verified God Mode tracker can count a link from "+surface, () => {
        for (const channel of ["web", "other", "imessage", "snapchat"]) {
            assert.deepEqual(payload(channel, {godMode:true,surface}), {
                invite_origin:"god_mode_pitch", invite_surface:surface, share_channel:channel,
            });
        }
    });
}
test("ordinary shares keep the original wire format and no reward attribution", () => {
    assert.deepEqual(payload("web"),{share_channel:"web"});
    assert.deepEqual(payload("other",{surface:"vote_prompt"}),{share_channel:"other",invite_surface:"vote_prompt"});
});

test("the small sent receipt can finish after a share backgrounds the page", () => {
    const client = Object.create(ValidAPI.prototype);
    client.request = (path, request) => {
        assert.equal(path, "/users/viewer/invites/link/sent");
        assert.equal(request.keepalive, true);
        assert.equal(JSON.parse(request.body).send_event_id, "event");
    };
    client.recordInviteSent("viewer", "link", { sendEventId:"event" });
});
