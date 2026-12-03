// Pure acoustics model for a rectangular room. All distances are in feet.
// Coordinates: x = distance from the front wall (along length),
//              y = distance from the left wall (along width),
//              z = height above the floor.

export const SPEED_OF_SOUND = 1130; // ft/s (~20 °C)
export const DEFAULT_RT60 = 0.4; // s, typical furnished listening room
export const MIN_DIMENSION = 1; // ft; guards against divide-by-zero while editing inputs

export const safeRoom = (room) => ({
  length: Math.max(Number(room.length) || 0, MIN_DIMENSION),
  width: Math.max(Number(room.width) || 0, MIN_DIMENSION),
  height: Math.max(Number(room.height) || 0, MIN_DIMENSION),
});

// ============== ROOM MODES ==============

export const calcModeFreq = (n, m, l, length, width, height) => {
  const termL = n > 0 ? (n / length) ** 2 : 0;
  const termW = m > 0 ? (m / width) ** 2 : 0;
  const termH = l > 0 ? (l / height) ** 2 : 0;
  if (termL + termW + termH === 0) return 0;
  return (SPEED_OF_SOUND / 2) * Math.sqrt(termL + termW + termH);
};

export const getModeType = (n, m, l) => {
  const nonZero = [n, m, l].filter(x => x > 0).length;
  if (nonZero === 1) return { type: 'axial', level: 0 };
  if (nonZero === 2) return { type: 'tangential', level: -3 };
  return { type: 'oblique', level: -6 };
};

export const generateModes = (length, width, height, maxFreq) => {
  // Highest index per dimension whose axial mode is still <= maxFreq.
  const maxIndex = (dim) => Math.floor((2 * dim * maxFreq) / SPEED_OF_SOUND);
  const modes = [];
  for (let n = 0; n <= maxIndex(length); n++) {
    for (let m = 0; m <= maxIndex(width); m++) {
      for (let l = 0; l <= maxIndex(height); l++) {
        if (n === 0 && m === 0 && l === 0) continue;
        const freq = calcModeFreq(n, m, l, length, width, height);
        if (freq > 0 && freq <= maxFreq) {
          const { type, level } = getModeType(n, m, l);
          modes.push({ n, m, l, freq, type, level });
        }
      }
    }
  }
  return modes.sort((a, b) => a.freq - b.freq);
};

// Signed mode shape (standing-wave pressure) at a position, in [-1, 1].
export const modeShape = (pos, mode, room) => {
  const pX = mode.n > 0 ? Math.cos(mode.n * Math.PI * pos.x / room.length) : 1;
  const pY = mode.m > 0 ? Math.cos(mode.m * Math.PI * pos.y / room.width) : 1;
  const pZ = mode.l > 0 ? Math.cos(mode.l * Math.PI * pos.z / room.height) : 1;
  return pX * pY * pZ;
};

// How strongly a mode can build up, given open walls. A mode along a dimension
// needs reflections from both walls in that dimension.
export const wallOpeningFactor = (mode, wallOpenings) => {
  let strength = 1.0;
  if (mode.m > 0) strength *= (1 - wallOpenings.left / 100) * (1 - wallOpenings.right / 100);
  if (mode.n > 0) strength *= (1 - wallOpenings.front / 100) * (1 - wallOpenings.rear / 100);
  return strength;
};

// Relative pressure (0..1) of a mode at a position. As a mode weakens (open
// walls), peaks and nulls are pushed toward a neutral 0.5.
export const calcPressureAtPosition = (pos, mode, room, wallOpenings) => {
  const rawPressure = Math.abs(modeShape(pos, mode, room));
  return 0.5 + (rawPressure - 0.5) * wallOpeningFactor(mode, wallOpenings);
};

// Rough heuristic for dipole (open-baffle) speakers: front/back cancellation
// reduces coupling to modes along the axis the dipole faces.
export const calcDipoleExcitation = (speaker, mode, room) => {
  const basePressure = Math.abs(modeShape(speaker, mode, room));
  const wavelength = SPEED_OF_SOUND / mode.freq;
  const dipoleDepth = 1.5; // ft, approximate front-to-back path difference
  const halfPhase = Math.PI * dipoleDepth / wavelength;
  const coupling = 1 - Math.abs(Math.cos(halfPhase));
  const orientRad = (speaker.orientation || 0) * Math.PI / 180;

  let factor = 1;
  if (mode.n > 0) factor *= 1 - Math.abs(Math.cos(orientRad)) * coupling;
  if (mode.m > 0) factor *= 1 - Math.abs(Math.sin(orientRad)) * coupling;
  if (mode.l > 0) factor *= 0.9;
  return basePressure * factor;
};

