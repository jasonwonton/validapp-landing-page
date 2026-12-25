// The camera picture with a made filter's colours, skin, background and worn
// layer on it, in WebGL: the iPhone's AuraCamRenderer+Grade, CameraGlowUp,
// CameraFacePaint and CameraFaceMaskStage. The numbers are Core Image's, which
// works in linear light: pictures are kept as ordinary colours between steps
// and turned linear inside each one.
//
// Positions are pixels of the picture, y down. render.js decides what to ask for.
import { HOLES, SHADING } from "./face-mesh.js";

export const MAX_FACES = 4;
const LIGHT = 96, BROAD = 32;
/** How far around the eyes a worn layer reads the light, in eye spans. */
const LIGHT_REACH = 2.6;

const VERTEX = "attribute vec2 corner; varying vec2 uv; void main() { uv = vec2(corner.x, 1.0 - corner.y); gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0); }";
const COMMON = `
precision highp float;
const vec3 LUMA = vec3(.2126, .7152, .0722);
vec3 linear(vec3 c) { return c * (c * (c * .305306011 + .682171111) + .012522878); }
vec3 shown(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - .055, step(.0031308, c)); }
vec3 softLight(vec3 under, vec3 over, float alpha) {
    vec3 d = mix(sqrt(under), ((16.0 * under - 12.0) * under + 4.0) * under, step(under, vec3(.25)));
    vec3 lit = mix(under + (2.0 * over - 1.0) * (d - under), under - (1.0 - 2.0 * over) * under * (1.0 - under), step(over, vec3(.5)));
    return mix(under, lit, alpha);
}
`;
// A picture made by an earlier step is upside down to WebGL; the camera's isn't.
const MADE = "vec3 made(sampler2D t, vec2 at) { return linear(texture2D(t, vec2(at.x, 1.0 - at.y)).rgb); }\n";

