// The camera's picture effects: skin smoothing on selfies, and the lenses that
// change the picture itself (Bug Eyes, John Pork, GigaChad, Tung's colours).
// Ports of the iPhone's CameraSkinPass, BugEyesWarp and the bundled lenses'
// recipes to one WebGL pass; the lens art is drawn over it by draw.js.
// Loaded only when a camera first needs one.
//
// Faces arrive as screenFace() gives them: output pixels, y down.

const MAX_FACES = 4;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const mid = rect => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

/** Per lens: the warp, and the recipe's colour (saturation, contrast, brightness, vignette, sharpen). */
const RECIPES = Object.freeze({
    skin: { mode: 1, colour: [1, 1, 0, 0], sharpen: 0 },
    bugEyes: { mode: 2, colour: [1, 1, 0, 0], sharpen: 0 },
    johnPork: { mode: 3, colour: [1, 1, 0, 0], sharpen: 0 },
    gigaChad: { mode: 4, colour: [0.12, 1.24, -0.018, 0.24], sharpen: 0.6 },
    tung: { mode: 0, colour: [0.96, 1.06, -0.008, 0.09], sharpen: 0 },
});


const VERTEX = 'attribute vec2 at; varying vec2 uv; void main() { uv = vec2(at.x, 1.0 - at.y) * vec2(.5, .5) + vec2(.5, 0.0); gl_Position = vec4(at, 0.0, 1.0); }';

const HEAD = `
precision highp float;
varying vec2 uv;
uniform sampler2D picture;
uniform vec2 size;
uniform vec4 crop;
uniform float flip;
uniform vec4 colour;
uniform float sharpen;
uniform int count;
uniform vec4 box[${MAX_FACES}];
uniform vec4 eyes[${MAX_FACES}];
uniform vec4 lips[${MAX_FACES}];
vec3 tap(vec2 p) {
    vec2 t = clamp(p / size, 0.0, 1.0);
    if (flip > 0.5) t.x = 1.0 - t.x;
    return texture2D(picture, crop.xy + t * crop.zw).rgb;
}
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float oval(vec2 p, vec2 at, vec2 axis, vec2 radius, float solid) {
    vec2 d = p - at;
    return 1.0 - smoothstep(solid, 1.0, length(vec2(dot(d, axis), dot(d, vec2(-axis.y, axis.x))) / max(radius, vec2(1.0))));
}`;

