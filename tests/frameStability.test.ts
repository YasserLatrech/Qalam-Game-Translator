import { describe, it, expect } from 'vitest';
import {
  computeLuminanceGrid,
  FrameStabilityDetector
} from '../src/domain/frameStability';

function makeSyntheticRgba(width: number, height: number, fillByte: number, barRatio = 0): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  const activeCols = Math.floor(width * barRatio);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const val = x < activeCols ? 245 : fillByte;
      buf[idx] = val;
      buf[idx + 1] = val;
      buf[idx + 2] = val;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

describe('FrameStabilityDetector', () => {
  it('stays idle when static frames match the already-translated frame, and triggers only after typewriter animation settles', () => {
    const detector = new FrameStabilityDetector({
      changeThreshold: 4.5,
      settleThreshold: 1.5,
      maxStabilizingTicks: 5
    });

    const emptyBox = computeLuminanceGrid(makeSyntheticRgba(160, 60, 20, 0), 160, 60);
    const step1 = detector.evaluate(emptyBox);
    expect(step1).toBe('stabilizing');
    const step2 = detector.evaluate(emptyBox);
    expect(step2).toBe('trigger');
    detector.markTranslated(emptyBox);

    // Standing still on same frame -> idle (zero wasted API calls)
    expect(detector.evaluate(emptyBox)).toBe('idle');
    expect(detector.evaluate(emptyBox)).toBe('idle');

    // Typewriter animation starts printing text (20% -> 55% -> 85%)
    const typing1 = computeLuminanceGrid(makeSyntheticRgba(160, 60, 20, 0.2), 160, 60);
    const typing2 = computeLuminanceGrid(makeSyntheticRgba(160, 60, 20, 0.55), 160, 60);
    const typingFinal = computeLuminanceGrid(makeSyntheticRgba(160, 60, 20, 0.85), 160, 60);

    expect(detector.evaluate(typing1)).toBe('stabilizing');
    expect(detector.evaluate(typing2)).toBe('stabilizing');
    expect(detector.evaluate(typingFinal)).toBe('stabilizing');

    // Next poll: text stopped animating! Now settled -> trigger translation!
    expect(detector.evaluate(typingFinal)).toBe('trigger');
    detector.markTranslated(typingFinal);

    // Subsequent polls on settled dialogue -> idle
    expect(detector.evaluate(typingFinal)).toBe('idle');
  });

  it('never hangs forever in stabilizing when 3D game background keeps moving behind subtitles', () => {
    const detector = new FrameStabilityDetector({
      changeThreshold: 3.8,
      settleThreshold: 1.5,
      maxStabilizingTicks: 3
    });

    const baseline = computeLuminanceGrid(makeSyntheticRgba(160, 60, 15, 0), 160, 60);
    detector.markTranslated(baseline);

    const moving1 = computeLuminanceGrid(makeSyntheticRgba(160, 60, 50, 0.4), 160, 60);
    const moving2 = computeLuminanceGrid(makeSyntheticRgba(160, 60, 85, 0.4), 160, 60);
    const moving3 = computeLuminanceGrid(makeSyntheticRgba(160, 60, 120, 0.4), 160, 60);

    expect(detector.evaluate(moving1)).toBe('stabilizing');
    expect(detector.evaluate(moving2)).toBe('stabilizing');
    // Hits maxStabilizingTicks=3 -> forces trigger despite continuous background motion!
    expect(detector.evaluate(moving3)).toBe('trigger');
  });

  it('detects single-line white subtitle changes inside a 92%-static dark game dialogue box', () => {
    const detector = new FrameStabilityDetector({
      changeThreshold: 3.2,
      settleThreshold: 1.5,
      maxStabilizingTicks: 3
    });

    const width = 640;
    const height = 100;

    // Helper: dark box (lum=14) with a single thin white text band on one row
    const makeDarkSubtitleBox = (xStart: number, xEnd: number, yRow: number): Uint8Array => {
      const rgba = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = (y * width + x) * 4;
          const isTextStroke =
            y >= yRow && y < yRow + 8 && x >= xStart && x < xEnd && (x + y) % 3 === 0;
          const v = isTextStroke ? 235 : 14;
          rgba[idx] = v;
          rgba[idx + 1] = v;
          rgba[idx + 2] = v;
          rgba[idx + 3] = 255;
        }
      }
      return computeLuminanceGrid(rgba, width, height);
    };

    const line1 = makeDarkSubtitleBox(90, 420, 42);
    detector.markTranslated(line1);
    expect(detector.evaluate(line1)).toBe('idle');

    // Line 2 replaces Line 1 inside the same dark box (mean delta < 1.5, but topK cells changed!)
    const line2 = makeDarkSubtitleBox(160, 540, 46);
    expect(detector.evaluate(line2)).toBe('stabilizing');
    expect(detector.evaluate(line2)).toBe('trigger');
  });
});
