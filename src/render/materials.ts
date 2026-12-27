import { DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils, Vector2 } from 'three'
import { type Vec3 } from '../geometry/vec'

// Directions towards the lights, fixed to the view
export const MATHEMATICA_LIGHTS: Vec3[] = [[1, 0, 1], [1, 1, 1], [0, 1, 1]] // red, green, blue
export const LIT_LIGHTS: Vec3[] = [[0.4, 0.7, 1]]

const glsl = (v: Vec3) => `normalize(vec3(${v.map(x => x.toFixed(3))}))`

// Focus: the rest, copies on the same face, the edited piece
export const FOCUS: Vec3[] = [[1, 1, 1], [1, 0.62, 0.6], [0.9, 0.1, 0.1]]
const GHOST_ALPHA = 0.16
const rgb = (v: Vec3) => `vec3(${v.map(x => x.toFixed(3))})`

const OUTLINE_WIDTH = 1.4 // px

const VERT = `
attribute vec3 tint;
attribute float mark; // 2: the edited piece, 1: its copies on the same face, 0: the rest
varying float vMark;
uniform float ghost; // how far other faces have faded, 0 to 1
varying vec3 vNormal;
varying vec3 vTint;
varying vec3 vToCenter;
varying vec3 vToEye;
#include <common>
#ifdef RECEIVE_SHADOW
#include <shadowmap_pars_vertex>
#endif
void main() {
  // One instance per copy; the matrices only rotate, mirror and move
  vec4 local = instanceMatrix * vec4(position, 1.0);
  vec3 transformedNormal = normalMatrix * (mat3(instanceMatrix) * normal);
  vec4 worldPosition = modelMatrix * local;
  vNormal = transformedNormal;
  vTint = tint;
  vMark = mark;
  vToCenter = -mat3(modelViewMatrix) * local.xyz;
  vToEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : -(viewMatrix * worldPosition).xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
  // The edited piece shares a plane with its copies: keep it in front of them
  gl_Position.z -= step(1.5, mark) * 2e-4 * gl_Position.w;
  // Pieces on other faces are drawn separately once they are translucent
#ifdef GHOST
  if (mark > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#else
  if (ghost > 0.0 && mark < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#endif
#ifdef RECEIVE_SHADOW
#include <shadowmap_vertex>
#endif
}`

const HEAD = `
varying vec3 vNormal;
varying vec3 vTint;
varying vec3 vToEye;
varying float vMark;
uniform float focus;
uniform float ghost;
#include <common>
#ifdef RECEIVE_SHADOW
#include <packing>
#include <shadowmap_pars_fragment>
#endif
#if defined(RECEIVE_SHADOW) && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
// Four neighbouring samples, each smoothed by the hardware. three.js's own
// filter takes five with trigonometry, which adds up with three lights.
float shadowAt(sampler2DShadow map, DirectionalLightShadow s, vec4 coord) {
  vec3 c = coord.xyz / coord.w;
  c.z += s.shadowBias;
  vec2 t = 0.75 / s.shadowMapSize;
  float lit = texture(map, c + vec3(t.x, t.y, 0.0)) + texture(map, c + vec3(-t.x, t.y, 0.0))
    + texture(map, c + vec3(t.x, -t.y, 0.0)) + texture(map, c + vec3(-t.x, -t.y, 0.0));
  return mix(1.0, lit * 0.25, s.shadowIntensity);
}
#define SHADOW(i) shadowAt(directionalShadowMap[i], directionalLightShadows[i], vDirectionalShadowCoord[i])
#else
#define SHADOW(i) 1.0
#endif
// Normals always point outward. gl_FrontFacing is unreliable on the very thin
// triangles of bent pieces.
bool outside() { return dot(vNormal, vToEye) > 0.0; }
vec3 viewNormal() {
  vec3 n = normalize(vNormal);
  return outside() ? n : -n;
}
// The inside of a face has the same normal, hence the same color, as the
// outside of the opposite one. Mute it so that the two can be told apart.
vec3 muteInside(vec3 c) {
  return outside() ? c : mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 0.35) * 0.55;
}
// While editing, any color scheme fades to this one, which shows what is edited
vec4 finish(vec3 c) {
  vec3 tint = vMark > 1.5 ? ${rgb(FOCUS[2])} : vMark > 0.5 ? ${rgb(FOCUS[1])} : ${rgb(FOCUS[0])};
  float d = max(dot(viewNormal(), ${glsl(LIT_LIGHTS[0])}), 0.0);
#ifdef GHOST
  float alpha = mix(1.0, ${GHOST_ALPHA}, ghost);
#else
  float alpha = 1.0;
#endif
  return vec4(mix(c, muteInside(tint * (0.45 + 0.55 * d)), focus), alpha);
}`

