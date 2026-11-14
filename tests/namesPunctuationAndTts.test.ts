import { describe, expect, it } from 'vitest';
import { extractCleanGameDialogue } from '../src/application/translationService';
import {
  formatArabicSubtitle,
  normalizeArabicPunctuation
} from '../src/domain/arabicFormatter';
import {
  extractProperNamesFromDialogue,
  isLikelySpeakerNameplate,
  repairOcrPunctuationAndSpacing,
  transliterateLatinNameToArabic
} from '../src/domain/dialogueTextNormalizer';
import { prepareArabicSpeechText } from '../src/infrastructure/tts/arabicNeuralTts';

describe('Proper Names, Punctuation Repair & Feminine TTS Prep', () => {
  it('repairs missing spaces after periods/commas and normalizes OCR ellipses without breaking numbers', () => {
    expect(
      repairOcrPunctuationAndSpacing(
        "Wait.Don't move,Faith! Ash spotted Hunter near Rose's camp."
      )
    ).toBe("Wait. Don't move, Faith! Ash spotted Hunter near Rose's camp.");

    expect(
      repairOcrPunctuationAndSpacing('Wait . . . Geralt , listen ! Cost is 1,250 gold .')
    ).toBe('Wait... Geralt, listen! Cost is 1,250 gold.');

    expect(repairOcrPunctuationAndSpacing('Talk to Mr.Price at dawn.')).toBe(
      'Talk to Mr. Price at dawn.'
    );
  });

  it('detects Title-Case speaker nameplates on line 1 without confusing normal sentences', () => {
    expect(
      isLikelySpeakerNameplate('Arthur Morgan', 'We need to move before dawn, Dutch.')
    ).toBe(true);
    expect(
      isLikelySpeakerNameplate('Melina', 'Greetings, traveler from beyond the fog.')
    ).toBe(true);
    expect(isLikelySpeakerNameplate('Keep your blade', 'Hold [RB] to parry!')).toBe(
      false
    );

    const extracted = extractCleanGameDialogue(
      'Arthur Morgan\nWe need to move before dawn, Dutch.',
      'auto'
    );
    expect(extracted.speakerHint).toBe('Arthur Morgan');
    expect(extracted.bodyText).toBe('We need to move before dawn, Dutch.');
  });

  it('extracts Capitalized Proper Names inside sentences and vocatives while ignoring pronouns/starters', () => {
    const names1 = extractProperNamesFromDialogue(
      'Hold your fire, Soap, until Bill signals.'
    );
    expect(names1).toEqual(['Soap', 'Bill']);

    const names2 = extractProperNamesFromDialogue(
      'Grace, listen to me. Will is still inside the tower, and Dutch has the key.'
    );
    expect(names2).toContain('Grace');
    expect(names2).toContain('Will');
    expect(names2).toContain('Dutch');

    expect(transliterateLatinNameToArabic('Soap')).toBe('سوب');
    expect(transliterateLatinNameToArabic('Dutch')).toBe('داتش');
    expect(transliterateLatinNameToArabic('Captain Price')).toBe('الكابتن برايس');
    expect(transliterateLatinNameToArabic('Faith')).toBe('فيث');

    expect(extractProperNamesFromDialogue('Draw Silver Sword')).toEqual([]);
    expect(extractProperNamesFromDialogue('Drink Cat Potion')).toEqual([]);
    expect(extractProperNamesFromDialogue('Talk To Vesemir')).toEqual(['Vesemir']);
  });

  it('normalizes Arabic periods, ellipses, and commas cleanly and keeps trailing period outside Latin LRI', () => {
    expect(normalizeArabicPunctuation('انتظر . . .لا تتحرك,يا جيرالت!')).toBe(
      'انتظر... لا تتحرك، يا جيرالت!'
    );

    const formatted = formatArabicSubtitle('تحدث مع Geralt.');
    // Trailing period must stay outside the LTR isolate of Geralt
    expect(formatted).toContain('\u2066Geralt\u2069.');
  });

  it('cleans controller tags and BiDi isolates for smooth Arabic voice narration', () => {
    const spoken = prepareArabicSpeechText(
      '\u2067اضغط على \u2066[RB]\u2069 لصدّ الهجوم يا جيرالت!\u2069',
      [{ index: 1, arabic: 'اهجم الآن [E]' }],
      false
    );
    expect(spoken).toBe('اضغط على لصدّ الهجوم يا جيرالت!');
  });
});