// lips[i]: mouth x, y, jaw open, how much of the effect shows.
const WARPS = {
    0: 'vec2 warp(vec2 p) { return p; }',
    // BugEyesWarp.sourceLocal(forLocal:), line for line.
    2: `
uniform vec4 frame[${MAX_FACES}];
uniform vec4 knots[${MAX_FACES}];
uniform vec4 values[${MAX_FACES}];
uniform vec4 tangents[${MAX_FACES}];
uniform vec4 mouth[${MAX_FACES}];
uniform vec4 bumps[${MAX_FACES}];
uniform vec4 axes[${MAX_FACES}];
float profile(float y, vec4 k, vec4 f, vec4 m) {
    if (y >= k.x || y <= k.w) return y;
    float k0 = k.x, k1 = k.y, f0 = f.x, f1 = f.y, m0 = m.x, m1 = m.y;
    if (y < k.y) { k0 = k.y; k1 = k.z; f0 = f.y; f1 = f.z; m0 = m.y; m1 = m.z; }
    if (y < k.z) { k0 = k.z; k1 = k.w; f0 = f.z; f1 = f.w; m0 = m.z; m1 = m.w; }
    float h = k1 - k0, t = (y - k0) / h, t2 = t * t, t3 = t2 * t;
    return (2.0 * t3 - 3.0 * t2 + 1.0) * f0 + (t3 - 2.0 * t2 + t) * h * m0 + (-2.0 * t3 + 3.0 * t2) * f1 + (t3 - t2) * h * m1;
}
vec2 warp(vec2 p) {
    for (int i = 0; i < ${MAX_FACES}; i++) {
        if (i >= count) break;
        vec2 origin = axes[i].xy, axis = axes[i].zw, up = vec2(axis.y, -axis.x);
        float unit = frame[i].x;
        float across = dot(p - origin, axis) / unit, height = dot(p - origin, up) / unit;
        for (int e = 0; e < 2; e++) {
            float centre = e == 0 ? bumps[i].x : bumps[i].y;
            float du = across - centre, r2 = (du * du) / (bumps[i].z * bumps[i].z) + (height * height) / (bumps[i].w * bumps[i].w);
            if (r2 < 1.0) {
                float s = 1.0 - frame[i].w * (1.0 - r2 * r2) * (1.0 - r2 * r2);
                across = centre + du * s; height *= s;
            }
        }
        float du = across - mouth[i].x, dv = height - mouth[i].y;
        float r2 = (du * du) / (mouth[i].z * mouth[i].z) + (dv * dv) / (mouth[i].w * mouth[i].w);
        if (r2 < 1.0) {
            float s = 1.0 - frame[i].z * (1.0 - r2) * (1.0 - r2);
            across = mouth[i].x + du * s; height = mouth[i].y + dv * s;
        }
        float weight = 1.0 - smoothstep(1.0, 2.0, abs(across - mouth[i].x * 0.5));
        height += weight * (profile(height, knots[i], values[i], tangents[i]) - height);
        p = mix(p, origin + (axis * across + up * height) * unit, frame[i].y);
    }
    return p;
}`,
    // Fuller cheeks, inside the pig's face opening.
    3: `
vec2 warp(vec2 p) {
    for (int i = 0; i < ${MAX_FACES}; i++) {
        if (i >= count) break;
        vec4 b = box[i];
        for (int side = 0; side < 2; side++) {
            vec2 at = b.xy + b.zw * vec2(side == 0 ? 0.2 : 0.8, 0.61);
            vec2 d = p - at;
            float r = length(d) / (b.z * 0.46);
            if (r < 1.0) p = at + d * (1.0 - 0.15 * lips[i].w * (1.0 - r * r) * (1.0 - r * r));
        }
    }
    return p;
}`,
    // A longer chin and a wider, squarer jaw, faded out around it.
    4: `
vec2 warp(vec2 p) {
    for (int i = 0; i < ${MAX_FACES}; i++) {
        if (i >= count) break;
        vec4 b = box[i];
        vec2 jaw = b.xy + b.zw * vec2(0.5, 0.75);
        vec2 d = p - jaw;
        float stretch = max(0.72, b.w / b.z * 0.68);
        float inside = (1.0 - smoothstep(0.34, 0.74, length(vec2(d.x, d.y / stretch)) / b.z)) * lips[i].w;
        float anchor = b.y + b.w * 0.48;
        float below = max(0.0, p.y - anchor);
        float square = smoothstep(0.0, 0.3, below / b.w);
        p.y -= below * (1.0 - 1.0 / 1.16) * inside;
        p.x -= d.x * 0.13 * inside * square;
    }
    return p;
}`,
};

