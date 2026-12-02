// The ShaderMaterial families: at most 8 programs. Normal, mirror (BackSide), additive, CUTOUT (the only one with discard,
// used by CASSETTE alone), ship body, ship glow since T13 the cockpit, and since amendment SH the shard burst, each with its own small pair of shaders. Every per-ring value is a uniform, not a define, so rings share programs and
// nothing recompiles when a tier changes. Shared uniforms are spread by reference. Never clone a material here.
import { AdditiveBlending, BackSide, DoubleSide, FrontSide, ShaderMaterial, type IUniform } from 'three';
import { RenderOrder, SHIP_FORWARD, TRAFFIC_FADE, type SharedUniforms } from '../../contracts/index';
import { COMMON_FRAG, COMMON_VERT } from '../../contracts/glsl';
import { COCKPIT_EYE_Y, COCKPIT_HUB, COCKPIT_WHEEL_PULL, COCKPIT_WHEEL_TURN } from '../../core/cockpit';
import { Look, Motion, type LookDef } from './archetypes';
import { BURST_CHIPS, BURST_DEAD, BURST_SLOT_STRIDE, BURST_SLOTS } from './burst';
import { COCKPIT_EDGE_W, COCKPIT_ZOOM } from './cockpit';
import { SHIP_HALF_LENGTH } from './ship';
import burstFragSource from './glsl/burst.frag.glsl?raw';
import burstVertSource from './glsl/burst.vert.glsl?raw';
import cockpitFragSource from './glsl/cockpit.frag.glsl?raw';
import cockpitVertSource from './glsl/cockpit.vert.glsl?raw';
import neonSource from './glsl/neon.glsl?raw';
import fragSource from './glsl/props.frag.glsl?raw';
import vertSource from './glsl/props.vert.glsl?raw';
import shipVertSource from './glsl/ship.vert.glsl?raw';

function constants(prefix: string, values: Readonly<Record<string, number>>): string {
  let out = '';
  for (const key of Object.keys(values)) out += `const int ${prefix}${key} = ${values[key]};\n`;
  return out;
}
const CONSTANTS = constants('L_', Look) + constants('M_', Motion);

/** Per motion: which phase its one angle runs on, and the integer harmonic. Reduced motion takes the harmonic to 1. */
const SPIN: Readonly<Record<number, readonly [number, number]>> = {
  [Motion.PALM]: [2, 3],
  [Motion.CRYSTAL]: [4, 1],
  [Motion.SHARD]: [3, 2],
  [Motion.SAUCER]: [4, 1],
  [Motion.SEARCHLIGHT]: [6, 1],
  [Motion.TURBINE]: [4, 1],
};

export type Family = 'normal' | 'mirror' | 'additive' | 'cutout' | 'shipBody' | 'shipGlow';

export interface MaterialFlags {
  naive: boolean;
  silhouette: boolean;
  clipRoots: boolean;
  /** Tests only (A15): the mirror program paints a fragment red when its reflected world y is above the floor, dim green otherwise. */
  mirrorProbe: boolean;
}

/** Uniforms every prop material shares by reference, written once per frame by the layer. */
export interface LayerUniforms {
  uDensity: { value: number };
  uDensityWindow: { value: number };
  uGhost: { value: number };
  uReduced: { value: number };
  uOrbFade: { value: number };
  uGateFlash: { value: Float32Array };
  uTrafficFade: { value: number };
  /** 1: RING is cut at the floor plane. 0 only in a sheet tile with no floor, so the tile shows the whole circle. */
  uRingCut: { value: number };
  /** Drawing buffer height in px, written each frame, so the vertex shader knows a pixel's size in u at a depth (D-002). */
  uViewH: { value: number };
  /** The depth of the ship's tail ahead of the camera, in u. A gate nearer than this has been cleared and opens out (DI-113). */
  uGateOpen: { value: number };
  /** T13: the depths ahead of the camera between which a spent pickup (x, y) and a drone (z, w) shrink away, far edge second. 2 and 11 in chase. */
  uNearShrink: { value: Float32Array };
  /**
   * T15: the fence's height over the one its mesh is built at, PLAY_Y_MAX + 1. 1 wherever the ceiling is PLAY_Y_MAX, which
   * multiplies by exactly 1, so EASY and NORMAL draw the fence bit for bit as before; (20 + 1) / 15 on HARD.
   */
  uFenceScale: { value: number };
}

export function createLayerUniforms(): LayerUniforms {
  return {
    uRingCut: { value: 1 },
    uViewH: { value: 1080 },
    uGateOpen: { value: SHIP_FORWARD - SHIP_HALF_LENGTH },
    uNearShrink: { value: Float32Array.of(2, 11, 2, 11) },
    uFenceScale: { value: 1 },
    uDensity: { value: 1 },
    uDensityWindow: { value: 0.03 },
    uGhost: { value: 0 },
    uReduced: { value: 0 },
    uOrbFade: { value: 1 },
    uGateFlash: { value: Float32Array.of(-1, 0) },
    uTrafficFade: { value: TRAFFIC_FADE },
  };
}

