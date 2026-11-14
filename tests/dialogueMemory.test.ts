import { describe, it, expect } from 'vitest';
import { DialogueContextMemory } from '../src/domain/dialogueMemory';
import type { DialogueTranslation } from '../src/shared/types';

function mockTranslation(id: string, orig: string, ar: string, speaker = 'آرثر'): DialogueTranslation {
  return {
    id,
    timestamp: Date.now(),
    hasDialogue: true,
    kind: 'dialogue',
    speaker,
    speakerOriginal: 'Arthur',
    arabicRaw: ar,
    arabicFormatted: ar,
    arabicLines: [ar],
    choices: [],
    originalText: orig,
    providerUsed: 'gemini',
    latencyMs: 320,
    fromCache: false
  };
}

describe('DialogueContextMemory', () => {
  it('maintains a rolling window of recent lines and serves instant cache hits per Arabic style', () => {
    const memory = new DialogueContextMemory(3);

    const t1 = mockTranslation('1', 'Stay close to me!', 'ابقَ قريباً مني!');
    const t2 = mockTranslation('2', 'The gate is locked.', 'البوابة موصدة.');
    const t3 = mockTranslation('3', 'Find the iron key.', 'اعثر على المفتاح الحديدي.');
    const t4 = mockTranslation('4', 'Watch your step!', 'انتبه لخطواتك!');

    memory.record(t1, 'cinematic_fusha');
    memory.record(t2, 'cinematic_fusha');
    memory.record(t3, 'cinematic_fusha');
    memory.record(t4, 'cinematic_fusha');

    // Rolling context keeps last 3
    const recent = memory.getRecentContext();
    expect(recent).toHaveLength(3);
    expect(recent[0].originalText).toBe('The gate is locked.');
    expect(recent[2].originalText).toBe('Watch your step!');

    // Exact normalized cache hit for same style
    const cached = memory.lookupBySource('  the gate is locked. ', 'cinematic_fusha');
    expect(cached).not.toBeNull();
    expect(cached?.arabicRaw).toBe('البوابة موصدة.');

    // Different style should miss cache so user gets fresh translation in new style
    const styleMiss = memory.lookupBySource('the gate is locked.', 'moroccan_darija');
    expect(styleMiss).toBeNull();
  });

  it('recovers cache hits under WinRT OCR punctuation/glyph jitter without matching distinct lines', () => {
    const memory = new DialogueContextMemory(5);

    const line = mockTranslation(
      '10',
      "Save your breath, Geralt! Calling the shots is my department now.",
      'وفّر أنفاسك يا جيرالت، فالأمر بيدي الآن.',
      'ينيفر'
    );
    memory.record(line, 'cinematic_fusha');

    // Slight OCR jitter: missing comma, '.' -> '!', 'll' -> 'II'
    const jitterHit = memory.lookupBySource(
      'Save your breath Geralt CaIIing the shots is my department now',
      'cinematic_fusha'
    );
    expect(jitterHit).not.toBeNull();
    expect(jitterHit?.arabicRaw).toBe('وفّر أنفاسك يا جيرالت، فالأمر بيدي الآن.');
    expect(jitterHit?.fromCache).toBe(true);

    // Recording same near-duplicate does not duplicate recentContext
    memory.record(
      mockTranslation(
        '11',
        'Save your breath Geralt! Calling the shots is my department now',
        'وفّر أنفاسك يا جيرالت، فالأمر بيدي الآن.',
        'ينيفر'
      ),
      'cinematic_fusha'
    );
    expect(memory.getRecentContext()).toHaveLength(1);

    // Distinct short/word-swapped line must NOT collide
    memory.record(
      mockTranslation('12', 'I need the red key now.', 'أحتاج المفتاح الأحمر الآن.'),
      'cinematic_fusha'
    );
    const blueKeyMiss = memory.lookupBySource('I need the blue key now.', 'cinematic_fusha');
    expect(blueKeyMiss).toBeNull();
  });
});
