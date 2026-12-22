// @mentions in a photo or video caption. iOS:
// Packages/Six7Core/Sources/Six7Core/Captions/CaptionMentionEditing.swift and
// Views/Chats/MediaCaptionMentionStyle.swift. Offsets count UTF-16 code units,
// as a JavaScript string does and as iOS stores them (CaptionMention).

const AT = 0x40;
const WORD = /^[\p{Alphabetic}\p{N}_]$/u;

/** The longest "@query" that still opens suggestions. */
export const MAXIMUM_QUERY_LENGTH = 30;

const isWhitespace = (unit) => /\s/u.test(String.fromCharCode(unit));
const isNewline = (unit) => unit === 0x0a || unit === 0x0d || unit === 0x2028 || unit === 0x2029;
// A lone surrogate is not a scalar (iOS: Unicode.Scalar(unit) is nil), so never a word character.
const isWordCharacter = (unit) => !(unit >= 0xd800 && unit <= 0xdfff) && WORD.test(String.fromCharCode(unit));

let segmenter = null;
function graphemeBoundaries(text) {
    segmenter ||= typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : false;
    if (!segmenter) return null;
    const bounds = new Set([text.length]);
    for (const { index } of segmenter.segment(text)) bounds.add(index);
    return bounds;
}

function isCharacterBoundary(offset, text, bounds) {
    if (offset < 0 || offset > text.length) return false;
    if (bounds) return bounds.has(offset);
    const unit = text.charCodeAt(offset);
    return !(unit >= 0xdc00 && unit <= 0xdfff);
}

/**
 * The mentions that still sit on an "@name" token of `text`: inside it, on
 * character boundaries, on one line, not overlapping, in order.
 * @param {{ user_id: string, location: number, length: number }[]} mentions
 */
export function validatedMentions(mentions, text) {
    const bounds = graphemeBoundaries(text);
    const result = [];
    const sorted = [...(mentions || [])].sort((a, b) => a.location - b.location || b.length - a.length);
    for (const mention of sorted) {
        const end = mention.location + mention.length;
        const last = result.at(-1);
        if (!(mention.location >= 0) || !(mention.length >= 2) || end > text.length) continue;
        if (text.charCodeAt(mention.location) !== AT) continue;
        let crossesLine = false;
        for (let index = mention.location; index < end; index += 1) if (isNewline(text.charCodeAt(index))) crossesLine = true;
        if (crossesLine) continue;
        if (!isCharacterBoundary(mention.location, text, bounds) || !isCharacterBoundary(end, text, bounds)) continue;
        if (last && mention.location < last.location + last.length) continue;
        result.push(mention);
    }
    return result;
}

/**
 * Mentions found by name: each "@First Last" of `people` in `text` that is a
 * whole word. For a caption whose mentions did not travel with it, such as a
 * Story's, whose tags are known (CaptionMentionEditing.inferred).
 * @param {string} text
 * @param {{ user_id: string, name: string }[]} people
 */
export function inferredMentions(text, people) {
    const found = [];
    for (const person of people || []) {
        const name = String(person.name || "").split(/\s+/u).filter(Boolean).join(" ");
        if (!name) continue;
        const token = `@${name}`;
        for (let start = text.indexOf(token); start >= 0; start = text.indexOf(token, start + 1)) {
            const end = start + token.length;
            const endsWord = end === text.length || !isWordCharacter(text.charCodeAt(end));
            const startsWord = start === 0 || !isWordCharacter(text.charCodeAt(start - 1));
            if (endsWord && startsWord) found.push({ user_id: String(person.user_id), location: start, length: token.length });
        }
    }
    return validatedMentions(found, text);
}

/** The caption as a screen reader reads it: each "@Evan" becomes "mention, Evan". */
export function spokenCaption(text, mentions) {
    let spoken = "";
    let position = 0;
    for (const mention of validatedMentions(mentions, text)) {
        spoken += text.slice(position, mention.location);
        spoken += `mention, ${text.slice(mention.location + 1, mention.location + mention.length)}`;
        position = mention.location + mention.length;
    }
    return spoken + text.slice(position);
}

/**
 * The caption's HTML with each mention styled (MediaCaptionMentionStyle:
 * the brand colour, underlined).
 * @param {(value: string) => string} escapeHTML
 */
export function captionMentionMarkup(text, mentions, escapeHTML) {
    let html = "";
    let position = 0;
    for (const mention of validatedMentions(mentions, text)) {
        html += escapeHTML(text.slice(position, mention.location));
        html += `<span class="caption-mention">${escapeHTML(text.slice(mention.location, mention.location + mention.length))}</span>`;
        position = mention.location + mention.length;
    }
    return html + escapeHTML(text.slice(position));
}

