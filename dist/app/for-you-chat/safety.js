// iOS DMSolicitationRules and DMOpenerRules. This runs only when the sender
// presses Send. The server independently decides whether to hold a message.
import { solicitation, opener } from "./rules.js";

const lookalikes = new Map([..."аеорсухіѕјмнктвοναεκιτ"].map((c, i) => [c, "aeopcyxisjmhktbovaekit"[i]]));
const leet = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", $: "s" };
const targets = [...solicitation.join_targets].sort((a, b) => b.length - a.length);

function word(s) {
    if (!/[a-z]/.test(s)) return s.replace(/[$@!]/g, "");
    return s.replace(/[013457$@!]/g, (c, i) => {
        if (c === "@") return i ? "a" : "";
        if (c === "!") return /[a-z]/.test(s[i - 1] || "") && /[a-z]/.test(s[i + 1] || "") ? "i" : "";
        return leet[c];
    });
}

// Longest matching segmentation without recursive backtracking on a draft
// with hundreds of single letters.
function joinSpaced(run) {
    const s = word(run.join(""));
    const ends = new Map([[s.length, ""]]);
    for (let i = s.length - 1; i >= 0; i--) {
        const hit = targets.find(t => ends.has(i + t.length) && s.startsWith(t, i));
        if (hit) ends.set(i, hit);
    }
    if (!ends.get(0)) return run;
    const result = [];
    for (let i = 0; i < s.length; i += ends.get(i).length) result.push(ends.get(i));
    return result;
}

export function normalize(text) {
    const parts = Array.from(text).slice(0, 2000).join("").normalize("NFKC")
        .replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u206a-\u206f\ufeff]/g, "")
        .toLowerCase().replace(/[^\x00-\x7f]/gu, c => lookalikes.get(c) || c)
        .normalize("NFKD").replace(/[\p{M}'’‘\u0060´ʼ]/gu, "").match(/[a-z0-9$@!]+/g) || [];
    const words = [];
    for (let i = 0; i < parts.length;) {
        let end = i;
        while (parts[end]?.length === 1) end++;
        if (end - i < 3) words.push(parts[i++]);
        else { words.push(...joinSpaced(parts.slice(i, end))); i = end; }
    }
    return words.map(word).filter(Boolean).join(" ").replace(/([a-z])\1{2,}/g, "$1");
}

function matches(text, pattern, refusal) {
    for (const hit of text.matchAll(new RegExp(pattern, "g"))) {
        if (!refusal || !refusal.test(text.slice(0, hit.index).trimEnd())) return true;
    }
    return false;
}

let active = opener;
export function updateOpeners(data) {
    if (!/^o\d+$/.test(data?.version) || Number(data.version.slice(1)) < Number(active.version.slice(1))) return;
    if (!data.rules?.length || !data.sender_warning_categories?.length || !data.refusals) return;
    // Reject the entire override on an incompatible expression.
    new RegExp(data.refusals);
    for (const rule of data.rules) {
        if (!rule.pattern || !["any", "request"].includes(rule.scope) || !["high", "ask"].includes(rule.level)) return;
        new RegExp(rule.pattern);
        for (const negative of data.not?.[rule.id] || []) new RegExp(negative);
    }
    active = data;
}

export function warningKind(body, room, sent) {
    const text = normalize(body);
    if (!text) return null;
    const hit = ({ pattern }) => matches(text, pattern, new RegExp(solicitation.refusals));
    if (solicitation.high.some(hit) || (!solicitation.not.some(p => new RegExp(p).test(text)) && solicitation.ask.some(hit))) {
        return "solicitation";
    }
    if (!(sent < room.opener_early_messages)) return null;
    for (const rule of active.rules) {
        if (!room.opener_warning_scopes?.includes(rule.scope) || !active.sender_warning_categories.includes(rule.category)) continue;
        if (active.not?.[rule.id]?.some(p => new RegExp(p).test(text))) continue;
        if (matches(text, rule.pattern, rule.level === "ask" && new RegExp(active.refusals))) return "opener";
    }
    return null;
}
