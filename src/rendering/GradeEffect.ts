// Single display transform + look grade. Exactly one tone-mapping stage lives here
// (the composer forces renderer tone mapping off). Grading happens in a display-referred
// (gamma 2.2) domain after tone mapping; output is converted back to linear so the
// composer's final sRGB encode is correct.
import { Effect } from 'postprocessing';
import { Color, ShaderChunk, Uniform, Vector3 } from 'three';
import type { Config, ToneMapMode } from '../config/types';

const TONEMAP_FUNCS = ShaderChunk.tonemapping_pars_fragment.replace(
  'uniform float toneMappingExposure;',
  'const float toneMappingExposure = 1.0;',
);

const fragment = /* glsl */ `
${TONEMAP_FUNCS}
uniform float uExposure;
uniform float uToneMode;
uniform float uGraded;
uniform float uContrast;
uniform float uSaturation;
uniform float uLift;
uniform float uGamma;
uniform float uGain;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uTintAmount;

vec3 gradeToneMap(vec3 c) {
  if (uToneMode < 0.5) return ACESFilmicToneMapping(c);
  if (uToneMode < 1.5) return AgXToneMapping(c);
  if (uToneMode < 2.5) return NeutralToneMapping(c);
  if (uToneMode < 3.5) return ReinhardToneMapping(c);
  return clamp(c, 0.0, 1.0);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = gradeToneMap(max(inputColor.rgb, 0.0) * uExposure);
  if (uGraded > 0.5) {
    vec3 d = pow(max(c, 0.0), vec3(1.0 / 2.2));
    // lift / gamma / gain
    d = d * uGain + uLift * (1.0 - d);
    d = pow(max(d, 0.0), vec3(1.0 / max(uGamma, 0.001)));
    // contrast as a power curve around a pivot: blacks stay at 0 instead of clipping
    const float pivot = 0.45;
    d = pivot * pow(max(d, 0.0) / pivot, vec3(uContrast));
    // saturation
    float luma = dot(d, vec3(0.2126, 0.7152, 0.0722));
    d = mix(vec3(luma), d, uSaturation);
    // split tone: cool shadows, warm highlights
    float lw = clamp(luma, 0.0, 1.0);
    vec3 tint = mix(uShadowTint, uHighlightTint, smoothstep(0.15, 0.75, lw));
    d = mix(d, d * tint, uTintAmount);
    c = pow(clamp(d, 0.0, 1.0), vec3(2.2));
  }
  outputColor = vec4(c, inputColor.a);
}
`;

const TONE_INDEX: Record<ToneMapMode, number> = { aces: 0, agx: 1, neutral: 2, reinhard: 3, linear: 4 };

export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', fragment, {
      uniforms: new Map<string, Uniform>([
        ['uExposure', new Uniform(1)],
        ['uToneMode', new Uniform(0)],
        ['uGraded', new Uniform(1)],
        ['uContrast', new Uniform(1)],
        ['uSaturation', new Uniform(1)],
        ['uLift', new Uniform(0)],
        ['uGamma', new Uniform(1)],
        ['uGain', new Uniform(1)],
        ['uShadowTint', new Uniform(new Vector3(0.5, 0.5, 0.5))],
        ['uHighlightTint', new Uniform(new Vector3(0.5, 0.5, 0.5))],
        ['uTintAmount', new Uniform(0)],
      ]),
    });
  }

  apply(post: Config['post'], exposureOffsetStops: number) {
    const u = this.uniforms;
    u.get('uExposure')!.value = post.exposure * Math.pow(2, exposureOffsetStops);
    u.get('uToneMode')!.value = TONE_INDEX[post.toneMapping];
    u.get('uGraded')!.value = post.graded ? 1 : 0;
    u.get('uContrast')!.value = post.contrast;
    u.get('uSaturation')!.value = post.saturation;
    u.get('uLift')!.value = post.lift;
    u.get('uGamma')!.value = post.gamma;
    u.get('uGain')!.value = post.gain;
    const st = new Color(post.shadowTint);
    const ht = new Color(post.highlightTint);
    // tints are authored as display colors; any neutral grey = no shift
    st.convertLinearToSRGB();
    ht.convertLinearToSRGB();
    // keep only the hue/chroma of the tint: normalize to unit luminance
    const norm = (c: Color) => {
      const l = Math.max(0.05, 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
      return [c.r / l, c.g / l, c.b / l] as const;
    };
    (u.get('uShadowTint')!.value as Vector3).set(...norm(st));
    (u.get('uHighlightTint')!.value as Vector3).set(...norm(ht));
    u.get('uTintAmount')!.value = post.tintAmount;
  }
}