// White surface under red, green and blue directional lights fixed to the
// view: the classic Mathematica / MathWorld look. Ported from
// stellated-polyhedra-explorer.
const MATHEMATICA = `${HEAD}
void main() {
  vec3 n = viewNormal();
  vec3 c = vec3(
    dot(n, ${glsl(MATHEMATICA_LIGHTS[0])}),
    dot(n, ${glsl(MATHEMATICA_LIGHTS[1])}),
    dot(n, ${glsl(MATHEMATICA_LIGHTS[2])}));
  c = max(c, 0.0);
  // Shadows darken without changing the hue, which tells the direction of the face.
  // No need to look them up on sides that face away from a light
  vec3 part = c * vec3(0.299, 0.587, 0.114), lit = part;
  if (c.r > 0.0) lit.r *= SHADOW(0);
  if (c.g > 0.0) lit.g *= SHADOW(1);
  if (c.b > 0.0) lit.b *= SHADOW(2);
  c *= dot(lit, vec3(1.0)) / max(dot(part, vec3(1.0)), 1e-4);
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 0.85);
  gl_FragColor = finish(muteInside(mix(c, vec3(1.0), 0.12)));
}`

const LIT = `${HEAD}
void main() {
  float d = max(dot(viewNormal(), ${glsl(LIT_LIGHTS[0])}), 0.0) * SHADOW(0);
  gl_FragColor = finish(muteInside(vTint * (0.45 + 0.55 * d)));
}`

// Paper around a bulb at the centre: the inside is lit directly, brightest
// where it is closest, and the outside glows with what shines through.
const LAMP = `${HEAD}
varying vec3 vToCenter;
void main() {
  vec3 n = viewNormal();
  float near = abs(dot(n, normalize(vToCenter)));
  float light = near * near * near;
  // Lit directly if the bulb is on the viewer's side of the piece
  vec3 c = dot(n, vToCenter) < 0.0
    ? mix(vec3(0.72, 0.40, 0.17), vec3(0.98, 0.76, 0.46), light) * (0.8 + 0.2 * n.z)
    : mix(vec3(0.96, 0.78, 0.52), vec3(1.0, 0.96, 0.86), light);
  gl_FragColor = finish(c);
}`

// Outlines: every segment is a quad, widened on screen to an even width
const OUTLINE_VERT = `
attribute vec3 other;
attribute float mark;
uniform float ghost;
varying float vAlpha;
attribute float side;
uniform vec2 size; // of the view, in px
void main() {
  vAlpha = mark > 0.5 ? 1.0 : mix(1.0, 0.2, ghost);
  mat4 m = projectionMatrix * modelViewMatrix * instanceMatrix;
  vec4 a = m * vec4(position, 1.0), b = m * vec4(other, 1.0);
  vec2 d = (b.xy / b.w - a.xy / a.w) * size;
  float l = length(d);
  vec2 across = l > 1e-4 ? vec2(-d.y, d.x) / l : vec2(0.0);
  gl_Position = a;
  gl_Position.xy += across * side * ${OUTLINE_WIDTH.toFixed(1)} / size * a.w;
  gl_Position.z -= 3e-4 * a.w; // in front of the piece it belongs to
}`
// The bulb of the lamp, and the glow around it, on a square facing the viewer
export const bulbMaterial = () => new ShaderMaterial({
  vertexShader: `
varying float vFacing;
void main() {
  vFacing = normalize(normalMatrix * normal).z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
varying float vFacing;
void main() { gl_FragColor = vec4(mix(vec3(1.0, 0.80, 0.42), vec3(1.0, 0.98, 0.90), smoothstep(0.1, 0.8, vFacing)), 1.0); }`,
})
export const glowMaterial = () => new ShaderMaterial({
  vertexShader: `
varying vec2 vAt;
void main() {
  vAt = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
varying vec2 vAt;
void main() {
  float near = max(1.0 - length(vAt), 0.0);
  gl_FragColor = vec4(1.0, 0.78, 0.38, 0.75 * near * near);
}`,
  transparent: true,
  depthWrite: false,
})

export const outlineMaterial = () => new ShaderMaterial({
  vertexShader: OUTLINE_VERT,
  fragmentShader: 'varying float vAlpha; void main() { gl_FragColor = vec4(vec3(0.08), vAlpha); }',
  transparent: true,
  uniforms: { ghost: { value: 0 }, size: { value: new Vector2(1, 1) } },
  side: DoubleSide,
})

const make = (fragmentShader: string, shadow: boolean) => new ShaderMaterial({
  vertexShader: VERT,
  fragmentShader,
  uniforms: { ...UniformsUtils.clone(shadow ? UniformsLib.lights : {}), focus: { value: 0 }, ghost: { value: 0 } },
  lights: shadow, // lets three.js supply the shadow maps
  defines: shadow ? { RECEIVE_SHADOW: '' } : {},
  side: DoubleSide,
})
/** The same look for the translucent pieces on other faces. */
export function ghostOf(material: ShaderMaterial): ShaderMaterial {
  const ghost = material.clone()
  ghost.defines.GHOST = ''
  ghost.transparent = true
  return ghost
}
export const mathematicaMaterial = () => make(MATHEMATICA, true)
export const lampMaterial = () => make(LAMP, false)
export const litMaterial = () => make(LIT, true)
