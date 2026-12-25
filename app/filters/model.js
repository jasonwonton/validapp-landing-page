// A saved filter and its recipe (six7 app/models/camera_filter_schemas.py; the
// iPhone's SavedCameraFilter and CameraFilterRecipe). Pure: node tests load it.
// A recipe is bounded numbers, colors and one drawing: never code.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const COLOR = /^#[0-9A-F]{6}$/i;
/** The iPhone's renderer and recipe versions this browser follows (render.js); DRAWS says which kinds. */
export const RENDERER_VERSION = 11, RECIPE_SCHEMA = 13;
const SCHEMAS = { min: 3, max: RECIPE_SCHEMA }, RENDERER_MAX = RENDERER_VERSION;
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
 * The kinds of drawing this browser does, sent to the server with every call
 * (api.js): a kind added later is then never handed to a page that has been
 * open for a week. A kind goes in here with the code that draws it.
 */
export const DRAWS = Object.freeze(["parts", "face_mask", "look_layer", "mouth_open", "jaw_open", "several_faces", "stickers", "particles", "grade", "skin_tint", "smooth_skin", "big_eyes", "cheeks", "behind_person", "background_gradient", "background_soft_blur", "background_posterized", "outline"]);

const GRADE = [["saturation", 1], ["contrast", 1], ["brightness", 0], ["bloom_intensity", 0], ["vignette_intensity", 0], ["wash_opacity", 0]];
const GLOW_UP = [["smooth_skin", "smoothing"], ["big_eyes", "eye_enlargement"], ["cheeks", "cheek_fullness"], ["jaw", "jaw_slim"]];

/** The kinds of drawing a recipe uses, in the server's words (six7 app/services/camera_filter_draws.py: keep both the same). */
export function kindsIn(recipe) {
    const kinds = new Set();
    for (const part of drawnParts(recipe)) {
        if (part.drawn_effect) kinds.add("drawn_effect");
        else kinds.add(["face_mask", "look_layer", "illustrated_iris"].includes(part.fit_surface) ? part.fit_surface : "parts");
        if (["behind_person", "behind_hair"].includes(part.occlusion_mode)) kinds.add(part.occlusion_mode);
        if (["mouth_open", "jaw_open"].includes(part.trigger)) kinds.add(part.trigger);
    }
    if (!recipe.asset_parts?.length && recipe.asset_status === "generated") kinds.add("parts");
    for (const effect of recipe.semantic_effects || []) kinds.add(effect.target === "face_skin" ? "skin_tint" : "hair_or_body");
    if (recipe.face_treatment === "glow_up") for (const [kind, key] of GLOW_UP) if (recipe.face_treatment_options?.[key]) kinds.add(kind);
    if ((recipe.background_style || "original") !== "original") kinds.add(`background_${recipe.background_style}`);
    if (recipe.outline_enabled) kinds.add("outline");
    if (recipe.tracks_every_face) kinds.add("several_faces");
    if ((recipe.renderer_kind || "generic") !== "generic") kinds.add("built_into_iphone");
    if ((recipe.sticker_kind || "none") !== "none" && recipe.sticker_count) kinds.add("stickers");
    if ((recipe.particle_kind || "none") !== "none" && recipe.particle_count) kinds.add("particles");
    if (recipe.posterize_levels || GRADE.some(([key, plain]) => Math.abs((recipe[key] ?? plain) - plain) > 1e-6)) kinds.add("grade");
    return kinds;
}

/**
 * Why this browser can't draw a filter, or null when it can. A filter is
 * never shown half drawn: one that uses a kind not in DRAWS isn't offered.
 * The words are for logs and tests, never for people.
 */
export function unsupported(filter) {
    const recipe = filter?.recipe;
    if (!recipe || recipe.render_mode !== "live_recipe") return "mode";
    if (!(recipe.schema_version >= SCHEMAS.min && recipe.schema_version <= SCHEMAS.max) || filter.minimumRenderer > RENDERER_MAX) return "version";
    for (const kind of kindsIn(recipe)) if (!DRAWS.includes(kind)) return kind;
    const tints = recipe.semantic_effects || [];
    if (tints.length > 1 || tints.some((effect) => effect.operation !== "tint")) return "semantic-effect";
    if (recipe.accessory_fit) return "accessory";
    if (recipe.face_treatment && !["none", "glow_up"].includes(recipe.face_treatment)) return "face-treatment";
    for (const part of drawnParts(recipe)) {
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