// ---- 1. The camera's picture: skin, eyes and cheeks, then colour -----------
const FROM_CAMERA = `
uniform sampler2D camera; uniform vec2 size; uniform vec4 crop; uniform float flip;
vec3 seen(vec2 p) {
    vec2 t = clamp(p / size, 0.0, 1.0);
    if (flip > .5) t.x = 1.0 - t.x;
    return linear(texture2D(camera, crop.xy + t * crop.zw).rgb);
}
`;
const SKIN_TONE = `
vec3 tone(vec3 c) { float y = dot(c, vec3(.299, .587, .114)); return vec3(y, .5 + .564 * (c.b - y), .5 + .713 * (c.r - y)); }
float isSkin(vec3 q, vec3 cheek) {
    return (1.0 - smoothstep(1.0, 2.2, length(q.yz - cheek.yz) / .045)) * smoothstep(.42, .62, q.x / max(cheek.x, .02));
}
`;
const TINT = `
uniform sampler2D stencil, cheeks; uniform vec4 stencilAt; uniform vec4 stencilBox;
uniform vec3 pigment; uniform float amount, foundation;
vec3 paint(vec3 c, vec2 p) {
    vec2 d = p - stencilAt.xy;
    vec2 at = (vec2(dot(d, stencilAt.zw), dot(d, vec2(-stencilAt.w, stencilAt.z))) - stencilBox.xy) / stencilBox.zw;
    if (at.x <= 0.0 || at.y <= 0.0 || at.x >= 1.0 || at.y >= 1.0) return c;
    float cover = texture2D(stencil, at).a;
    if (cover < .004) return c;
    vec3 a = texture2D(cheeks, vec2(.25, .5)).rgb, b = texture2D(cheeks, vec2(.75, .5)).rgb;
    vec3 q = tone(shown(c)), left = tone(a), right = tone(b);
    float y = dot(c, LUMA), base = max(.025, dot(pigment, LUMA));
    vec3 diffuse = min(vec3(1.0), pigment * pow(max(y, 0.0) / base, .8));
    float density = foundation * smoothstep(.60, .86, amount);
    if (density > 0.0) {
        float light = clamp(y / max(.035, dot((linear(a) + linear(b)) * .5, LUMA)), .12, 1.65);
        diffuse = mix(diffuse, min(vec3(1.0), pigment * (.68 * pow(light, .76))), .8 * density);
    }
    float shine = smoothstep(1.23, 1.62, q.x / max(.03, .5 * (left.x + right.x)));
    return mix(c, diffuse, clamp(amount * cover * max(isSkin(q, left), isSkin(q, right)) * (1.0 - .82 * shine), 0.0, 1.0));
}
`;
// The eyes grow around their middles inside short ellipses; the cheeks move
// outward below them. Everything already on the skin moves with it.
const GLOW = `
uniform vec4 faceBox[FACES]; uniform vec4 faceEyes[FACES]; uniform vec4 shape[FACES]; uniform float smoothing; uniform vec2 eyeReach;
vec2 grow(vec2 p) {
    for (int i = 0; i < FACES; i++) {
        vec2 a = faceEyes[i].xy, b = faceEyes[i].zw; float span = distance(a, b);
        if (span < 2.0) continue;
        vec2 axis = (b - a) / span, up = vec2(axis.y, -axis.x), d = p - (a + b) * .5, box = faceBox[i].zw;
        vec2 local = vec2(dot(d, axis), dot(d, up)); float side = sign(local.x);
        vec2 eye = local - vec2(side * span * .5, 0.0);
        float swell = .72 * shape[i].y * (1.0 - smoothstep(.43, 1.0, length(eye / (span * eyeReach))));
        vec2 cheek = vec2((abs(local.x) / box.x - .38) / .26, (local.y + shape[i].z * .79) / (box.y * .27));
        vec2 shift = swell * eye + vec2(side * shape[i].x * box.x * (1.0 - smoothstep(.22, 1.0, length(cheek))), 0.0);
        p -= axis * shift.x + up * shift.y;
    }
    return p;
}
float fade(float inner, float outer, float r) { return clamp((outer - r) / (outer - inner), 0.0, 1.0); }
vec3 even(vec3 c, vec2 q, vec2 p) {
    for (int i = 0; i < FACES; i++) {
        vec4 b = faceBox[i]; if (b.z < 1.0) continue;
        vec2 l = faceEyes[i].xy, r = faceEyes[i].zw; float span = distance(l, r), w = b.z;
        vec2 mid = b.xy + b.zw * .5, tall = vec2(1.0, max(1.0, b.w / w));
        float oval = fade(.26, .53, length((p - mid) / tall) / w);
        if (oval <= 0.0 || span < 2.0) continue;
        vec2 brow = vec2(0.0, -.035 * b.w), lid = vec2(1.0, clamp(b.w / w * .78, .72, 1.18));
        float kept = max(fade(.11, .17, length((p - l - brow) / lid) / w), fade(.11, .17, length((p - r - brow) / lid) / w));
        vec2 axis = (r - l) / span, up = vec2(axis.y, -axis.x), dl = p - l, dr = p - r;
        float crisp = max(fade(.3, 1.0, length(vec2(dot(dl, axis) / .3, dot(dl, up) / .18)) / span), fade(.3, 1.0, length(vec2(dot(dr, axis) / .3, dot(dr, up) / .18)) / span));
        float soft = smoothing * oval * (1.0 - kept);
        if (soft + crisp > .002) {
            float reach = crisp > 0.0 ? max(1.0, span * .025) : max(.6, w * .005);
            vec3 near = vec3(0.0);
            for (int k = 0; k < 8; k++) { float t = float(k) * .7853982; near += seen(q + vec2(cos(t), sin(t)) * reach * (k == 0 || k == 2 || k == 4 || k == 6 ? .8 : 1.7)); }
            near = (near + c) / 9.0;
            c = max(vec3(0.0), c + (near - c) * soft + (c - near) * .55 * crisp);
        }
    }
    return c;
}
// A warm, slightly brighter face.
vec3 warm(vec3 c, vec2 p) {
    for (int i = 0; i < FACES; i++) {
        vec4 b = faceBox[i]; if (b.z < 1.0) continue;
        float oval = fade(.26, .53, length((p - b.xy - b.zw * .5) / vec2(1.0, max(1.0, b.w / b.z))) / b.z);
        if (oval > 0.0) c = mix(c, (mix(vec3(dot(c, LUMA)), c, 1.02) + .005) * 1.0644 * vec3(1.012, 1.0, .985), .3931 * oval);
    }
    return c;
}
`;
const FIRST = (on) => `${COMMON}${FROM_CAMERA}varying vec2 uv; uniform vec3 colours;
${on.TINT ? SKIN_TONE + TINT : ""}${on.FACES ? GLOW.replaceAll("FACES", String(on.FACES)) : ""}
void main() {
    vec2 p = uv * size, q = p;
    ${on.FACES ? "q = grow(p);" : ""}
    vec3 c = seen(q);
    ${on.FACES ? "c = even(c, q, p);" : ""}
    ${on.TINT ? "c = paint(c, q);" : ""}
    ${on.FACES ? "c = warm(c, p);" : ""}
    c = (mix(vec3(dot(c, LUMA)), c, colours.x) - .5) * colours.y + .5 + colours.z;
    gl_FragColor = vec4(shown(c), 1.0);
}`;
// The colour of each cheek: a small patch, averaged.
const CHEEKS = `${COMMON}${FROM_CAMERA}varying vec2 uv; uniform vec4 patches[2]; 
void main() {
    vec4 patch = uv.x < .5 ? patches[0] : patches[1]; vec3 sum = vec3(0.0);
    for (int i = 0; i < 6; i++) for (int j = 0; j < 6; j++) sum += seen(patch.xy + patch.zw * (vec2(float(i), float(j)) - 2.5) / 6.0);
    gl_FragColor = vec4(shown(sum / 36.0), 1.0);
}`;

