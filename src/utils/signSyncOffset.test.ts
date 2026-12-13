import {
  OFFSET_LIMIT,
  calculateOffset,
  clampOffset,
  clearSavedOffset,
  formatClock,
  formatOffset,
  offsetStorageKey,
  readSavedOffset,
  writeSavedOffset,
} from "./signSyncOffset";

beforeEach(() => localStorage.clear());

test("clamps offsets to the supported range", () => {
  expect(clampOffset(6.3)).toBe(6.3);
  expect(clampOffset(999)).toBe(OFFSET_LIMIT);
  expect(clampOffset(-999)).toBe(-OFFSET_LIMIT);
  expect(clampOffset(Number.NaN)).toBe(0);
});

test("click offset uses playback minus cue start", () => {
  expect(calculateOffset(122.4, 116.1)).toBeCloseTo(6.3);
  expect(calculateOffset(100, 106)).toBeCloseTo(-6);
  expect(calculateOffset(Number.NaN, 10)).toBe(0);
});

test("formats playback clocks and offsets", () => {
  expect(formatClock(122.4)).toBe("02:02.4");
  expect(formatClock(3722.1)).toBe("1:02:02.1");
  expect(formatOffset(6.3)).toBe("+6.3s");
  expect(formatOffset(-4)).toBe("-4.0s");
  expect(formatOffset(0)).toBe("0.0s");
  expect(formatOffset(-0.001)).toBe("0.0s");
});

test("stores, reads, clamps and clears offsets per track", () => {
  const key = offsetStorageKey(1, 2, "sub", "987");
  expect(key).toBe("apex_signsync_offset_v1_1_2_sub_987");
  writeSavedOffset(key, 6.3);
  expect(readSavedOffset(key)).toBe(6.3);
  writeSavedOffset(key, 500);
  expect(readSavedOffset(key)).toBe(120);
  writeSavedOffset(key, 0);
  expect(localStorage.getItem(key)).toBeNull();
  clearSavedOffset(key);
  expect(readSavedOffset(key)).toBe(0);
  expect(readSavedOffset("missing")).toBe(0);
  localStorage.setItem(key, "not-a-number");
  expect(readSavedOffset(key)).toBe(0);
});
