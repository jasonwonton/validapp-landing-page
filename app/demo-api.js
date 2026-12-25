import { announceBlockChange } from "./api.js";
import { COPY as CONTACTS_COPY } from "./contacts/model.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function assertLocalDemo() {
    if (!LOCAL_HOSTS.has(window.location.hostname)) {
        throw new Error("The Valid demo is available only on localhost.");
    }
}

function ago(minutes) {
    return new Date(Date.now() - minutes * 60_000).toISOString();
}

function localLedgerDate(date = new Date()) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function displayDemoName(person = {}) {
    return [person.first_name, person.last_name].filter(Boolean).join(" ").trim() || person.username || "Chat";
}

export function localDemoAllowed() {
    return LOCAL_HOSTS.has(window.location.hostname)
        && new URLSearchParams(window.location.search).get("demo") === "1";
}

export class DemoAPI {
    async getWeeklyGame() {
        assertLocalDemo();
        const { DEMO_RELEASE, DEMO_SCUBA_RELEASE } = await import('./weekly-game/demo-release.js');
        const params = new URLSearchParams(window.location.search);
        const scuba = params.get('weeklygame') === 'scuba';
        const release = structuredClone(scuba ? DEMO_SCUBA_RELEASE : DEMO_RELEASE);
        // ?games=3: Admin's Live games, shown as tiles (EasterEggGamesCard).
        if (params.get('games') === '3' || params.get('games') === '2') {
            const day = (offset) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
            const games = [
                { release, kind: 'weekly', ends_on: null, label: null },
                { release: structuredClone(scuba ? DEMO_RELEASE : DEMO_SCUBA_RELEASE), kind: 'pinned', ends_on: day(1), label: null },
                { release: { ...structuredClone(DEMO_RELEASE), id: 'e'.repeat(64), game_id: 'air-high-five', title: 'Air High Five', artwork_url: null }, kind: 'pinned', ends_on: null, label: 'Spirit Week' },
            ].slice(0, Number(params.get('games')));
            return { release, games, discovery_required: false };
        }
        return { release, discovery_required: false };
    }

    async getWebChallenges() {
        return { games: [] };
    }

    async getWeeklyGameLeaderboard() {
        const photo = n => `/tests/fixtures/for-you/photo${n}.jpg`;
        const me = { user_id: 'demo-user', rank: 4, name: 'Jules Rivera', score: 31, picture_url: null };
        return {
            unlocked: true, personal_best: 31, resets_at: new Date(Date.now() + 273_900_000).toISOString(),
            entries: [
                { user_id: 'classmate-1', rank: 1, name: 'Maya Chen', score: 67, picture_url: photo(1) },
                { user_id: 'classmate-2', rank: 2, name: 'Noah Williams', score: 52, picture_url: photo(2) },
                { user_id: 'classmate-3', rank: 3, name: 'Ava Patel', score: 44, picture_url: photo(3) },
                me,
                { user_id: 'classmate-4', rank: 5, name: 'Eli Brooks', score: 24, picture_url: null },
            ],
            me,
            near: [
                { user_id: 'classmate-3', rank: 3, name: 'Ava Patel', score: 44, picture_url: photo(3) },
                me,
                { user_id: 'classmate-4', rank: 5, name: 'Eli Brooks', score: 24, picture_url: null },
            ],
        };
    }

    async unlockWeeklyGame() { return { unlocked: true }; }
    async startWeeklyGameRun(releaseId) { return { run_id: crypto.randomUUID(), seed: 1, version: 1, release_id: releaseId }; }
    async finishWeeklyGameRun(_releaseId, _runId, evidence) { return { score: evidence.score ?? 0 }; }

