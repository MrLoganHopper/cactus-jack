// Lens softness: blends in a small 5-tap blur so edges and lines lose their CG crispness,
// like a soft lens in damp air. Runs in HDR right after the atmosphere pass.
import { Effect, EffectAttribute } from 'postprocessing';
import { Uniform } from 'three';

const fragment = /* glsl */ `
uniform float uSoft;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 t = texelSize * 1.25;
  vec3 ring = texture2D(inputBuffer, uv + vec2(t.x, 0.0)).rgb
            + texture2D(inputBuffer, uv - vec2(t.x, 0.0)).rgb
            + texture2D(inputBuffer, uv + vec2(0.0, t.y)).rgb
            + texture2D(inputBuffer, uv - vec2(0.0, t.y)).rgb;
  vec3 blur = (inputColor.rgb * 2.0 + ring) / 6.0;
  outputColor = vec4(mix(inputColor.rgb, blur, uSoft), inputColor.a);
}
`;

export class SoftnessEffect extends Effect {
  constructor() {
    super('SoftnessEffect', fragment, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([['uSoft', new Uniform(0)]]),
    });
  }
  set(amount: number) {
    this.uniforms.get('uSoft')!.value = amount;
  }
}
