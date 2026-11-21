import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DialogueDedupGate,
  REAPPEAR_SUPPRESS_MS,
  toDedupSourceSnapshot
} from '../src/application/dialogueDedupGate';
import type { ExtractedGameDialogue } from '../src/domain/dialogueExtractor';
import type { DialogueTranslation } from '../src/shared/types';

function makeTranslation(overrides: Partial<DialogueTranslation> = {}): DialogueTranslation {
  return {
    id: 'tr-1',
    timestamp: Date.now(),
    hasDialogue: true,
    kind: 'dialogue',
    speaker: 'مارتش سفنث',
    speakerOriginal: 'March 7th',
    arabicRaw: 'أولاً لا تذعر يا ترايل بليزر، فنحن لم نضل طريقنا حقاً.',
    arabicFormatted: 'أولاً لا تذعر يا ترايل بليزر، فنحن لم نضل طريقنا حقاً.',
    arabicLines: ['أولاً لا تذعر يا ترايل بليزر، فنحن لم نضل طريقنا حقاً.'],
    choices: [],
    originalText: 'First off, do not panic Trailblazer. We are not actually lost.',
    providerUsed: 'open_gpt',
    latencyMs: 320,
    fromCache: false,
    ...overrides
  };
}

describe('DialogueDedupGate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T02:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('suppresses uninterrupted story-mode repeats past 60s and tolerates noisy speaker badge drift', () => {
    const gate = new DialogueDedupGate();
    const extracted: ExtractedGameDialogue = {
      speakerHint: 'March 7th',
      bodyText: 'First off, do not panic Trailblazer. We are not actually lost.',
      choicesHint: []
    };
    const published = makeTranslation();
    const snap = toDedupSourceSnapshot(extracted, 'cinematic_fusha');

    const first = gate.evaluatePublish(published, 'cinematic_fusha', snap, false);
    expect(first.kind).toBe('publish');
    if (first.kind === 'publish') {
      expect(first.speak).toBe(true);
    }

    // Wait 95 seconds (longer than 60s manual re-appear window) while auto-watch keeps scanning
    vi.advanceTimersByTime(95_000);

    const driftedSpeaker: ExtractedGameDialogue = {
      speakerHint: 'March /',
      bodyText: 'First off, do not panic Trailblazer. We are not actually lost.',
      choicesHint: []
    };
    const repeat = gate.findUninterruptedRepeat(
      driftedSpeaker,
      'cinematic_fusha',
      true,
      published
    );
    expect(repeat?.id).toBe('tr-1');
  });

  it('suppresses transient 1-frame empty cutscene flickers via clearActiveOnly without dropping published lock', () => {
    const gate = new DialogueDedupGate();
    const extracted: ExtractedGameDialogue = {
      speakerHint: 'Himeko',
      bodyText: 'May this journey lead us starward.',
      choicesHint: []
    };
    const snap = toDedupSourceSnapshot(extracted, 'cinematic_fusha');
    const published = makeTranslation({
      id: 'tr-himeko',
      speaker: 'هيميكو',
      speakerOriginal: 'Himeko',
      arabicRaw: 'عسى أن تقودنا هذه الرحلة نحو النجوم.',
      originalText: 'May this journey lead us starward.'
    });

    gate.evaluatePublish(published, 'cinematic_fusha', snap, true);
    gate.clearActiveOnly();

    // Even if OCR re-reads within 15s (e.g. cutscene camera cut) and AI rewords slightly, gate skips repeat
    vi.advanceTimersByTime(REAPPEAR_SUPPRESS_MS - 5000);
    const reworded = makeTranslation({
      id: 'tr-himeko-2',
      speaker: 'هيميكو',
      speakerOriginal: 'Himeko',
      arabicRaw: 'ليت هذه الرحلة تبلغ بنا النجوم.',
      originalText: 'May this journey lead us starward.'
    });
    const decision = gate.evaluatePublish(reworded, 'cinematic_fusha', snap, false);
    expect(decision.kind).toBe('skip_identical');
    if (decision.kind === 'skip_identical') {
      expect(decision.preserved.id).toBe('tr-himeko');
    }
  });

  it('suppresses duplicate voice and replaces history row when typewriter prefix reveals more characters', () => {
    const gate = new DialogueDedupGate();
    const part1: ExtractedGameDialogue = {
      speakerHint: 'Dan Heng',
      bodyText: 'Do not rush into the Stellaron chamber without',
      choicesHint: []
    };
    const snap1 = toDedupSourceSnapshot(part1, 'cinematic_fusha');
    const tr1 = makeTranslation({
      id: 'tr-dan-1',
      speaker: 'دان هنغ',
      speakerOriginal: 'Dan Heng',
      arabicRaw: 'لا تندفع نحو حجرة الستيلارون بدون',
      originalText: part1.bodyText
    });

    gate.evaluatePublish(tr1, 'cinematic_fusha', snap1, true);
    vi.advanceTimersByTime(1100);

    const part2: ExtractedGameDialogue = {
      speakerHint: 'Dan Heng',
      bodyText: 'Do not rush into the Stellaron chamber without checking the seal.',
      choicesHint: []
    };
    const snap2 = toDedupSourceSnapshot(part2, 'cinematic_fusha');
    const tr2 = makeTranslation({
      id: 'tr-dan-2',
      speaker: 'دان هنغ',
      speakerOriginal: 'Dan Heng',
      arabicRaw: 'لا تندفع نحو حجرة الستيلارون بدون فحص الختم.',
      originalText: part2.bodyText
    });

    const decision = gate.evaluatePublish(tr2, 'cinematic_fusha', snap2, true);
    expect(decision.kind).toBe('publish');
    if (decision.kind === 'publish') {
      expect(decision.replaceTopHistoryId).toBe('tr-dan-1');
      expect(decision.speak).toBe(false);
    }
  });

  it('rejects noisy partial OCR dropouts of the active sentence while letting genuinely new lines pass', () => {
    const gate = new DialogueDedupGate();
    const fullExtracted: ExtractedGameDialogue = {
      speakerHint: 'Kafka',
      bodyText: 'Listen carefully, Trailblazer, we cannot let the Antimatter Legion reach the core.',
      choicesHint: []
    };
    const fullSnap = toDedupSourceSnapshot(fullExtracted, 'cinematic_fusha');
    const fullTr = makeTranslation({
      id: 'tr-kafka-full',
      speaker: 'كافكا',
      speakerOriginal: 'Kafka',
      arabicRaw: 'استمع جيداً أيها الرائد، لا يمكننا السماح لفيلق المادة المضادة بالوصول إلى النواة.',
      originalText: fullExtracted.bodyText
    });

    gate.evaluatePublish(fullTr, 'cinematic_fusha', fullSnap, true);

    // Background glow truncates last 2 words / corrupts 1 word while same sentence remains visible
    const truncatedGlitch: ExtractedGameDialogue = {
      speakerHint: 'Kafka',
      bodyText: 'Listen carefully, Trailblazer, we cannot let the Antimatter Legion',
      choicesHint: []
    };
    expect(
      gate.findUninterruptedRepeat(truncatedGlitch, 'cinematic_fusha', true, fullTr)?.id
    ).toBe('tr-kafka-full');

    const garbledWordGlitch: ExtractedGameDialogue = {
      speakerHint: 'Kafka',
      bodyText: 'Listen carefully Trailblazcr we cannt let the Antimatter Legion reach the core',
      choicesHint: []
    };
    expect(
      gate.findUninterruptedRepeat(garbledWordGlitch, 'cinematic_fusha', true, fullTr)?.id
    ).toBe('tr-kafka-full');

    // Genuinely new line even by the SAME speaker MUST NOT be suppressed
    const newLine: ExtractedGameDialogue = {
      speakerHint: 'Kafka',
      bodyText: 'Head for the eastern docking bay before the seal collapses!',
      choicesHint: []
    };
    expect(gate.findUninterruptedRepeat(newLine, 'cinematic_fusha', true, fullTr)).toBeNull();

    // Extended continuation with new trailing words and an opening OCR wobble MUST replace the partial fragment
    const extendedFull: ExtractedGameDialogue = {
      speakerHint: 'Kafka',
      bodyText:
        'Llsten carefully, Trailblazer, we cannot let the Antimatter Legion reach the core and destroy the main vault!',
      choicesHint: []
    };
    expect(gate.findUninterruptedRepeat(extendedFull, 'cinematic_fusha', true, fullTr)).toBeNull();
  });
});