    constructor() {
        assertLocalDemo();
        const demoParams = new URLSearchParams(window.location.search);
        const demoAura = demoParams.has("aura") ? Number(demoParams.get("aura")) : Number.NaN;
        this.token = null;
        this.user = null;
        this.deletionRequestedAt = null;
        this.demoGodMode = demoParams.get("godmode") === "1";
        // ?day1=1 offers the day-one Memento step (on in production); ?day1=empty with no picks.
        this.demoDay1 = demoParams.get("day1");
        this.demoGodModeProvider = demoParams.get("godmodeprovider") || "stripe";
        this.demoFreeWeekAvailable = demoParams.get("freeweek") !== "0";
        this.profileAskTargetUnavailable = demoParams.get("asktarget") === "unavailable";
        this.demoStoryFailOnce = demoParams.get("storyfail") === "1";
        this.demoCommentFailOnce = demoParams.get("commentfail") === "1";
        this.demoStickerFailOnce = demoParams.get("stickerfail") === "1";
        this.demoCallsEnabled = demoParams.get("calls") === "1";
        this.demoCalls = new Map();
        // ?calls=1&incoming=1: Noah is ringing you, as a call push would open it
        // (&tab=chats&chat=chat-noah&call=demo-incoming-call).
        if (this.demoCallsEnabled && demoParams.get("incoming") === "1") {
            const now = Date.now();
            this.demoCalls.set("demo-incoming-call", {
                id: "demo-incoming-call", chat_id: "chat-noah", initiated_by_user_id: "classmate-2", media_type: "audio",
                state: "ringing", provider: "livekit", caller_name: "Noah", participant_user_ids: ["classmate-2", "demo-user"],
                viewer_invitation_state: "invited", participant_limit: 8, camera_publisher_limit: 8, admitted_participant_count: 1,
                camera_publisher_count: 0, viewer_has_camera_slot: false, ringing_expires_at: new Date(now + 45_000).toISOString(),
                answered_at: null, max_ends_at: null, ended_at: null, end_reason: null,
                created_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString(), display_name: "Noah Williams",
            });
        }
        this.stickers = [{
            id: "sticker-demo",
            image_url: "../assets/app/rocket.webp",
            pixel_width: 256,
            pixel_height: 256,
            created_at: new Date().toISOString(),
        }];
        if (demoParams.has("ownreactions")) this.stickers = ["rocket", "crown", "aura", "magnifying_glass", "scroll", "lock", "setting-gear", "memento-camera", "invite-letter", "message"].slice(0, Number(demoParams.get("ownreactions")) || 0)
            .map((name) => ({ id: `sticker-${name}`, image_url: `../assets/app/${name}.webp`, pixel_width: 256, pixel_height: 256, created_at: new Date().toISOString() }));
        this.passkeyCount = demoParams.get("passkeys") === "0" ? 0 : 1;
        this.feedVotesCast = demoParams.get("locked") === "1" ? 1 : 3;
        this.profile = {
            user_id: "demo-user",
            first_name: "Jules",
            last_name: "Rivera",
            username: "jules",
            school_id: 77,
            school_name: "Westview High School",
            grade: "Junior",
            gender: "female",
            bio: "Trying to make senior year unforgettable ✨",
            aura_points: Number.isFinite(demoAura) && demoAura >= 0 ? demoAura : 1280,
            remaining_reveals: this.demoGodMode ? 2 : 0,
            god_mode_aura_multiplier: 2,
            vote_count: 84,
            tbh_unique_requester_count: 7,
            weekly_vote_count: 16,
            current_streak: 7,
            streak_multiplier: 1.5,
            profile_picture_url: "../assets/AppIconV2.png",
            profile_picture_url_thumb: "../assets/AppIconV2.png",
            profile_picture_url_medium: "../assets/AppIconV2.png",
            // ?profilelocked=1: changed recently, so the 14-day lock is on.
            can_change_information: demoParams.get("profilelocked") !== "1",
            next_information_change_at: demoParams.get("profilelocked") === "1" ? new Date(Date.now() + 5 * 86_400_000).toISOString() : null,
            active_global_boost: null,
            active_targeted_boosts: [],
            school_email_verified: demoParams.get("schoolemail") === "verified",
        };
        this.topQuestions = {
            weekly: [
                { question_id: 301, question_text: "Who always knows how to make people laugh?", vote_count: 16, image_url: null },
                { question_id: 302, question_text: "Who gives the best advice?", vote_count: 11, image_url: null },
                { question_id: 303, question_text: "Who has the best music taste?", vote_count: 8, image_url: null },
            ],
            all_time: [
                { question_id: 304, question_text: "Who would make the best podcast host?", vote_count: 38, image_url: null },
                { question_id: 305, question_text: "Who is secretly the funniest person here?", vote_count: 29, image_url: null },
                { question_id: 306, question_text: "Who is most likely to start a company?", vote_count: 24, image_url: null },
            ],
        };
        this.personalFeed = [
            {
                item_type: "received_vote",
                timestamp: ago(8),
                question_id: 101,
                question_text: "Who always knows how to make people laugh?",
                // An anonymous question not revealed: the server sends no sender id, so there is no block.
                question_submitted_by_user_id: null,
                question_is_anonymous: true,
                image_url: "../assets/app/pencil-clipboard.webp",
                question_answer_id: 9001,
                voted_for_name: "Jules",
                voter_gender: "female",
                voter_grade: "Sophomore",
                voter_first_letter_hint: this.demoGodMode ? "M" : null,
                selected_contact_name: "Jules Rivera",
                presented_options: [
                    { name: "Jules Rivera" }, { name: "Maya Chen" }, { name: "Noah Williams" }, { name: "Ava Patel" },
                ],
                upvote_count: 12,
                user_has_upvoted: false,
                reaction_count: 12,
                reaction_summary: { love: 7, funny: 5 },
                current_user_reaction: null,
                can_react: true,
                comment_count: 1,
            },
            {
                item_type: "received_vote",
                timestamp: ago(95),
                question_id: 102,
                question_text: "Who would make the best podcast host?",
                // A classmate's anonymous question this viewer revealed with God Mode: the one anonymous
                // state where the server sends the sender's id (app/api/common.py
                // resolve_question_submitter_identity), and iOS offers "Block the sender".
                question_submitted_by_user_id: "classmate-3",
                question_submitted_by_display_name: "Ava Patel",
                question_is_anonymous: true,
                question_submitter_revealed: true,
                image_url: "../assets/app/lock.webp",
                question_answer_id: 9002,
                voted_for_name: "Jules",
                voter_gender: "male",
                voter_grade: "Senior",
                voter_first_letter_hint: this.demoGodMode ? "E" : null,
                selected_contact_name: "Jules Rivera",
                presented_options: [
                    { name: "Jules Rivera" }, { name: "Eli Brooks" }, { name: "Sofia Kim" }, { name: "Mateo Lee" },
                ],
                upvote_count: 7,
                user_has_upvoted: true,
                reaction_count: 7,
                reaction_summary: { legacy_agree: 7 },
                current_user_reaction: "legacy_agree",
                can_react: true,
                comment_count: 0,
            },
        ];
        this.schoolFeed = [
            {
                item_type: "school_activity",
                timestamp: ago(3),
                question_id: 103,
                question_text: "Who has the best music taste?",
                image_url: "../assets/app/anonymous.webp",
                question_answer_id: 9003,
                voted_for_name: "Maya Chen",
                contact_user_id: "classmate-1",
                voted_for_profile_picture_url: "../assets/app/anonymous.webp",
                voter_gender: "female",
                voter_grade: "Junior",
                selected_contact_name: "Maya Chen",
                presented_options: [
                    { name: "Maya Chen" }, { name: "Jules Rivera" }, { name: "Noah Williams" }, { name: "Ava Patel" },
                ],
                upvote_count: 19,
                user_has_upvoted: false,
                reaction_count: 19,
                reaction_summary: { fire: 12, love: 7 },
                current_user_reaction: null,
                can_react: true,
                comment_count: 4,
            },
            {
                item_type: "school_activity",
                timestamp: ago(42),
                question_id: 104,
                question_text: "Who is most likely to start a company?",
                question_answer_id: 9004,
                voted_for_name: "Noah Williams",
                contact_user_id: "classmate-2",
                voted_for_profile_picture_url: "../assets/app/lock.webp",
                voter_gender: "male",
                voter_grade: "Sophomore",
                current_user_voted: true,
                selected_contact_name: "Noah Williams",
                presented_options: [
                    { name: "Noah Williams" }, { name: "Jules Rivera" }, { name: "Sofia Kim" }, { name: "Mateo Lee" },
                ],
                upvote_count: 5,
                user_has_upvoted: false,
                reaction_count: 5,
                reaction_summary: { funny: 5 },
                current_user_reaction: null,
                can_react: false,
                comment_count: 0,
            },
        ];
        this.questions = [
            { id: 201, question_text: "Who would survive longest on a deserted island?", image_url: "../assets/app/lock.webp" },
            { id: 202, question_text: "Who should plan the senior trip?", image_url: "../assets/app/pencil-clipboard.webp", is_school_question: true, is_user_submitted: true, is_anonymous: false, submitted_by_name: "Maya Chen", submitted_by_avatar_url: "../assets/app/anonymous.webp" },
            // ?anonq=1: an anonymous classmate question God Mode can reveal.
            demoParams.get("anonq") === "1"
                ? { id: 203, question_text: "Who gives the best advice?", image_url: "../assets/app/anonymous.webp", is_school_question: true, is_user_submitted: true, is_anonymous: true, can_reveal_submitter: true }
                : { id: 203, question_text: "Who gives the best advice?", image_url: "../assets/app/anonymous.webp" },
            { id: 204, question_text: "Who is secretly the funniest person here?", image_url: "../assets/AppIconV2.png" },
        ];
        this.questionSubmissions = [
            { id: "submission-demo-approved", status: "approved", question_text: "Who always makes new students feel welcome?", image_url: "../assets/app/pencil-clipboard.webp", aura_spent: 200, is_anonymous: false, submitted_at: ago(10_080), reviewed_at: ago(8_640), question_id: 701, question_is_active: true, vote_count: 8, results_visible: true, results_minimum_votes: 5, vote_results: [{ name: "Maya Chen", vote_count: 4 }, { name: "Noah Williams", vote_count: 3 }, { name: "Ava Patel", vote_count: 1 }] },
            { id: "submission-demo-pending", status: "pending", question_text: "Who has the most creative study routine?", image_url: "../assets/app/anonymous.webp", aura_spent: 200, is_anonymous: true, submitted_at: ago(180), reviewed_at: null, question_id: null, question_is_active: null, vote_count: 0, results_visible: false, results_minimum_votes: 5, vote_results: [] },
        ];
        this.classmates = [
            { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", username: "maya_c", grade: "Senior", school_name: "Westview High School", bio: "Student council and bad puns.", vote_count: 61, weekly_vote_count: 22, ask_link_active: true, profile_picture_url: "../assets/app/anonymous.webp" },
            { user_id: "classmate-2", first_name: "Noah", last_name: "Williams", username: "noahw", grade: "Sophomore", school_name: "Westview High School", vote_count: 44, weekly_vote_count: 19, profile_picture_url: "../assets/app/lock.webp" },
            { user_id: "classmate-3", first_name: "Ava", last_name: "Patel", username: "avap", grade: "Junior", school_name: "Westview High School", vote_count: 39, weekly_vote_count: 14, profile_picture_url: "../assets/app/pencil-clipboard.webp" },
            { user_id: "classmate-4", first_name: "Eli", last_name: "Brooks", username: "elib", grade: "Junior", school_name: "Westview High School", vote_count: 31, weekly_vote_count: 11, profile_picture_url: "../assets/AppIconV2.png" },
            { user_id: "classmate-5", first_name: "Sofia", last_name: "Kim", username: "sofiak", grade: "Freshman", school_name: "Westview High School", vote_count: 27, weekly_vote_count: 9, profile_picture_url: "../assets/app/aura.webp" },
            { user_id: "classmate-6", first_name: "Mateo", last_name: "Lee", username: "mateol", grade: "Senior", school_name: "Westview High School", vote_count: 24, weekly_vote_count: 7, profile_picture_url: "../assets/valid_logo.png" },
        ];
        // ?contacts=1: uploaded contacts, some not on Valid with votes waiting
        // (the Play lock suggestion, invite sheet and post-vote invite).
        if (demoParams.get("contacts") === "1") this.contacts = [
            { phone_number: "1".repeat(64), name: "Maya Lopez", is_six7_user: false, user_id: null, recommendation_strength: 3, vote_count: 5, weekly_vote_count: 2, invite_suggested: true, visibility_boosts: [] },
            { phone_number: "2".repeat(64), name: "Diego Ramos", is_six7_user: false, user_id: null, recommendation_strength: 1, vote_count: 2, weekly_vote_count: 1, invite_suggested: false, visibility_boosts: [] },
            { phone_number: "3".repeat(64), name: "Priya Shah", is_six7_user: false, user_id: null, recommendation_strength: 0, vote_count: 0, weekly_vote_count: 0, invite_suggested: false, visibility_boosts: [] },
        ];
        this.inviteStatus = { limit: 3, sent_today: demoParams.get("invites") === "0" ? 3 : 1, remaining: demoParams.get("invites") === "0" ? 0 : 2, next_reset_at: ago(-180), god_mode_invite_progress: 1, god_mode_invite_goal: 5, god_mode_invite_goal_reached: false, god_mode_invite_device_exclusions: 0 };
        this.askLink = {
            share_url: "https://validapp.lol/a/jules-demo",
            is_active: true,
        };
        this.askAccess = {
            status: "allowed",
            timeout_until: null,
            warning_count: 0,
            timeout_count: 0,
            message: null,
        };
        this.askSafetyNotices = [];
        const askRestriction = demoParams.get("askrestriction");
        if (askRestriction === "timeout") {
            const timeoutUntil = new Date(Date.now() + 14 * 86_400_000).toISOString();
            this.askLink.is_active = false;
            this.askAccess = {
                status: "timed_out",
                timeout_until: timeoutUntil,
                warning_count: 1,
                timeout_count: 1,
                message: "Your Ask Me access is paused for 14 days because messages you sent violated our safety rules.",
            };
        } else if (askRestriction === "ban") {
            this.askLink.is_active = false;
            this.askAccess = {
                status: "banned",
                timeout_until: null,
                warning_count: 1,
                timeout_count: 1,
                message: "Your access to Ask Me has been permanently removed because of repeated or serious safety violations.",
            };
        }
        if (demoParams.get("safetynotice") === "1") {
            this.askSafetyNotices.push({
                id: "demo-safety-notice",
                action: "warning",
                title: "Ask Me safety warning",
                message: "One of your Ask Me messages was reviewed and found to violate our safety rules.",
                timeout_until: null,
                acknowledged_at: null,
                created_at: new Date().toISOString(),
            });
        }
        this.anonymousInbox = {
            questions: [
                {
                    id: "ask-demo-1",
                    body: "What is something you are genuinely proud of this year?",
                    sender_type: "guest",
                    provenance_label: "From someone anonymous",
                    provenance_detail: "Sent anonymously from the web.",
                    source_platform: "instagram",
                    status: "received",
                    created_at: ago(18),
                    opened_at: null,
                    answered_at: null,
                    answer_text: null,
                    aura_points_earned: 0,
                },
                {
                    id: "ask-demo-2",
                    body: "Who has been making school better lately?",
                    sender_type: "valid_member",
                    provenance_label: "From a Valid member",
                    provenance_detail: "Their identity always stays private.",
                    source_platform: null,
                    status: "received",
                    created_at: ago(144),
                    opened_at: ago(120),
                    answered_at: null,
                    answer_text: null,
                    aura_points_earned: 0,
                },
            ],
            answers: [
                {
                    id: "answer-demo-1",
                    question_body: "What always makes you laugh in class?",
                    answer_text: "Your impressions of our history teacher 😂",
                    recipient_display_name: "Maya Chen",
                    recipient_username: "maya_c",
                    recipient_profile_picture_url: "../assets/app/anonymous.webp",
                    answered_at: ago(42),
                },
            ],
        };
        this.tbhTargets = this.classmates.map((classmate, index) => ({
            ...classmate,
            state: index === 1 ? "active" : index === 2 ? "cooldown" : "eligible",
            active_request_id: index === 1 ? "active-demo-request" : null,
            next_allowed_at: index === 2 ? new Date(Date.now() + 6 * 3_600_000).toISOString() : null,
        }));
        this.tbhPending = [{
            id: "tbh-request-1", requester_user_id: "classmate-1", recipient_user_id: "demo-user",
            requester_first_name: "Maya", requester_last_name: "Chen", requester_username: "maya_c",
            requester_profile_picture_url: "../assets/app/anonymous.webp", prompt_key: "your_vibe", status: "pending",
            aura_spent: 100, created_at: ago(6), expires_at: ago(-10_000), snoozed_until: null, snooze_count: 0, opened_at: null,
        }];
        this.tbhInbox = [{
            id: "tbh-response-1", request_id: "answered-request-1", body: "You make every group project more fun, and you always notice when someone needs help.", prompt_key: "best_quality",
            author_user_id: "classmate-2", author_first_name: "Noah", author_last_name: "Williams", author_username: "noahw", author_profile_picture_url: "../assets/app/lock.webp",
            created_at: ago(25), opened_at: null, activity_id: "activity-tbh-1", reaction_count: 4, reaction_summary: { love: 3, fire: 1 }, current_user_reaction: null, can_react: true, comment_count: 3,
        }];
        this.tbhSent = [{
            id: "tbh-response-2", request_id: "answered-request-2", body: "Your energy is calm until the music starts, then you become the whole party.", prompt_key: "your_vibe",
            subject_user_id: "classmate-4", subject_first_name: "Eli", subject_last_name: "Brooks", subject_profile_picture_url: "../assets/AppIconV2.png",
            created_at: ago(70), activity_id: "activity-tbh-2", reaction_count: 2, reaction_summary: { funny: 2 }, current_user_reaction: "funny", can_react: true, comment_count: 0,
        }];
        this.tbhSchool = [
            { ...this.tbhInbox[0], subject_user_id: "demo-user", subject_first_name: "Jules", subject_last_name: "Rivera", subject_profile_picture_url: "../assets/AppIconV2.png", author_gender: "male", author_grade: "Sophomore" },
            { ...this.tbhSent[0], author_gender: "female", author_grade: "Junior" },
        ];
        this.reactors = {
            "9001": [{ user_id: "classmate-1", first_name: "Maya", last_name: "Chen", profile_picture_url: "../assets/app/anonymous.webp", reaction_type: "love", reacted_at: ago(4) }],
            "activity-tbh-1": [{ user_id: "classmate-4", first_name: "Eli", last_name: "Brooks", profile_picture_url: "../assets/AppIconV2.png", reaction_type: "fire", reacted_at: ago(8) }],
        };
        this.commentModerationState = {
            // ?commentnotice=readonly: a read-only suspension's notice; =pause: a comment pause that can be appealed.
            notice: demoParams.get("commentnotice") === "readonly" ? {
                id: 72, type: "restricted", title: "Your account is read-only",
                message: "Your Valid account is read-only until December 20. Threats, slurs and sexual messages aren't allowed on Valid. You can still read. Questions? Email support@validapp.lol.",
                restriction_expires_at: null, created_at: new Date().toISOString(),
            } : demoParams.get("commentnotice") === "pause" ? {
                id: 73, type: "restricted", title: "Commenting paused",
                message: "Your commenting on other people's posts is paused because several of your comments went against our rules. You can still comment on your own posts.",
                restriction_expires_at: new Date(Date.now() + 2 * 86_400_000).toISOString(), can_appeal: true, created_at: new Date().toISOString(),
            } : demoParams.get("commentnotice") === "1" ? {
                id: 71,
                type: "warning",
                title: "Comment removed",
                message: "One of your comments was reported and hidden.",
                mark_number: 1,
                threshold: 3,
                action: "warning",
                created_at: new Date().toISOString(),
            } : null,
            restriction: demoParams.get("commentrestricted") === "1"
                ? { is_restricted: true, expires_at: new Date(Date.now() + 86_400_000).toISOString() }
                : { is_restricted: false, expires_at: null },
        };
        this.commentThreads = {
            "poll:9003": [
                { id: "11111111-1111-4111-8111-111111111111", question_answer_id: 9003, author_user_id: "classmate-1", root_comment_id: null, parent_comment_id: null, body: "This one is so accurate.", status: "active", visible_reply_count: 2, reaction_count: 2, reaction_summary: { love: 1, fire: 1 }, current_user_reaction: null, mutation_version: 1, first_name: "Maya", last_name: "Chen", profile_picture_url: "../assets/app/anonymous.webp", viewer_can_delete: false, moderation_notice: null, created_at: ago(16), updated_at: ago(16) },
                { id: "11111111-1111-4111-8111-111111111112", question_answer_id: 9003, author_user_id: "demo-user", root_comment_id: "11111111-1111-4111-8111-111111111111", parent_comment_id: "11111111-1111-4111-8111-111111111111", body: "Right? Maya knows everyone.", status: "active", visible_reply_count: 0, reaction_count: 0, reaction_summary: {}, current_user_reaction: null, mutation_version: 0, first_name: "Jules", last_name: "Rivera", profile_picture_url: "../assets/AppIconV2.png", viewer_can_delete: true, moderation_notice: null, created_at: ago(14), updated_at: ago(14) },
                { id: "11111111-1111-4111-8111-111111111113", question_answer_id: 9003, author_user_id: "classmate-2", root_comment_id: "11111111-1111-4111-8111-111111111111", parent_comment_id: "11111111-1111-4111-8111-111111111112", body: "The playlist proves it 🔥", status: "active", visible_reply_count: 0, reaction_count: 1, reaction_summary: { fire: 1 }, current_user_reaction: "fire", mutation_version: 1, first_name: "Noah", last_name: "Williams", profile_picture_url: "../assets/app/lock.webp", viewer_can_delete: false, moderation_notice: null, created_at: ago(12), updated_at: ago(12) },
                { id: "11111111-1111-4111-8111-111111111114", question_answer_id: 9003, author_user_id: "demo-user", root_comment_id: null, parent_comment_id: null, body: "The whole school voted correctly.", status: "active", visible_reply_count: 0, reaction_count: 0, reaction_summary: {}, current_user_reaction: null, mutation_version: 0, first_name: "Jules", last_name: "Rivera", profile_picture_url: "../assets/AppIconV2.png", viewer_can_delete: true, moderation_notice: null, created_at: ago(8), updated_at: ago(8) },
            ],
            "activity:activity-tbh-1": [
                { id: "22222222-2222-4222-8222-222222222221", activity_id: "activity-tbh-1", author_user_id: "classmate-4", root_comment_id: null, parent_comment_id: null, body: "This is genuinely sweet.", status: "active", visible_reply_count: 1, reaction_count: 1, reaction_summary: { love: 1 }, current_user_reaction: null, mutation_version: 1, first_name: "Eli", last_name: "Brooks", profile_picture_url: "../assets/AppIconV2.png", viewer_can_delete: false, moderation_notice: null, created_at: ago(20), updated_at: ago(20) },
                { id: "22222222-2222-4222-8222-222222222222", activity_id: "activity-tbh-1", author_user_id: "demo-user", root_comment_id: "22222222-2222-4222-8222-222222222221", parent_comment_id: "22222222-2222-4222-8222-222222222221", body: "Noah always notices the good stuff.", status: "active", visible_reply_count: 0, reaction_count: 0, reaction_summary: {}, current_user_reaction: null, mutation_version: 0, first_name: "Jules", last_name: "Rivera", profile_picture_url: "../assets/AppIconV2.png", viewer_can_delete: true, moderation_notice: null, created_at: ago(18), updated_at: ago(18) },
                { id: "22222222-2222-4222-8222-222222222223", activity_id: "activity-tbh-1", author_user_id: "classmate-1", root_comment_id: null, parent_comment_id: null, body: "Best kind of TBH.", status: "active", visible_reply_count: 0, reaction_count: 0, reaction_summary: {}, current_user_reaction: null, mutation_version: 0, first_name: "Maya", last_name: "Chen", profile_picture_url: "../assets/app/anonymous.webp", viewer_can_delete: false, moderation_notice: null, created_at: ago(10), updated_at: ago(10) },
            ],
        };
        const now = new Date().toISOString();
        const ledgerDate = localLedgerDate();
        this.chats = [
            {
                id: "chat-friends", display_name: "Weekend Crew", name: "Weekend Crew", status: "active",
                owner_user_id: "demo-user", membership_id: "membership-friends", membership_status: "accepted", role: "owner",
                accepted_count: 4, pending_count: 0, moment_streak: 6, today_memento_count: 2,
                today_memento_eligible_count: 4, has_posted_today_memento: false, is_memento_eligible_today: true,
                member_cap: 50, unread_count: 2, regular_unread_count: 2, last_room_sequence: 4, last_read_sequence: 2,
                notification_level: "all", chat_photo_url: "../assets/AppIconV2.png",
                member_previews: this.classmates.slice(0, 3), last_message_body: "Meet at the game?", last_message_kind: "text",
                last_message_sender_first_name: "Maya", last_message_is_mine: false, last_message_at: ago(4), created_at: ago(10_000), updated_at: ago(4),
                moment_streak_at_risk: true,
            },
            {
                id: "chat-noah", display_name: "Noah Williams", name: null, status: "active",
                owner_user_id: "classmate-2", membership_id: "membership-noah", membership_status: "accepted", role: "member",
                accepted_count: 2, pending_count: 0, moment_streak: 2, today_memento_count: 2,
                today_memento_eligible_count: 2, has_posted_today_memento: true, is_memento_eligible_today: true,
                member_cap: 50, unread_count: 0, regular_unread_count: 0, last_room_sequence: 3, last_read_sequence: 3,
                notification_level: "all", pair_profile_picture_url: "../assets/app/lock.webp",
                member_previews: [this.classmates[1]], last_message_body: "That was hilarious 😂", last_message_kind: "text",
                last_message_sender_first_name: "Jules", last_message_is_mine: true, last_message_at: ago(70), created_at: ago(20_000), updated_at: ago(70),
                last_regular_message_body: "That was hilarious 😂", last_regular_message_kind: "text", last_regular_message_sender_first_name: "Jules",
                last_regular_message_is_mine: true, last_regular_message_at: ago(70), last_regular_message_room_sequence: 3,
                last_regular_message_opened_count: 1, last_regular_message_audience_count: 1,
            },
            {
                id: "chat-mateo", display_name: "Mateo Lee", name: null, status: "active",
                owner_user_id: "demo-user", membership_id: "membership-mateo", membership_status: "accepted", role: "owner",
                accepted_count: 2, pending_count: 0, moment_streak: 3, moment_streak_broken: true, today_memento_count: 0,
                today_memento_eligible_count: 2, has_posted_today_memento: false, is_memento_eligible_today: true,
                member_cap: 50, unread_count: 0, regular_unread_count: 0, last_room_sequence: 1, last_read_sequence: 1,
                notification_level: "all", pair_profile_picture_url: "../assets/valid_logo.png", member_previews: [this.classmates[5]],
                last_message_body: null, last_message_kind: "photo", last_message_sender_first_name: "Jules", last_message_is_mine: true, last_message_at: ago(180),
                last_regular_message_body: null, last_regular_message_kind: "photo", last_regular_message_sender_first_name: "Jules",
                last_regular_message_is_mine: true, last_regular_message_at: ago(180), last_regular_message_room_sequence: 1,
                last_regular_message_view_once: true, last_regular_message_opened_count: 0, last_regular_message_audience_count: 1,
                created_at: ago(30_000), updated_at: ago(180),
            },
            {
                id: "chat-wave", display_name: "Ava Patel", name: null, status: "pending",
                owner_user_id: "classmate-3", membership_id: "membership-wave", membership_status: "invited", role: "member",
                accepted_count: 1, pending_count: 1, moment_streak: 0, today_memento_count: 0, today_memento_eligible_count: 1,
                has_posted_today_memento: false, is_memento_eligible_today: true, member_cap: 50, unread_count: 0,
                last_room_sequence: 1, last_read_sequence: 0, notification_level: "all", member_previews: [this.classmates[2]],
                pair_display_name: "Ava Patel", pair_profile_picture_url: "../assets/app/pencil-clipboard.webp",
                invited_by_first_name: "Ava", invited_by_last_name: "Patel", invitation_preview: "👋",
                last_message_at: ago(2), created_at: ago(2), updated_at: ago(2),
            },
            {
                id: "chat-invite", display_name: "Art Club", name: "Art Club", status: "pending",
                owner_user_id: "classmate-1", membership_id: "membership-invite", membership_status: "invited", role: "member",
                accepted_count: 5, pending_count: 1, moment_streak: 0, today_memento_count: 0, today_memento_eligible_count: 5,
                has_posted_today_memento: false, is_memento_eligible_today: true, member_cap: 50, unread_count: 0,
                last_room_sequence: 0, last_read_sequence: 0, notification_level: "all", member_previews: this.classmates.slice(0, 3),
                invited_by_first_name: "Maya", invited_by_last_name: "Chen", created_at: ago(300), updated_at: ago(300),
            },
        ];
        this.sayHiSuggestions = [
            { user_id: "classmate-4", first_name: "Eli", display_name: "Eli Brooks", avatar_url: "../assets/AppIconV2.png", voted_today: true },
            { user_id: "classmate-5", first_name: "Sofia", display_name: "Sofia Kim", avatar_url: null, voted_today: false },
        ];
        this.chatMembers = {
            "chat-invite": [
                { membership_id: "m-art-owner", user_id: "classmate-1", role: "owner", status: "accepted", ...this.classmates[0] },
                { membership_id: "m-art-2", role: "member", status: "accepted", ...this.classmates[3] },
                { membership_id: "m-art-me", user_id: "demo-user", role: "member", status: "invited", first_name: "Jules", last_name: "Rivera" },
            ],
            "chat-wave": [
                { membership_id: "m-wave-owner", role: "owner", status: "accepted", ...this.classmates[2] },
                { membership_id: "m-wave-me", user_id: "demo-user", role: "member", status: "invited", first_name: "Jules", last_name: "Rivera" },
            ],
            "chat-mateo": [
                { membership_id: "m-mateo-me", user_id: "demo-user", role: "owner", status: "accepted", first_name: "Jules", last_name: "Rivera" },
                { membership_id: "m-mateo", role: "member", status: "accepted", ...this.classmates[5], last_read_sequence: 0 },
            ],
            "chat-friends": [
                { membership_id: "m-demo", user_id: "demo-user", role: "owner", status: "accepted", first_name: "Jules", last_name: "Rivera", profile_picture_url: this.profile.profile_picture_url },
                ...this.classmates.slice(0, 3).map((person, index) => ({ membership_id: `m-friend-${index}`, user_id: person.user_id, role: "member", status: "accepted", ...person })),
            ],
            "chat-noah": [
                { membership_id: "m-demo-noah", user_id: "demo-user", role: "member", status: "accepted", first_name: "Jules", last_name: "Rivera", profile_picture_url: this.profile.profile_picture_url },
                { membership_id: "m-noah", role: "owner", status: "accepted", ...this.classmates[1], last_read_sequence: 3 },
            ],
        };
        // ?calls=1&callpending=n: n people haven't accepted Weekend Crew yet (chat/pending-call.js).
        const callPending = Math.min(3, Number(demoParams.get("callpending")) || 0);
        if (this.demoCallsEnabled && callPending > 0) {
            this.chats.find((chat) => chat.id === "chat-friends").pending_count = callPending;
            this.chatMembers["chat-friends"].push(...this.classmates.slice(3, 3 + callPending).map((person) => ({ membership_id: `m-pending-${person.user_id}`, role: "member", status: "invited", ...person })));
        }
        this.chatMessages = {
            "chat-wave": [
                { id: "msg-w1", chat_id: "chat-wave", room_sequence: 1, sender_user_id: "classmate-3", sender_first_name: "Ava", kind: "text", body: "👋", status: "active", viewer_is_sender: false, reaction_count: 0, reaction_summary: {}, created_at: ago(2), updated_at: ago(2) },
            ],
            "chat-mateo": [
                { id: "msg-m1", chat_id: "chat-mateo", room_sequence: 1, sender_user_id: "demo-user", sender_first_name: "Jules", kind: "photo", body: null, photo_image_url: null, view_once: true, view_once_available: true, view_once_consumed: false, view_once_remaining_views: 2, view_once_opened_count: 0, view_once_recipient_count: 1, status: "active", viewer_is_sender: true, reaction_count: 0, reaction_summary: {}, created_at: ago(180), updated_at: ago(180) },
            ],
            "chat-friends": [
                { id: "msg-1", chat_id: "chat-friends", room_sequence: 1, sender_user_id: "classmate-1", sender_first_name: "Maya", kind: "text", body: "What are we doing Friday?", status: "active", viewer_is_sender: false, reaction_count: 1, reaction_summary: { love: 1 }, current_user_reaction: null, created_at: ago(55), updated_at: ago(55) },
                { id: "msg-2", chat_id: "chat-friends", room_sequence: 2, sender_user_id: "demo-user", sender_first_name: "Jules", kind: "text", body: "Game, then food?", status: "active", viewer_is_sender: true, reaction_count: 2, reaction_summary: { fire: 2 }, current_user_reaction: "fire", created_at: ago(35), updated_at: ago(35) },
                { id: "msg-3", chat_id: "chat-friends", room_sequence: 3, sender_user_id: "classmate-3", sender_first_name: "Ava", kind: "memento", body: "Bus ride energy", memento_image_url: "../assets/app/anonymous.webp", memento_ledger_date: ledgerDate, status: "active", viewer_is_sender: false, reaction_count: 0, reaction_summary: {}, created_at: ago(12), updated_at: ago(12) },
                { id: "msg-4", chat_id: "chat-friends", room_sequence: 4, sender_user_id: "classmate-1", sender_first_name: "Maya", kind: "text", body: "Meet at the game?", status: "active", viewer_is_sender: false, reaction_count: 0, reaction_summary: {}, created_at: ago(4), updated_at: ago(4) },
            ],
            "chat-noah": [
                { id: "msg-n1", chat_id: "chat-noah", room_sequence: 1, sender_user_id: "classmate-2", sender_first_name: "Noah", kind: "text", body: "Did you see that presentation?", status: "active", viewer_is_sender: false, reaction_count: 0, reaction_summary: {}, created_at: ago(100), updated_at: ago(100) },
                { id: "msg-n2", chat_id: "chat-noah", room_sequence: 2, sender_user_id: "demo-user", sender_first_name: "Jules", kind: "memento", body: "Sent a Memento", daily_entry_id: "entry-jules", memento_image_url: "../assets/app/pencil-clipboard.webp", memento_swapped_image_url: "../assets/app/anonymous.webp", memento_ledger_date: ledgerDate, status: "active", viewer_is_sender: true, reaction_count: 1, reaction_summary: { funny: 1 }, created_at: ago(80), updated_at: ago(80) },
                { id: "msg-n3", chat_id: "chat-noah", room_sequence: 3, sender_user_id: "demo-user", sender_first_name: "Jules", kind: "text", body: "That was hilarious 😂", status: "active", viewer_is_sender: true, reaction_count: 0, reaction_summary: {}, created_at: ago(70), updated_at: ago(70) },
                { id: "msg-n4", chat_id: "chat-noah", room_sequence: 4, sender_user_id: "classmate-2", sender_first_name: "Noah", kind: "photo", body: null, photo_image_url: null, view_once: true, view_once_available: true, view_once_consumed: false, view_once_remaining_views: 2, view_once_opened_count: 0, view_once_recipient_count: 1, media_text_overlay: { text: "Game night", x: 0.5, y: 0.5 }, status: "active", viewer_is_sender: false, reaction_count: 0, reaction_summary: {}, created_at: ago(60), updated_at: ago(60) },
                { id: "msg-n5", chat_id: "chat-noah", room_sequence: 5, sender_user_id: "demo-user", sender_first_name: "Jules", kind: "photo", body: null, photo_image_url: null, view_once: true, view_once_available: false, view_once_consumed: true, view_once_remaining_views: 0, view_once_opened_count: 1, view_once_first_opener_first_name: "Noah", view_once_opened_at: ago(5), view_once_opened_by: [this.classmates[1]], view_once_recipient_count: 1, status: "active", viewer_is_sender: true, reaction_count: 0, reaction_summary: {}, created_at: ago(50), updated_at: ago(50) },
            ],
        };
        if (demoParams.has("ownreactions")) Object.assign(this.chatMessages["chat-noah"].find((item) => item.id === "msg-n2"), {
            reaction_count: 2, reaction_summary: { funny: 1, love: 1 },
            reaction_stickers: { count: 1, newest: [{ sticker_id: "sticker-friend", image_url: "../assets/app/message.webp" }], mine: null },
        });
        // ?mediagroups=1: Noah sent photos and videos as one message, the first video 25 s long (two clips).
        if (demoParams.get("mediagroups") === "1") {
            const rows = this.chatMessages["chat-noah"], fixtures = "/tests/fixtures/for-you";
            const picture = (n) => ({ kind: "photo", photo_image_url: `${fixtures}/photo${n}.jpg`, photo_thumbnail_url: `${fixtures}/photo${n}.jpg` });
            const clip = (n, video_duration_ms, more) => ({ kind: "video", video_url: `${fixtures}/clip${n}-480.mp4`, video_thumbnail_url: `${fixtures}/clip${n}-poster.jpg`, video_state: "ready", video_duration_ms, ...more });
            const long = { photo_index: 1, clip_group_id: "noah-long", clip_count: 2 };
            [{ ...picture(1), photo_index: 0 }, clip(1, 14_899, { ...long, clip_index: 0 }), clip(2, 10_000, { ...long, clip_index: 1 }), { ...picture(2), photo_index: 2 }, clip(3, 6_200, { photo_index: 3 }), { ...picture(3), photo_index: 4 }]
                .forEach((part, index) => rows.push({ ...rows[0], body: null, id: `msg-mix-${index}`, room_sequence: rows.length + 1, created_at: new Date(Date.now() - 60_000 + index).toISOString(), photo_group_id: "noah-mix", photo_count: 5, ...part }));
        }
        this.chatMediaAssets = {};
        this.dailyMediaAssets = {};
        if (new URLSearchParams(location.search).get("plancard") === "1") {
            Object.assign(this.chatMessages["chat-noah"][0], { kind: "system", body: "Movie", plan_id: "movie", plan_message_role: "card" });
        }
        this.chatViewSessions = {};
        this.dailyRows = {
            "chat-mateo": { chat_id: "chat-mateo", ledger_date: ledgerDate, viewer_has_posted_today: false, viewer_has_shared: false, viewer_is_eligible: true, view_gate_locked: true, posted_count: 0, eligible_count: 2, entries: [
                { user_id: "demo-user", first_name: "Jules", last_name: "Rivera", has_posted: false },
                { user_id: "classmate-6", first_name: "Mateo", last_name: "Lee", has_posted: false },
            ] },
            "chat-friends": { chat_id: "chat-friends", ledger_date: ledgerDate, viewer_has_posted_today: false, viewer_has_shared: false, viewer_is_eligible: true, view_gate_locked: true, posted_count: 2, eligible_count: 4, entries: [
                { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", has_posted: true, entry_id: "entry-maya", caption: "After practice", image_url: "../assets/app/anonymous.webp", swapped_image_url: "../assets/app/lock.webp", published_at: ago(14) },
                { user_id: "classmate-3", first_name: "Ava", last_name: "Patel", has_posted: true, entry_id: "entry-ava", caption: "Bus ride", image_url: "../assets/app/pencil-clipboard.webp", swapped_image_url: "../assets/app/anonymous.webp", published_at: ago(12) },
                { user_id: "demo-user", first_name: "Jules", last_name: "Rivera", has_posted: false },
            ] },
            "chat-noah": { chat_id: "chat-noah", ledger_date: ledgerDate, viewer_has_posted_today: true, viewer_has_shared: true, viewer_is_eligible: true, view_gate_locked: false, posted_count: 2, eligible_count: 2, entries: [
                { user_id: "demo-user", first_name: "Jules", last_name: "Rivera", has_posted: true, entry_id: "entry-jules", caption: "Today", image_url: "../assets/app/pencil-clipboard.webp", swapped_image_url: "../assets/app/anonymous.webp", published_at: ago(80) },
                { user_id: "classmate-2", first_name: "Noah", last_name: "Williams", has_posted: true, entry_id: "entry-noah", caption: "Lunch", image_url: "../assets/app/lock.webp", swapped_image_url: "../assets/AppIconV2.png", published_at: ago(75) },
            ] },
        };
    }

    hasSession() {
        return Boolean(this.token && this.user?.id);
    }

    async demoLogin() {
        assertLocalDemo();
        return {
            access_token: "local-demo-memory-only",
            user: { id: "demo-user", subscribed_user: this.demoGodMode, remaining_reveals: this.profile.remaining_reveals, deletion_requested_at: this.deletionRequestedAt },
        };
    }

    async resolveSchool(payload) {
        const existing = (this.nearbySchools || []).find((school) => school.name.toLowerCase() === String(payload.school_name || "").trim().toLowerCase());
        if (existing) return { status: "duplicate", school: existing };
        const school = { id: 1000 + (this.resolvedSchools?.length || 0), name: payload.school_name, city: payload.city || "Beverly Hills", state: payload.state || "CA", min_grade: payload.min_grade ?? 6, max_grade: payload.max_grade ?? 12 };
        this.resolvedSchools = [...(this.resolvedSchools || []), school];
        return { status: "created", school };
    }

    async searchSchools(query, limit = 20) {
        return (await import("./signup/demo.js")).searchDemoSchools(this, query, limit);
    }

    async getNearbySchools(zipCode, limit = 50) {
        const names = [
            "Westview High School", "Central High School", "Lincoln High School", "Roosevelt High School",
            "Washington High School", "Jefferson High School", "Northside High School", "Southridge High School",
        ];
        const schools = Array.from({ length: Math.min(50, limit) }, (_, index) => ({
            id: 77 + index,
            name: index === 0 ? names[0] : `${names[1 + ((index - 1) % (names.length - 1))]} ${index + 1}`,
            city: index % 2 ? "Beverly Hills" : "Los Angeles",
            state: "CA",
            logo_url: "",
            member_count: Math.max(0, 25 - index),
            min_grade: 9,
            max_grade: 12,
            distance_miles: Number((0.4 + index * 0.3).toFixed(1)),
        }));
        this.nearbySchools = schools;
        return {
            zip_code: zipCode,
            schools,
        };
    }

    async checkUsernameAvailability(username) {
        const normalized = String(username || "").trim().toLowerCase();
        const skeleton = normalized.replace(/[^a-z0-9]/g, "").replace(/[01345789]/g, (value) => ({ 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" })[value]);
        const inappropriate = /p+o+r+n+(?:o+)?|f+a+g+(?:o+t+)?(?![aeiu])|n+i+g{2,}(?:e+r+|a+)/.test(skeleton);
        return { available: /^[a-z0-9_]{3,30}$/.test(normalized) && !inappropriate && normalized !== "taken" };
    }

    async checkPhoneRegistration(phoneNumber) {
        // 4155550100 stands for a number that already has an account.
        if (String(phoneNumber).endsWith("5550100")) return { exists: true, vote_count: 0, status: "existing_complete_account", has_profile: true };
        return { exists: false, vote_count: 3, status: "available", has_profile: false };
    }

    async requestLoginVerification(phoneNumber) {
        // 4155550199 stands for a number that is not signed up.
        if (String(phoneNumber).endsWith("5550199")) throw Object.assign(new Error("Account not found for this phone number."), { status: 404 });
        return { resend_available_at: new Date(Date.now() + 30_000).toISOString(), attempts_remaining: 5, can_resend: false };
    }

    async confirmLoginVerification(_phoneNumber, code) {
        if (code !== "123456") throw Object.assign(new Error("Invalid or expired verification code."), { status: 400 });
        return this.demoLogin();
    }

    async demoSignup(payload) {
        Object.assign(this.profile, payload.profile, {
            user_id: "demo-user",
            school_name: payload.school_name,
        });
        return { access_token: "local-demo-memory-only", user: { id: "demo-user" }, profile: this.profile };
    }

    saveSession(loginResponse) {
        this.token = loginResponse.access_token;
        this.user = loginResponse.user;
    }

    clearSession() {
        this.token = null;
        this.user = null;
    }

    async logout() {
        this.clearSession();
    }

    assetURL(path) {
        if (!path) return null;
        try {
            return new URL(path).href;
        } catch (_) {
            return new URL(path, window.location.origin).href;
        }
    }

    async getAppTheme() { return { app_theme: this.appTheme ?? null }; }
    async saveAppTheme(_userId, choice) {
        this.appTheme = choice;
        return this.getAppTheme();
    }

    async getProfile(userId = "demo-user") {
        // The main author in the For You demo is outside the classmate list.
        if (userId === "b2000000-0000-4000-8000-000000000001") {
            return { user_id: userId, first_name: "Jordan", last_name: "Lee", username: "jordan" };
        }
        if (userId !== "demo-user") {
            const classmate = this.classmates.find((candidate) => candidate.user_id === userId);
            if (classmate) return { school_id: this.profile.school_id, ...classmate };
        }
        return { ...this.profile };
    }

    async getUser() {
        return { ...this.user };
    }

    async getPasskeyStatus() {
        return { registered: this.passkeyCount > 0, credentialCount: this.passkeyCount };
    }

    async addDemoPasskey() {
        this.passkeyCount += 1;
        return { status: "ok" };
    }

    async getTopQuestions(_userId, period = "weekly", limit = 10) {
        return (this.topQuestions[period] || []).slice(0, limit).map((question) => ({ ...question }));
    }

    async getPersonalFeed(_userId, offset = 0) {
        // ?emptyfeed=1: no polls in the Inbox (FeedEmptyStateView under Polls).
        if (new URLSearchParams(location.search).get("emptyfeed") === "1") return [];
        // ?feedpages=1: 45 Inbox polls served 20 at a time, for automatic paging.
        if (new URLSearchParams(location.search).get("feedpages") === "1") {
            this.pagedPersonalFeed ||= [...this.personalFeed, ...Array.from({ length: 45 - this.personalFeed.length }, (_, index) => ({
                ...this.personalFeed[index % this.personalFeed.length],
                question_answer_id: 9100 + index,
                question_text: `Older poll ${index + 1}`,
                timestamp: new Date(Date.now() - (3 + index) * 86_400_000).toISOString(),
            }))];
            return this.pagedPersonalFeed.slice(offset, offset + 20).map((item) => ({ ...item }));
        }
        return offset ? [] : this.personalFeed.map((item) => ({ ...item }));
    }

    async getSchoolFeed(_userId, cursor = null, _search = "", sort = "recent") {
        if (cursor) return [];
        const items = this.schoolFeed.map((item) => ({ ...item }));
        // ?nominations=1: a School nomination ("👑 Ava Patel got nominated").
        if (new URLSearchParams(location.search).get("nominations") === "1") items.unshift({ ...items[0], question_answer_id: 9010, timestamp: new Date(Date.now() - 60_000).toISOString(), question_text: "Who should be Homecoming royalty?", is_nomination: true, voted_for_name: "Ava Patel", selected_contact_name: "Ava Patel", contact_user_id: "classmate-3", voted_for_profile_picture_url: "../assets/app/pencil-clipboard.webp", presented_options: [] });
        if (sort === "hottest") items.sort((left, right) => Number(right.reaction_count || 0) - Number(left.reaction_count || 0));
        return items;
    }

    async getUserVotes(_userId, cursor = null) {
        return cursor ? [] : this.schoolFeed.filter((item) => item.current_user_voted).map((item) => ({ ...item }));
    }

    async toggleUpvote(_userId, answerId) {
        const item = [...this.personalFeed, ...this.schoolFeed]
            .find((candidate) => candidate.question_answer_id === answerId);
        if (!item) throw new Error("Vote not found");
        item.user_has_upvoted = !item.user_has_upvoted;
        return { was_added: item.user_has_upvoted };
    }

    reactionItem(targetId, activity = false) {
        const items = activity ? [...this.tbhInbox, ...this.tbhSent, ...this.tbhSchool] : [...this.personalFeed, ...this.schoolFeed];
        return items.find((item) => String(activity ? item.activity_id : item.question_answer_id) === String(targetId));
    }

    mutateReaction(targetId, reactionType, activity = false) {
        const matching = (activity ? [...this.tbhInbox, ...this.tbhSent, ...this.tbhSchool] : [...this.personalFeed, ...this.schoolFeed])
            .filter((item) => String(activity ? item.activity_id : item.question_answer_id) === String(targetId));
        if (!matching.length) throw new Error("Post not found");
        const item = matching[0];
        const previous = item.current_user_reaction || null;
        const summary = { ...(item.reaction_summary || {}) };
        let count = Number(item.reaction_count || 0);
        if (previous) {
            summary[previous] = Math.max(0, Number(summary[previous] || 0) - 1);
            if (!summary[previous]) delete summary[previous];
        }
        if (reactionType) {
            summary[reactionType] = Number(summary[reactionType] || 0) + 1;
            if (!previous) count += 1;
        } else if (previous) count -= 1;
        matching.forEach((candidate) => Object.assign(candidate, { reaction_count: Math.max(0, count), reaction_summary: { ...summary }, current_user_reaction: reactionType }));
        return { [activity ? "activity_id" : "question_answer_id"]: targetId, reaction_type: reactionType, previous_reaction_type: previous, reaction_count: Math.max(0, count), reaction_summary: summary, changed: previous !== reactionType };
    }

    async setFeedReaction(_userId, answerId, reactionType) { return this.mutateReaction(answerId, reactionType, false); }
    async removeFeedReaction(_userId, answerId) { return this.mutateReaction(answerId, null, false); }
    async getFeedReactors(_userId, answerId, type, offset = 0, limit = 50) {
        const people = this.reactors[String(answerId)] || [];
        return structuredClone(people.filter(p => !type || p.reaction_type === type).slice(offset, offset + limit));
    }
    // Shared links (/app/?poll= / ?tbh=): "demo-poll-<id>" and "demo-tbh-<id>" resolve; anything else is not found.
    async resolveSharedPoll(token) {
        const match = /^demo-poll-(\d+)$/.exec(String(token));
        if (!match) throw Object.assign(new Error("Poll link not found"), { name: "APIError", status: 404 });
        return { question_answer_id: Number(match[1]), view_count: 1 };
    }
    async resolveSharedTbh(token) {
        const match = /^demo-tbh-(.+)$/.exec(String(token));
        const item = match && [...this.tbhInbox, ...this.tbhSent].find((candidate) => String(candidate.id) === match[1]);
        if (!item) throw Object.assign(new Error("TBH link not found"), { name: "APIError", status: 404 });
        return { activity_id: item.activity_id || null, tbh_response_id: item.id, view_count: 1 };
    }
    async reportPostShareOpen(shareToken, postId) {
        (this.postShareOpens ||= []).push({ share_token: shareToken, post_id: postId });
        return { ok: true };
    }
    // Inbox search over all history: polls by question text, plus one result of each other kind for "demo".
    async searchContent(_userId, body) {
        const q = String(body.q || "").toLowerCase();
        const at = new Date(Date.now() - 86_400_000 * 40).toISOString();
        const section = (items) => ({ items, next_cursor: null });
        const response = { query: body.q, polls: section([]), chats: section([]), messages: section([]), asks: section([]), tbhs: section([]) };
        if (body.types.includes("polls")) response.polls = section([...this.personalFeed, ...this.schoolFeed].filter((item) => String(item.question_text).toLowerCase().includes(q)).map((item) => structuredClone(item)));
        if (q.includes("demo")) {
            if (body.types.includes("messages")) response.messages = section([{ id: "7a1c2a52-8a0e-4b8e-9d3b-2f6a1c0d9e11", result_type: "message", title: "Maya Chen", subtitle: null, snippet: "the demo is tomorrow", occurred_at: at, chat_id: "chat-maya", room_sequence: 4, source_context: "chat" }]);
            if (body.types.includes("tbhs")) response.tbhs = section([{ id: "tbh-response-1", result_type: "tbh_received", title: "TBH from Noah", subtitle: "Best quality", snippet: "demo", occurred_at: at, chat_id: null, room_sequence: null, source_context: "tbh" }]);
        }
        return response;
    }
    async getCreatorSubmissions() { return { submissions: structuredClone(this.creatorSubmissions ||= []) }; }
    async submitCreatorPost(_userId, submission) {
        if (!/^(https?:\/\/)?(www\.)?(instagram\.com|tiktok\.com|youtube\.com|youtu\.be)\//i.test(submission.post_url)) {
            throw Object.assign(new Error("That link doesn't look like a post on that platform."), { name: "APIError", status: 422 });
        }
        (this.creatorSubmissions ||= []).unshift({ id: crypto.randomUUID(), platform: submission.platform, post_url: submission.post_url, handle: submission.handle, track: submission.track, status: "pending", verified_views: null, created_at: new Date().toISOString() });
        return { ok: true };
    }
    async getFeedItem(_userId, answerId) {
        const item = [...this.personalFeed, ...this.schoolFeed].find((candidate) => String(candidate.question_answer_id) === String(answerId));
        if (!item) throw new Error("Vote not found");
        return structuredClone(item);
    }
    async setFeedActivityReaction(_userId, activityId, reactionType) { return this.mutateReaction(activityId, reactionType, true); }
    async removeFeedActivityReaction(_userId, activityId) { return this.mutateReaction(activityId, null, true); }
    async getFeedActivityReactors(_userId, activityId, type, offset = 0, limit = 50) {
        const people = this.reactors[String(activityId)] || [];
        return structuredClone(people.filter(p => !type || p.reaction_type === type).slice(offset, offset + limit));
    }

    commentThread(type, targetId) {
        const key = `${type}:${targetId}`;
        if (!this.commentThreads[key]) this.commentThreads[key] = [];
        return this.commentThreads[key];
    }

    commentTargetItem(type, targetId) {
        return type === "poll"
            ? [...this.personalFeed, ...this.schoolFeed].find((item) => String(item.question_answer_id) === String(targetId))
            : [...this.tbhInbox, ...this.tbhSent, ...this.tbhSchool].find((item) => String(item.activity_id) === String(targetId));
    }

    async getCommentModerationState() { return structuredClone(this.commentModerationState); }
    async appealCommentModeration() {
        this.recordSafetyCall("appealCommentModeration", {});
        return { requested: true };
    }
    async acknowledgeCommentModerationNotice(_userId, noticeId) {
        this.recordSafetyCall("acknowledgeCommentModerationNotice", { noticeId });
        if (Number(this.commentModerationState.notice?.id) === Number(noticeId)) this.commentModerationState.notice = null;
        return { acknowledged: true };
    }

    listDemoComments(type, targetId, before = null, limit = 30) {
        const roots = this.commentThread(type, targetId)
            .filter((comment) => !comment.root_comment_id && comment.status === "active")
            .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at));
        const start = before ? Math.max(0, roots.findIndex((comment) => String(comment.id) === String(before.id)) + 1) : 0;
        return structuredClone(roots.slice(start, start + limit));
    }

    getDemoComment(type, targetId, commentId) {
        const comment = this.commentThread(type, targetId).find((candidate) => String(candidate.id) === String(commentId) && candidate.status === "active");
        if (!comment) throw new Error("Comment not found");
        return structuredClone(comment);
    }

    listDemoReplies(type, targetId, rootId, after = null, limit = 50) {
        const replies = this.commentThread(type, targetId)
            .filter((comment) => String(comment.root_comment_id) === String(rootId) && comment.status === "active")
            .sort((left, right) => Date.parse(left.created_at) - Date.parse(right.created_at));
        const start = after ? Math.max(0, replies.findIndex((comment) => String(comment.id) === String(after.id)) + 1) : 0;
        return structuredClone(replies.slice(start, start + limit));
    }

    createDemoComment(type, targetId, body, clientRequestId, parentCommentId = null) {
        const thread = this.commentThread(type, targetId);
        const existing = thread.find((comment) => String(comment.id) === String(clientRequestId));
        if (existing) return structuredClone(existing);
        if (this.commentModerationState.restriction?.is_restricted) throw new Error("Commenting has been disabled for this account");
        const parent = parentCommentId ? thread.find((comment) => String(comment.id) === String(parentCommentId)) : null;
        const rootId = parent ? (parent.root_comment_id || parent.id) : null;
        const comment = {
            id: clientRequestId,
            ...(type === "poll" ? { question_answer_id: Number(targetId) } : { activity_id: targetId }),
            author_user_id: "demo-user",
            root_comment_id: rootId,
            parent_comment_id: parentCommentId,
            body: String(body).trim().split(/\s+/).join(" "),
            status: "active",
            visible_reply_count: 0,
            reaction_count: 0,
            reaction_summary: {},
            current_user_reaction: null,
            mutation_version: 0,
            first_name: "Jules",
            last_name: "Rivera",
            profile_picture_url: "../assets/AppIconV2.png",
            viewer_can_delete: true,
            moderation_notice: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };
        thread.push(comment);
        if (rootId) {
            const root = thread.find((candidate) => String(candidate.id) === String(rootId));
            if (root) root.visible_reply_count = Number(root.visible_reply_count || 0) + 1;
        }
        const item = this.commentTargetItem(type, targetId);
        if (item) item.comment_count = Number(item.comment_count || 0) + 1;
        if (this.demoCommentFailOnce) {
            this.demoCommentFailOnce = false;
            throw new Error("The response was lost after the server saved this comment.");
        }
        return structuredClone(comment);
    }

    mutateDemoCommentReaction(type, targetId, commentId, reactionType) {
        const comment = this.commentThread(type, targetId).find((candidate) => String(candidate.id) === String(commentId));
        if (!comment) throw new Error("Comment not found");
        const previous = comment.current_user_reaction;
        if (previous) {
            comment.reaction_summary[previous] = Math.max(0, Number(comment.reaction_summary[previous] || 0) - 1);
            if (!comment.reaction_summary[previous]) delete comment.reaction_summary[previous];
            comment.reaction_count = Math.max(0, Number(comment.reaction_count || 0) - 1);
        }
        if (reactionType) {
            comment.reaction_summary[reactionType] = Number(comment.reaction_summary[reactionType] || 0) + 1;
            comment.reaction_count = Number(comment.reaction_count || 0) + 1;
        }
        comment.current_user_reaction = reactionType;
        comment.mutation_version = Number(comment.mutation_version || 0) + 1;
        return structuredClone(comment);
    }

    getDemoCommentReactors(type, targetId, commentId, offset = 0, limit = 50) {
        const comment = this.getDemoComment(type, targetId, commentId);
        const rows = Object.entries(comment.reaction_summary || {}).flatMap(([reaction, count]) => Array.from({ length: count }, (_, index) => ({
            user_id: `${commentId}-${reaction}-${index}`,
            first_name: index ? "Noah" : "Maya",
            last_name: index ? "Williams" : "Chen",
            profile_picture_url: index ? "../assets/app/lock.webp" : "../assets/app/anonymous.webp",
            reaction_type: reaction,
            reacted_at: ago(index + 1),
        })));
        return structuredClone(rows.slice(offset, offset + limit));
    }

    hideDemoComment(type, targetId, commentId, status) {
        const thread = this.commentThread(type, targetId);
        const comment = thread.find((candidate) => String(candidate.id) === String(commentId));
        if (!comment || comment.status !== "active") return { comment_id: commentId, status, changed: false };
        const rootId = comment.root_comment_id || comment.id;
        const hidden = comment.root_comment_id
            ? thread.filter((candidate) => String(candidate.id) === String(comment.id) && candidate.status === "active")
            : thread.filter((candidate) => (String(candidate.id) === String(rootId) || String(candidate.root_comment_id) === String(rootId)) && candidate.status === "active");
        hidden.forEach((candidate) => { candidate.status = status; candidate.body = null; });
        const item = this.commentTargetItem(type, targetId);
        if (item) item.comment_count = Math.max(0, Number(item.comment_count || 0) - hidden.length);
        return { comment_id: commentId, status, changed: true };
    }

    async listPollComments(_userId, targetId, before, limit) { return this.listDemoComments("poll", targetId, before, limit); }
    async listPollCommentReplies(_userId, targetId, rootId, after, limit) { return this.listDemoReplies("poll", targetId, rootId, after, limit); }
    async createPollComment(_userId, targetId, body, requestId, parentId) { return this.createDemoComment("poll", targetId, body, requestId, parentId); }
    async setPollCommentReaction(_userId, targetId, commentId, reaction) { return this.mutateDemoCommentReaction("poll", targetId, commentId, reaction); }
    async removePollCommentReaction(_userId, targetId, commentId) { return this.mutateDemoCommentReaction("poll", targetId, commentId, null); }
    async getPollCommentReactors(_userId, targetId, commentId, offset, limit) { return this.getDemoCommentReactors("poll", targetId, commentId, offset, limit); }
    async reportPollComment(_userId, targetId, commentId, reason) { this.lastCommentReportReason = reason; this.recordSafetyCall("reportPollComment", { commentId, reason }); return this.hideDemoComment("poll", targetId, commentId, "reported_hidden"); }
    async deletePollComment(_userId, targetId, commentId) { return this.hideDemoComment("poll", targetId, commentId, "author_deleted"); }
    async listFeedActivityComments(_userId, targetId, before, limit) { return this.listDemoComments("activity", targetId, before, limit); }
    async listFeedActivityCommentReplies(_userId, targetId, rootId, after, limit) { return this.listDemoReplies("activity", targetId, rootId, after, limit); }
    async createFeedActivityComment(_userId, targetId, body, requestId, parentId) { return this.createDemoComment("activity", targetId, body, requestId, parentId); }
    async setFeedActivityCommentReaction(_userId, targetId, commentId, reaction) { return this.mutateDemoCommentReaction("activity", targetId, commentId, reaction); }
    async removeFeedActivityCommentReaction(_userId, targetId, commentId) { return this.mutateDemoCommentReaction("activity", targetId, commentId, null); }
    async getFeedActivityCommentReactors(_userId, targetId, commentId, offset, limit) { return this.getDemoCommentReactors("activity", targetId, commentId, offset, limit); }
    async reportFeedActivityComment(_userId, targetId, commentId, reason) { this.lastCommentReportReason = reason; this.recordSafetyCall("reportFeedActivityComment", { commentId, reason }); return this.hideDemoComment("activity", targetId, commentId, "reported_hidden"); }
    async deleteFeedActivityComment(_userId, targetId, commentId) { return this.hideDemoComment("activity", targetId, commentId, "author_deleted"); }

    async createFeedShareLink(_userId, type, id) { return { share_url: `https://validapp.lol/${type === 'poll' ? 'poll' : 'tbh'}/demo-${id}` }; }
    async revealQuestionSubmitter(_userId, questionId) {
        if (!this.demoGodMode) throw new Error('God Mode subscription required for reveals.');
        if (this.profile.remaining_reveals > 0) this.profile.remaining_reveals -= 1;
        else this.profile.aura_points -= 1000;
        return { question_id: questionId, submitted_by_user_id: 'classmate-1', full_name: 'Maya Chen', profile_picture_url: '../assets/app/anonymous.webp', remaining_reveals: this.profile.remaining_reveals, total_aura_points: this.profile.aura_points };
    }
    async revealSender(_userId, answerId) {
        const item = this.personalFeed.find((candidate) => candidate.question_answer_id === answerId);
        if (!this.demoGodMode || !item) throw new Error("God Mode subscription required for reveals.");
        item.voter_name = "Maya Chen";
        item.voter_id = "classmate-1";
        item.voter_profile_picture_url = "../assets/app/anonymous.webp";
        if (this.profile.remaining_reveals > 0) this.profile.remaining_reveals -= 1;
        else this.profile.aura_points -= 1000;
        return {
            question_answer_id: answerId,
            voter_user_id: item.voter_id,
            full_name: item.voter_name,
            profile_picture_url: item.voter_profile_picture_url,
            remaining_reveals: this.profile.remaining_reveals,
            total_aura_points: this.profile.aura_points,
        };
    }

    // Safety calls are recorded for tests (window.__demoSafetyCalls): what each request would carry.
    recordSafetyCall(kind, payload) {
        (window.__demoSafetyCalls ||= []).push({ kind, ...structuredClone(payload) });
        const failure = window.__demoSafetyFailure?.[kind];
        if (failure) throw Object.assign(new Error(failure.message || "Request failed"), { name: "APIError", status: failure.status || 500, detail: failure.detail });
    }

    async reportQuestion(_userId, questionId, report = {}) {
        if (typeof report === "object") this.recordSafetyCall("reportQuestion", { questionId, ...report });
        this.personalFeed = this.personalFeed.filter((item) => item.question_id !== questionId);
        this.schoolFeed = this.schoolFeed.filter((item) => item.question_id !== questionId);
        return { message: "Report submitted successfully" };
    }

    async dismissFeedQuestion(_userId, questionId) {
        this.personalFeed = this.personalFeed.filter((item) => item.question_id !== questionId);
        this.schoolFeed = this.schoolFeed.filter((item) => item.question_id !== questionId);
        return { message: "Question dismissed from feed" };
    }

    async blockQuestionSubmitter(_userId, questionId) {
        const result = await this.reportQuestion(_userId, questionId);
        announceBlockChange(_userId, null, true);
        return result;
    }

    async reportUser(_userId, reportedUserId, report = {}) {
        this.recordSafetyCall("reportUser", { reportedUserId, ...(typeof report === "string" ? { reason: report } : report) });
        announceBlockChange(_userId, reportedUserId, true);
        return { reported_user_id: reportedUserId };
    }

    async uploadReportPhoto(_userId, blob) {
        this.recordSafetyCall("uploadReportPhoto", { type: blob.type, size: blob.size });
        return { photo_id: "00000000-0000-4000-8000-0000000000aa" };
    }

    async blockUser(_userId, blockedUserId) {
        this.recordSafetyCall("blockUser", { blockedUserId });
        this.blockedUsers ||= [];
        const profile = this.classmates.find(classmate => String(classmate.user_id) === String(blockedUserId));
        if (profile && !this.blockedUsers.some(p => p.user_id === profile.user_id)) this.blockedUsers.push(profile);
        this.classmates = this.classmates.filter((classmate) => String(classmate.user_id) !== String(blockedUserId));
        announceBlockChange(_userId, blockedUserId, true);
        return { blocked_user_id: blockedUserId };
    }

    async getBlockedUsers() { return structuredClone(this.blockedUsers || []); }

    async unblockUser(_userId, blockedUserId) {
        const profile = this.blockedUsers?.find(p => p.user_id === blockedUserId);
        if (profile) this.classmates.push(profile);
        this.blockedUsers = (this.blockedUsers || []).filter(p => p.user_id !== blockedUserId);
        announceBlockChange(_userId, blockedUserId, false);
        return { success: true };
    }

    async getPlayQuestions() {
        return { questions: this.questions.map((question) => ({ ...question })) };
    }

    async getActiveBanner() {
        assertLocalDemo();
        // ?banner=1 shows an info banner with a link; ?banner=locked a
        // non-dismissible warning. Otherwise there is none (the API's 404).
        const variant = new URLSearchParams(window.location.search).get("banner");
        if (variant === "1") return { id: 7, title: "Spirit Week is here", message: "Vote in Play all week to earn double aura on every answer.", banner_type: "info", action_url: "https://validapp.lol/community-guidelines.html", action_text: "Learn more", priority: 10, created_at: ago(30), dismissible: true, min_app_version: null };
        if (variant === "locked") return { id: 8, title: "Scheduled maintenance", message: "Valid may be slow tonight from 11 PM to midnight.", banner_type: "warning", action_url: null, action_text: null, priority: 20, created_at: ago(10), dismissible: false, min_app_version: null };
        return null;
    }
    // Media routes without a named method (the ingest) go to the demo media fixtures.
    async request(path, options = {}) {
        if (this.user?.id && path === `/users/${this.user.id}/username-discovery`) {
            const state = this.privacyState();
            const data = state.discovery;
            if (options.method === "PUT") {
                const body = JSON.parse(options.body);
                this.recordSafetyCall("username-discovery", body);
                if (state.discoveryMode === "lock") data.locked_by_parent = true;
                if (data.locked_by_parent || data.locked_by_age) this.privacyRefusal("username_discovery_locked");
                if (state.discoveryMode === "fail") throw new Error("offline");
                data.setting = body.setting;
                if (state.discoveryMode === "lost") throw new Error("offline");
            }
            return structuredClone(data);
        }
        const together = path.match(/^\/users\/([^/]+)\/chats\/([^/]+)\/media-messages$/);
        if (together) {
            if (this.config?.chat_media_groups_enabled !== true) throw Object.assign(new Error("Not found"), { status: 404, detail: "Not found" });
            return this.sendChatMedia(together[1], together[2], JSON.parse(options.body));
        }
        if (/^\/users\/[^/]+\/link-previews\?/.test(path)) return (await import("./chat/link-cards-demo.js")).linkPreview(path);
        if (path === "/majors" || /^\/highschools\/\d+\/kind$/.test(path)) {
            this.schoolOptions ||= (await import("./signup/demo.js")).createDemo(this);
            return this.schoolOptions.request(path,options);
        }
        if (/^\/users\/[^/]+\/(plans|whos-down|hangouts|plan-mutes|plan-links|plan-contact-invites)(\/|\?|$)/.test(path)
            || (/^\/users\/[^/]+\/chats\/[^/]+\/clip-messages$/.test(path) && JSON.parse(options.body || "{}").plan_id))
            return (await import("./plans/demo.js")).demoPlansRequest(this, path, options);
        // Privacy → Parent access (the under-13 approval keeps its own fixtures).
        if (path === "/parent-approvals/my-status" || path.startsWith("/parent-links/")) return (await import("./parents/demo.js")).demoLinkRequest(this, path, options);
        if (path.startsWith("/auth/devices")) {
            this.devices ||= (await import("./safety/devices-demo.js")).createDemo();
            return this.devices.request(path, options);
        }
        if (path.includes("/repeat-picks/")) {
            this.repeatDemo ||= (await import("./repeat-picks/demo.js")).createRepeatPickDemo();
            return this.repeatDemo(path, options);
        }
        return (await import("./demo-media.js")).demoMediaRequest(this, path, options);
    }
    // Named ingest methods (media-ingest.js prefers them) share the same fixtures.
    createMediaIngest(userId, payload) { return this.request(`/users/${userId}/media-ingests`, { method: "POST", body: JSON.stringify(payload) }); }
    finalizeMediaIngest(userId, ingestId) { return this.request(`/users/${userId}/media-ingests/${ingestId}/finalize`, { method: "POST" }); }
    getMediaIngest(userId, ingestId) { return this.request(`/users/${userId}/media-ingests/${ingestId}`); }

    async getConfig() {
        const query = new URLSearchParams(location.search);
        return this.config = {
            ...(query.get("identities") === "1" ? { posting_identities_enabled: true } : {}),
            // ?schoolemail=: the states are in settings/school-email-demo.js.
            ...(query.has("schoolemail") && { school_email_verification_enabled: true, school_email_badge_enabled: true }),
            chat_photo_max_dimension: 2560, chat_photo_jpeg_quality: 0.92, chat_photo_target_bytes: 800_000,
            chat_photo_preview_max_dimension: 640, chat_photo_preview_jpeg_quality: 0.7,
            enable_web_media_ingest: ["1", "fail"].includes(query.get("ingest")),
            // ?ownreactions=<how many stickers the viewer has>: chat/sticker-reactions.js.
            ...(query.has("ownreactions") && { chat_sticker_reactions_enabled: true }),
            // ?fyreply=: the first For You post is a video reply (for-you/demo.js).
            ...(query.has("fyreply") && { for_you_video_replies_enabled: true }),
            // ?devices=: Privacy > Devices; the states are in safety/devices-demo.js.
            ...(query.has("devices") && { devices_page_enabled: true }),
            // ?photogroups=1: several photos sent together (chat/photo-groups.js).
            ...(query.get("photogroups") === "1" && { chat_photo_groups_enabled: true }),
            // ?mediagroups=1: videos among them too.
            ...(query.get("mediagroups") === "1" && { chat_photo_groups_enabled: true, chat_media_groups_enabled: true }),
            contacts_upload_disclosure_text: CONTACTS_COPY.note,
            nomination_aura_cost: 100,
            tbh_request_aura_cost: 100,
            question_submission_aura_cost: 200,
            max_custom_question_length: 280,
            max_skips_per_set: 3,
            play_lock_time_seconds: 60,
            full_reveal_aura_cost: 1000,
            max_full_reveals_per_week: 2,
            god_mode_price: 6.99,
            enable_god_mode_ugc_program: query.get("ugc") !== "0",
            god_mode_invite_friend_goal: 5,
            global_visibility_boost_cost: 400,
            targeted_visibility_boost_cost: 200,
            enable_tbh_requests: true,
            // QuestionDetailShareRow reads these (?snapchatshare=0: no Snapchat, ?imessageshare=0: no Messages).
            enable_share_on_snapchat: new URLSearchParams(location.search).get("snapchatshare") !== "0",
            enable_share_on_tiktok: true,
            enable_share_on_imessage: query.get("imessageshare") !== "0",
            enable_delete_account: true,
            // Report photos (user and chat reports): on in production; ?reportphotos=0 turns them off.
            enable_report_photos: query.get("reportphotos") !== "0",
            enable_chats: true,
            enable_web_chats: true,
            ...(query.get("social") === "1" && { repeat_pick_connect_enabled: true }),
            ...(["social", "hangouts"].some(k => query.get(k) === "1") &&
                { plans_enabled: true, plans_whos_down_enabled: true, plans_memento_enabled: true }),
            ...(["social", "fychat"].some(k => query.get(k) === "1") &&
                { enable_web_for_you: true, for_you_enabled: true, for_you_chat_enabled: true }),
            // ?postbell=1: a server that sends the For You bell to browsers (?push= fakes the permission).
            ...(query.has("postbell") && { web_push_post_bell_enabled: true }),
            enable_chat_daily_ledger: true,
            enable_web_mementos: true,
            day1_memento_step_enabled: true,
            memento_share_card_enabled: new URLSearchParams(location.search).get("mementoshare") !== "off",
            enable_stories: ["stories", "native-stories"].some((key) => new URLSearchParams(location.search).get(key) === "1"),
            enable_web_stories: new URLSearchParams(location.search).get("stories") === "1",
            // `&mementocap=N`: how many chats one Memento may go to (Send to's cap).
            daily_entry_max_audience_chats: Number(new URLSearchParams(location.search).get("mementocap")) || 250,
            // ?challenges=1: the Explore button in the chat camera.
            ...(query.get("challenges") === "1" && { camera_filter_directory_enabled: true }),
            challenge_leaderboards_enabled: true,
            // ?fymadewith=<filter>: For You posts made with one (for-you/demo.js).
            ...(query.has("fymadewith") && { camera_filter_directory_enabled: true, camera_filter_made_with_enabled: true, enable_web_make_a_filter: true }),
            // ?filters=1: Make a Filter and the filters people made (filters/demo.js).
            ...(query.get("filters") === "1" && {
                enable_web_make_a_filter: true, camera_filter_create_enabled: true, camera_filter_directory_enabled: true,
                camera_filter_directory_search_enabled: true, camera_filter_made_with_enabled: true, camera_filter_yours_enabled: true,
            }),
            // ?cameragames=0: the web's camera games switched off.
            ...(query.get("cameragames") === "0" && { web_camera_games_enabled: false }),
            enable_calls: this.demoCallsEnabled,
            enable_web_calls: this.demoCallsEnabled,
            enable_web_comments: new URLSearchParams(location.search).get("comments") !== "0",
            enable_vault: new URLSearchParams(location.search).get("vault") !== "0",
            enable_invite_after_vote: new URLSearchParams(location.search).get("contacts") === "1",
            enable_invite_suggestions: true,
            enable_web_phone_login: query.get("phonelogin") !== "0",
            enable_sms_opt_in_prompt: query.get("smsoptin") !== "0",
        };
    }

    storyAuthors() {
        this.demoStoryAuthors ||= [
            { user_id: "demo-user", first_name: "Jules", last_name: "Rivera", username: "jules", profile_picture_url: "../assets/AppIconV2.png", is_owner: true, has_unviewed: false, items: [{ id: "story-jules", media_type: "photo", media_url: "../assets/app/pencil-clipboard.webp", thumbnail_url: null, caption: "Friday energy", text_overlay: "finally ✨", text_overlay_x: 0.5, text_overlay_y: 0.5, published_at: ago(20), expires_at: new Date(Date.now() + 23 * 60 * 60_000).toISOString(), viewer_has_viewed: true, view_count: 2 }] },
            { user_id: "classmate-2", first_name: "Noah", last_name: "Williams", username: "noah", profile_picture_url: "../assets/app/lock.webp", is_owner: false, has_unviewed: true, items: [{ id: "story-noah", media_type: "photo", media_url: "../assets/app/lock.webp", thumbnail_url: null, caption: "Game night", text_overlay: null, text_overlay_x: null, text_overlay_y: null, published_at: ago(5), expires_at: new Date(Date.now() + 23 * 60 * 60_000).toISOString(), viewer_has_viewed: false, view_count: 4 }] },
        ];
        // `&storyrecording=1`: Noah's Story is one recording in two segments (one clip group).
        const noah = this.demoStoryAuthors.find((author) => author.user_id === "classmate-2");
        if (new URLSearchParams(location.search).get("storyrecording") === "1" && noah?.items.length === 1) {
            const first = noah.items[0];
            Object.assign(first, { clip_group_id: "clip-noah", clip_index: 0, clip_count: 2 });
            noah.items.push({ ...first, id: "story-noah-2", clip_index: 1 });
        }
        // `&storyvideo=1` adds browser Story video states (docs/web-media-contract.md).
        if (new URLSearchParams(location.search).get("storyvideo") === "1" && !this.demoStoryAuthors.some((author) => author.user_id === "classmate-1")) {
            const expires = new Date(Date.now() + 23 * 60 * 60_000).toISOString();
            const video = (id, extra) => ({ id, media_type: "video", media_url: "../assets/demo.mp4", thumbnail_url: "../assets/app/aura.webp", video_duration_ms: 2_000, caption: null, text_overlay: null, text_overlay_x: null, text_overlay_y: null, text_overlays: null, published_at: ago(40), expires_at: expires, viewer_has_viewed: false, view_count: 3, ...extra });
            this.demoStoryAuthors.push({ user_id: "classmate-1", first_name: "Maya", last_name: "Chen", username: "maya_c", profile_picture_url: "../assets/app/anonymous.webp", is_owner: false, has_unviewed: true, items: [
                video("story-maya-video", { video_state: "ready", text_overlays: [{ text: "pregame 🏀", x: 0.5, y: 0.2 }] }),
                video("story-maya-processing", { video_state: "processing", media_url: "../assets/demo-original.mov" }),
                video("story-maya-unavailable", { video_state: "unavailable", media_url: "../assets/app/lock.webp" }),
            ] });
        }
        return this.demoStoryAuthors;
    }

    async getStories() {
        // A processing Story video finishes on the next feed refresh.
        this.demoStoryFeedLoads = (this.demoStoryFeedLoads || 0) + 1;
        const processing = this.storyAuthors().flatMap((author) => author.items).find((item) => item.video_state === "processing");
        if (processing && this.demoStoryFeedLoads > 1) Object.assign(processing, { video_state: "ready", media_url: "../assets/demo.mp4" });
        return { authors: structuredClone(this.storyAuthors()), server_time: new Date().toISOString() };
    }
    async createStoryUpload(_userId, payload) {
        // StoryUploadCreateRequest: a photo Story has no poster or duration; a video needs both.
        const video = payload.contentType === "video/mp4";
        const invalid = !["image/jpeg", "video/mp4"].includes(payload.contentType)
            || (video ? payload.thumbnailSizeBytes == null || payload.durationMs == null : payload.thumbnailSizeBytes != null || payload.durationMs != null);
        if (invalid) throw Object.assign(new Error("Photo Stories cannot include video metadata"), { status: 422 });
        return {
            media_asset_id: `story-media-${payload.clientRequestId}`,
            upload_url: "data:application/octet-stream,",
            upload_method: "PUT",
            required_headers: { "Content-Type": payload.contentType },
            thumbnail_upload_url: payload.thumbnailSizeBytes ? "data:application/octet-stream," : null,
            thumbnail_required_headers: payload.thumbnailSizeBytes ? { "Content-Type": "image/jpeg" } : null,
            already_finalized: false,
            expires_at: new Date(Date.now() + 300_000).toISOString(),
        };
    }
    async finalizeStoryUpload(_userId, mediaAssetId) { return { media_asset_id: mediaAssetId, state: "ready" }; }
    async publishStory(_userId, mediaAssetId, payload = {}) {
        if (this.demoStoryFailOnce && !localStorage.getItem("valid:demo-story-failed-once")) {
            localStorage.setItem("valid:demo-story-failed-once", "1");
            const error = new Error("Temporary Story outage");
            error.status = 503;
            throw error;
        }
        const id = `story-${payload.clientRequestId}`;
        (this.publishedStoryTags ||= []).push([...(payload.taggedUserIds || [])]);
        const owner = this.storyAuthors().find((author) => author.is_owner);
        owner.items.push({
            id,
            media_type: "photo",
            media_url: "/assets/AppIconV2.png",
            thumbnail_url: null,
            video_duration_ms: null,
            caption: payload.caption || null,
            text_overlay: payload.overlay?.text || null,
            text_overlay_x: payload.overlay?.x ?? null,
            text_overlay_y: payload.overlay?.y ?? null,
            published_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 86_400_000).toISOString(),
            viewer_has_viewed: true,
            view_count: 0,
            media_asset_id: mediaAssetId,
        });
        return { story_id: id, published_at: new Date().toISOString(), expires_at: new Date(Date.now() + 86_400_000).toISOString() };
    }
    async recordStoryViews(userId, ids) {
        const visible = new Set(this.storyAuthors().flatMap(author => author.items.map(item => item.id)));
        const views = await Promise.all(ids.filter(id => visible.has(id)).map(id => this.recordStoryView(userId, id)));
        return { views };
    }

    async recordStoryView(_userId, storyId) { const story = this.storyAuthors().flatMap((author) => author.items).find((item) => item.id === storyId); const created = !story.viewer_has_viewed; story.viewer_has_viewed = true; if (created) story.view_count += 1; const author = this.storyAuthors().find((item) => item.items.includes(story)); if (author) author.has_unviewed = author.items.some((item) => !item.viewer_has_viewed); return { story_id: storyId, created }; }
    async getStoryViewers(_userId, storyId) { return { story_id: storyId, viewers: [{ user_id: "classmate-2", first_name: "Noah", last_name: "Williams", username: "noah", profile_picture_url: "../assets/app/lock.webp", viewed_at: ago(2), screenshot_count: 1, last_screenshot_at: ago(1), screen_capture_count: 0, last_screen_capture_at: null }], next_cursor: null }; }
    async deleteStory(_userId, storyId) { for (const author of this.storyAuthors()) author.items = author.items.filter((item) => item.id !== storyId); }
    async reportStory(_userId, storyId, reason) { this.recordSafetyCall("reportStory", { storyId, reason }); for (const author of this.storyAuthors()) author.items = author.items.filter((item) => item.id !== storyId); return { story_id: storyId, reported: true }; }
    // Memories and Vault fixtures load on demand (vault/demo.js, vault/api.js).
    async demoVault(action, ...args) { assertLocalDemo(); const { demoVault } = await import('./vault/demo.js'); return demoVault(this, action, args); }

    async updateChatPresence(userId, payload) {
        const enabled = this.demoActivityEnabled ?? (new URLSearchParams(location.search).get('presence') === '1');
        const now = Date.now() / 1000;
        return { enabled, server_now: now, chats: payload.active ? payload.chat_ids.map(chatId => ({
            chat_id: chatId, members: enabled ? (this.chats.find(chat => chat.id === chatId)?.member_previews || [])
                .map(member => ({ user_id: member.user_id, active_until: now + 60, last_active_at: now })) : [],
        })) : [] };
    }

    async getActivityStatus() {
        const locked = this.privacyState().activity.locked_by_parent;
        return { enabled: locked ? false : this.demoActivityEnabled ?? (new URLSearchParams(location.search).get('presence') === '1'), locked_by_parent: locked };
    }

    async setActivityStatus(userId, enabled) {
        this.recordSafetyCall("setActivityStatus", { enabled });
        if (this.privacyState().activity.locked_by_parent) this.privacyRefusal("activity_status_locked_by_parent");
        this.demoActivityEnabled = enabled;
        return { enabled, locked_by_parent: false };
    }

    async getChats(_userId, limit = 50, offset = 0) { return { items: structuredClone(this.chats.slice(offset, offset + limit)) }; }
    async getChatUnreadCount() { return { unread_count: this.chats.reduce((sum, chat) => sum + Number(chat.unread_count || 0), 0) }; }
    async getChat(_userId, chatId) {
        const chat = this.chats.find((item) => item.id === chatId);
        if (!chat) throw new Error("Chat not found");
        return { chat: structuredClone(chat), members: structuredClone(this.chatMembers[chatId] || []) };
    }
    async getSayHiSuggestions() {
        return { items: structuredClone(this.sayHiSuggestions || []) };
    }

    async acknowledgeMissedCall(_userId, callId) {
        const chat = this.chats.find((item) => item.unacknowledged_missed_call_id === callId);
        if (chat) chat.unacknowledged_missed_call_id = null;
    }

    async createChat(_userId, memberIds, name) {
        const existing = memberIds.length === 1 && !name && this.chats.find((chat) => chat.membership_status === "accepted" && !chat.name && Number(chat.accepted_count) + Number(chat.pending_count) === 2 && chat.member_previews?.[0]?.user_id === memberIds[0]);
        if (existing) return structuredClone(existing);
        const id = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const members = this.classmates.filter((person) => memberIds.includes(person.user_id));
        const chat = { id, display_name: name || displayDemoName(members[0]), name: name || null, status: "active", owner_user_id: "demo-user", membership_id: `membership-${id}`, membership_status: "accepted", role: "owner", accepted_count: members.length + 1, pending_count: 0, moment_streak: 0, today_memento_count: 0, today_memento_eligible_count: members.length + 1, has_posted_today_memento: false, is_memento_eligible_today: true, member_cap: 50, unread_count: 0, regular_unread_count: 0, last_room_sequence: 0, last_read_sequence: 0, notification_level: "all", member_previews: members, last_message_body: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        this.chats.unshift(chat);
        this.chatMembers[id] = [{ membership_id: `m-${id}-me`, user_id: "demo-user", role: "owner", status: "accepted", first_name: "Jules", last_name: "Rivera" }, ...members.map((person, index) => ({ membership_id: `m-${id}-${index}`, role: "member", status: "accepted", ...person }))];
        this.chatMessages[id] = [];
        this.dailyRows[id] = { chat_id: id, ledger_date: localLedgerDate(), viewer_has_posted_today: false, viewer_has_shared: false, viewer_is_eligible: true, view_gate_locked: true, posted_count: 0, eligible_count: members.length + 1, entries: [] };
        return structuredClone(chat);
    }
    async acceptChatInvitation(_userId, membershipId) { const chat = this.chats.find((item) => item.membership_id === membershipId); chat.membership_status = "accepted"; chat.status = "active"; this.chatMembers[chat.id] ||= []; this.chatMessages[chat.id] ||= []; return structuredClone(chat); }
    async declineChatInvitation(_userId, membershipId) { this.chats = this.chats.filter((item) => item.membership_id !== membershipId); }
    async inviteChatMembers(_userId, chatId, memberIds) { const chat = this.chats.find((item) => item.id === chatId); const existing = new Set((this.chatMembers[chatId] || []).map((member) => member.user_id)); const people = this.classmates.filter((person) => memberIds.includes(person.user_id) && !existing.has(person.user_id)); this.chatMembers[chatId].push(...people.map((person, index) => ({ membership_id: `m-invite-${Date.now()}-${index}`, role: "member", status: "invited", ...person }))); chat.pending_count += people.length; chat.updated_at = new Date().toISOString(); return structuredClone(chat); }
    async updateChatName(_userId, chatId, name) { const chat = this.chats.find((item) => item.id === chatId); chat.name = name; chat.display_name = name; chat.updated_at = new Date().toISOString(); return structuredClone(chat); }
    async uploadChatPhoto(_userId, chatId) { const chat = this.chats.find((item) => item.id === chatId); chat.chat_photo_url = "../assets/AppIconV2.png"; chat.updated_at = new Date().toISOString(); return structuredClone(chat); }
    async removeChatMember(_userId, chatId, memberId) { const chat = this.chats.find((item) => item.id === chatId); const member = this.chatMembers[chatId].find((item) => item.user_id === memberId); this.chatMembers[chatId] = this.chatMembers[chatId].filter((item) => item.user_id !== memberId); if (member?.status === "invited") chat.pending_count = Math.max(0, chat.pending_count - 1); else chat.accepted_count = Math.max(1, chat.accepted_count - 1); }
    async startCall(_userId, chatId, mediaType, clientRequestId) { const prior = [...this.demoCalls.values()].find((call) => call.client_request_id === clientRequestId); if (prior) return structuredClone(prior); const chat = this.chats.find((item) => item.id === chatId); const now = new Date(); const call = { id: `call-${Date.now()}`, client_request_id: clientRequestId, chat_id: chatId, initiated_by_user_id: "demo-user", media_type: mediaType, state: "ringing", provider: "livekit", caller_name: "Jules", participant_user_ids: (this.chatMembers[chatId] || []).filter((member) => member.status === "accepted").map((member) => member.user_id), viewer_invitation_state: "accepted", participant_limit: 8, camera_publisher_limit: 8, admitted_participant_count: 1, camera_publisher_count: 0, viewer_has_camera_slot: false, ringing_expires_at: new Date(now.getTime() + 45_000).toISOString(), answered_at: null, max_ends_at: null, ended_at: null, end_reason: null, created_at: now.toISOString(), updated_at: now.toISOString(), display_name: chat?.display_name }; this.demoCalls.set(call.id, call); return structuredClone(call); }
    async getActiveChatCall(_userId, chatId) {
        const call = [...this.demoCalls.values()].find(item => item.chat_id === chatId && ["active", "ringing"].includes(item.state));
        return call ? structuredClone(call) : null;
    }
    async getCall(_userId, callId) { const call = this.demoCalls.get(callId); if (!call) throw new Error("Call not found"); return structuredClone(call); }
    async acceptCall(_userId, callId) { const call = this.demoCalls.get(callId); Object.assign(call, { state: "active", viewer_invitation_state: "accepted", answered_at: new Date().toISOString() }); return structuredClone(call); }
    async declineCall(_userId, callId) { const call = this.demoCalls.get(callId); Object.assign(call, { state: "declined", viewer_invitation_state: "declined", ended_at: new Date().toISOString() }); return structuredClone(call); }
    async joinCall(_userId, callId) { return { call: await this.getCall(_userId, callId), server_url: "wss://demo.invalid", access_token: "demo", room_name: callId, camera_slot_reserved: false, camera_slot_reservation_id: null }; }
    async enableCallCamera(_userId, callId) { const call = this.demoCalls.get(callId); call.viewer_has_camera_slot = true; call.camera_publisher_count = 1; return { call: structuredClone(call), camera_slot_reserved: true, camera_slot_reservation_id: `camera-${callId}` }; }
    async disableCallCamera(_userId, callId) { const call = this.demoCalls.get(callId); call.viewer_has_camera_slot = false; call.camera_publisher_count = 0; return { call: structuredClone(call), camera_slot_reserved: false, camera_slot_reservation_id: null }; }
    async endCall(_userId, callId) { const call = this.demoCalls.get(callId); Object.assign(call, { state: "ended", ended_at: new Date().toISOString() }); return structuredClone(call); }
    async leaveCall(_userId, callId) { return this.endCall(_userId, callId); }
    async getChatHistory(_userId, chatId) {
        return { mode: this.chats.find(chat => chat.id === chatId)?.history_mode || 'save', next_after_sequence: null,
            items: (this.chatMessages[chatId] || []).filter(message => message.kind !== 'memento' && (message.saved_in_chat || message.history_expires_at || message.history_cleared_at)).map(message => ({
                room_sequence: message.room_sequence, saved_in_chat: !!message.saved_in_chat, saved_by: message.saved_by,
                history_expires_at: message.history_expires_at || null, cleared: !!message.history_cleared_at, created_at: message.created_at,
            })) };
    }
    async setChatHistory(userId, chatId, mode) { this.chats.find(chat => chat.id === chatId).history_mode = mode; return this.getChatHistory(userId, chatId); }
    async recordChatHistoryViews() { return { ok: true, history_changed: false }; }
    async recordChatCapture(_userId, chatId, body) { this.recordSafetyCall("recordChatCapture", { chatId, ...body }); }
    async saveChatMessage(_userId, chatId, messageId, saved) {
        const message = this.chatMessages[chatId].find(message => message.id === messageId);
        for (const part of this.chatPhotoBlock(chatId, messageId)) Object.assign(part, { saved_in_chat: saved, saved_by: saved ? { user_id: 'demo-user', first_name: 'Jules' } : null });
        return structuredClone(message);
    }
    async getChatMessages(_userId, chatId, options = {}) { const items = this.chatMessages[chatId] || []; const filtered = options.afterSequence === null || options.afterSequence === undefined ? items : items.filter((item) => item.room_sequence > options.afterSequence); return { items: structuredClone(filtered), next_before_sequence: null, latest_sequence: items.at(-1)?.room_sequence || 0 }; }
    async searchChats(_userId, query, limitPerType = 8) {
        const needle = String(query || "").trim().toLowerCase();
        const chats = this.chats.filter((chat) => chat.display_name.toLowerCase().includes(needle)).slice(0, limitPerType).map((chat) => ({ id: chat.id, result_type: "chat", title: chat.display_name, subtitle: chat.last_message_body, occurred_at: chat.updated_at, chat_id: chat.id, source_context: "chat" }));
        const messages = Object.entries(this.chatMessages).flatMap(([chatId, items]) => items.filter((message) => String(message.body || "").toLowerCase().includes(needle)).map((message) => ({ id: message.id, result_type: "message", title: this.chats.find((chat) => chat.id === chatId)?.display_name || "Chat", snippet: message.body, occurred_at: message.created_at, chat_id: chatId, room_sequence: message.room_sequence, source_context: "message" }))).slice(0, limitPerType);
        return { query: String(query).trim(), chats: { items: chats, next_cursor: null }, messages: { items: messages, next_cursor: null } };
    }
    async sendChatMessage(_userId, chatId, payload) { const messages = this.chatMessages[chatId] || (this.chatMessages[chatId] = []); const prior = messages.find((item) => item.client_request_id === payload.client_request_id); if (prior) return structuredClone(prior); const asset = this.chatMediaAssets[payload.media_asset_id]; const kind = payload.story_id ? "story" : payload.daily_entry_id ? "memento" : payload.sticker_id ? "sticker" : asset?.kind || (payload.media_asset_id ? "photo" : "text"); const story = payload.story_id ? this.storyAuthors().flatMap((author) => author.items.map((item) => ({ ...item, author }))).find((item) => item.id === payload.story_id) : null; const message = { id: `msg-${Date.now()}-${messages.length}`, client_request_id: payload.client_request_id, chat_id: chatId, room_sequence: (messages.at(-1)?.room_sequence || 0) + 1, sender_user_id: "demo-user", sender_first_name: "Jules", kind, body: payload.body || (kind === "memento" ? "Sent a Memento" : null), story_id: payload.story_id || null, story_share_context: payload.story_share_context || null, story_is_available: Boolean(story), story_owner_user_id: story?.author.user_id || null, story_owner_first_name: story?.author.first_name || null, story_owner_username: story?.author.username || null, story_media_type: story?.media_type || null, story_media_url: story?.media_url || null, story_thumbnail_url: story?.thumbnail_url || null, story_video_duration_ms: story?.video_duration_ms || null, story_text_overlay: story?.text_overlay || null, story_text_overlay_x: story?.text_overlay_x || null, story_text_overlay_y: story?.text_overlay_y || null, story_published_at: story?.published_at || null, story_expires_at: story?.expires_at || null, daily_entry_id: payload.daily_entry_id || null, sticker_id: payload.sticker_id || null, sticker_image_url: kind === "sticker" ? "../assets/app/rocket.webp" : null, reply_to_message_id: payload.reply_to_message_id || null, photo_image_url: kind === "photo" && !payload.view_once ? "../assets/AppIconV2.png" : null, photo_thumbnail_url: kind === "photo" && !payload.view_once ? "../assets/AppIconV2.png" : null, video_url: kind === "video" && !payload.view_once ? "../assets/demo.mp4" : null, video_thumbnail_url: kind === "video" && !payload.view_once ? "../assets/AppIconV2.png" : null, audio_url: kind === "audio" ? "../assets/AppIconV2.png" : null, audio_duration_ms: kind === "audio" ? asset?.durationMs || 3_000 : null, view_once: Boolean(payload.view_once), view_once_available: Boolean(payload.view_once), view_once_consumed: false, view_once_remaining_views: payload.view_once ? 2 : 0, view_once_opened_count: 0, view_once_recipient_count: payload.view_once ? 1 : 0, media_text_overlay: payload.media_text_overlay || null, preview_hash: asset?.previewHash || (kind === "photo" && !payload.view_once ? "1QcSHQRnh493V4dIh4eXh1h4kJUI" : null), status: "active", viewer_is_sender: true, reaction_count: 0, reaction_summary: {}, current_user_reaction: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; messages.push(message); const chat = this.chats.find((item) => item.id === chatId); Object.assign(chat, { last_room_sequence: message.room_sequence, last_message_body: message.body, last_message_kind: message.kind, last_message_sender_first_name: "Jules", last_message_is_mine: true, last_message_at: message.created_at, updated_at: message.created_at }); return structuredClone(message); }
    async sendChatPhotos(userId, chatId, payload) {
        const items = [];
        for (const [index, photo] of payload.photos.entries()) {
            await this.sendChatMessage(userId, chatId, { ...photo, view_once: false, reply_to_message_id: index ? null : payload.reply_to_message_id });
            const message = this.chatMessages[chatId].find((item) => item.client_request_id === photo.client_request_id);
            items.push(structuredClone(Object.assign(message, { photo_group_id: payload.photo_group_id, photo_index: index, photo_count: payload.photos.length })));
        }
        Object.assign(this.chats.find((item) => item.id === chatId), { last_message_photo_count: items.length });
        return { items };
    }
    // POST .../media-messages: photos and videos as one message, a long video as several clips.
    async sendChatMedia(userId, chatId, payload) {
        const items = [], media = payload.items;
        for (const [index, { parts }] of media.entries()) for (const [clip, part] of parts.entries()) {
            await this.sendChatMessage(userId, chatId, { ...part, view_once: false, reply_to_message_id: items.length ? null : payload.reply_to_message_id });
            const message = this.chatMessages[chatId].find((item) => item.client_request_id === part.client_request_id);
            items.push(structuredClone(Object.assign(message, {
                photo_group_id: payload.photo_group_id, photo_index: index, photo_count: media.length, video_duration_ms: this.chatMediaAssets[part.media_asset_id]?.durationMs ?? null,
                ...(parts.length > 1 && { clip_group_id: parts[0].client_request_id, clip_index: clip, clip_count: parts.length }),
            })));
        }
        Object.assign(this.chats.find((item) => item.id === chatId), { last_message_photo_count: media.length, last_message_video_count: new Set(items.filter((item) => item.kind === "video").map((item) => item.photo_index)).size });
        return { items };
    }
    // Unsend, save and delete-for-me take a whole block with any of its photos.
    chatPhotoBlock(chatId, messageId) {
        const message = this.chatMessages[chatId].find((item) => item.id === messageId);
        return message?.photo_group_id ? this.chatMessages[chatId].filter((item) => item.photo_group_id === message.photo_group_id) : [message];
    }
    async createChatMediaUpload(_userId, options) { const id = `chat-media-${Date.now()}-${(this.chatMediaUploads ||= []).length}`; (this.chatMediaUploads ||= []).push(structuredClone(options)); this.chatMediaAssets[id] = { kind: options.contentType === "video/mp4" ? "video" : options.contentType === "audio/mp4" ? "audio" : "photo", view_once: options.viewOnce, durationMs: options.durationMs, previewHash: options.previewHash || null }; return { media_asset_id: id, upload_url: "", thumbnail_upload_url: "", upload_method: "PUT", required_headers: {}, thumbnail_required_headers: {}, already_finalized: true, expires_at: new Date(Date.now() + 900_000).toISOString() }; }
    async finalizeChatMediaUpload(_userId, mediaId) { return { media_asset_id: mediaId, state: "ready" }; }
    async beginChatMediaViewSession(_userId, chatId, options) { const message = this.chatMessages[chatId].find((item) => item.id === options.messageId) || this.chatMessages[chatId].find((item) => item.id === this.chatViewSessions[options.replayOfSessionId]?.message_id); if (!message || !message.view_once_available) throw new Error("This view-once message is no longer available."); const sessionId = `view-${Date.now()}`; this.chatViewSessions[sessionId] = { message_id: message.id, started: false }; return { session_id: sessionId, expires_at: new Date(Date.now() + 60_000).toISOString(), message: { ...structuredClone(message), photo_image_url: message.kind === "photo" ? "../assets/AppIconV2.png" : null, video_url: message.kind === "video" ? "../assets/demo.mp4" : null, video_thumbnail_url: message.kind === "video" ? "../assets/AppIconV2.png" : null } }; }
    async startChatMediaViewSession(_userId, chatId, sessionId) { const session = this.chatViewSessions[sessionId]; const message = this.chatMessages[chatId].find((item) => item.id === session.message_id); if (!session.started) { session.started = true; message.view_once_opened_count += 1; message.view_once_remaining_views = Math.max(0, message.view_once_remaining_views - 1); message.view_once_available = message.view_once_remaining_views > 0; } return { session_id: sessionId, started_at: new Date().toISOString(), newly_started: true, message_id: message.id }; }
    async getChatViewOnceReceipts(_userId, chatId, messageId) { const message = this.chatMessages[chatId].find((item) => item.id === messageId); return { message_id: messageId, opened_count: message.view_once_opened_count || 0, recipient_count: message.view_once_recipient_count || 1, members: [{ user_id: "classmate-2", first_name: "Noah", last_name: "Williams", opened: Number(message.view_once_opened_count || 0) > 0, opened_at: message.view_once_opened_count ? new Date().toISOString() : null, view_count: Number(message.view_once_opened_count || 0) }] }; }
    async getStickers() { return { stickers: structuredClone(this.stickers) }; }
    async createSticker(file) {
        if (this.demoStickerFailOnce) {
            this.demoStickerFailOnce = false;
            throw new Error("Could not reach Valid. Check your connection and try again.");
        }
        const sticker = {
            id: `sticker-${Date.now()}`,
            image_url: "../assets/app/rocket.webp",
            pixel_width: 256,
            pixel_height: 256,
            size_bytes: file.size,
            created_at: new Date().toISOString(),
        };
        this.stickers.unshift(sticker);
        return structuredClone(sticker);
    }
    async deleteSticker(stickerId) {
        this.stickers = this.stickers.filter((sticker) => sticker.id !== stickerId);
        return null;
    }
    async getFeaturedCameraFilters() {
        return {
            filters: [{
                id: "filter-featured-sunset",
                name: "Sunset",
                recipe: {
                    schema_version: 6,
                    render_mode: "live_recipe",
                    saturation: 1.12,
                    contrast: 1.06,
                    brightness: 0.015,
                    wash_opacity: 0.08,
                    vignette_intensity: 0.08,
                    background_style: "original",
                    background_color: "#F29D56",
                    background_secondary_color: "#EF5275",
                    shadow_color: "#F29D56",
                    highlight_color: "#EF5275",
                },
                presentation: { minimum_renderer_version: 3 },
            }],
        };
    }
    async setChatMessageReaction(_userId, chatId, messageId, reaction, stickerId) {
        const { withChoice } = await import("./chat/sticker-reactions.js");
        const message = this.chatMessages[chatId].find((item) => item.id === messageId);
        const sticker = stickerId && this.stickers.find((item) => item.id === stickerId);
        if (stickerId && !sticker) throw Object.assign(new Error("Sticker is unavailable"), { status: 400 });
        Object.assign(message, withChoice(message, sticker ? { sticker_id: sticker.id, image_url: sticker.image_url } : reaction || null));
        if (!message.reaction_stickers) delete message.reaction_stickers;
        return structuredClone(message);
    }
    async getChatMessageReactors(_userId, chatId, messageId) { const message = this.chatMessages[chatId].find((item) => item.id === messageId); const reactions = Object.entries(message?.reaction_summary || {}).flatMap(([reaction_type, count]) => Array.from({ length: Number(count || 0) }, (_, index) => ({ user_id: `reactor-${reaction_type}-${index}`, first_name: index ? "Ava" : "Maya", last_name: index ? "Patel" : "Chen", reaction_type, ...(reaction_type === "love" && message.reaction_stickers?.newest[index] && { sticker: message.reaction_stickers.newest[index] }), reacted_at: new Date().toISOString() }))); return reactions; }
    async unsendChatMessage(_userId, chatId, messageId) { const message = this.chatMessages[chatId].find((item) => item.id === messageId); for (const part of this.chatPhotoBlock(chatId, messageId)) Object.assign(part, { kind: "tombstone", body: null, status: "deleted_by_author", updated_at: new Date().toISOString() }); return structuredClone(message); }
    async deleteChatMessageForMe(_userId, chatId, messageId) { const gone = this.chatPhotoBlock(chatId, messageId); this.chatMessages[chatId] = this.chatMessages[chatId].filter((item) => !gone.includes(item)); }
    async markChatRead(_userId, chatId, sequence) { const chat = this.chats.find((item) => item.id === chatId); Object.assign(chat, { unread_count: 0, regular_unread_count: 0, last_read_sequence: sequence }); return { last_read_sequence: sequence }; }
    async setChatTyping() {}
    async updateChatNotificationLevel(_userId, chatId, level) { const chat = this.chats.find((item) => item.id === chatId); chat.notification_level = level; return structuredClone(chat); }
    async reportChat(_userId, chatId, reason, extra = {}) { this.recordSafetyCall("reportChat", { chatId, reason, ...extra }); }
    async leaveChat(_userId, chatId) { this.chats = this.chats.filter((item) => item.id !== chatId); }
    async getChatDailyRow(_userId, chatId, ledgerDate = null) {
        const row = structuredClone(this.dailyRows[chatId]);
        if (!row || !ledgerDate || ledgerDate === row.ledger_date) return row;
        row.ledger_date = ledgerDate;
        row.viewer_has_posted_today = false;
        row.viewer_has_shared = true;
        row.view_gate_locked = false;
        return row;
    }
    async skipChatMemento(_userId, chatId) { const row = this.dailyRows[chatId]; row.viewer_has_skipped_today = true; row.view_gate_locked = false; const chat = this.chats.find((item) => item.id === chatId); chat.has_skipped_today_memento = true; return { chat_id: chatId, ledger_date: row.ledger_date, created: true }; }
    async createDailyHighlightUpload(_userId, _sizeBytes, _clientRequestId, secondarySizeBytes = null) { const id = `media-${Date.now()}`; this.dailyMediaAssets[id] = { hasSecondary: Number(secondarySizeBytes || 0) > 0 }; return { media_asset_id: id, upload_url: "", secondary_upload_url: this.dailyMediaAssets[id].hasSecondary ? "" : null, upload_method: "PUT", required_headers: {}, already_finalized: true }; }
    async putDirectUpload() {}
    async getMementoWidgetFeed() {
        const rows = Object.values(this.dailyRows);
        return {
            ledger_date: localLedgerDate(), viewer_has_posted_today: rows.some((row) => row.viewer_has_posted_today), locked_chats: [], classmates_posted_today: null,
            entries: rows.flatMap((row) => row.entries.filter((entry) => entry.has_posted && entry.user_id !== "demo-user")
                .map((entry) => ({ entry_id: entry.entry_id, chat_id: row.chat_id, author_user_id: entry.user_id, first_name: entry.first_name, ledger_date: row.ledger_date, published_at: entry.published_at }))),
        };
    }
    async finalizeDailyHighlightUpload(_userId, mediaId) { return { media_asset_id: mediaId, state: "ready" }; }
    async publishDailyHighlight(_userId, mediaId, chatIds, caption) {
        if (!Array.isArray(chatIds) || !chatIds.length) throw new Error("Choose a chat for your Memento.");
        const entryId = `entry-${Date.now()}`;
        const swappedImageURL = this.dailyMediaAssets[mediaId]?.hasSecondary ? "../assets/app/anonymous.webp" : null;
        const shared = [], skipped = [];
        for (const chatId of chatIds) {
            const row = this.dailyRows[chatId] ||= { chat_id: chatId, ledger_date: localLedgerDate(), viewer_has_posted_today: false, viewer_has_shared: false, viewer_is_eligible: true, view_gate_locked: false, posted_count: 0, eligible_count: 2, entries: [] };
            const chat = this.chats.find((item) => item.id === chatId);
            if (!chat || row.viewer_has_posted_today) { skipped.push(chatId); continue; }
            row.viewer_has_posted_today = true;
            row.viewer_has_shared = true;
            row.view_gate_locked = false;
            row.posted_count += 1;
            row.entries.push({ user_id: "demo-user", first_name: "Jules", last_name: "Rivera", has_posted: true, entry_id: entryId, caption, image_url: "../assets/AppIconV2.png", swapped_image_url: swappedImageURL, published_at: new Date().toISOString() });
            chat.has_posted_today_memento = true;
            chat.today_memento_count = row.posted_count;
            this.chatMessages[chatId] ||= [];
            const message = await this.sendChatMessage(null, chatId, { daily_entry_id: entryId, body: caption || "Sent a Memento", client_request_id: crypto.randomUUID() });
            const savedMessage = this.chatMessages[chatId].find((item) => item.id === message.id);
            Object.assign(savedMessage, { memento_image_url: "../assets/AppIconV2.png", memento_swapped_image_url: swappedImageURL, memento_ledger_date: localLedgerDate() });
            shared.push(chatId);
        }
        if (!shared.length) throw new Error("That chat is unavailable.");
        (this.publishedMementoAudiences ||= []).push([...chatIds]);
        return { entry_id: entryId, ledger_date: localLedgerDate(), shared_chat_ids: shared, skipped_chat_ids: skipped, aura_points_earned: 10, total_aura_points: this.profile.aura_points + 10, published_at: new Date().toISOString() };
    }

    async getClassmates() {
        return this.classmates.map((classmate) => ({ ...classmate }));
    }

    async getClassmatesWithMetadata() {
        return {
            classmates: this.classmates.map((classmate) => ({ ...classmate })),
            activeThisWeekCount: 6,
        };
    }

    async getClassmatesStatus() {
        return {
            is_unlocked: this.feedVotesCast >= 3,
            lock_reasons: this.feedVotesCast >= 3 ? [] : ["votes"],
            total_classmates: this.classmates.length,
            joined_users: this.classmates.length,
            required_joined_users: 4,
            votes_cast: this.feedVotesCast,
            required_votes: 3,
        };
    }

    // GET /contacts returns the hash as phone_number; POST echoes 10 digits + hash.
    async getContacts(_userId, { limit = 250, offset = 0 } = {}) {
        return structuredClone((this.contacts || []).slice(offset, offset + limit));
    }

    async getAllContacts(userId) {
        return this.getContacts(userId, { limit: 10_000 });
    }

    async addContacts(_userId, contacts) {
        this.contacts ||= [];
        return contacts.map((contact) => {
            const digits = String(contact.phone_number).replace(/\D/g, "").slice(-10);
            const hash = digits.padStart(64, "0");
            if (!this.contacts.some((row) => row.phone_number === hash)) {
                this.contacts.push({ phone_number: hash, name: contact.name, is_six7_user: false, user_id: null, recommendation_strength: 0, vote_count: 0, visibility_boosts: [] });
            }
            return { phone_number: digits, hashed_phone_number: hash, name: contact.name, is_six7_user: false };
        });
    }

    // Privacy fixtures. ?pollsoff=1: Appear in polls is off (a vote is refused as the server does);
    // ?parentlock=polls,activity,add,message,posts,comments: a linked parent holds those; ?under13=1.
    privacyState() {
        if (this.privacy) return this.privacy;
        const query = new URLSearchParams(location.search);
        const locks = new Set((query.get("parentlock") || "").split(",").filter(Boolean));
        const under13 = query.get("under13") === "1";
        this.privacy = {
            locks, under13,
            discoveryMode: query.get("discovery"),
            discovery: { available: query.get("discovery") !== "off", setting: "known", default: "known",
                locked_by_age: under13, locked_by_parent: locks.has("username") },
            pollParticipation: { in_polls: query.get("pollsoff") !== "1", available: true, locked_by_parent: locks.has("polls") },
            // ?textquestion=1: Play asks whether Valid may text friends (with ?contacts=1, for a vote to ask after).
            textSettings: { available: true, pick_texts: false, texts_to_me: false, ...(query.get("textquestion") === "1" && {
                ask_pick_texts: true, pick_text_example: "A classmate at Lincoln High voted for you on Valid! You have 1 vote. validapp.lol/…" }) },
            friendReach: { school_contacts_only: under13 || locks.has("add"), available: !under13, forced: under13, locked_by_parent: locks.has("add") },
            messageRequests: { from_anyone: false, available: !under13, age_band: "teen", locked_by_parent: locks.has("message"), audience: "school_contacts" },
            contentAudience: { audience: "school_contacts", available: true, everyone_allowed: !under13, locked_by_parent: locks.has("posts"), per_post_everyone_enabled: false, friends_count: 62, school_count: 1243, school_name: "Lincoln High School" },
            commentAudience: { audience: "everyone", available: true, locked_by_parent: locks.has("comments") },
            activity: { enabled: true, locked_by_parent: locks.has("activity") },
        };
        return this.privacy;
    }
    privacyRefusal(code, status = 403, message = "Set by your parent.") {
        throw Object.assign(new Error(message), { name: "APIError", status, detail: { code, message } });
    }
    async getPollParticipation() { return structuredClone(this.privacyState().pollParticipation); }
    async setPollParticipation(_userId, inPolls) {
        const state = this.privacyState();
        this.recordSafetyCall("setPollParticipation", { in_polls: inPolls });
        if (state.pollParticipation.locked_by_parent) this.privacyRefusal("polls_off_locked_by_parent");
        state.pollParticipation.in_polls = inPolls;
        return structuredClone(state.pollParticipation);
    }

    async getTextSettings() { return structuredClone(this.privacyState().textSettings); }
    async setTextSettings(_userId, changes) {
        const state = this.privacyState();
        this.recordSafetyCall("setTextSettings", changes);
        const { pick_texts: picks, texts_to_me: me } = changes;
        if (picks !== undefined) Object.assign(state.textSettings, { pick_texts: picks, ask_pick_texts: false, pick_text_example: null });
        if (me !== undefined) state.textSettings.texts_to_me = me;
        const { available, pick_texts, texts_to_me } = state.textSettings;
        return { available, pick_texts, texts_to_me };
    }

    async privacyPut(kind, key, lockCode, update) {
        const state = this.privacyState();
        this.recordSafetyCall(kind, update);
        if (state[key].locked_by_parent) this.privacyRefusal(lockCode);
        if (window.__demoSafetyFailure?.[kind]) this.privacyRefusal("server_error", 500, "Request failed");
        Object.assign(state[key], update);
        return structuredClone(state[key]);
    }
    async getFriendReach() { return structuredClone(this.privacyState().friendReach); }
    async setFriendReach(_userId, schoolContactsOnly) { return this.privacyPut("setFriendReach", "friendReach", "friend_reach_locked_by_parent", { school_contacts_only: schoolContactsOnly }); }
    async getMessageRequestSettings() { return structuredClone(this.privacyState().messageRequests); }
    async setMessageRequestAudience(_userId, audience) { return this.privacyPut("setMessageRequestAudience", "messageRequests", "message_requests_locked_by_parent", { audience, from_anyone: audience === "everyone" }); }
    async getContentAudience() { return structuredClone(this.privacyState().contentAudience); }
    async setContentAudience(_userId, audience) { return this.privacyPut("setContentAudience", "contentAudience", "content_audience_locked_by_parent", { audience }); }
    async getCommentAudience() { return structuredClone(this.privacyState().commentAudience); }
    async setCommentAudience(_userId, audience) { return this.privacyPut("setCommentAudience", "commentAudience", "comment_audience_locked_by_parent", { audience }); }

    async answerQuestion() {
        if (this.privacyState().pollParticipation.in_polls === false) {
            throw Object.assign(new Error("Polls are off for your account"), { name: "APIError", status: 403, detail: "Polls are off for your account" });
        }
        this.feedVotesCast = Math.min(3, this.feedVotesCast + 1);
        this.profile.aura_points += 5;
        return {
            id: crypto.randomUUID(),
            aura_points_earned: 5,
            total_aura_points: this.profile.aura_points,
            current_streak: this.profile.current_streak,
            streak_multiplier: this.profile.streak_multiplier,
        };
    }

    async skipQuestion() {
        return { status: "skipped" };
    }

    async submitQuestion(_userId, formData) {
        const questionText = String(formData.get("question_text") || "").trim();
        if (questionText.length < 3) throw new Error("Question is too short");
        this.profile.aura_points -= 200;
        const submission = { id: crypto.randomUUID(), status: "pending", question_text: questionText, image_url: null, aura_spent: 200, is_anonymous: formData.get("include_name") !== "true", submitted_at: new Date().toISOString(), reviewed_at: null, question_id: null, question_is_active: null, vote_count: 0, results_visible: false, results_minimum_votes: 5, vote_results: [], is_duplicate: false };
        this.questionSubmissions.unshift(submission);
        return { ...submission };
    }

    async getQuestionSubmissions(_userId, limit = 100) {
        return structuredClone(this.questionSubmissions.slice(0, Math.min(100, Math.max(1, Number(limit) || 100))));
    }

    async deleteQuestionSubmission(_userId, submissionId) {
        const question = this.questionSubmissions.find((item) => String(item.id) === String(submissionId));
        if (!question) throw new Error("Question submission not found");
        if (question.status === "approved") {
            question.question_is_active = false;
            return { id: question.id, message: "Question deactivated and removed from future school questions. Existing polls and results were kept.", aura_refunded: 0, question_removed_from_school: true };
        }
        this.questionSubmissions = this.questionSubmissions.filter((item) => String(item.id) !== String(submissionId));
        this.profile.aura_points += Number(question.aura_spent) || 0;
        return { id: question.id, message: "Question deleted before approval and removed from review.", aura_refunded: Number(question.aura_spent) || 0, question_removed_from_school: false };
    }

    async purchaseGlobalBoost() {
        if (this.profile.active_global_boost) throw new Error("You already have an active global boost.");
        if (this.profile.aura_points < 400) throw new Error("You need 400 aura for this boost.");
        this.profile.aura_points -= 400;
        this.profile.active_global_boost = { id: crypto.randomUUID(), boost_type: "global", remaining_uses: 10, expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString() };
        return { ...this.profile.active_global_boost };
    }

    async purchaseTargetedBoost(_userId, targetUserId) {
        if (this.profile.active_targeted_boosts.some((boost) => boost.target_user_id === targetUserId)) throw new Error("You already have an active boost for this classmate.");
        if (this.profile.aura_points < 200) throw new Error("You need 200 aura for this boost.");
        this.profile.aura_points -= 200;
        const boost = { id: crypto.randomUUID(), boost_type: "targeted", target_user_id: targetUserId, remaining_uses: 1, expires_at: new Date(Date.now() + 86_400_000).toISOString() };
        this.profile.active_targeted_boosts.push(boost);
        return { ...boost };
    }

    async getInviteStatus() {
        return { ...this.inviteStatus };
    }

    async createInvite() {
        this.inviteStatus.sent_today += 1;
        this.inviteStatus.remaining = Math.max(0, this.inviteStatus.remaining - 1);
        return { id: crypto.randomUUID(), share_url: `https://validapp.lol/invite/demo-${Date.now().toString(36)}` };
    }

    async recordInviteSent(_userId, inviteId) {
        // Demo only: lets the UI tests see that a completed share was reported.
        (window.__validDemoInviteSends ||= []).push(inviteId);
        return { invite_id: inviteId, sent_at: new Date().toISOString(), recipient_count: 1, recorded: true };
    }

    async updateBio(_userId, bio) {
        this.profile.bio = bio;
        return { ...this.profile };
    }

    async submitFeedback(feedbackText) {
        return {
            id: `demo-feedback-${Date.now()}`,
            user_id: this.profile.user_id,
            feedback_text: feedbackText,
            created_at: new Date().toISOString(),
            photo_url: null,
            responses: [],
        };
    }

    async getFeedbackHistory(_feedbackId = null) {
        return {
            feedback: [
                {
                    id: "demo-feedback-history",
                    user_id: this.profile.user_id,
                    feedback_text: "Make the active tab easier to spot.",
                    created_at: "2026-09-03T14:00:00Z",
                    notice_type: "feedback_response",
                    report_subject_type: null,
                    responses: [
                        {
                            id: "demo-feedback-response",
                            feedback_id: "demo-feedback-history",
                            response_text: "Thanks — we improved the active navigation state.",
                            created_at: "2026-09-04T16:00:00Z",
                        },
                    ],
                },
            ],
        };
    }

    async updateInformation(_userId, information) {
        Object.assign(this.profile, information);
        const school = [...(this.nearbySchools || []), ...(this.resolvedSchools || [])].find((candidate) => String(candidate.id) === String(information.school_id));
        if (school) this.profile.school_name = school.name;
        return { ...this.profile };
    }

    async uploadProfilePicture(_userId, file) {
        this.profile.profile_picture_url = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.addEventListener("load", () => resolve(reader.result), { once: true });
            reader.addEventListener("error", () => reject(new Error("Could not preview that image")), { once: true });
            reader.readAsDataURL(file);
        });
        this.profile.profile_picture_url_thumb = this.profile.profile_picture_url;
        this.profile.profile_picture_url_medium = this.profile.profile_picture_url;
        return { url: this.profile.profile_picture_url };
    }

    async getAskLink() {
        return { ...this.askLink };
    }

    async getProfileAskTarget(userId) {
        if (this.profileAskTargetUnavailable) {
            const error = new Error("Ask link unavailable");
            error.status = 404;
            throw error;
        }
        const classmate = this.classmates.find((item) => String(item.user_id) === String(userId));
        if (!classmate?.ask_link_active) {
            const error = new Error("Ask link unavailable");
            error.status = 404;
            throw error;
        }
        return { public_token: `demo-${classmate.username}` };
    }

    async setAskLinkActive(_userId, isActive) {
        this.askLink.is_active = isActive;
        return { ...this.askLink };
    }

    async rotateAskLink() {
        this.askLink.share_url = `https://validapp.lol/a/demo-${Date.now().toString(36)}`;
        return { ...this.askLink };
    }

    async getAnonymousAskAccess() {
        return { ...this.askAccess };
    }

    async getAnonymousAskSafetyNotices(_userId, includeAcknowledged = false) {
        const notices = includeAcknowledged
            ? this.askSafetyNotices
            : this.askSafetyNotices.filter((notice) => !notice.acknowledged_at);
        return structuredClone(notices);
    }

    async acknowledgeAnonymousAskSafetyNotice(_userId, noticeId) {
        const notice = this.askSafetyNotices.find((item) => item.id === noticeId);
        if (notice) notice.acknowledged_at ||= new Date().toISOString();
    }

    // The votes are in. Off unless asked for: the recap opens by itself once
    // per account and would cover every other demo screen. `?recap=` picks
    // the state: on or total (115 picks), low (one pick: no total, polls
    // only), one (a single poll), used (the reveal opened, 14 picks),
    // usedfew (opened, no count and no photo), noreveal (no real voter: no
    // envelope), off (not available; the default), 404.
    votesAreInState() {
        const requested = new URLSearchParams(window.location.search).get("recap") || "off";
        const mode = requested === "on" ? "total" : requested;
        this.votesAreIn ??= {
            mode,
            revealed: mode === "used" || mode === "usedfew",
            shared: false,
        };
        return this.votesAreIn;
    }

    votesAreInReveal() {
        const recap = this.votesAreInState();
        if (recap.mode === "noreveal") return { state: "unavailable", voter: null, picks: null };
        if (!recap.revealed) return { state: "available", voter: null, picks: null };
        return {
            state: "used",
            voter: { user_id: "classmate-1", full_name: "Maya Chen", profile_picture_url: recap.mode === "usedfew" ? null : "../assets/app/anonymous.webp" },
            picks: recap.mode === "usedfew" ? null : 14,
        };
    }

    async getVotesAreIn() {
        const recap = this.votesAreInState();
        if (recap.mode === "404") throw Object.assign(new Error("Not available."), { status: 404 });
        const base = { year: 2026, ends_at: "2027-01-15T08:00:00Z" };
        if (recap.mode === "off") return { ...base, available: false, reason: "no_picks" };
        const polls = {
            low: ["Would always have your back", "Most unapologetically themselves"],
            one: ["Most likely to make the whole class laugh"],
        }[recap.mode] || ["Would always have your back", "Most unapologetically themselves", "Aces the vibe check"];
        return {
            ...base,
            available: true,
            reason: null,
            username: this.profile.username,
            total_picks: ["low", "one"].includes(recap.mode) ? null : 115,
            top_polls: polls,
            share_url: `https://validapp.lol/votes/${this.profile.username}`,
            reveal: this.votesAreInReveal(),
        };
    }

    async shareVotesAreIn() {
        this.votesAreInState().shared = true;
        return { share_url: `https://validapp.lol/votes/${this.profile.username}` };
    }

    async revealVotesAreIn() {
        const recap = this.votesAreInState();
        if (recap.mode === "noreveal") throw Object.assign(new Error("No real voter."), { status: 409, detail: { code: "no_real_voter" } });
        await new Promise((resolve) => setTimeout(resolve, 400));
        recap.revealed = true;
        return this.votesAreInReveal();
    }

    // ?mementoshare=limit|held|screening: the server's refusals of a Memento share card;
    // unknown: a Memento whose app did not say which photo is the selfie (front_is_primary null).
    async createMementoShare(_userId, body) {
        const mode = new URLSearchParams(location.search).get("mementoshare");
        (this.mementoShares ||= []).push(structuredClone(body));
        const refuse = (code, status) => { throw Object.assign(new Error(code), { status, detail: { code, message: code } }); };
        if (mode === "limit") refuse("memento_share_limit", 429);
        if (mode === "held") refuse("memento_share_held", 403);
        if (mode === "screening" && this.mementoShares.length < 2) refuse("memento_share_screening", 409);
        const id = `share-${this.mementoShares.length}`;
        return { share_id: id, share_url: `https://validapp.lol/m/${id}`, expires_at: null, ledger_date: body.ledger_date || null, destination: body.destination, owner_user_id: body.owner_user_id || "demo-user", memento_time: null, front_is_primary: mode === "unknown" ? null : false };
    }

    async markMementoShareSent(_userId, shareId) {
        (this.mementoSharesSent ||= []).push(shareId);
        return { share_id: shareId, sent: true };
    }

    async getMementoInviteContacts() {
        return this.contacts.filter((row) => !row.is_six7_user && !row.user_id).map((row, index) => ({ ...row, recommendation_strength: 3 - (index % 3) }));
    }

    async prepareMementoContactInvites(_userId, payload) {
        (this.mementoInvites ||= []).push(structuredClone(payload));
        const prepared = [];
        for (const phone of payload.recipient_phone_numbers) {
            const hash = String(phone).replace(/\D/g, "").slice(-10).padStart(64, "0");
            const contact = this.contacts.find((row) => row.phone_number === hash);
            const chat = await this.createChat(null, [], null);
            Object.assign(this.chats.find((item) => item.id === chat.id), { display_name: contact?.name || "Contact", accepted_count: 1, pending_count: 1 });
            prepared.push({ phone_hash: hash, chat_id: chat.id });
        }
        return { prepared, skipped_phone_hashes: [] };
    }

    async getFirstMementoFriends() {
        if (this.demoDay1 !== "1" && this.demoDay1 !== "empty") return { enabled: false, friends: [] };
        const friends = this.demoDay1 === "empty" ? [] : [
            { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", username: "maya_c", tier: 1, reason: "each_other_posted" },
            { user_id: "classmate-3", first_name: "Ava", last_name: "Patel", username: "avap", tier: 2, reason: "each_other_active" },
            { user_id: "classmate-4", first_name: "Eli", last_name: "Brooks", username: "elib", tier: 3, reason: "your_contact_posted" },
        ];
        return { enabled: true, friends, has_sent_memento: false };
    }

    async sendOnboardingEvents(body) {
        (this.sentOnboardingEvents ??= []).push(body);
    }

    async trackAskShare(_userId, platform = "other") {
        return {
            id: `demo-ask-share-${Date.now()}`,
            platform,
            share_url: this.askLink.share_url,
            created_at: new Date().toISOString(),
        };
    }

    async createGodModeCheckout(_userId, plan = null) {
        (window.__validDemoCheckoutPlans ||= []).push(plan);
        return { id: "cs_demo", url: "https://checkout.stripe.com/demo", plan };
    }

    async confirmGodModeCheckout() {
        return { completed: false, subscribed: false };
    }

    // ?godmodebilling=past_due: the web payment failed (God Mode off, card to fix).
    async getGodModeBilling() {
        const pastDue = new URLSearchParams(location.search).get("godmodebilling") === "past_due";
        const stripe = this.demoGodMode && this.demoGodModeProvider === "stripe";
        return {
            subscribed: this.demoGodMode && !pastDue,
            provider: pastDue ? "none" : this.demoGodMode ? this.demoGodModeProvider : "none",
            expires_at: this.demoGodMode ? ago(-4 * 24 * 60) : null,
            stripe_status: pastDue ? "past_due" : stripe ? "active" : null,
            cancel_at_period_end: stripe && this.demoGodModeCancelled === true,
            manage: pastDue || stripe ? "stripe_portal" : this.demoGodMode && this.demoGodModeProvider === "apple" ? "app_store" : null,
            web_checkout: pastDue ? { available: false, reason: "stripe_billing" } : this.demoWebCheckout(),
        };
    }

    // Production's web prices: weekly $9.99 (Stripe adds its $0.69 fee at
    // checkout) and, while GOD_MODE_YEARLY_PLAN_ENABLED is on, yearly $79.99
    // listed first. ?plans=0: the server sells only the weekly.
    demoWebCheckout() {
        if (this.demoGodMode) return { available: false, reason: "subscribed", price_label: null, price_cents: null, price_interval: null };
        const weekly = { plan: "weekly", price_label: "$9.99/week", price_cents: 999, price_interval: "week" };
        const yearly = new URLSearchParams(location.search).get("plans") !== "0";
        return {
            available: true,
            reason: null,
            price_label: weekly.price_label,
            price_cents: weekly.price_cents,
            price_interval: weekly.price_interval,
            ...(yearly ? { plans: [{ plan: "yearly", price_label: "$79.99/year", price_cents: 7999, price_interval: "year" }, weekly] } : {}),
        };
    }

    async createGodModeBillingPortal() {
        return { url: "https://billing.stripe.com/demo" };
    }

    async getGodModeRetentionOffer() {
        if (this.demoGodMode && this.demoFreeWeekTaken) {
            return { available: false, reason: "in_free_week", paid_through: ago(-4 * 24 * 60) };
        }
        if (!this.demoGodMode || !this.demoFreeWeekAvailable) return { available: false, reason: "used" };
        return {
            available: true,
            free_days: 7,
            next_charge_at: ago(-4 * 24 * 60),
            offer_next_charge_at: ago(-11 * 24 * 60),
            price_label: "$9.99/week",
            free_week_starts_at: ago(-4 * 24 * 60),
            first_reveal_at: ago(-5 * 24 * 60),
            second_reveal_at: ago(-8 * 24 * 60),
            free_week_reveals: 2,
        };
    }

    async acceptGodModeRetentionOffer() {
        this.demoFreeWeekAvailable = false;
        this.demoFreeWeekTaken = true;
        return {
            granted: true,
            free_days: 7,
            next_charge_at: ago(-11 * 24 * 60),
            free_week_starts_at: ago(-4 * 24 * 60),
            first_reveal_at: ago(-5 * 24 * 60),
            second_reveal_at: ago(-8 * 24 * 60),
        };
    }

    async declineGodModeRetentionOffer() {
        const declined = this.demoFreeWeekAvailable;
        this.demoFreeWeekAvailable = false;
        return { declined, reason: declined ? null : "used" };
    }

    async unsubscribeFromGodMode() {
        this.demoGodModeCancelled = true;
        return {
            provider: "stripe",
            cancel_at_period_end: true,
            subscription_expires_at: ago(-4 * 24 * 60),
        };
    }

    async getAnonymousInbox() {
        return structuredClone(this.anonymousInbox);
    }

    async getTbhRequestTargets(_userId, search = "") {
        const query = String(search).trim().toLowerCase();
        return { items: structuredClone(this.tbhTargets.filter((target) => !query || `${target.first_name} ${target.last_name}`.toLowerCase().includes(query))), next_cursor: null };
    }

    async createTbhRequest(_userId, recipientUserId, promptKey) {
        if (this.profile.aura_points < 100) throw new Error("You need more aura to request a TBH.");
        const target = this.tbhTargets.find((item) => item.user_id === recipientUserId);
        if (!target || target.state !== "eligible") throw new Error("This classmate is not available right now.");
        this.profile.aura_points -= 100;
        target.state = "active";
        const request = { id: `tbh-request-${Date.now()}`, requester_user_id: "demo-user", recipient_user_id: recipientUserId, requester_first_name: "Jules", requester_last_name: "Rivera", requester_username: "jules", requester_profile_picture_url: this.profile.profile_picture_url, prompt_key: promptKey, status: "pending", aura_spent: 100, created_at: new Date().toISOString(), expires_at: ago(-10_000), snoozed_until: null, snooze_count: 0, opened_at: null };
        return { request, aura_spent: 100, total_aura_points: this.profile.aura_points };
    }

    async getPendingTbhRequests() { return { items: structuredClone(this.tbhPending), actionable_count: this.tbhPending.length, snoozed_count: 0, next_cursor: null }; }
    async openTbhRequest(_userId, requestId) { const request = this.tbhPending.find((item) => item.id === requestId); if (request) request.opened_at ||= new Date().toISOString(); }
    async dismissTbhRequest(_userId, requestId) { this.tbhPending = this.tbhPending.filter((item) => item.id !== requestId); }
    async suppressTbhRequester(_userId, requesterId) { this.tbhPending = this.tbhPending.filter((item) => item.requester_user_id !== requesterId); }
    async respondToTbhRequest(_userId, requestId, body) {
        const request = this.tbhPending.find((item) => item.id === requestId);
        if (!request) throw new Error("This TBH request is no longer available.");
        const response = { id: `tbh-response-${Date.now()}`, request_id: requestId, body, prompt_key: request.prompt_key, author_user_id: "demo-user", author_first_name: "Jules", author_last_name: "Rivera", author_username: "jules", author_profile_picture_url: this.profile.profile_picture_url, created_at: new Date().toISOString(), opened_at: null, activity_id: `activity-${Date.now()}`, reaction_count: 0, reaction_summary: {}, current_user_reaction: null, can_react: true };
        this.tbhPending = this.tbhPending.filter((item) => item.id !== requestId);
        return structuredClone(response);
    }
    async getTbhOverview(userId, sort = "recent") {
        const [pending, inbox, sent, school] = await Promise.all([this.getPendingTbhRequests(userId), this.getTbhInbox(userId), this.getSentTbhs(userId), this.getTbhSchoolFeed(userId, sort)]);
        return { pending, inbox, sent, school_feed: school };
    }
    async getSharedTbhDetail(_userId, responseId) {
        const received = this.tbhInbox.find((item) => String(item.id) === String(responseId));
        if (received) return { viewer_context: "received", received: structuredClone(received) };
        const sent = this.tbhSent.find((item) => String(item.id) === String(responseId));
        if (sent) return { viewer_context: "sent", sent: structuredClone(sent) };
        const school = (this.tbhSchoolFeed || []).find?.((item) => String(item.id) === String(responseId));
        if (school) return { viewer_context: "school", school: structuredClone(school) };
        throw Object.assign(new Error("TBH not found"), { name: "APIError", status: 404 });
    }
    async getTbhInbox() { return { items: structuredClone(this.tbhInbox) }; }
    async getSentTbhs() { return { items: structuredClone(this.tbhSent) }; }
    async getTbhSchoolFeed(_userId, sort = "recent") {
        const items = structuredClone(this.tbhSchool);
        if (sort === "hottest") items.sort((left, right) => Number(right.reaction_count || 0) - Number(left.reaction_count || 0));
        return { items };
    }
    async getTbhResponse(_userId, responseId) {
        const response = this.tbhInbox.find((item) => item.id === responseId);
        if (!response) throw new Error("TBH not found");
        response.opened_at ||= new Date().toISOString();
        return structuredClone(response);
    }

    async openAnonymousQuestion(_userId, questionId) {
        const question = this.anonymousInbox.questions.find((item) => item.id === questionId);
        if (!question) throw new Error("Question not found");
        question.opened_at ||= new Date().toISOString();
        return { ...question };
    }

    async recordAnonymousReplyShare() {}

    async answerAnonymousQuestion(_userId, questionId, answerText) {
        const question = this.anonymousInbox.questions.find((item) => item.id === questionId);
        if (!question) throw new Error("Question not found");
        const isFirstAnswer = question.status !== "answered";
        question.status = "answered";
        question.answer_text = answerText;
        question.answered_at ||= new Date().toISOString();
        question.aura_points_earned = isFirstAnswer ? 10 : 0;
        if (isFirstAnswer) this.profile.aura_points += 10;
        return { ...question };
    }

    async reportAnonymousQuestion(_userId, questionId, reason = "other") {
        this.recordSafetyCall("reportAnonymousQuestion", { questionId, reason });
        this.anonymousInbox.questions = this.anonymousInbox.questions.filter((item) => item.id !== questionId);
    }

    async blockAnonymousQuestion(_userId, questionId) {
        this.recordSafetyCall("blockAnonymousQuestion", { questionId });
        this.anonymousInbox.questions = this.anonymousInbox.questions.filter((item) => item.id !== questionId);
    }

    async deleteAnonymousQuestion(_userId, questionId) {
        this.anonymousInbox.questions = this.anonymousInbox.questions.filter((item) => item.id !== questionId);
    }

    async requestAccountDeletion(_userId, { hideFromPolls = false } = {}) {
        this.lastDeletionHideFromPolls = hideFromPolls;
        const requestedAt = new Date();
        const scheduledFor = new Date(requestedAt.getTime() + 5 * 86_400_000);
        this.deletionRequestedAt = requestedAt.toISOString();
        this.user.deletion_requested_at = this.deletionRequestedAt;
        return {
            message: "Account deletion scheduled.",
            requested_at: requestedAt.toISOString(),
            scheduled_for: scheduledFor.toISOString(),
            hidden_from_polls: hideFromPolls === true,
        };
    }

    async cancelAccountDeletion() {
        this.deletionRequestedAt = null;
        this.user.deletion_requested_at = null;
        return { message: "Account deletion cancelled." };
    }

    // Settings → Notifications. ?notifoff=chats,reminders starts those off;
    // ?notiffail=1 makes every save fail (the switch flips back).
    async getNotificationPreferences() {
        this.notificationCategories ||= this.initialNotificationCategories();
        return { user_id: "demo-user", soft_prompt_shown_count: 0, categories: { ...this.notificationCategories } };
    }

    async updateNotificationCategories(changes) {
        this.notificationCategories ||= this.initialNotificationCategories();
        this.notificationCategoryUpdates = [...(this.notificationCategoryUpdates || []), { ...changes }];
        await new Promise((resolve) => setTimeout(resolve, 120));
        if (new URLSearchParams(location.search).get("notiffail") === "1") throw new Error("Couldn't reach Valid.");
        for (const key of ["votes", "chats", "activity", "reminders"]) {
            if (typeof changes[key] === "boolean") this.notificationCategories[key] = changes[key];
        }
        return { user_id: "demo-user", soft_prompt_shown_count: 0, categories: { ...this.notificationCategories } };
    }

    initialNotificationCategories() {
        const off = new Set(String(new URLSearchParams(location.search).get("notifoff") || "").split(",").filter(Boolean));
        return Object.fromEntries(["votes", "chats", "activity", "reminders"].map((key) => [key, !off.has(key)]));
    }

}