// CameraSkinPass: the face's oval without the eyes and lips, evened out where
// neighbours are nearly the same colour, so edges and hair stay sharp.
const SKIN = `
vec3 finish(vec2 p) {
    vec3 c = tap(p);
    float mask = 0.0, reach = 0.0;
    for (int i = 0; i < ${MAX_FACES}; i++) {
        if (i >= count) break;
        vec4 b = box[i];
        vec2 a = eyes[i].xy, z = eyes[i].zw;
        float d = distance(a, z);
        vec2 axis = d > 1.0 ? (z - a) / d : vec2(1.0, 0.0);
        vec2 up = vec2(axis.y, -axis.x);
        float m = oval(p, b.xy + b.zw * vec2(0.5, 0.46), axis, b.zw * vec2(0.44, 0.53), 0.55);
        if (m <= 0.0) continue;
        vec2 eye = vec2(0.52, 0.46) * d;
        m *= 1.0 - max(oval(p, a + up * 0.12 * d, axis, eye, 0.72), oval(p, z + up * 0.12 * d, axis, eye, 0.72));
        m *= 1.0 - oval(p, lips[i].xy, axis, vec2(0.68, 0.34 + 0.3 * lips[i].z) * d, 0.6);
        m *= lips[i].w;
        if (m > mask) { mask = m; reach = b.z * 0.022; }
    }
    mask *= smoothstep(-0.02, 0.05, c.r - c.b);
    if (mask < 0.01) return c;
    vec3 sum = c; float total = 1.0;
    for (int k = 0; k < 16; k++) {
        float angle = float(k) * 2.39996, r = reach * sqrt((float(k) + 0.6) / 16.0);
        vec3 s = tap(p + vec2(cos(angle), sin(angle)) * r);
        vec3 gap = s - c;
        float w = exp(-dot(gap, gap) * 90.0);
        sum += s * w; total += w;
    }
    return mix(c, sum / total, 0.62 * mask);
}`;
const PLAIN = `
vec3 finish(vec2 p) {
    vec2 at = warp(p);
    vec3 c = tap(at);
    if (sharpen > 0.0) {
        vec2 s = vec2(size.x / 480.0, 0.0);
        c += (c - (tap(at + s) + tap(at - s) + tap(at + s.yx) + tap(at - s.yx)) * 0.25) * sharpen;
    }
    return c;
}`;
const TAIL = `
void main() {
    vec3 c = finish(uv * size);
    c = (mix(vec3(luma(c)), c, colour.x) - 0.5) * colour.y + 0.5 + colour.z;
    c *= 1.0 - colour.w * smoothstep(0.35, 1.05, length((uv - 0.5) * vec2(1.15, 1.35)) * 1.3);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

/** BugEyesWarp.init for one face, y down. Null without a usable pair of eyes. */
export function bugEyesUniforms(face) {
    const { leftEye, rightEye, mouth, rect } = face;
    if (!leftEye || !rightEye) return null;
    const [a, b] = [leftEye, rightEye].sort((p, q) => p.x - q.x);
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    if (span <= 2 || span >= rect.width * 1.2) return null;
    let axis = { x: (b.x - a.x) / span, y: (b.y - a.y) / span };
    const origin = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const unit = Math.max(span, rect.width * 0.36);
    let mouthAcross = 0, mouthSource = -1.1;
    if (mouth) {
        const dx = mouth.x - origin.x, dy = mouth.y - origin.y;
        // The mouth is below the eyes; a head past sideways turns the frame round.
        if (dx * axis.y - dy * axis.x > 0) axis = { x: -axis.x, y: -axis.y };
        mouthAcross = (dx * axis.x + dy * axis.y) / unit;
        mouthSource = (dx * axis.y - dy * axis.x) / unit;
    }
    mouthAcross = clamp(mouthAcross, -0.45, 0.45);
    mouthSource = clamp(mouthSource, -1.6, -0.75);
    const mouthOutput = mouthSource * 0.72, chin = mouthSource - 0.85, chinOutput = chin - 0.62, tail = chinOutput - 3.5;
    const knots = [-0.30, mouthOutput, chinOutput, tail], values = [-0.30, mouthSource, chin, tail];
    const jaw = clamp(face.jawOpen || 0, 0, 1), half = span / 2 / unit;
    return {
        axes: [origin.x, origin.y, axis.x, axis.y],
        frame: [unit, clamp(face.presence ?? 1, 0, 1), 0.50, 0.65 + 0.07 * jaw],
        knots, values, tangents: monotoneTangents(knots, values),
        mouth: [mouthAcross, mouthOutput, 0.651, 0.34 + 0.28 * jaw],
        bumps: [-half, half, 0.62 * half * 2, 0.56 * half * 2],
    };
}

/** BugEyesProfile: tangents that keep the height curve strictly increasing, so the face never folds. */
export function monotoneTangents(knots, values) {
    const secants = [0, 1, 2].map(i => (values[i + 1] - values[i]) / (knots[i + 1] - knots[i]));
    const tangents = [1, 0, 0, 1];
    for (const i of [1, 2]) {
        const h0 = knots[i] - knots[i - 1], h1 = knots[i + 1] - knots[i];
        tangents[i] = 3 * (h0 + h1) / ((2 * h1 + h0) / secants[i - 1] + (h1 + 2 * h0) / secants[i]);
    }
    for (const i of [0, 1, 2]) {
        const alpha = tangents[i] / secants[i], beta = tangents[i + 1] / secants[i], radius = alpha * alpha + beta * beta;
        if (radius <= 9) continue;
        const tau = 3 / Math.sqrt(radius);
        if (i > 0) tangents[i] = tau * alpha * secants[i];
        if (i < 2) tangents[i + 1] = tau * beta * secants[i];
    }
    return tangents;
}

const CONTEXT = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };

/** Null where the browser has no WebGL. `gpuOnly`: null too where it would be drawn by the CPU. */
export function createPictureEffects({ gpuOnly = false } = {}) {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { ...CONTEXT, failIfMajorPerformanceCaveat: gpuOnly });
    if (!gl || gl.isContextLost()) return null;
    let lost = false;
    canvas.addEventListener('webglcontextlost', () => { lost = true; });
    // The browser's own flag, set before the event arrives: asking it does not wait for the graphics chip.
    const isLost = () => lost || (lost = gl.isContextLost());
    // Reads every error held so far. Each read waits for the graphics chip: never for the preview.
    function takeErrors() {
        let found = false;
        for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) found = true;
        return found;
    }
    const programs = new Map();
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    // One triangle over the whole picture.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    function program(mode) {
        if (programs.has(mode)) return programs.get(mode);
        const made = gl.createProgram();
        const source = HEAD + (mode === 1 ? SKIN : WARPS[mode] + PLAIN) + TAIL;
        for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]]) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, text);
            gl.compileShader(shader);
            gl.attachShader(made, shader);
        }
        gl.bindAttribLocation(made, 0, 'at');
        gl.linkProgram(made);
        const entry = gl.getProgramParameter(made, gl.LINK_STATUS) ? { made, at: new Map() } : null;
        if (!entry && !lost) console.warn('Camera effect did not start', [...gl.getAttachedShaders(made)].map(shader => gl.getShaderInfoLog(shader)).join(' '));
        programs.set(mode, entry);
        return entry;
    }

    return {
        canvas,
        /** The drawing context is gone for good: build new effects. */
        get lost() { return isLost(); },
        /**
         * Draws `source` (a video or a canvas) with the effect, `width` x `height`.
         * `crop` is the part of it shown, 0 to 1, from the top left.
         * `check`: for a picture that is kept, also asks the graphics chip
         * whether it worked (running out of memory does not throw).
         * Returns the canvas, or null when it could not be drawn.
         */
        draw(kind, source, width, height, { crop = { x: 0, y: 0, width: 1, height: 1 }, mirrored = false, faces = [], check = false } = {}) {
            const recipe = RECIPES[kind], entry = recipe && !isLost() && program(recipe.mode);
            if (!entry) return null;
            // Whatever the preview left behind is not this picture's.
            if (check) takeErrors();
            if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
            gl.viewport(0, 0, width, height);
            gl.useProgram(entry.made);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
            try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source); } catch (_) { return null; }
            const at = name => {
                if (!entry.at.has(name)) entry.at.set(name, gl.getUniformLocation(entry.made, name));
                return entry.at.get(name);
            };
            const list = (name, rows) => gl.uniform4fv(at(`${name}[0]`), rows.flat());
            gl.uniform2f(at('size'), width, height);
            gl.uniform4f(at('crop'), crop.x, crop.y, crop.width, crop.height);
            gl.uniform1f(at('flip'), mirrored ? 1 : 0);
            gl.uniform4fv(at('colour'), recipe.colour);
            gl.uniform1f(at('sharpen'), recipe.sharpen);
            let shown = faces.slice(0, MAX_FACES);
            if (recipe.mode === 2) {
                const warps = shown.map(bugEyesUniforms).filter(Boolean);
                shown = warps;
                if (warps.length) for (const name of ['axes', 'frame', 'knots', 'values', 'tangents', 'mouth', 'bumps']) list(name, warps.map(warp => warp[name]));
            } else if (shown.length && recipe.mode) {
                list('box', shown.map(({ rect }) => [rect.x, rect.y, rect.width, rect.height]));
                list('eyes', shown.map(({ rect, leftEye, rightEye }) => {
                    const [a, b] = leftEye && rightEye ? [leftEye, rightEye].sort((p, q) => p.x - q.x)
                        : [{ x: rect.x + rect.width * 0.3, y: rect.y + rect.height * 0.36 }, { x: rect.x + rect.width * 0.7, y: rect.y + rect.height * 0.36 }];
                    return [a.x, a.y, b.x, b.y];
                }));
                list('lips', shown.map(({ rect, mouth, jawOpen, presence }) => {
                    const lip = mouth ?? { x: mid(rect).x, y: rect.y + rect.height * 0.76 };
                    return [lip.x, lip.y, jawOpen || 0, presence ?? 1];
                }));
            }
            gl.uniform1i(at('count'), shown.length);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            // Short of memory, the browser may also hand out a smaller canvas than asked.
            if (check && (takeErrors() || gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)) return null;
            return isLost() ? null : canvas;
        },
        /** Waits for the graphics chip, so a test can time the drawing itself. */
        finish() { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
        destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    };
}
