// Bundled face lenses, in the iOS carousel's order (CameraLensDescriptor
// .bundled). Colours are the recipe's [highlight, shadow] gradient; art is
// the iOS asset-catalog artwork re-encoded as WebP (assets/lenses/README.md).
// `needsPicture`: nothing without the picture effects (gl-effects.js). Skipped
// on web: Make Me Bald, which rebuilds the scalp from a hair mask no bundled
// model gives here; without it, long hair is left floating round a bald patch.
// None of these has sliders on the iPhone either: only lenses the server
// publishes carry controls (CameraLensSettingsSheet).
const ART = '/assets/lenses/art/';
const ICON = '/assets/lenses/icons/';

export const ORIGINAL_LENS = Object.freeze({ id: 'original', name: 'Original', kind: null, colors: ['rgba(0,0,0,.62)', 'rgba(128,128,128,.76)'], icon: null, art: {} });

export const FACE_LENSES = Object.freeze([
    { id: 'dog', name: 'Dog', kind: 'puppy', colors: ['#F3B38B', '#9C5A2A'], icon: `${ICON}dog.webp`,
        art: { ears: `${ART}dog_filter_ears.webp`, nose: `${ART}dog_filter_nose.webp`, tongue: `${ART}dog_filter_tongue.webp` } },
    { id: 'cat', name: 'Cat', kind: 'cat', colors: ['#EFA3AC', '#4A4749'], icon: `${ICON}cat.webp`,
        art: { ears: `${ART}cat_filter_ears.webp`, face: `${ART}cat_filter_face.webp` } },
    { id: 'bear', name: 'Bear', kind: 'bear', colors: ['#E6C49A', '#6B4424'], icon: `${ICON}bear.webp`,
        art: { ears: `${ART}bear_filter_ears.webp`, snout: `${ART}bear_filter_snout.webp`, honey: `${ART}bear_filter_honey.webp` } },
    { id: 'crown', name: 'Crown', kind: 'crown', colors: ['#FFD34D', '#B86E12'], icon: `${ICON}crown.webp`,
        art: { art: `${ART}crown_filter_crown.webp` } },
    { id: 'heart-shades', name: 'Heart Shades', kind: 'heartShades', colors: ['#FF7DBE', '#9E0F52'], icon: `${ICON}heart_shades.webp`,
        art: { art: `${ART}heart_shades_filter_glasses.webp` } },
    { id: 'halo', name: 'Halo', kind: 'halo', colors: ['#FFF3B0', '#F2B124'], icon: `${ICON}halo.webp`,
        art: { art: `${ART}halo_filter_ring.webp` } },
    // Drawn every frame with gradients and shadows: the first to go when a
    // device cannot keep up.
    { id: 'crying', name: 'Crying', kind: 'crying', colors: ['#A8E6FF', '#2A8FE0'], icon: `${ICON}crying.webp`, art: {}, heavy: true },
    { id: 'bug-eyes', name: 'Bug Eyes', kind: 'bugEyes', colors: ['#FF4F93', '#17131F'], icon: `${ICON}bug-eyes.webp`, art: {}, needsPicture: true },
    { id: 'tung', name: 'Tung Tung Tung Sahur', kind: 'tung', colors: ['#E29B45', '#24150D'], icon: `${ICON}tung.webp`,
        art: { body: `${ART}tung-body.webp`, bat: `${ART}tung-bat.webp`, head: `${ART}tung-head.webp` } },
    { id: 'john-pork', name: 'John Pork', kind: 'johnPork', colors: ['#F5AAA9', '#7A344F'], icon: `${ICON}john-pork.webp`,
        art: { head: `${ART}john-pork-head.webp`, snout: `${ART}john-pork-snout.webp` } },
    { id: 'gigachad', name: 'GigaChad', kind: 'gigaChad', colors: ['#E8E8E8', '#171717'], icon: `${ICON}gigachad.webp`, art: {}, needsPicture: true },
].map(lens => Object.freeze(lens)));

export const LENSES = Object.freeze([ORIGINAL_LENS, ...FACE_LENSES]);
