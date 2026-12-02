// Heavy atmosphere, computed from the depth buffer in HDR before bloom and grading:
//  - exponential fog with extra density hugging the ground (analytic height integral),
//  - fog lit by the headlights (in-scatter brightening along the car's forward axis),
//  - glowing halos around nearby lamps (closest-approach of each view ray to the lamp).
// The sky is just "infinitely far", so it resolves to the same fog: no seam at the horizon.
// Near things (cabin, nearby piers) stay dark against a lighter haze, as in fog photography.
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { Color, Matrix3, Matrix4, Uniform, Vector3 } from 'three';

export const MAX_GLOW_LAMPS = 16;

const fragment = /* glsl */ `
uniform vec3 uCamPos;
uniform mat4 uProjInv;
uniform mat3 uCamRot;
uniform vec3 uFogColor;
uniform float uDensity;
uniform float uHeightDensity;
uniform float uHeightFalloff;
uniform float uGroundY;
uniform vec3 uCarFwd;
uniform vec3 uBeamColor;
uniform float uBeam;
uniform float uBeamRange;
uniform vec3 uLampColor;
uniform float uLampGlow;
uniform float uLampSize;
uniform vec4 uLamps[${MAX_GLOW_LAMPS}];
uniform float uLampCount;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec4 vp = uProjInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 viewPos = vp.xyz / vp.w;
  float dist = length(viewPos);
  vec3 dir = uCamRot * (viewPos / max(dist, 1e-4));
  vec3 P = uCamPos + dir * dist;

  // optical depth: constant part + ground-hugging layer, integrated along the ray
  float h0 = max(uCamPos.y - uGroundY, 0.0);
  float h1 = max(P.y - uGroundY, 0.0);
  float e0 = exp(-h0 / uHeightFalloff);
  float e1 = exp(-h1 / uHeightFalloff);
  float dh = h1 - h0;
  float avgLayer = abs(dh) > 0.01 ? uHeightFalloff * (e0 - e1) / dh : e0;
  float tau = dist * (uDensity + uHeightDensity * avgLayer);
  float T = exp(-tau);

  // headlights light the fog ahead of the car
  float ahead = pow(max(dot(dir, uCarFwd), 0.0), 6.0);
  float beamLen = min(dist, uBeamRange);
  vec3 scatter = uBeamColor * uBeam * ahead * (1.0 - exp(-beamLen * (uDensity + uHeightDensity * 0.5) * 2.0));

  vec3 fogged = inputColor.rgb * T + (uFogColor + scatter) * (1.0 - T);

  // lamp halos: brightest where the ray passes closest to the lamp, dimmed by fog in front of it
  vec3 glow = vec3(0.0);
  for (int i = 0; i < ${MAX_GLOW_LAMPS}; i++) {
    if (float(i) >= uLampCount) break;
    vec4 L = uLamps[i];
    vec3 toL = L.xyz - uCamPos;
    float tc = dot(toL, dir);
    float t = clamp(tc, 0.0, dist);
    vec3 c = uCamPos + dir * t;
    float r = length(c - L.xyz);
    float s2 = uLampSize * uLampSize;
    // tight core + soft wide skirt; both fall to ~0 far from the lamp so nothing else is lifted
    float halo = exp(-r * r / s2) + 0.3 * exp(-r * r / (s2 * 12.0));
    // only fog the ray actually passes through glows: a ray that stops well short of the
    // lamp (the cabin, ~1 m away) collects nothing, so the interior never brightens
    float reach = smoothstep(tc - 2.0 * uLampSize, tc, dist);
    glow += halo * L.w * reach * exp(-t * uDensity * 0.6);
  }
  fogged += uLampColor * glow * uLampGlow;
  outputColor = vec4(fogged, inputColor.a);
}
`;

export class AtmosphereEffect extends Effect {
  constructor() {
    super('AtmosphereEffect', fragment, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ['uCamPos', new Uniform(new Vector3())],
        ['uCamRot', new Uniform(new Matrix3())],
        ['uProjInv', new Uniform(new Matrix4())],
        ['uFogColor', new Uniform(new Color())],
        ['uDensity', new Uniform(0.02)],
        ['uHeightDensity', new Uniform(0.03)],
        ['uHeightFalloff', new Uniform(6)],
        ['uGroundY', new Uniform(0)],
        ['uCarFwd', new Uniform(new Vector3(0, 0, -1))],
        ['uBeamColor', new Uniform(new Color())],
        ['uBeam', new Uniform(0.5)],
        ['uBeamRange', new Uniform(60)],
        ['uLampColor', new Uniform(new Color())],
        ['uLampGlow', new Uniform(1)],
        ['uLampSize', new Uniform(2)],
        ['uLamps', new Uniform(new Float32Array(MAX_GLOW_LAMPS * 4))],
        ['uLampCount', new Uniform(0)],
      ]),
    });
  }
}
