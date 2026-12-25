// A saved filter and its recipe (six7 app/models/camera_filter_schemas.py; the
// iPhone's SavedCameraFilter and CameraFilterRecipe). Pure: node tests load it.
// A recipe is bounded numbers, colors and one drawing: never code.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const COLOR = /^#[0-9A-F]{6}$/i;
const SCHEMAS = { min: 3, max: 12 }, RENDERER_MAX = 10;
const TEMPLATES = { face_mask: "face-template-v1", look_layer: "head-template-v2" };
const FIT_SURFACES = new Set(["skin", "scalp", "illustrated_iris", "perking_ears", "forehead_sticker", "face_mask", "look_layer"]);

const color = (value, fallback) => COLOR.test(value || "") ? value.toUpperCase() : fallback;

/** The https address a drawing or icon is read from ("demo:" in the demo). */
function artURL(value) {
    if (typeof value !== "string" || !value) return null;
    if (value.startsWith("demo:")) return value;
    try { return new URL(value, location.origin).protocol === "https:" || new URL(value, location.origin).origin === location.origin ? value : null; } catch (_) { return null; }
}

/** A filter as the server sends it, or null for one that isn't whole. */
export function parseSavedFilter(row) {
    const recipe = row?.recipe;
    if (!row || !UUID.test(row.id || "") || !recipe || typeof recipe !== "object") return null;
    return {
        id: String(row.id).toLowerCase(),
        name: String(row.name || recipe.name || "").trim(),
        recipe,
        artURL: artURL(row.asset_url),
        iconURL: artURL(row.presentation?.icon_url),
        shareURL: typeof row.share_url === "string" ? row.share_url : "",
        shareToken: typeof row.share_url === "string" ? row.share_url.split("/").pop() : "",
        visibility: row.visibility || "private",
        moderationStatus: row.moderation_status || "not_submitted",
        isFeatured: row.is_featured === true,
        minimumRenderer: Number(row.presentation?.minimum_renderer_version) || 1,
        badge: row.presentation?.badge || null,
        createdAt: row.created_at || null,
        colors: [color(recipe.highlight_color, "#F3B38B"), color(recipe.shadow_color, "#9C5A2A")],
    };
}

const drawnParts = (recipe) => (recipe.asset_parts || []).filter((part) => part.status === "generated");

/** Whether the recipe needs its drawing (CameraFilterRecipe.requires_artwork). */
export function needsArt(recipe) {
    const parts = drawnParts(recipe);
    return parts.length ? parts.some((part) => !part.drawn_effect) : recipe.asset_status === "generated";
}

/**
 * Why this browser can't draw a filter, or null when it can. A filter is
 * never shown half drawn: one with a piece this list names isn't offered.
 * The words are for logs and tests, never for people.
 */
export function unsupported(filter) {
    const recipe = filter?.recipe;
    if (!recipe || recipe.render_mode !== "live_recipe") return "mode";
    if (!(recipe.schema_version >= SCHEMAS.min && recipe.schema_version <= SCHEMAS.max) || filter.minimumRenderer > RENDERER_MAX) return "version";
    if (recipe.semantic_effects?.length) return "semantic";
    if ((recipe.background_style || "original") !== "original") return "background";
    if (recipe.outline_enabled && recipe.outline_width > 0) return "outline";
    if (recipe.renderer_kind && recipe.renderer_kind !== "generic") return "built-in";
    if (recipe.accessory_fit) return "accessory";
    if (recipe.face_treatment && recipe.face_treatment !== "none") return "face-treatment";
    for (const part of drawnParts(recipe)) {
        if ((part.occlusion_mode || "front") !== "front") return "occlusion";
        if (part.drawn_effect) return "drawn-effect";
        if (part.fit_surface && !FIT_SURFACES.has(part.fit_surface)) return "surface";
        if (part.fit_surface in TEMPLATES && part.template && part.template !== TEMPLATES[part.fit_surface]) return "template";
    }
    if (needsArt(recipe) && !filter.artURL) return "art";
    return null;
}
export const wearable = (filter) => unsupported(filter) === null;

export const LENS_PREFIX = "made-";
/** The camera's lens for a filter (lenses/catalog.js's shape). */
export function lensFor(filter) {
    return Object.freeze({
        id: LENS_PREFIX + filter.id, name: filter.name, kind: "recipe", colors: filter.colors,
        icon: filter.iconURL, art: {}, needsPicture: false, filter,
    });
}