/** The ship's own uniforms, written in frame(), shared by its two draws. */
export interface ShipUniforms {
  uShipPos: { value: Float32Array };
  uShipRot: { value: Float32Array };
  uShipEngine: { value: Float32Array };
  uShipBlink: { value: number };
}

export function createShipUniforms(): ShipUniforms {
  return {
    uShipPos: { value: new Float32Array(3) },
    uShipRot: { value: new Float32Array(2) },
    uShipEngine: { value: new Float32Array(2) },
    uShipBlink: { value: 1 },
  };
}

function defines(family: Family, f: MaterialFlags): Record<string, string> {
  const d: Record<string, string> = {};
  if (family === 'mirror') d['MIRROR'] = '1';
  if (family === 'additive' || family === 'shipGlow') d['ADDITIVE'] = '1';
  if (family === 'cutout') d['CUTOUT'] = '1';
  if (family === 'shipGlow') d['SHIP_GLOW'] = '1';
  if (f.naive) d['NAIVE_EDGES'] = '1';
  if (f.silhouette) d['SILHOUETTE'] = '1';
  if (f.clipRoots && family !== 'shipBody' && family !== 'shipGlow') d['CLIP_ROOTS'] = '1';
  if (f.mirrorProbe && family === 'mirror') d['MIRROR_PROBE'] = '1';
  return d;
}

export interface RingLookUniforms {
  uLook: { value: number };
  uMotion: { value: number };
  uMaxDist: { value: number };
  uBodyL: { value: number };
  uEdgeL: { value: number };
  uEdgeW: { value: number };
  uUseYaw: { value: number };
  uGrounded: { value: number };
  uHazard: { value: number };
  uUnitScale: { value: number };
  uSpinPhase: { value: number };
  uSpinK: { value: number };
  uPivot: { value: Float32Array };
  uTint: { value: Int32Array };
  uFlat: { value: Float32Array };
}

export function ringLookUniforms(def: Readonly<LookDef>, maxDist: number, hazard: boolean, flat: readonly [number, number, number], unitScale = false): RingLookUniforms {
  return {
    uLook: { value: def.look },
    uMotion: { value: def.motion },
    uMaxDist: { value: maxDist },
    uBodyL: { value: def.bodyL },
    uEdgeL: { value: def.edgeL },
    uEdgeW: { value: def.edgeW },
    uUseYaw: { value: def.yaw ? 1 : 0 },
    uGrounded: { value: def.grounded ? 1 : 0 },
    uHazard: { value: hazard ? 1 : 0 },
    uUnitScale: { value: unitScale ? 1 : 0 },
    uSpinPhase: { value: SPIN[def.motion]?.[0] ?? 4 },
    uSpinK: { value: SPIN[def.motion]?.[1] ?? 1 },
    uPivot: { value: Float32Array.from(def.pivot ?? [0, 0, 0]) },
    uTint: { value: Int32Array.from(def.tints) },
    uFlat: { value: Float32Array.from(flat) },
  };
}

export function propMaterial(
  family: Family,
  shared: SharedUniforms,
  layer: LayerUniforms,
  look: RingLookUniforms,
  flags: MaterialFlags,
): ShaderMaterial {
  const uniforms = { ...shared, ...layer, ...look } as unknown as Record<string, IUniform>;
  const additive = family === 'additive' && !flags.silhouette;
  const m = new ShaderMaterial({
    name: `props-${family}`,
    vertexShader: CONSTANTS + COMMON_VERT + vertSource,
    fragmentShader: CONSTANTS + COMMON_FRAG + neonSource + fragSource,
    uniforms,
    defines: defines(family, flags),
    depthTest: true,
    depthWrite: !additive,
    transparent: additive,
    side: family === 'mirror' ? BackSide : family === 'cutout' ? FrontSide : DoubleSide,
  });
  if (additive) m.blending = AdditiveBlending;
  return m;
}

export function shipMaterial(
  family: 'shipBody' | 'shipGlow',
  shared: SharedUniforms,
  layer: LayerUniforms,
  ship: ShipUniforms,
  look: RingLookUniforms,
  flags: MaterialFlags,
): ShaderMaterial {
  const uniforms = { ...shared, ...layer, ...ship, ...look } as unknown as Record<string, IUniform>;
  const glow = family === 'shipGlow' && !flags.silhouette;
  const m = new ShaderMaterial({
    name: `props-${family}`,
    vertexShader: CONSTANTS + COMMON_VERT + shipVertSource,
    fragmentShader: CONSTANTS + COMMON_FRAG + neonSource + fragSource,
    uniforms,
    defines: defines(family, flags),
    depthTest: true,
    depthWrite: !glow,
    transparent: glow,
    side: FrontSide,
  });
  if (glow) m.blending = AdditiveBlending;
  return m;
}

