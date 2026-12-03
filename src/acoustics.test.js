import { describe, expect, it } from 'vitest';
import {
  SPEED_OF_SOUND,
  calcModeFreq,
  calcSBIR,
  calcSchroederFreq,
  createResponseModel,
  generateModes,
  modeShape,
  optimizeSubs,
  parseConfig,
  safeRoom,
} from './acoustics.js';

const room = { length: 18, width: 14, height: 9 };
const listener = { x: 11, y: 7, z: 3.5 };

describe('room modes', () => {
  it('computes axial fundamentals as c / 2L', () => {
    expect(calcModeFreq(1, 0, 0, 18, 14, 9)).toBeCloseTo(SPEED_OF_SOUND / 36, 6);
    expect(calcModeFreq(0, 0, 1, 18, 14, 9)).toBeCloseTo(SPEED_OF_SOUND / 18, 6);
  });

  it('generates every mode up to maxFreq, sorted, including high orders', () => {
    const modes = generateModes(30, 14, 9, 200);
    const freqs = modes.map(m => m.freq);
    expect(freqs).toEqual([...freqs].sort((a, b) => a - b));
    expect(Math.max(...freqs)).toBeLessThanOrEqual(200);
    // (10,0,0) in a 30 ft room is 188 Hz: needs order > 6.
    expect(modes.some(m => m.n === 10 && m.m === 0 && m.l === 0)).toBe(true);
  });

  it('opposite corners cancel the length fundamental', () => {
    const [mode] = generateModes(room.length, room.width, room.height, 40).filter(m => m.n === 1 && m.m === 0);
    const front = modeShape({ x: 0, y: 0, z: 0 }, mode, room);
    const rear = modeShape({ x: room.length, y: room.width, z: 0 }, mode, room);
    expect(front + rear).toBeCloseTo(0, 10);
  });
});

describe('boundaries', () => {
  it('puts the first SBIR null at a quarter wavelength (c / 4d)', () => {
    const sbir = calcSBIR({ x: 2, y: 7, z: 3 }, room);
    const front = sbir.find(s => s.boundary === 'Front wall');
    expect(front.freq).toBeCloseTo(SPEED_OF_SOUND / 8, 6); // ~141 Hz for 2 ft
  });

  it('computes the Schroeder frequency from metric volume', () => {
    // 100 m³ at RT60 0.4 s -> 2000 * sqrt(0.004) ≈ 126 Hz
    expect(calcSchroederFreq(100 / 0.0283168, 0.4)).toBeCloseTo(126.49, 1);
  });

  it('clamps degenerate room dimensions', () => {
    expect(safeRoom({ length: 0, width: '', height: 9 })).toEqual({ length: 1, width: 1, height: 9 });
  });
});

describe('modal-sum response', () => {
  const modes = generateModes(room.length, room.width, room.height, 200);
  const model = createResponseModel(modes, room, listener);

  it('peaks near the length fundamental for a corner sub heard from a corner', () => {
    const corner = { x: 0, y: 0, z: 0 };
    const cornerModel = createResponseModel(modes, room, { x: room.length, y: room.width, z: room.height });
    const fr = cornerModel.evaluate([corner]);
    const at = (f) => fr.find(p => p.freq === f).dB;
    const f100 = Math.round(SPEED_OF_SOUND / (2 * room.length)); // ~31 Hz
    expect(at(f100)).toBeGreaterThan(at(f100 - 6));
  });

  it('is relative to the mean level', () => {
    const fr = model.evaluate([{ x: 0.5, y: 0.5, z: 0 }]);
    const mean = fr.reduce((s, p) => s + p.dB, 0) / fr.length;
    expect(Math.abs(mean)).toBeLessThan(0.5);
  });

  it('ranks multiple subs flatter than the best single sub', () => {
    const one = optimizeSubs(1, room, listener, modes).bestConfig.score.stdDev;
    const four = optimizeSubs(4, room, listener, modes).bestConfig.score.stdDev;
    expect(four).toBeLessThan(one);
  });
});

describe('config parsing', () => {
  it('round-trips the compact permalink format and fixes bad values', () => {
    const cfg = parseConfig({
      v: 1,
      r: [20, 15, 8],
      w: [0, 10, 0, 0],
      l: [12, 7.5, 3.5],
      s: [['Sub', 1, 1, 0, 'Bogus Type', 0, 'x']],
      e: [0, 1],
      c: 80,
    });
    expect(cfg.room).toEqual({ length: 20, width: 15, height: 8 });
    expect(cfg.speakers[0]).toMatchObject({ name: 'Sub', type: 'Small Sealed', powerOffset: 0 });
    expect(cfg.eqAvailable).toEqual({ main: false, sub: true });
    expect(cfg.crossoverFreq).toBe(80);
  });

  it('rejects non-objects', () => {
    expect(() => parseConfig(null)).toThrow();
  });
});
