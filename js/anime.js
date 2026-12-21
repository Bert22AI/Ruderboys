// Anime-Stil: strahlender Himmel mit gemalten Quellwolken, weiche Zwei-Ton-Schatten, feine farbige Umrisse.
// Alles hängt an ANIME.value (1 = Anime, 0 = natürlich), umschaltbar ohne Neuladen.
import * as THREE from 'three';

export const ANIME = { value: 1 };

// ---------- Licht in zwei Tönen ----------
const STEP = `uniform float anime;
float animeStep(float x) { return mix(x, 0.25 + 0.75 * smoothstep(0.16, 0.24, x), anime); }
`;
function patch(shader, chunk) {
  shader.uniforms.anime = ANIME;
  const lit = THREE.ShaderChunk[chunk].replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = animeStep( dotNL ) * directLight.color;');
  shader.fragmentShader = STEP + shader.fragmentShader.replace(`#include <${chunk}>`, lit);
}
THREE.MeshLambertMaterial.prototype.onBeforeCompile = (s) => patch(s, 'lights_lambert_pars_fragment');
THREE.MeshStandardMaterial.prototype.onBeforeCompile = (s) => patch(s, 'lights_physical_pars_fragment');

// ---------- Nachbearbeitung ----------
// Feine Umrisse in dunklerer Eigenfarbe (nicht schwarz), kräftige Farben, kühle Schatten, warmes Licht.
export class AnimePass {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 });
    this.rt.depthTexture = new THREE.DepthTexture(16, 16);
    this.mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, px: { value: new THREE.Vector2() }, width: { value: 1 }, near: { value: 0.1 }, far: { value: 1000 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `#include <packing>
        varying vec2 u; uniform sampler2D tColor, tDepth; uniform vec2 px; uniform float width, near, far;
        float D(vec2 o) { return -perspectiveDepthToViewZ(texture2D(tDepth, u + o * px).x, near, far); }
        void main() {
          vec3 c = texture2D(tColor, u).rgb;
          float w = width, m = D(vec2(0.0)), l = D(vec2(-w, 0.0)), r = D(vec2(w, 0.0)), t = D(vec2(0.0, w)), b = D(vec2(0.0, -w));
          float jump = (abs(l + r - 2.0 * m) + abs(t + b - 2.0 * m)) / m;
          float close = min(m, min(min(l, r), min(t, b)));
          float e = smoothstep(0.03, 0.09, jump) * (1.0 - smoothstep(40.0, 160.0, close));
          float g = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = max(mix(vec3(g), c, 1.35), 0.0);                       // leuchtende Farben
          c += vec3(-0.004, 0.004, 0.022) * (1.0 - smoothstep(0.0, 0.25, g)); // Schatten ins Bläuliche
          c *= mix(vec3(1.0), vec3(1.05, 1.02, 0.95), smoothstep(0.3, 1.2, g)); // Licht ins Warme
          c = mix(c, c * vec3(0.32, 0.28, 0.36), e * 0.85);          // Umriss: dunklere Eigenfarbe
          vec2 q = u - 0.5; c *= 1.0 - dot(q, q) * 0.35;             // leichte Abdunklung am Rand
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.scene = new THREE.Scene(); this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.size = new THREE.Vector2();
  }
  render(renderer, scene, camera) {
    renderer.getDrawingBufferSize(this.size);
    if (this.rt.width !== this.size.x || this.rt.height !== this.size.y) this.rt.setSize(this.size.x, this.size.y);
    const u = this.mat.uniforms;
    u.px.value.set(1 / this.size.x, 1 / this.size.y); u.width.value = Math.max(1, renderer.getPixelRatio());
    u.near.value = camera.near; u.far.value = camera.far;
    renderer.setRenderTarget(this.rt); renderer.render(scene, camera);
    renderer.setRenderTarget(null); renderer.render(this.scene, this.cam);
  }
}
