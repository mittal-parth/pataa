/** Bounds private capture media and each upload request. */
export const captureLimits = {
  frameCount: 120,
  frameBytes: 256 * 1024,
  narrationBytes: 3 * 1024 * 1024,
  durationMs: 4 * 60 * 1000,
};
