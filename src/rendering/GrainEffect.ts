// Display-space film grain applied after tone mapping. Time can be frozen for
// deterministic captures (final hold / Studio freeze).
import { Effect } from 'postprocessing';
import { Uniform } from 'three';

const fragment = /* glsl */ `
uniform float uGrainTime;
uniform float uGrainAmount;
uniform float uGrainSize;
uniform float uGrainLuma;

float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = uv * resolution / max(uGrainSize, 0.5);
  float frame = floor(uGrainTime);
  vec2 o = vec2(gHash(vec2(frame, 1.7)), gHash(vec2(3.1, frame))) * 917.0;
  // two octaves, roughly gaussian distribution centered on 0
  float n = (gNoise(px + o) + gNoise(px * 1.93 + o.yx) + gHash(px + o * 1.3)) / 3.0 - 0.5;
  vec3 d = pow(max(inputColor.rgb, 0.0), vec3(1.0 / 2.2));
  float luma = dot(d, vec3(0.2126, 0.7152, 0.0722));
  // film grain reads strongest in the shadows-to-mids, weaker in highlights
  float response = mix(1.0, (1.0 - luma) * 1.4 + 0.15, uGrainLuma);
  d += n * uGrainAmount * 0.28 * response;
  outputColor = vec4(pow(max(d, 0.0), vec3(2.2)), inputColor.a);
}
`;

export class GrainEffect extends Effect {
  speed = 24;
  frozen = false;
  constructor() {
    super('GrainEffect', fragment, {
      uniforms: new Map<string, Uniform>([
        ['uGrainTime', new Uniform(0)],
        ['uGrainAmount', new Uniform(0.3)],
        ['uGrainSize', new Uniform(1.5)],
        ['uGrainLuma', new Uniform(0.6)],
      ]),
    });
  }
  update(_r: unknown, _i: unknown, deltaTime?: number) {
    if (this.frozen) return;
    const u = this.uniforms.get('uGrainTime')!;
    u.value = (u.value as number) + (deltaTime ?? 1 / 60) * this.speed;
    if ((u.value as number) > 1e5) u.value = 0;
  }
  set(amount: number, size: number, luma: number, speed: number) {
    this.uniforms.get('uGrainAmount')!.value = amount;
    this.uniforms.get('uGrainSize')!.value = size;
    this.uniforms.get('uGrainLuma')!.value = luma;
    this.speed = speed;
  }
}