// ---- 2. Bloom, wash, the background behind the person, the vignette --------
const BLUR = `${COMMON}${MADE}varying vec2 uv; uniform sampler2D from; uniform vec2 along; uniform float sigma;
void main() {
    vec3 sum = vec3(0.0); float total = 0.0;
    for (int i = -6; i <= 6; i++) { float x = float(i), w = exp(-.5 * x * x / (sigma * sigma)); sum += made(from, uv + along * x) * w; total += w; }
    gl_FragColor = vec4(shown(sum / total), 1.0);
}`;
// The mask is soft and a little wide: its outer half is the wall, not a rim around them.
const PERSON = `uniform sampler2D person; uniform vec4 personAt; uniform float personFlip;
float isPerson() { vec2 t = uv; if (personFlip > .5) t.x = 1.0 - t.x; return smoothstep(.45, .92, texture2D(person, personAt.xy + t * personAt.zw).r); }`;
const SHAPE = `${COMMON}varying vec2 uv; ${PERSON} void main() { gl_FragColor = vec4(vec3(isPerson()), 1.0); }`;
const FINISH = (on) => `${COMMON}${MADE}varying vec2 uv; ${PERSON} uniform sampler2D picture; uniform vec2 size; uniform float vignette;
uniform sampler2D soft, softer, behind, shape; uniform vec3 rim; uniform float bloom, wash, wall, levels; uniform vec3 light, dark, wallLight, wallDark; uniform float shownWall;
vec3 sweep(vec3 low, vec3 high) { vec2 p = vec2(uv.x, 1.0 - uv.y) * size; return mix(low, high, dot(p, size) / dot(size, size)); }
void main() {
    vec3 c = made(picture, uv);
    vec2 s = 1.69 / size;
    float around = dot(made(picture, uv + s) + made(picture, uv - s) + made(picture, uv + vec2(s.x, -s.y)) + made(picture, uv + vec2(-s.x, s.y)), LUMA) * .25;
    c = max(vec3(0.0), c + .24 * (dot(c, LUMA) - around));
    ${on.BLOOM ? "c += bloom * max(vec3(0.0), made(soft, uv) - c);" : ""}
    ${on.WASH ? "c = clamp(c, 0.0, 1.0); c = softLight(c, sweep(light, dark), wash);" : ""}
    ${on.PERSON ? "float inFront = isPerson();" : ""}
    ${on.WALL || on.RIM ? `vec3 wallpaper = ${on.WALL === "soft_blur" ? "made(softer, uv)" : "c"};
    ${on.WALL === "soft_blur" && on.WASH ? "wallpaper = softLight(wallpaper, sweep(light, dark), wash);" : ""}
    ${on.WALL === "posterized" ? "if (levels > 1.0) wallpaper = floor(clamp(wallpaper, 0.0, 1.0) * (levels - 1.0) + .5) / (levels - 1.0);" : ""}
    ${on.WALL ? "wallpaper = softLight(clamp(wallpaper, 0.0, 1.0), sweep(wallLight, wallDark), wall);" : ""}
    // Their shape, wider by the outline and softened: half gone where the outline ends.
    ${on.RIM ? "float near = made(shape, uv).r; wallpaper = mix(wallpaper, rim, near * 10.6 / (1.0 + near * 9.6));" : ""}
    c = mix(c, wallpaper, (1.0 - inFront) * shownWall);` : ""}
    vec2 d = (uv - .5) * vec2(1.0, size.y / size.x) * 2.0; float v = max(0.0, 1.0 - .142 * dot(d, d));
    c *= pow(v, 2.0 * vignette);
    ${on.BEHIND ? "vec4 b = texture2D(behind, uv); if (b.a > .002) c = mix(c, linear(b.rgb / b.a), b.a * (1.0 - inFront) * shownWall);" : ""}
    gl_FragColor = vec4(shown(c), 1.0);
}`;