// ============== BOUNDARIES ==============

// Speaker-boundary interference: the reflection from a boundary at distance d
// travels an extra 2d, so the first cancellation is at a quarter wavelength:
// f = c / (4d).
export const calcSBIR = (speaker, room) => {
  const { x, y, z } = speaker;
  const { length, width, height } = room;
  return [
    { boundary: 'Front wall', distance: x },
    { boundary: 'Rear wall', distance: length - x },
    { boundary: 'Left wall', distance: y },
    { boundary: 'Right wall', distance: width - y },
    { boundary: 'Floor', distance: z },
    { boundary: 'Ceiling', distance: height - z },
  ]
    .filter(d => d.distance > 0.1)
    .map(d => ({ ...d, freq: SPEED_OF_SOUND / (4 * d.distance) }))
    .sort((a, b) => a.freq - b.freq);
};

export const calcBoundaryGain = (speaker, room, wallOpenings) => {
  const { x, y, z, type } = speaker;
  const { length, width, height } = room;
  const threshold = 2;
  const gainPerBoundary = type === 'Large Dipole' ? 1.5 : 3;

  let gain = 0;
  if (z < threshold) gain += gainPerBoundary;
  if (height - z < threshold) gain += gainPerBoundary;
  if (x < threshold) gain += gainPerBoundary * (1 - wallOpenings.front / 100);
  if (length - x < threshold) gain += gainPerBoundary * (1 - wallOpenings.rear / 100);
  if (y < threshold) gain += gainPerBoundary * (1 - wallOpenings.left / 100);
  if (width - y < threshold) gain += gainPerBoundary * (1 - wallOpenings.right / 100);
  return gain;
};

export const calcSchroederFreq = (volumeFt3, rt60 = DEFAULT_RT60) => {
  const volumeM3 = volumeFt3 * 0.0283168;
  return 2000 * Math.sqrt(rt60 / volumeM3);
};

// ============== MODAL-SUM FREQUENCY RESPONSE ==============
//
// Predicts the low-frequency response at the listener by summing room modes
// (the Green's function of a rectangular room), as in Welti & Devantier,
// "Low-Frequency Optimization Using Multiple Subwoofers" (JAES 2006):
//
//   p(f) ∝ Σ_N  ψ_N(src) ψ_N(lp) / Λ_N / (ω_N² − ω² + 2jδω)
//
// where ψ_N is the mode shape, Λ_N its volume normalization, and the damping
// constant δ = 6.91 / RT60 is assumed equal for every mode. Subs are summed
// coherently (same level, same delay), so phase cancellation between subs is
// captured. The (0,0,0) mode is added automatically. Pass modes well above fMax so the truncated sum stays accurate.

// 1 / Λ_N: each non-zero mode index halves the mean-square of the mode shape.
const modeNorm = (mode) => (mode.n > 0 ? 2 : 1) * (mode.m > 0 ? 2 : 1) * (mode.l > 0 ? 2 : 1);

export const createResponseModel = (
  modes,
  room,
  listener,
  { fMin = 20, fMax = 120, step = 1, rt60 = DEFAULT_RT60 } = {},
) => {
  const freqs = [];
  for (let f = fMin; f <= fMax + 1e-9; f += step) freqs.push(f);

  // Include the (0,0,0) "pressure" mode: it carries the in-phase energy below
  // the first room mode (room gain), and is what remains when a multi-sub
  // layout cancels the low-order modes.
  modes = [{ n: 0, m: 0, l: 0, freq: 0, type: 'pressure' }, ...modes];
  const delta = 6.91 / rt60;
  const lpWeights = modes.map(mode => modeShape(listener, mode, room) * modeNorm(mode));

  // Precompute 1 / (ω_N² − ω² + 2jδω) for every (frequency, mode) pair.
  const count = modes.length;
  const re = new Float64Array(freqs.length * count);
  const im = new Float64Array(freqs.length * count);
  freqs.forEach((f, fi) => {
    const w = 2 * Math.PI * f;
    modes.forEach((mode, mi) => {
      const wn = 2 * Math.PI * mode.freq;
      const a = wn * wn - w * w;
      const b = 2 * delta * w;
      const den = a * a + b * b;
      re[fi * count + mi] = a / den;
      im[fi * count + mi] = -b / den;
    });
  });

  const evaluate = (sourcePositions) => {
    const drive = modes.map((mode, mi) =>
      sourcePositions.reduce((sum, pos) => sum + modeShape(pos, mode, room), 0) * lpWeights[mi],
    );
    const magnitudes = freqs.map((_, fi) => {
      let r = 0;
      let i = 0;
      const base = fi * count;
      for (let mi = 0; mi < count; mi++) {
        r += drive[mi] * re[base + mi];
        i += drive[mi] * im[base + mi];
      }
      return Math.hypot(r, i);
    });
    // Express relative to the mean level; floor deep nulls at -40 dB so a single
    // theoretical zero doesn't dominate the metrics.
    const dBRaw = magnitudes.map(mag => 20 * Math.log10(Math.max(mag, 1e-30)));
    const mean = dBRaw.reduce((a, b) => a + b, 0) / dBRaw.length;
    const maxDB = Math.max(...dBRaw);
    return freqs.map((freq, fi) => ({ freq, dB: Math.max(dBRaw[fi], maxDB - 40) - mean }));
  };

  return { freqs, evaluate };
};