/**
 * The "@query" ending at `cursor`, or null when the cursor is not in one: an
 * "@" that begins a word, then up to 30 characters without whitespace, not
 * inside a mention already made (CaptionMentionEditing.activeQuery).
 */
export function activeMentionQuery(text, cursor, mentions = []) {
    const end = Math.min(Math.max(cursor ?? text.length, 0), text.length);
    let start = end;
    while (start > 0 && text.charCodeAt(start - 1) !== AT) {
        if (isWhitespace(text.charCodeAt(start - 1))) return null;
        start -= 1;
        if (end - start > MAXIMUM_QUERY_LENGTH) return null;
    }
    if (start <= 0) return null;
    const marker = start - 1;
    if (marker > 0 && isWordCharacter(text.charCodeAt(marker - 1))) return null;
    const inMention = mentions.some((mention) => {
        const mentionEnd = mention.location + mention.length;
        return (marker >= mention.location && marker < mentionEnd) || (mention.location < end && end < mentionEnd);
    });
    if (inMention) return null;
    return { location: marker, length: end - marker, text: text.slice(start, end) };
}

const folded = (value) => String(value || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Whether any word of `name`, or the username, starts with `query`, ignoring case and accents. */
export function mentionMatches(query, name, username) {
    const wanted = folded(query);
    if (!wanted) return true;
    if (folded(name).split(/\s+/u).some((word) => word.startsWith(wanted))) return true;
    return Boolean(username) && folded(username).startsWith(wanted);
}

/**
 * The query replaced by "@name " with a mention over "@name"; null when it no
 * longer fits the text or the limit (CaptionMentionEditing.insert).
 */
export function insertMention({ userId, name, query, text, mentions = [], characterLimit }) {
    const displayName = String(name || "").split(/\s+/u).filter(Boolean).join(" ");
    const queryEnd = query.location + query.length;
    if (!displayName || query.location < 0 || queryEnd > text.length || text.charCodeAt(query.location) !== AT) return null;
    const token = `@${displayName}`;
    const after = text.slice(queryEnd);
    const space = after && isWhitespace(after.charCodeAt(0)) ? "" : " ";
    const nextText = text.slice(0, query.location) + token + space + after;
    if ([...nextText].length > characterLimit) return null;
    const delta = token.length + space.length - query.length;
    const kept = mentions.flatMap((mention) => {
        if (mention.location + mention.length <= query.location) return [mention];
        if (mention.location >= queryEnd) return [{ ...mention, location: mention.location + delta }];
        return [];
    });
    kept.push({ user_id: String(userId), location: query.location, length: token.length });
    return { text: nextText, mentions: validatedMentions(kept, nextText), cursor: query.location + token.length + 1 };
}

/**
 * The mentions moved after one edit from `previous` to `next`. Deleting into a
 * mention takes the whole token (the returned text can differ from `next`);
 * typing inside one drops it (CaptionMentionEditing.reconcile).
 */
export function reconcileMentions(previous, next, mentions) {
    const current = validatedMentions(mentions, previous);
    if (previous === next) return { text: next, mentions: validatedMentions(current, next) };
    let prefix = 0;
    while (prefix < previous.length && prefix < next.length && previous.charCodeAt(prefix) === next.charCodeAt(prefix)) prefix += 1;
    let suffix = 0;
    while (suffix < previous.length - prefix && suffix < next.length - prefix
        && previous.charCodeAt(previous.length - 1 - suffix) === next.charCodeAt(next.length - 1 - suffix)) suffix += 1;
    const lower = prefix;
    const upper = previous.length - suffix;
    const inserted = next.length - suffix - prefix;
    const touches = (mention) => {
        const end = mention.location + mention.length;
        return lower === upper ? mention.location < lower && lower < end : mention.location < upper && lower < end;
    };
    if (inserted === 0 && current.some(touches)) {
        const hit = current.filter(touches);
        const from = Math.min(lower, ...hit.map((mention) => mention.location));
        const to = Math.max(upper, ...hit.map((mention) => mention.location + mention.length));
        const text = previous.slice(0, from) + previous.slice(to);
        const kept = current.flatMap((mention) => {
            if (mention.location + mention.length <= from) return [mention];
            if (mention.location >= to) return [{ ...mention, location: mention.location - (to - from) }];
            return [];
        });
        return { text, mentions: validatedMentions(kept, text) };
    }
    const delta = next.length - previous.length;
    const kept = current.flatMap((mention) => {
        if (touches(mention)) return [];
        if (mention.location + mention.length <= lower) return [mention];
        return [{ ...mention, location: mention.location + delta }];
    });
    return { text: next, mentions: validatedMentions(kept, next) };
}