// ---- 3. A layer worn on the face, in the face's own light ------------------
const COPY = "precision highp float; varying vec2 uv; uniform sampler2D from; void main() { gl_FragColor = vec4(texture2D(from, vec2(uv.x, 1.0 - uv.y)).rgb, 1.0); }";
const NEAR_FACE = `${COMMON}${MADE}varying vec2 uv; uniform sampler2D from; uniform vec4 box; uniform float step_;
void main() {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) sum += made(from, clamp(box.xy + box.zw * (uv + (vec2(float(i), float(j)) - 1.5) * step_ * .25), 0.0, 1.0));
    gl_FragColor = vec4(shown(sum / 16.0), 1.0);
}`;
const MEAN = `${COMMON}${MADE}varying vec2 uv; uniform sampler2D from; uniform vec4 box;
void main() {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) for (int j = 0; j < 8; j++) sum += made(from, clamp(box.xy + box.zw * (vec2(float(i), float(j)) + .5) / 8.0, 0.0, 1.0));
    gl_FragColor = vec4(shown(sum / 64.0), 1.0);
}`;
const WORN_VERTEX = `attribute vec2 place; attribute vec3 from; varying vec2 at; varying vec2 art; varying float whole; uniform vec2 size;
void main() { at = place; art = from.xy; whole = from.z; gl_Position = vec4(place.x / size.x * 2.0 - 1.0, 1.0 - place.y / size.y * 2.0, 0.0, 1.0); }`;
// How far a point is outside a closed ring of eight, in pixels (below 0 inside).
const ring = (name) => `float ${name}Gap(vec2 p) {
    float d = 1e9, s = 1.0;
    for (int i = 0; i < 8; i++) {
        vec2 a = ${name}[i], b = ${name}[i + 1], e = b - a, w = p - a, o = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
        d = min(d, dot(o, o));
        bool above = p.y >= a.y, below = p.y < b.y, beside = e.x * w.y > e.y * w.x;
        if ((above && below && beside) || (!above && !below && !beside)) s = -s;
    }
    return s * sqrt(d);
}`;
const WORN = (on) => `${COMMON}${MADE}varying vec2 at; varying vec2 art; varying float whole;
uniform sampler2D picture, drawing, structure, broad, average; uniform vec2 size; uniform vec4 lightBox; uniform float strength, relief, core, span, texel; uniform vec4 skin;
uniform vec2 eyeA[9], eyeB[9], lips[9];
${ring("eyeA")}${ring("eyeB")}${ring("lips")}
float clear(float gap, vec2 edge) { return smoothstep(0.0, 1.0, (gap / span - edge.x) / edge.y); }
void main() {
    vec4 t = texture2D(drawing, art);
    float w = whole * strength;
    ${on.EYES ? `w *= clear(min(eyeAGap(at), eyeBGap(at)), vec2(${HOLES.eyes.dilate.toFixed(3)}, ${HOLES.eyes.feather.toFixed(3)}));` : ""}
    ${on.MOUTH ? `w *= clear(lipsGap(at), vec2(${HOLES.mouth.dilate.toFixed(3)}, ${HOLES.mouth.feather.toFixed(3)}));` : ""}
    vec2 here = at / size; vec3 under = made(picture, here);
    if (w * t.a <= .001) { gl_FragColor = vec4(shown(under), 1.0); return; }
    vec3 color = linear(t.rgb / t.a);
    vec2 lit = clamp((here - lightBox.xy) / lightBox.zw, 0.0, 1.0);
    float ref = max(.03, dot(made(average, vec2(.5)), LUMA)), wide = max(.02, dot(made(broad, lit), LUMA)), local = max(.02, dot(made(structure, lit), LUMA));
    float shading = clamp(wide / ref, .55, 1.45) * pow(clamp(local / wide, .65, 1.4), relief);
    float solid = skin.a > .5 ? smoothstep(.10, .28, distance(color, skin.rgb)) : 0.0;
    float cover = t.a;
    ${on.RIGID ? `float a1 = texture2D(drawing, art + vec2(texel, 0.0)).a, a2 = texture2D(drawing, art - vec2(texel, 0.0)).a, a3 = texture2D(drawing, art + vec2(0.0, texel)).a, a4 = texture2D(drawing, art - vec2(0.0, texel)).a;
    float lo = min(t.a, min(min(a1, a2), min(a3, a4))), hi = max(t.a, max(max(a1, a2), max(a3, a4))), reach = hi - lo;
    if (reach > .001) cover = mix(t.a, lo + reach * smoothstep(.15, .85, (t.a - lo) / reach), smoothstep(.25, .5, reach));` : ""}
    vec3 worn = color * mix(1.0, shading, ${SHADING.amount.toFixed(3)});
    gl_FragColor = vec4(shown(mix(under, worn, cover * w * mix(core, 1.0, solid))), 1.0);
}`;