export const standardDeviation = (arr) => {
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  return Math.sqrt(arr.reduce((sum, v) => sum + (v - mean) ** 2, 0) / arr.length);
};

// Score a set of sub positions: flatter response at the listener is better.
export const scoreSubConfig = (subPositions, model, modes, room, listener) => {
  const fr = model.evaluate(subPositions);
  const dBValues = fr.map(r => r.dB);
  const peakToPeak = Math.max(...dBValues) - Math.min(...dBValues);
  const stdDev = standardDeviation(dBValues);
  const overall = Math.min(100, Math.max(0, 100 - 10 * stdDev));

  const modeDetails = modes.filter(m => m.freq <= 120).map(mode => {
    const lpCoupling = modeShape(listener, mode, room);
    const netExcitation =
      subPositions.reduce((sum, pos) => sum + modeShape(pos, mode, room), 0) / subPositions.length;
    return {
      mode,
      lpPressure: Math.abs(lpCoupling),
      netExcitation,
      absExcitation: Math.abs(netExcitation),
      effectiveImpact: Math.abs(netExcitation * lpCoupling),
      isCancelled: Math.abs(netExcitation) < 0.2 && subPositions.length > 1,
    };
  });

  return { overall, peakToPeak, stdDev, fr, modeDetails };
};

// ============== SUB PLACEMENT CANDIDATES ==============

// 16 floor positions (z = 0, 0.5 ft from walls).
export const FLOOR_POSITIONS = {
  FL:   { name: 'Front-Left Corner',         getPos: (r) => ({ x: 0.5, y: 0.5, z: 0 }) },
  FR:   { name: 'Front-Right Corner',        getPos: (r) => ({ x: 0.5, y: r.width - 0.5, z: 0 }) },
  RL:   { name: 'Rear-Left Corner',          getPos: (r) => ({ x: r.length - 0.5, y: 0.5, z: 0 }) },
  RR:   { name: 'Rear-Right Corner',         getPos: (r) => ({ x: r.length - 0.5, y: r.width - 0.5, z: 0 }) },
  F14:  { name: 'Front Wall 1/4 from Left',  getPos: (r) => ({ x: 0.5, y: r.width * 0.25, z: 0 }) },
  FM:   { name: 'Front Wall Center',         getPos: (r) => ({ x: 0.5, y: r.width * 0.5, z: 0 }) },
  F34:  { name: 'Front Wall 3/4 from Left',  getPos: (r) => ({ x: 0.5, y: r.width * 0.75, z: 0 }) },
  R14:  { name: 'Rear Wall 1/4 from Left',   getPos: (r) => ({ x: r.length - 0.5, y: r.width * 0.25, z: 0 }) },
  RM:   { name: 'Rear Wall Center',          getPos: (r) => ({ x: r.length - 0.5, y: r.width * 0.5, z: 0 }) },
  R34:  { name: 'Rear Wall 3/4 from Left',   getPos: (r) => ({ x: r.length - 0.5, y: r.width * 0.75, z: 0 }) },
  L14:  { name: 'Left Wall 1/4 from Front',  getPos: (r) => ({ x: r.length * 0.25, y: 0.5, z: 0 }) },
  LM:   { name: 'Left Wall Center',          getPos: (r) => ({ x: r.length * 0.5, y: 0.5, z: 0 }) },
  L34:  { name: 'Left Wall 3/4 from Front',  getPos: (r) => ({ x: r.length * 0.75, y: 0.5, z: 0 }) },
  Ri14: { name: 'Right Wall 1/4 from Front', getPos: (r) => ({ x: r.length * 0.25, y: r.width - 0.5, z: 0 }) },
  RiM:  { name: 'Right Wall Center',         getPos: (r) => ({ x: r.length * 0.5, y: r.width - 0.5, z: 0 }) },
  Ri34: { name: 'Right Wall 3/4 from Front', getPos: (r) => ({ x: r.length * 0.75, y: r.width - 0.5, z: 0 }) },
};