export const RENDER_ORDER = {
  mirror: RenderOrder.MIRROR, normal: RenderOrder.PROP, ship: RenderOrder.SHIP, additive: RenderOrder.ADDITIVE, cockpit: RenderOrder.COCKPIT,
} as const;

/** T13: the layout's numbers as GLSL constants, so the wheel in the program is the wheel of src/core/cockpit.ts. */
export function cockpitConstants(): string {
  const f = (n: number): string => n.toFixed(5);
  return `#define COCKPIT_HUB vec2(${f(COCKPIT_HUB.x)}, ${f(COCKPIT_HUB.y)})\n`
    + `#define COCKPIT_EYE vec2(0., ${f(COCKPIT_EYE_Y)})\n`
    + `#define COCKPIT_TURN ${f(COCKPIT_WHEEL_TURN)}\n`
    + `#define COCKPIT_PULL ${f(COCKPIT_WHEEL_PULL)}\n`
    + `#define COCKPIT_ZOOM ${f(COCKPIT_ZOOM)}\n`;
}

export interface CockpitUniforms {
  /** x, y: one cockpit unit in clip units; z: cockpitIn; w: blink. */
  uCockpit: { value: Float32Array };
  /** turn, pull. */
  uYoke: { value: Float32Array };
  uEdgeW: { value: number };
}

export function createCockpitUniforms(): CockpitUniforms {
  return { uCockpit: { value: Float32Array.of(1, 2, 0, 1) }, uYoke: { value: new Float32Array(2) }, uEdgeW: { value: COCKPIT_EDGE_W } };
}

/**
 * T13: the cockpit's one program. It is drawn last, in the transparent list so it follows the additive draws and the
 * speed lines, with no depth test: its triangles are already in painter's order, and it covers what is behind it.
 */
export function cockpitMaterial(shared: SharedUniforms, cockpit: CockpitUniforms): ShaderMaterial {
  return new ShaderMaterial({
    name: 'props-cockpit',
    vertexShader: cockpitConstants() + COMMON_VERT + cockpitVertSource,
    fragmentShader: COMMON_FRAG + neonSource + cockpitFragSource,
    uniforms: { ...shared, ...cockpit } as unknown as Record<string, IUniform>,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    side: DoubleSide,
  });
}

/**
 * Amendment SH: the burst's look, as GLSL constants. Lengths in u. RADIUS is how far the farthest chip flies, DEEP the spread
 * along the view, DROP how far a chip falls by the end, CHIP a chip's half length, and RING_0 to RING_1 the ring's half size
 * as it opens and RING_W its line's half width. The four L values are emit levels on section 6.7's scale: a chip's body and rim, the ring and the first core.
 */
export const BURST_LOOK = {
  RADIUS: 3.6, DEEP: 2.4, DROP: 1.1, CHIP: 0.62, RING_0: 0.7, RING_1: 2.3, RING_W: 0.07,
  BODY_L: 1.0, RIM_L: 2.4, RING_L: 1.4, CORE_L: 2.2,
} as const;

export function burstConstants(): string {
  const f = (n: number): string => n.toFixed(5);
  let out = `#define BURST_SLOTS ${BURST_SLOTS}\n#define BURST_CHIPS ${f(BURST_CHIPS)}\n`;
  for (const key of Object.keys(BURST_LOOK) as (keyof typeof BURST_LOOK)[]) out += `#define BURST_${key} ${f(BURST_LOOK[key])}\n`;
  return out;
}

export interface BurstUniforms {
  /** Per slot: x, y, depth ahead of the camera plane, age or BURST_DEAD. Written by writeBursts. */
  uBurst: { value: Float32Array };
  /** Per slot, the pool's own seed array. */
  uBurstSeed: { value: Float32Array };
  /** The radius' scale, and 1 or 0 for the tumble. */
  uBurstStyle: { value: Float32Array };
}

export function createBurstUniforms(seed: Float32Array): BurstUniforms {
  const slots = new Float32Array(BURST_SLOTS * BURST_SLOT_STRIDE);
  for (let i = 0; i < BURST_SLOTS; i++) slots[i * BURST_SLOT_STRIDE + 3] = BURST_DEAD;
  return { uBurst: { value: slots }, uBurstSeed: { value: seed }, uBurstStyle: { value: Float32Array.of(1, 1) } };
}

/**
 * Amendment SH: the burst's one program. Additive and in the transparent list with the beams, so it draws over the floor,
 * tests depth, so the ship's hull and a prop in front cover it, and writes none.
 */
export function burstMaterial(shared: SharedUniforms, burst: BurstUniforms): ShaderMaterial {
  return new ShaderMaterial({
    name: 'props-burst',
    vertexShader: burstConstants() + COMMON_VERT + burstVertSource,
    fragmentShader: burstConstants() + COMMON_FRAG + neonSource + burstFragSource,
    uniforms: { ...shared, ...burst } as unknown as Record<string, IUniform>,
    depthTest: true,
    depthWrite: false,
    transparent: true,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
}