const CONTEXT = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "high-performance" };

/** Null where the browser has no WebGL. */
export function createPicture() {
    const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl", CONTEXT);
    if (!gl || gl.isContextLost()) return null;
    let lost = false;
    canvas.addEventListener("webglcontextlost", () => { lost = true; });
    const isLost = () => lost || (lost = gl.isContextLost());
    const programs = new Map(), textures = new Map(), targets = new Map();
    const whole = gl.createBuffer(), mesh = gl.createBuffer(), order = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, whole);
    // One triangle over the whole picture.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW);

    function program(key, fragment, vertex = VERTEX) {
        if (programs.has(key)) return programs.get(key);
        const made = gl.createProgram();
        for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment()]]) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(made, shader);
        }
        for (const [i, name] of (vertex === VERTEX ? ["corner"] : ["place", "from"]).entries()) gl.bindAttribLocation(made, i, name);
        gl.linkProgram(made);
        const entry = gl.getProgramParameter(made, gl.LINK_STATUS) ? { made, at: new Map() } : null;
        if (!entry && !isLost()) console.warn("Filter drawing did not start", key, [...gl.getAttachedShaders(made)].map((shader) => gl.getShaderInfoLog(shader)).join(" "));
        programs.set(key, entry);
        return entry;
    }
    function texture(filter = gl.LINEAR) {
        const made = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, made);
        for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
        return made;
    }
    /** A picture from outside, sent again only when `version` changes (null: every time). */
    function upload(name, source, version = null, { sharpWhenSmall = false, format = gl.RGBA } = {}) {
        let entry = textures.get(name);
        if (entry && version !== null && entry.version === version && entry.source === source) return entry.texture;
        entry ??= { texture: texture(sharpWhenSmall ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR) };
        gl.bindTexture(gl.TEXTURE_2D, entry.texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, format === gl.RGBA);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        if (source.data) gl.texImage2D(gl.TEXTURE_2D, 0, format, source.width, source.height, 0, format, gl.UNSIGNED_BYTE, source.data);
        else gl.texImage2D(gl.TEXTURE_2D, 0, format, format, gl.UNSIGNED_BYTE, source);
        if (sharpWhenSmall) gl.generateMipmap(gl.TEXTURE_2D);
        textures.set(name, Object.assign(entry, { version, source }));
        return entry.texture;
    }
    function target(name, width, height) {
        let entry = targets.get(name);
        if (entry?.width === width && entry.height === height) return entry;
        entry ??= { texture: texture(), frame: gl.createFramebuffer() };
        gl.bindTexture(gl.TEXTURE_2D, entry.texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, entry.frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, entry.texture, 0);
        targets.set(name, Object.assign(entry, { width, height }));
        return entry;
    }
    /** Runs one step into `into` (null: the canvas). Textures and numbers go in by name. */
    function run(entry, into, pictures, values, count = null) {
        if (!entry) return false;
        gl.bindFramebuffer(gl.FRAMEBUFFER, into?.frame ?? null);
        gl.viewport(0, 0, into?.width ?? canvas.width, into?.height ?? canvas.height);
        gl.useProgram(entry.made);
        const at = (name) => { if (!entry.at.has(name)) entry.at.set(name, gl.getUniformLocation(entry.made, name)); return entry.at.get(name); };
        Object.entries(pictures).forEach(([name, value], unit) => {
            if (!at(name)) return;
            gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, value.texture ?? value); gl.uniform1i(at(name), unit);
        });
        gl.activeTexture(gl.TEXTURE0);
        for (const [name, value] of Object.entries(values)) {
            if (typeof value === "number") gl.uniform1f(at(name), value);
            else if (value.each) gl[`uniform${value.each}fv`](at(`${name}[0]`), value.list);
            else gl[`uniform${value.length}fv`](at(name), value);
        }
        if (count === null) {
            gl.bindBuffer(gl.ARRAY_BUFFER, whole);
            gl.enableVertexAttribArray(0); gl.disableVertexAttribArray(1);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        } else {
            gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
            gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);
            gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
        }
        return true;
    }
    /** `sigma` in the picture's pixels, on a copy a quarter the size. */
    function blurred(name, from, width, height, sigma) {
        const w = Math.max(1, Math.round(width / 4)), h = Math.max(1, Math.round(height / 4)), across = target(`${name}-across`, w, h), done = target(name, w, h);
        const amount = Math.max(.35, Math.sqrt(Math.max(0, sigma * sigma - 1)) / 4), entry = program("blur", () => BLUR);
        run(entry, across, { from }, { along: [1 / w, 0], sigma: amount });
        run(entry, done, { from: across }, { along: [0, 1 / h], sigma: amount });
        return done;
    }
    // Reads every error held so far. Each read waits for the graphics chip: never for the preview.
    function takeErrors() {
        let found = false;
        for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) found = true;
        return found;
    }

    /** Light around the face: its cheekbones and nose, its broad fall, and its middle value. */
    function faceLight(picture, worn, width, height) {
        const { x, y, span } = worn.eyes, reach = LIGHT_REACH * span, box = [(x - reach) / width, (y - reach * .75) / height, reach * 2 / width, reach * 2 / height];
        const near = target("near", LIGHT, LIGHT), across = target("near-across", LIGHT, LIGHT), structure = target("structure", LIGHT, LIGHT);
        const small = target("small", BROAD, BROAD), broad = target("broad", BROAD, BROAD), average = target("average", 1, 1), blur = program("blur", () => BLUR);
        run(program("near", () => NEAR_FACE), near, { from: picture }, { box, step_: 1 / LIGHT });
        const perSpan = LIGHT / (LIGHT_REACH * 2), fine = .12 * perSpan, wide = .5 * perSpan * BROAD / LIGHT;
        run(blur, across, { from: near }, { along: [1 / LIGHT, 0], sigma: fine });
        run(blur, structure, { from: across }, { along: [0, 1 / LIGHT], sigma: fine });
        run(blur, small, { from: structure }, { along: [1 / BROAD, 0], sigma: wide });
        run(blur, broad, { from: small }, { along: [0, 1 / BROAD], sigma: wide });
        const { rect } = worn;
        run(program("mean", () => MEAN), average, { from: structure }, { box: [(rect.x / width - box[0]) / box[2], (rect.y / height - box[1]) / box[3], rect.width / width / box[2], rect.height / height / box[3]] });
        return { structure, broad, average, box };
    }

    return {
        canvas,
        /** The drawing context is gone for good: build a new one. */
        get lost() { return isLost(); },
        /**
         * Draws `source` (a video, or a canvas that holds the frame) with
         * everything in `look`, `width` x `height`. `crop` is the part of it
         * shown, 0 to 1 from the top left. `check`: for a picture that is
         * kept, also asks whether it worked. Null when it could not be drawn.
         */
        draw(source, width, height, look, { crop = { x: 0, y: 0, width: 1, height: 1 }, mirrored = false, check = false } = {}) {
            if (isLost()) return null;
            if (check) takeErrors();
            if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
            gl.disable(gl.BLEND);
            let camera;
            try { camera = upload("camera", source, null, { format: gl.RGB }); } catch (_) { return null; }
            const { grade, tint, glow, worn, wall, person } = look, rim = person && look.rim || null, size = [width, height], short = Math.min(width, height);
            const seen = { size, crop: [crop.x, crop.y, crop.width, crop.height], flip: mirrored ? 1 : 0 };
            const pictures = { camera }, values = { ...seen, colours: [grade.saturation, grade.contrast, grade.brightness] };
            if (tint) {
                pictures.cheeks = target("cheeks", 2, 1);
                run(program("cheeks", () => CHEEKS), pictures.cheeks, { camera }, { ...seen, patches: { each: 4, list: tint.patches } });
                pictures.stencil = upload("stencil", tint.stencil.canvas, tint.stencil.version);
                Object.assign(values, { stencilAt: tint.at, stencilBox: tint.stencil.box, pigment: tint.color, amount: tint.amount, foundation: tint.foundation });
            }
            if (glow) Object.assign(values, { faceBox: { each: 4, list: glow.boxes }, faceEyes: { each: 4, list: glow.eyes }, shape: { each: 4, list: glow.shapes }, smoothing: glow.smoothing, eyeReach: glow.reach });
            const faces = glow ? glow.boxes.length / 4 : 0, first = target("first", width, height);
            if (!run(program(`first-${tint ? 1 : 0}-${faces}`, () => FIRST({ TINT: tint, FACES: faces })), first, pictures, values)) return null;

            const bloom = grade.bloom > .01, wash = grade.wash > .001, finish = { picture: first };
            const style = person && wall?.style || null, behind = person && look.behind || null;
            const numbers = { size, vignette: grade.vignette, bloom: grade.bloom, wash: grade.wash, light: grade.light, dark: grade.dark };
            if (bloom) finish.soft = blurred("soft", first, width, height, Math.max(1, short * .006));
            if (style) Object.assign(numbers, { wall: wall.opacity, wallLight: wall.light, wallDark: wall.dark, levels: wall.levels });
            if (style === "soft_blur") finish.softer = blurred("softer", first, width, height, Math.max(2, short * .009));
            if (style || behind || rim) {
                finish.person = upload("person", person, person.version, { format: gl.LUMINANCE });
                Object.assign(numbers, { personAt: person.crop, personFlip: person.flip, shownWall: person.amount });
            }
            if (rim) {
                const shape = target("shape", Math.max(1, width >> 1), Math.max(1, height >> 1));
                run(program("shape", () => SHAPE), shape, { person: finish.person }, numbers);
                // The wider the blur, the smaller the copy it is made on: it reaches six pixels of that.
                const sigma = .72 * Math.max(8, short * rim.width), less = Math.min(1, 9.6 / sigma);
                finish.shape = blurred("rim", shape, width * less, height * less, sigma * less);
                numbers.rim = rim.color;
            }
            if (behind) finish.behind = upload("behind", behind.canvas, behind.version);
            const finished = worn ? target("finished", width, height) : null, key = [bloom, wash, style, Boolean(behind), Boolean(rim)].join();
            if (!run(program(`finish-${key}`, () => FINISH({ BLOOM: bloom, WASH: wash, WALL: style, PERSON: style || behind || rim, BEHIND: behind, RIM: rim })), finished, finish, numbers)) return null;

            if (worn) {
                const light = faceLight(finished, worn, width, height);
                run(program("copy", () => COPY), null, { from: finished }, {});
                gl.bindBuffer(gl.ARRAY_BUFFER, mesh); gl.bufferData(gl.ARRAY_BUFFER, worn.vertices, gl.DYNAMIC_DRAW);
                gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, worn.order, gl.DYNAMIC_DRAW);
                const drawing = upload("drawing", worn.art.canvas, worn.art.version, { sharpWhenSmall: true });
                const eyes = worn.holes.includes("eyes"), mouth = worn.holes.includes("mouth");
                if (!run(program(`worn-${eyes}-${mouth}-${worn.rigid}`, () => WORN({ EYES: eyes, MOUTH: mouth, RIGID: worn.rigid }), WORN_VERTEX), null,
                    { picture: finished, drawing, structure: light.structure, broad: light.broad, average: light.average },
                    { size, lightBox: light.box, strength: worn.strength, relief: worn.rigid ? 0 : SHADING.relief, core: worn.rigid ? 1 : SHADING.core, span: worn.eyes.span, texel: 2 / 768,
                        skin: worn.art.skin ? [...worn.art.skin, 1] : [0, 0, 0, 0], eyeA: { each: 2, list: worn.rings.left }, eyeB: { each: 2, list: worn.rings.right }, lips: { each: 2, list: worn.rings.lips } },
                    worn.order.length)) return null;
            }
            // Short of memory, the browser may also hand out a smaller canvas than asked.
            if (check && (takeErrors() || gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)) return null;
            return isLost() ? null : canvas;
        },
        /** Waits for the graphics chip, so a test can time the drawing itself. */
        finish() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
        destroy() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
    };
}
