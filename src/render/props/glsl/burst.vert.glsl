// Amendment SH: the burst a taken shard leaves. After the generated BURST_ constants and COMMON_VERT. One quad per instance:
// BURST_CHIPS chips and one ring per slot. The instance buffer is static; everything that moves comes from the slot's four
// uniform floats, and every motion below is a function of the slot's age alone, so nothing here keeps a clock. No absolute
// coordinate: x and y are the shard's lateral place, and the depth is a small distance ahead of the camera plane.
in vec4 aFrag;                       // slot, chip index (BURST_CHIPS is the ring), two seeds in [0, 1)
uniform vec4 uBurst[BURST_SLOTS];    // x, y in u; depth ahead of the camera plane in u; age in [0, 1), below 0 when dead
uniform float uBurstSeed[BURST_SLOTS];
uniform vec2 uBurstStyle;            // x: the radius' scale, 1, or less under reduced motion; y: 1 tumbles, 0 does not
out vec2 vUv;
flat out vec4 vF;                    // ring 1 or chip 0; age; glint; the ring's half size in u

void main() {
  int slot = int(aFrag.x + .5);
  vec4 b = uBurst[slot];
  float age = b.w;
  vUv = position.xy;
  vF = vec4(0.);
  if (age < 0. || age >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }

  float ring = step(BURST_CHIPS - .5, aFrag.y);
  float seed = uBurstSeed[slot];
  float s0 = fract(aFrag.z + seed), s1 = fract(aFrag.w + seed * 3.);
  float scale = uBurstStyle.x, spin = uBurstStyle.y;

  // Out fast, then slowing: all of the way by age 1, most of it in the first third.
  float e = 1. - pow(1. - age, 2.6);
  // Each chip leaves along its own spoke, a little off the even spacing, some far and some near, some ahead and some behind.
  float ang = TAU * fract((aFrag.y + .8 * (s0 - .5)) / BURST_CHIPS + seed);
  vec2 spoke = vec2(cos(ang), sin(ang));
  float reach = BURST_RADIUS * mix(.35, 1., s1) * scale;
  vec3 off = vec3(spoke * reach * e, (fract(s0 * 7. + s1 * 3.) - .5) * BURST_DEEP * e * scale);
  off.y -= BURST_DROP * age * age * scale;

  // A chip is a sliver with its long side along its spoke. It turns about the view axis and tumbles end over end, which is
  // drawn as its long side narrowing; the same cosine is its glint, bright when it faces the eye.
  float turn = ang - .25 * TAU + spin * TAU * age * mix(.5, 1.6, s0) * (s1 < .5 ? -1. : 1.);
  float face = cos(TAU * (s1 + spin * age * mix(1., 2.6, s0)));
  float glint = mix(1., face * face, spin);
  float size = BURST_CHIP * mix(.6, 1.3, s0) * mix(1., scale, .4) * (1. - smoothstep(.5, 1., age));
  vec2 q = position.xy * vec2(.45, 1.) * vec2(1., mix(.3, 1., glint)) * size;
  float ct = cos(turn), st = sin(turn);
  q = vec2(ct * q.x - st * q.y, st * q.x + ct * q.y);

  // The ring stays where the shard was and opens out.
  float ringSize = mix(BURST_RING_0, BURST_RING_1, e) * scale;
  vec2 qr = position.xy * ringSize;
  q = mix(q, qr, ring);
  off *= 1. - ring;

  vec3 p = vec3(b.xy + off.xy + q, off.z - b.z);
  p = bendV(p);
  vF = vec4(ring, age, glint, ringSize);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