export const combinations = (arr, k) => {
  if (k === 1) return arr.map(x => [x]);
  if (k === arr.length) return [arr];
  const result = [];
  for (let i = 0; i <= arr.length - k; i++) {
    for (const tail of combinations(arr.slice(i + 1), k - 1)) {
      result.push([arr[i], ...tail]);
    }
  }
  return result;
};

export const generateAllConfigurations = (numSubs, room) =>
  combinations(Object.keys(FLOOR_POSITIONS), numSubs).map(keys => ({
    keys,
    name: keys.map(k => FLOOR_POSITIONS[k].name).join(' + '),
    positions: keys.map(k => FLOOR_POSITIONS[k].getPos(room)),
  }));

export const optimizeSubs = (numSubs, room, listener, modes) => {
  const model = createResponseModel(modes, room, listener);
  const configs = generateAllConfigurations(numSubs, room).map(config => ({
    ...config,
    score: scoreSubConfig(config.positions, model, modes, room, listener),
  }));
  configs.sort((a, b) => b.score.overall - a.score.overall);
  return { totalEvaluated: configs.length, topConfigs: configs.slice(0, 20), bestConfig: configs[0] };
};

// ============== CONFIG (DE)SERIALIZATION ==============

export const SPEAKER_TYPES = [
  'Small Sealed', 'Small Ported', 'Large Sealed', 'Large Ported',
  'Large Dipole', 'Subwoofer Sealed', 'Subwoofer Ported',
];

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export const normalizeSpeaker = (s, i = 0) => ({
  name: typeof s?.name === 'string' && s.name ? s.name : `Speaker ${i + 1}`,
  x: num(s?.x),
  y: num(s?.y),
  z: num(s?.z),
  type: SPEAKER_TYPES.includes(s?.type) ? s.type : 'Small Sealed',
  orientation: num(s?.orientation),
  powerOffset: num(s?.powerOffset),
});

// Accepts either the verbose export format or the compact permalink format and
// returns a full, validated config (missing pieces are left undefined).
export const parseConfig = (data) => {
  if (!data || typeof data !== 'object') throw new Error('Config must be a JSON object');
  if (data.v && data.r) {
    return {
      room: { length: num(data.r[0], 18), width: num(data.r[1], 14), height: num(data.r[2], 9) },
      wallOpenings: data.w && { front: num(data.w[0]), rear: num(data.w[1]), left: num(data.w[2]), right: num(data.w[3]) },
      listener: data.l && { x: num(data.l[0]), y: num(data.l[1]), z: num(data.l[2]) },
      speakers: Array.isArray(data.s)
        ? data.s.map((s, i) => normalizeSpeaker(
            { name: s[0], x: s[1], y: s[2], z: s[3], type: s[4], orientation: s[5], powerOffset: s[6] }, i))
        : undefined,
      eqAvailable: data.e && { main: data.e[0] === 1, sub: data.e[1] === 1 },
      crossoverFreq: data.c ? num(data.c, null) : null,
    };
  }
  return {
    room: data.room && { length: num(data.room.length, 18), width: num(data.room.width, 14), height: num(data.room.height, 9) },
    wallOpenings: data.wallOpenings && {
      front: num(data.wallOpenings.front), rear: num(data.wallOpenings.rear),
      left: num(data.wallOpenings.left), right: num(data.wallOpenings.right),
    },
    listener: data.listener && { x: num(data.listener.x), y: num(data.listener.y), z: num(data.listener.z) },
    speakers: Array.isArray(data.speakers) ? data.speakers.map(normalizeSpeaker) : undefined,
    eqAvailable: data.eqAvailable && { main: !!data.eqAvailable.main, sub: !!data.eqAvailable.sub },
    crossoverFreq: data.crossoverFreq ? num(data.crossoverFreq, null) : null,
  };
};
