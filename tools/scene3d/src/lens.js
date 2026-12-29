/*
 * The finished picture (post processing): contact shading (ambient occlusion), depth of field, sea mist by height, glow of
 * bright things (bloom), light shafts from the sun, colours for the hour (color grading), a soft dark edge.
 * The glow and the shafts are worked out on a picture of a quarter of the size, so they stay cheap.
 */
import * as THREE from 'three';

const V2 = () => new THREE.Vector2(), VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const DIST = 'float dist(vec2 u){ float z = texture2D(tDepth, u).x * 2. - 1.; return 2. * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }';

export function createLens(camera) {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const small = () => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false }), A = small(), B = small();
  const flat = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms, vertexShader: VS, fragmentShader });
  const eye = { tDepth: { value: rt.depthTexture }, uNear: { value: camera.near }, uFar: { value: camera.far } };
  // 1. what is brighter than white; alpha: open sky near the sun, for the shafts
  const bright = flat({ tColor: { value: rt.texture }, uSun: { value: V2() }, uAspect: { value: 1 }, uPx: { value: V2() }, ...eye },
    `uniform sampler2D tColor, tDepth; uniform vec2 uSun, uPx; uniform float uAspect, uNear, uFar; varying vec2 vUv; ${DIST}
     void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += min(texture2D(tColor, vUv + (vec2(mod(float(i), 2.), floor(float(i) / 2.)) - .5) * 2. * uPx).rgb, vec3(4.)) * .25;
       float m = max(c.r, max(c.g, c.b)), k = max(m - 1.02, 0.); vec2 d = (vUv - uSun) * vec2(uAspect, 1.);
       gl_FragColor = vec4(c * k / max(m, .001), step(50., dist(vUv)) * smoothstep(.75, .0, length(d))); }`);
  // 2. sideways blur, and the shafts: the open sky smeared away from the sun
  const side = flat({ tA: { value: A.texture }, uPx: { value: V2() }, uSun: { value: V2() } },
    `uniform sampler2D tA; uniform vec2 uPx, uSun; varying vec2 vUv;
     void main(){ vec3 c = vec3(0.); float w = 0.; for (int i = -5; i <= 5; i++) { float k = exp(-float(i * i) * .085); c += texture2D(tA, vUv + vec2(float(i) * 1.5 * uPx.x, 0.)).rgb * k; w += k; }
       float r = 0.; vec2 s = (uSun - vUv) / 18.; float len = min(1., .5 / max(length(uSun - vUv), .001)); for (int i = 0; i < 18; i++) r += texture2D(tA, vUv + s * len * (float(i) + .5)).a;
       gl_FragColor = vec4(c / w, r / 18.); }`);
  // 3. up and down
  const down = flat({ tA: { value: B.texture }, uPx: { value: V2() } },
    `uniform sampler2D tA; uniform vec2 uPx; varying vec2 vUv;
     void main(){ vec4 c = vec4(0.); float w = 0.; for (int i = -5; i <= 5; i++) { float k = exp(-float(i * i) * .085); c += texture2D(tA, vUv + vec2(0., float(i) * 1.5 * uPx.y)) * k; w += k; } gl_FragColor = c / w; }`);
  const mat = flat({
    tColor: { value: rt.texture }, tGlow: { value: A.texture }, uPx: { value: V2() }, uFocus: { value: 6 }, uMax: { value: 0 }, ...eye,
    uAO: { value: 0 }, uProj: { value: 1 }, uGlowK: { value: 0 }, uRayK: { value: 0 }, uRayC: { value: new THREE.Color() }, uGain: { value: new THREE.Color('#fff') }, uSat: { value: 1 },
    uMist: { value: 0 }, uMistC: { value: new THREE.Color() }, uInv: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uTime: { value: 0 }
  }, `uniform sampler2D tColor, tDepth, tGlow; uniform vec2 uPx; uniform float uFocus, uMax, uNear, uFar, uAO, uProj, uGlowK, uRayK, uSat, uMist, uTime; uniform vec3 uRayC, uGain, uMistC, uEye; uniform mat4 uInv; varying vec2 vUv; ${DIST}
      float coc(float d){ float k = abs(d - uFocus) - .9; return clamp(k / d * 1.5, 0., 1.) * uMax * step(d, 52.); }
      float crease(vec2 u, float d0, vec2 o){ float a = d0 - dist(u + o), b = d0 - dist(u - o), k = (a + b) * .5; return smoothstep(.008, .09, k) * step(abs(a), .42) * step(abs(b), .42); }
      void main(){
        float d0 = dist(vUv), c0 = coc(d0); vec3 sum = texture2D(tColor, vUv).rgb; float w = 1.;
        if (uMax > 0.) for (int i = 1; i < 28; i++) {
          float r = sqrt(float(i) / 28.) * uMax, a = float(i) * 2.399963; vec2 u = vUv + vec2(cos(a), sin(a)) * r * uPx;
          float d = dist(u), c = coc(d); if (d > d0) c = min(c, c0 * 1.5); // a sharp thing in front keeps its edge
          float k = smoothstep(r - 1., r + 1., c); sum += min(texture2D(tColor, u).rgb, vec3(3.)) * k; w += k;
        }
        vec3 col = sum / w;
        if (uAO > 0. && d0 < 14.) { // dark where two surfaces meet; a pair of points left and right cancels a slope
          float o = 0.; for (int i = 0; i < 6; i++) { float a = float(i) * .5236, r = (i % 2 == 0 ? .16 : .08) * uProj / d0; o += crease(vUv, d0, vec2(cos(a) * uPx.x / uPx.y, sin(a)) * r); }
          col *= 1. - uAO * o / 6.;
        }
        if (uMist > 0.) { // thin mist that lies on the water, thicker far away, drifting slowly
          vec4 q = uInv * vec4(vUv * 2. - 1., .5, 1.); vec3 dir = normalize(q.xyz / q.w - uEye); vec3 p = uEye + dir * min(d0, 46.);
          float drift = .82 + .18 * sin(p.x * .35 + uTime * .12 + sin(p.x * .13 - uTime * .07) * 2.);
          col = mix(col, uMistC, uMist * smoothstep(9., 34., d0) * exp(-max(p.y, 0.) * 1.1) * drift);
        }
        if (uGlowK > 0.) { vec4 g = texture2D(tGlow, vUv); col += g.rgb * uGlowK + uRayC * g.a * uRayK; }
        col *= uGain; col = max(mix(vec3(dot(col, vec3(.2126, .7152, .0722))), col, uSat), 0.);
        col *= 1. - .16 * smoothstep(.35, .78, length(vUv - .5));
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`);
  mat.toneMapped = true;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sunAt = new THREE.Vector4(), U = mat.uniforms;
  const pass = (renderer, m, to) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(scene, cam); };
  return {
    rt, mat, fx: { glow: true, ao: true },
    setSize(x, y) {
      rt.setSize(x, y); U.uPx.value.set(1 / x, 1 / y); bright.uniforms.uPx.value.set(1 / x, 1 / y); bright.uniforms.uAspect.value = x / y;
      const a = Math.max(2, Math.ceil(x / 4)), b = Math.max(2, Math.ceil(y / 4)); A.setSize(a, b); B.setSize(a, b); side.uniforms.uPx.value.set(1 / a, 1 / b); down.uniforms.uPx.value.set(1 / a, 1 / b);
    },
    /** o: { time, sunDir, rays, ao, glow } */
    draw(renderer, o) {
      U.uAO.value = this.fx.ao ? o.ao : 0; U.uProj.value = 0.5 / Math.tan(camera.fov * Math.PI / 360); U.uTime.value = o.time;
      U.uEye.value.setFromMatrixPosition(camera.matrixWorld); U.uInv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      U.uGlowK.value = this.fx.glow ? o.glow : 0;
      if (this.fx.glow) {
        const d = o.sunDir; sunAt.set(d.x, d.y, d.z, 0).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
        const x = sunAt.x / sunAt.w * 0.5 + 0.5, y = sunAt.y / sunAt.w * 0.5 + 0.5, off = Math.max(0, Math.abs(x - 0.5) - 0.5, Math.abs(y - 0.5) - 0.5), front = sunAt.w > 0.05;
        U.uRayK.value = front ? o.rays * Math.max(0, 1 - off / 0.5) : 0;
        for (const m of [bright, side]) m.uniforms.uSun.value.set(front ? x : 9, front ? y : 9);
        pass(renderer, bright, A); pass(renderer, side, B); pass(renderer, down, A);
      }
      pass(renderer, mat, null);
    },
    dispose() { rt.dispose(); A.dispose(); B.dispose(); }
  };
}
