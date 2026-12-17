// Edit profile's rules and words, word for word from the iPhone
// (PostingIdentityEditor.swift, PostingIdentitiesModel.swift,
// ForYouPrivacyAPI.swift ForYouPrivacyCopy, ForYouFollowListsSettingModel.swift,
// ForYouFriendSuggestionSettings). No DOM.

import { MAX_BIO, SETUP_COPY, isValidHandle } from "./setup-model.js";

export const EDIT_COPY = {
    title: "Edit profile",
    cancel: "Cancel",
    save: "Save",
    changePhoto: "Change photo",
    handle: "Handle",
    handlePlaceholder: "handle",
    bio: "Bio",
    bioPlaceholder: "Add a bio",
    editFailed: "Couldn't update this profile. Try again.",
    photoSavedNoPreview: "Photo saved. Couldn't refresh the preview yet.",
    photoUnconfirmed: "Couldn't confirm the photo was saved. Check it or try again.",
    privateTitle: "Private profile",
    privateExplainer: "Only followers you approve see your posts.",
    privateLocked: "A parent keeps this private.",
    privateEveryone: "A private profile can't post to everyone. Choose Followers or Only me.",
    privateBody: "Follow to see their posts.",
    changeFailed: "Couldn’t change this. Try again.",
    listsTitle: "Show followers and following",
    listsExplainer: "Others can tap your Followers and Following to see who they are. Off, they see the counts only. You always see your own.",
    suggestTitle: "Suggest this profile to my friends",
    suggestDetail: "Friends may see this profile is yours; turning this off stops new suggestions but keeps followers.",
    loadSetting: "Load setting",
    settingLoadFailed: "Couldn't load this setting. Try again.",
    settingUnconfirmed: "Couldn't confirm this setting. Try again.",
    settingFailed: "Couldn't update this setting.",
};

/** PostingIdentitiesModel.edit's checks before the PUT (the bio is counted as typed). */
export function checkEdit({ username, bio }) {
    const normalized = String(username ?? "").trim().toLowerCase();
    if (!isValidHandle(normalized)) return { ok: false, message: SETUP_COPY.invalidHandle };
    if (String(bio ?? "").length > MAX_BIO) return { ok: false, message: SETUP_COPY.bioTooLong };
    return { ok: true, username: normalized };
}
