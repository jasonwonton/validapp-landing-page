import"./chunk-3ANLFJ5F.js";var z=(a,c,t)=>Math.min(t,Math.max(c,a)),C=a=>({x:a.x+a.width/2,y:a.y+a.height/2}),M=Object.freeze({skin:{mode:1,colour:[1,1,0,0],sharpen:0},bugEyes:{mode:2,colour:[1,1,0,0],sharpen:0},johnPork:{mode:3,colour:[1,1,0,0],sharpen:0},gigaChad:{mode:4,colour:[.12,1.24,-.018,.24],sharpen:.6},tung:{mode:0,colour:[.96,1.06,-.008,.09],sharpen:0}}),F="attribute vec2 at; varying vec2 uv; void main() { uv = vec2(at.x, 1.0 - at.y) * vec2(.5, .5) + vec2(.5, 0.0); gl_Position = vec4(at, 0.0, 1.0); }",X=`
precision highp float;
varying vec2 uv;
uniform sampler2D picture;
uniform vec2 size;
uniform vec4 crop;
uniform float flip;
uniform vec4 colour;
uniform float sharpen;
uniform int count;
uniform vec4 box[4];
uniform vec4 eyes[4];
uniform vec4 lips[4];
vec3 tap(vec2 p) {
    vec2 t = clamp(p / size, 0.0, 1.0);
    if (flip > 0.5) t.x = 1.0 - t.x;
    return texture2D(picture, crop.xy + t * crop.zw).rgb;
}
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float oval(vec2 p, vec2 at, vec2 axis, vec2 radius, float solid) {
    vec2 d = p - at;
    return 1.0 - smoothstep(solid, 1.0, length(vec2(dot(d, axis), dot(d, vec2(-axis.y, axis.x))) / max(radius, vec2(1.0))));
}`,P={0:"vec2 warp(vec2 p) { return p; }",2:`
uniform vec4 frame[4];
uniform vec4 knots[4];
uniform vec4 values[4];
uniform vec4 tangents[4];
uniform vec4 mouth[4];
uniform vec4 bumps[4];
uniform vec4 axes[4];
float profile(float y, vec4 k, vec4 f, vec4 m) {
    if (y >= k.x || y <= k.w) return y;
    float k0 = k.x, k1 = k.y, f0 = f.x, f1 = f.y, m0 = m.x, m1 = m.y;
    if (y < k.y) { k0 = k.y; k1 = k.z; f0 = f.y; f1 = f.z; m0 = m.y; m1 = m.z; }
    if (y < k.z) { k0 = k.z; k1 = k.w; f0 = f.z; f1 = f.w; m0 = m.z; m1 = m.w; }
    float h = k1 - k0, t = (y - k0) / h, t2 = t * t, t3 = t2 * t;
    return (2.0 * t3 - 3.0 * t2 + 1.0) * f0 + (t3 - 2.0 * t2 + t) * h * m0 + (-2.0 * t3 + 3.0 * t2) * f1 + (t3 - t2) * h * m1;
}
vec2 warp(vec2 p) {
    for (int i = 0; i < 4; i++) {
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
}`,3:`
vec2 warp(vec2 p) {
    for (int i = 0; i < 4; i++) {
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
}`,4:`
vec2 warp(vec2 p) {
    for (int i = 0; i < 4; i++) {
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
}`},L=`
vec3 finish(vec2 p) {
    vec3 c = tap(p);
    float mask = 0.0, reach = 0.0;
    for (int i = 0; i < 4; i++) {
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
}`,I=`
vec3 finish(vec2 p) {
    vec2 at = warp(p);
    vec3 c = tap(at);
    if (sharpen > 0.0) {
        vec2 s = vec2(size.x / 480.0, 0.0);
        c += (c - (tap(at + s) + tap(at - s) + tap(at + s.yx) + tap(at - s.yx)) * 0.25) * sharpen;
    }
    return c;
}`,D=`
void main() {
    vec3 c = finish(uv * size);
    c = (mix(vec3(luma(c)), c, colour.x) - 0.5) * colour.y + 0.5 + colour.z;
    c *= 1.0 - colour.w * smoothstep(0.35, 1.05, length((uv - 0.5) * vec2(1.15, 1.35)) * 1.3);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;function U(a){let{leftEye:c,rightEye:t,mouth:l,rect:o}=a;if(!c||!t)return null;let[n,i]=[c,t].sort((m,e)=>m.x-e.x),h=Math.hypot(i.x-n.x,i.y-n.y);if(h<=2||h>=o.width*1.2)return null;let f={x:(i.x-n.x)/h,y:(i.y-n.y)/h},s={x:(n.x+i.x)/2,y:(n.y+i.y)/2},r=Math.max(h,o.width*.36),p=0,u=-1.1;if(l){let m=l.x-s.x,e=l.y-s.y;m*f.y-e*f.x>0&&(f={x:-f.x,y:-f.y}),p=(m*f.x+e*f.y)/r,u=(m*f.y-e*f.x)/r}p=z(p,-.45,.45),u=z(u,-1.6,-.75);let x=u*.72,w=u-.85,A=w-.62,_=A-3.5,d=[-.3,x,A,_],y=[-.3,u,w,_],v=z(a.jawOpen||0,0,1),g=h/2/r;return{axes:[s.x,s.y,f.x,f.y],frame:[r,z(a.presence??1,0,1),.5,.65+.07*v],knots:d,values:y,tangents:$(d,y),mouth:[p,x,.651,.34+.28*v],bumps:[-g,g,.62*g*2,.56*g*2]}}function $(a,c){let t=[0,1,2].map(o=>(c[o+1]-c[o])/(a[o+1]-a[o])),l=[1,0,0,1];for(let o of[1,2]){let n=a[o]-a[o-1],i=a[o+1]-a[o];l[o]=3*(n+i)/((2*i+n)/t[o-1]+(i+2*n)/t[o])}for(let o of[0,1,2]){let n=l[o]/t[o],i=l[o+1]/t[o],h=n*n+i*i;if(h<=9)continue;let f=3/Math.sqrt(h);o>0&&(l[o]=f*n*t[o]),o<2&&(l[o+1]=f*i*t[o])}return l}var B={alpha:!1,antialias:!1,depth:!1,stencil:!1,preserveDrawingBuffer:!1,powerPreference:"high-performance"};function N({gpuOnly:a=!1}={}){let c=document.createElement("canvas"),t=c.getContext("webgl",{...B,failIfMajorPerformanceCaveat:a});if(!t||t.isContextLost())return null;let l=!1;c.addEventListener("webglcontextlost",()=>{l=!0});let o=()=>l||(l=t.isContextLost());function n(){let s=!1;for(let r=0;r<8&&t.getError()!==t.NO_ERROR;r++)s=!0;return s}let i=new Map,h=t.createTexture();t.bindTexture(t.TEXTURE_2D,h);for(let[s,r]of[[t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE],[t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE],[t.TEXTURE_MIN_FILTER,t.LINEAR],[t.TEXTURE_MAG_FILTER,t.LINEAR]])t.texParameteri(t.TEXTURE_2D,s,r);t.bindBuffer(t.ARRAY_BUFFER,t.createBuffer()),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW);function f(s){if(i.has(s))return i.get(s);let r=t.createProgram(),p=X+(s===1?L:P[s]+I)+D;for(let[x,w]of[[t.VERTEX_SHADER,F],[t.FRAGMENT_SHADER,p]]){let A=t.createShader(x);t.shaderSource(A,w),t.compileShader(A),t.attachShader(r,A)}t.bindAttribLocation(r,0,"at"),t.linkProgram(r);let u=t.getProgramParameter(r,t.LINK_STATUS)?{made:r,at:new Map}:null;return!u&&!l&&console.warn("Camera effect did not start",[...t.getAttachedShaders(r)].map(x=>t.getShaderInfoLog(x)).join(" ")),i.set(s,u),u}return{canvas:c,get lost(){return o()},draw(s,r,p,u,{crop:x={x:0,y:0,width:1,height:1},mirrored:w=!1,faces:A=[],check:_=!1}={}){let d=M[s],y=d&&!o()&&f(d.mode);if(!y)return null;_&&n(),(c.width!==p||c.height!==u)&&(c.width=p,c.height=u),t.viewport(0,0,p,u),t.useProgram(y.made),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,0,0);try{t.texImage2D(t.TEXTURE_2D,0,t.RGB,t.RGB,t.UNSIGNED_BYTE,r)}catch{return null}let v=e=>(y.at.has(e)||y.at.set(e,t.getUniformLocation(y.made,e)),y.at.get(e)),g=(e,E)=>t.uniform4fv(v(`${e}[0]`),E.flat());t.uniform2f(v("size"),p,u),t.uniform4f(v("crop"),x.x,x.y,x.width,x.height),t.uniform1f(v("flip"),w?1:0),t.uniform4fv(v("colour"),d.colour),t.uniform1f(v("sharpen"),d.sharpen);let m=A.slice(0,4);if(d.mode===2){let e=m.map(U).filter(Boolean);if(m=e,e.length)for(let E of["axes","frame","knots","values","tangents","mouth","bumps"])g(E,e.map(b=>b[E]))}else m.length&&d.mode&&(g("box",m.map(({rect:e})=>[e.x,e.y,e.width,e.height])),g("eyes",m.map(({rect:e,leftEye:E,rightEye:b})=>{let[T,k]=E&&b?[E,b].sort((S,R)=>S.x-R.x):[{x:e.x+e.width*.3,y:e.y+e.height*.36},{x:e.x+e.width*.7,y:e.y+e.height*.36}];return[T.x,T.y,k.x,k.y]})),g("lips",m.map(({rect:e,mouth:E,jawOpen:b,presence:T})=>{let k=E??{x:C(e).x,y:e.y+e.height*.76};return[k.x,k.y,b||0,T??1]})));return t.uniform1i(v("count"),m.length),t.drawArrays(t.TRIANGLES,0,3),_&&(n()||t.drawingBufferWidth!==p||t.drawingBufferHeight!==u)||o()?null:c},finish(){t.readPixels(0,0,1,1,t.RGBA,t.UNSIGNED_BYTE,new Uint8Array(4))},destroy(){t.getExtension("WEBGL_lose_context")?.loseContext()}}}export{U as bugEyesUniforms,N as createPictureEffects,$ as monotoneTangents};
//# sourceMappingURL=chunk-BFEEEL2P.js.map
