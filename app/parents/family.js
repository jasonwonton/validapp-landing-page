// The parent's children and every change a parent may make to one
// (ParentAccessModel, ParentApprovalModel.swift): shown at once, then what
// the server kept; a failure puts it back and says why. One change at a
// time per kind. No DOM (node tests).

import { PRIVACY_COPY, UNLINK_COPY, VIEW_COPY } from "./copy.js";
import { SETTINGS, asksToUnlink, childList, errorText, showsSetting } from "./model.js";
import { isStale } from "./client.js";

export function createFamily({ client, changed = () => null }) {
    const family = {
        children: [], ended: [], loaded: false, busy: false, error: "",
        /** `{ childId, setting }` while a privacy change saves. */
        saving: null, privacyError: "",
        /** The child whose link is being answered or ended. */
        answering: null, unlinkError: "",
        child: (id) => family.children.find((child) => child.user_id === id) || null,
        isSaving: (id, setting) => family.saving?.childId === id && family.saving.setting === setting,
    };
    const update = (id, values) => { family.children = family.children.map((child) => (child.user_id === id ? { ...child, ...values } : child)); };
    const putBack = (child, index) => {
        if (family.child(child.user_id)) return;
        family.children = [...family.children.slice(0, index), child, ...family.children.slice(index)];
    };

    async function read() {
        const { children, ended } = childList(await client.children());
        Object.assign(family, { children, ended, loaded: true });
    }

    /** True once the list was read. */
    family.load = async () => {
        if (family.busy) return false;
        Object.assign(family, { busy: true, error: "" });
        changed();
        try {
            await read();
            return true;
        } catch (error) {
            if (isStale(error)) return false;
            family.error = errorText(error, VIEW_COPY.loadFailed);
            return false;
        } finally {
            family.busy = false;
            changed();
        }
    };

    /** The list again, quietly: after a link ended, or a read says it has. */
    family.reload = async () => {
        try {
            await read();
            changed();
            return true;
        } catch { return false; }
    };

    family.save = async (id, setting, value) => {
        const child = family.child(id);
        const spec = SETTINGS[setting];
        if (family.saving || !showsSetting(child, setting)) return;
        const before = spec.value(child);
        if (before === value || (spec.choices && !spec.choices(child).includes(value))) return;
        Object.assign(family, { saving: { childId: id, setting }, privacyError: "" });
        update(id, spec.apply(value, child));
        changed();
        try {
            const [path, body] = spec.save(value, child);
            const kept = spec.kept(await client.saveSetting(id, path, body) || {}, value);
            update(id, spec.apply(kept, child));
        } catch (error) {
            if (isStale(error)) return;
            update(id, spec.apply(before, child));
            family.privacyError = errorText(error, PRIVACY_COPY.saveFailed);
        } finally {
            family.saving = null;
            changed();
        }
    };

    /** The child asked to unlink: approve ends the link, otherwise the request clears. */
    family.answerUnlink = async (id, approve) => {
        const index = family.children.findIndex((child) => child.user_id === id);
        const child = family.children[index];
        if (family.answering || !asksToUnlink(child)) return;
        Object.assign(family, { answering: id, unlinkError: "" });
        if (approve) family.children = family.children.filter((row) => row.user_id !== id);
        else update(id, { unlink_requested: false });
        changed();
        try {
            await client.answerUnlink(id, approve);
            if (approve) await family.reload();
        } catch (error) {
            if (isStale(error)) return;
            if (approve) putBack(child, index);
            else update(id, { unlink_requested: true });
            family.unlinkError = errorText(error, UNLINK_COPY.answerFailed);
            // 400: there is no request any more (the child took it back).
            if (error.status === 400 && await family.reload()) family.unlinkError = "";
        } finally {
            family.answering = null;
            changed();
        }
    };

    /** Settings → Unlink, without a request (13–17). */
    family.unlink = async (id) => {
        const index = family.children.findIndex((child) => child.user_id === id);
        const child = family.children[index];
        if (family.answering || child?.can_unlink !== true) return;
        Object.assign(family, { answering: id, unlinkError: "" });
        family.children = family.children.filter((row) => row.user_id !== id);
        changed();
        try {
            await client.unlink(id);
            await family.reload();
        } catch (error) {
            if (isStale(error)) return;
            putBack(child, index);
            family.unlinkError = errorText(error, UNLINK_COPY.unlinkFailed);
        } finally {
            family.answering = null;
            changed();
        }
    };

    /** Pause an under-13 account (and ask for its deletion). Null when saved, else why not. */
    family.withdraw = async (id, requestDeletion) => {
        if (family.busy) return VIEW_COPY.loadFailed;
        family.busy = true;
        changed();
        try {
            await client.withdraw(id, requestDeletion);
        } catch (error) {
            return isStale(error) ? "" : errorText(error, VIEW_COPY.loadFailed);
        } finally {
            family.busy = false;
        }
        // Paused whatever the list’s own read says next.
        update(id, { permission_status: "withdrawn" });
        await family.reload();
        changed();
        return null;
    };

    family.forget = () => Object.assign(family, { children: [], ended: [], loaded: false, error: "", saving: null, answering: null, privacyError: "", unlinkError: "" });
    return family;
}
