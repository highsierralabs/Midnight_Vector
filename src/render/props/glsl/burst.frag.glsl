// Amendment SH: the burst's fragment path. After the BURST_ constants, COMMON_FRAG and neon.glsl. Additive, in the shard's
// own colour, palette slot 6, and every bit of light goes through emit. The derivatives come first; vF is flat, so the chip
// and the ring are both worked out and one is chosen by a mix, with no branch and no early exit.
in vec2 vUv;
flat in vec4 vF;                     // ring 1 or chip 0; age; glint; the ring's half size in u

void main() {
  // A chip is a diamond in its quad: 1 on the outline. The ring is a circle in its own.
  float d = abs(vUv.x) + abs(vUv.y);
  float r = length(vUv);
  float fd = max(fwidth(d), 1e-4), fr = max(fwidth(r), 1e-4);

  float age = vF.y;

  // The chip: a lit body in two facets and a bright rim, like the shard it came from. It holds its light for the first third
  // of the life and is out by the end, as its size is. On the first frames the twelve are still on top of one another and
  // their light adds, so each starts at a quarter and is full once they have parted.
  float body = 1. - smoothstep(1. - fd, 1., d);
  float rim = band(d - .76, .15, fd);
  float facet = mix(.6, 1.2, step(0., vUv.x));
  float chipL = (BURST_BODY_L * facet + BURST_RIM_L * rim) * body * mix(.55, 1.45, vF.z)
    * mix(.25, 1., smoothstep(0., .14, age)) * (1. - smoothstep(.35, 1., age));

  // The ring: a thin circle of a fixed width in u that is gone by the middle of the life, and for the first quarter a soft
  // core where the shard was.
  float circle = band(r - .86, BURST_RING_W / max(vF.w, 1e-3), fr) * (1. - smoothstep(.08, .55, age));
  float core = exp(-r * r * 5.) * (1. - smoothstep(0., .26, age));
  float ringL = BURST_RING_L * circle + BURST_CORE_L * core;

  float L = mix(chipL, ringL, vF.x);
  // The core runs a little toward white, and the rest keeps the accent's hue.
  vec3 tint = mix(uPal[6], vec3(1.), .3 * vF.x * core);
  gl_FragColor = vec4(emit(tint, L), 1.);
}
