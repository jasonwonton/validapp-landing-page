// Play's side of a vote's delivery: what the card, the aura and the banner do
// with each outcome (six7 ios PlayViewModel+VoteSubmission.swift,
// +DurableVotes.swift; PlayView.VoteFailureBanner).
//
// - Stored: aura and streak take the server's numbers.
// - Not sent, but saved on the device: the card stays answered and its aura
//   stays, the banner says so once, and sender.js sends it again. A
//   nomination's cost comes back until then.
// - Refused for good: the aura comes back and the card is answerable again, or
//   counts as skipped. The banner says why.
// - Not saved (storage blocked or full): the aura comes back, and only
//   "Try again" resends it while the page is open.
// A vote read back after a reload changes nothing here but the server's totals.

import { isPollsOffRefusal, recordPollParticipation } from "../safety/privacy-model.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";
import { VOTE_LIFETIME_MS, canRetryLater } from "./rules.js";
import { createVoteSender } from "./sender.js";
import { createVoteStore } from "./store.js";

const SKIPPED = "This question was skipped.";
const FALLBACK = "Please try again.";
const escapeText = (text) => String(text).replace(/[&<>"]/g, (mark) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[mark]);

export function createPlayVotes(host) {
    const { state } = host;
    // Failed votes "Try again" resends, votes the banner already told of, and
    // votes on the device whose aura the profile shows before the server's does.
    let failed = [];
    const told = new Set();
    const ahead = new Set();
    let message = null;

    const sender = createVoteSender({
        store: createVoteStore(),
        post: (userId, body) => host.getAPI().answerQuestion(userId, body),
        scope() {
            const userId = host.getAPI()?.user?.id;
            return userId ? { userId: String(userId), current: host.accountScope() } : null;
        },
        settled,
    });

    // ---- the banner --------------------------------------------------------------
    function renderBanner() {
        let banner = document.querySelector("#voteFailureBanner");
        if (message === null) return void banner?.remove();
        if (!banner) {
            banner = document.createElement("div");
            banner.id = "voteFailureBanner";
            banner.className = "vote-failure-banner";
            banner.setAttribute("role", "alert");
            banner.addEventListener("click", (event) => {
                if (event.target.closest("[data-retry-failed-votes]")) retry();
                else if (event.target.closest("[data-dismiss-vote-failure]")) dismiss();
            });
            document.querySelector("#playPanel").append(banner);
        }
        const count = failed.length;
        banner.innerHTML = `<span class="vote-failure-icon" aria-hidden="true">!</span><span class="vote-failure-copy"><strong>${count > 1 ? `${count} votes didn't go through` : "Your vote didn't go through"}</strong><small>${escapeText(message)}</small></span>${count > 0 ? `<button class="vote-failure-retry" type="button" data-retry-failed-votes>Try again</button>` : ""}<button class="vote-failure-dismiss" type="button" data-dismiss-vote-failure aria-label="Dismiss">${uiIcon("close")}</button>`;
    }

    function tell(error) {
        message = Number(error?.status) === 422 ? SKIPPED : userMessage(error, FALLBACK);
        renderBanner();
    }

    // Hides the banner; votes on the device are still sent later.
    function dismiss() {
        failed = [];
        message = null;
        renderBanner();
    }

    function retry() {
        const votes = failed;
        dismiss();
        for (const vote of votes) {
            // Asked for: a failure shows again.
            told.delete(vote.id);
            if (vote.cost) charge(vote);
            void sender.resend(vote);
        }
    }

    // ---- aura --------------------------------------------------------------------
    const roundOpen = (vote) => Boolean(vote.question) && vote.round === state.questions;

    function changeAura(amount) {
        if (!state.profile || !amount) return;
        state.profile.aura_points = Math.max(0, Number(state.profile.aura_points || 0) + amount);
        host.renderHeader();
        host.animateAura(amount);
    }

    // A profile read while votes wait comes without their aura: what the person
    // sees stays, so nothing moves when they land.
    function keepAura() {
        const { profile } = state;
        if (!profile) return;
        host.protectAura(profile.aura_points, profile.current_streak, profile.streak_multiplier);
        if (ahead.size) state.optimisticEarnedProfile.expiresAt = Date.now() + VOTE_LIFETIME_MS;
    }

    function charge(vote) {
        vote.charged = true;
        host.clearAura();
        changeAura(-vote.cost);
        keepAura();
    }

    // Takes back what the page showed for a vote the server doesn't have.
    function undo(vote) {
        const back = vote.cost ? (vote.charged ? vote.cost : 0) : vote.shown ? -vote.aura : 0;
        vote.charged = false;
        vote.shown = false;
        if (!vote.cost && roundOpen(vote)) state.playAuraEarned = Math.max(0, state.playAuraEarned + back);
        host.clearAura();
        changeAura(back);
        if (ahead.size) keepAura();
    }

    // ---- outcomes ----------------------------------------------------------------
    function settled(vote, outcome, { resumed = false } = {}) {
        if (outcome.kind === "failed") return notSent(vote, outcome.error);
        ahead.delete(vote.id);
        told.delete(vote.id);
        const listed = failed.length;
        failed = failed.filter((item) => item.id !== vote.id);
        if (listed && !failed.length) message = null;
        if (listed) renderBanner();
        if (outcome.kind === "refused") return refused(vote, outcome);
        const userId = vote.userId;
        // A vote went through: polls are on for this account.
        if (outcome.kind !== "elsewhere") recordPollParticipation(userId, true);
        if (outcome.kind === "stored") stored(vote, outcome, resumed);
        // Another tab settled it, perhaps as refused: only the server knows.
        else if (outcome.kind === "elsewhere" && !ahead.size) host.clearAura();
        host.refreshProfile();
        host.refreshGate();
    }

    function stored(vote, { result, latest }, resumed) {
        const { profile } = state;
        const streak = Math.max(0, Number(profile?.current_streak || 0));
        if (vote.question && profile) {
            const earned = Math.max(0, Number(result.aura_points_earned ?? vote.aura));
            // Only the cost was taken up front for a nomination; a vote's aura shows already.
            const difference = earned - (vote.shown ? vote.aura : 0) - (vote.cost && !vote.charged ? vote.cost : 0);
            if (!vote.cost && roundOpen(vote)) state.playAuraEarned = Math.max(0, state.playAuraEarned + difference);
            const total = Number(result.total_aura_points);
            const reconciled = Math.max(0, Number(profile.aura_points || 0) + difference);
            const known = result.total_aura_points != null && Number.isFinite(total);
            profile.aura_points = !known ? reconciled : vote.cost && latest && !ahead.size ? total : Math.max(reconciled, vote.cost ? 0 : total);
            if (difference && !vote.cost) host.animateAura(difference);
        }
        if (profile) {
            profile.current_streak = Math.max(0, Number(result.current_streak ?? streak));
            profile.streak_multiplier = Math.max(1, Number(result.streak_multiplier ?? profile.streak_multiplier ?? 1));
            if (vote.question) keepAura();
            host.renderHeader();
        }
        if (roundOpen(vote) && state.playComplete && !state.playTransition) host.renderCongrats();
        if (Number(profile?.current_streak || 0) > streak && (!resumed || state.activePanel === "play")) host.celebrateStreak(profile.current_streak, profile.streak_multiplier);
        if (result.repeat_pick && !resumed) host.offerRepeatPick(result.repeat_pick);
    }

    function notSent(vote, error) {
        // Read back after a reload: it keeps waiting, quietly.
        if (!vote.question) return;
        if (vote.saved && !vote.cost) {
            ahead.add(vote.id);
            keepAura();
        } else undo(vote);
        if (!vote.saved && roundOpen(vote) && state.playComplete && !state.playTransition) host.renderCongrats();
        // Dismissed, or already on the banner: a later automatic try fails quietly.
        if (told.has(vote.id)) return;
        told.add(vote.id);
        if (canRetryLater(error)) failed.push(vote);
        tell(error);
    }

    function refused(vote, { refusal, error }) {
        const pollsOff = isPollsOffRefusal(error);
        if (pollsOff) recordPollParticipation(vote.userId, false);
        const open = roundOpen(vote);
        if (vote.question) undo(vote);
        host.refreshProfile();
        // "Polls are off" replaces the cards.
        if (pollsOff) return void (state.activePanel === "play" && host.renderPlay());
        // Read back after a reload: silent.
        if (!vote.question) return;
        if (open && refusal === "pickAnother") reopen(vote);
        if (open && state.playComplete && !state.playTransition) host.renderCongrats();
        tell(error);
    }

    // The card is answerable again: at once while it is still up, else next
    // (moveToNextAvailableQuestion goes back to it). A finished round stays finished.
    function reopen(vote) {
        if (state.playComplete) return;
        const at = state.questions.indexOf(vote.question);
        if (at < 0) return;
        if (at === state.questionIndex) {
            state.playTransition = null;
            host.renderPlay();
        } else if (at < state.questionIndex) {
            state.questions.splice(at, 1);
            state.questions.splice(state.questionIndex, 0, vote.question);
            state.questionIndex -= 1;
        }
    }

    return {
        /** Saves a vote before its card shows as answered. `cost` marks a nomination. */
        async save(question, body, { cost = 0 } = {}) {
            const vote = {
                id: body.client_request_id || `unsaved-${Date.now()}-${Math.random()}`, userId: String(host.getAPI().user.id), questionId: question.id, body,
                question, round: state.questions, cost, aura: cost ? 0 : host.expectedAura(),
            };
            await sender.save(vote);
            return vote;
        },
        /** Sends a vote its card now shows. */
        send(vote) {
            if (vote.cost) charge(vote);
            else vote.shown = Boolean(state.profile) && vote.aura > 0;
            void sender.send(vote);
        },
        /** A nomination that couldn't be saved: rejects with the server's refusal, for the sheet. */
        async sendNow(vote) {
            const current = host.accountScope();
            const result = await host.getAPI().answerQuestion(vote.userId, vote.body).finally(() => sender.drop(vote));
            if (!current()) return;
            host.animateAura(-vote.cost);
            settled(vote, { kind: "stored", result, latest: true });
        },
        waiting: (userId = String(host.getAPI().user.id)) => sender.waiting(userId),
        sending: () => sender.sending(),
        /** Deletes votes a day old, whoever's they are. */
        prune: () => sender.prune(),
        resume: () => sender.resume(),
        forget() {
            sender.forget();
            ahead.clear();
            told.clear();
            dismiss();
        },
    };
}
