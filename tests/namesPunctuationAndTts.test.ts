import { describe, expect, it } from 'vitest';
import { extractCleanGameDialogue } from '../src/application/translationService';
import {
  formatArabicSubtitle,
  normalizeArabicPunctuation
} from '../src/domain/arabicFormatter';
import {
  extractProperNamesFromDialogue,
  isLikelySpeakerNameplate,
  polishArabicGameTranslation,
  repairOcrPunctuationAndSpacing,
  rewriteEnglishGameIdiomsForTranslation,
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

  it('extracts Star Rail character nameplates (March 7th), filters corner UI, and normalizes English game idioms', () => {
    const starRailDialogue = extractCleanGameDialogue(
      'Auto | Hide | Skip\nUID: 701234567\nMarch 7th\nTrailblazer, watch out! Don\'t sweat it.\nTap anywhere to continue',
      'en-US',
      false
    );
    expect(starRailDialogue.speakerHint).toBe('March 7th');
    expect(starRailDialogue.bodyText).toBe("Trailblazer, watch out! Don't sweat it.");
    expect(transliterateLatinNameToArabic('March 7th')).toBe('مارتش سيفنث');

    const rewritten = rewriteEnglishGameIdiomsForTranslation(
      "Don't sweat it. We've got your back, partner."
    );
    expect(rewritten.toLowerCase()).toContain('do not worry');
    expect(rewritten.toLowerCase()).toContain('we will protect you');
    expect(
      rewriteEnglishGameIdiomsForTranslation(
        "Seriously? Spill it, you're out of your mind!"
      ).toLowerCase()
    ).toContain('tell me the truth');
    expect(polishArabicGameTranslation('بجد؟ اسكبها، لا تتعرق. حصلنا على ظهرك، شريك.')).toBe(
      'حقاً؟ تكلم بصراحة، لا تقلق. نحن نحميك، يا رفيقي.'
    );

    // Windows Taskbar Search + icon-glyph OCR garbage ("Search p:-CD" & "UID•. 701234567") must be completely ignored
    const taskbarSearchNoise = extractCleanGameDialogue('Search p:-CD\n01:19\nENG\nUID•. 701234567', 'auto', false);
    expect(taskbarSearchNoise.bodyText).toBe('');
    const spacedSearchNoise = extractCleanGameDialogue('Start Search p: -CD', 'auto', false);
    expect(spacedSearchNoise.bodyText).toBe('');
    const searchPhraseNoise = extractCleanGameDialogue('Type here to search', 'auto', false);
    expect(searchPhraseNoise.bodyText).toBe('');

    // Ensure colloquial MT leakage is strictly sanitized to literary Fusha
    expect(
      polishArabicGameTranslation('قلتلك قبل كده خليك مستعد، استنى عشان نبدأ دلوقتي!')
    ).toBe('قلت لك من قبل كن مستعد، انتظر لكي نبدأ الآن!');
  });

  it('preserves literary punctuation (colons mid-sentence, quotes, em-dashes, and short dashed/quoted lines) without breaking sentences', () => {
    const colonSentence = extractCleanGameDialogue(
      'All I know is this: "Listen closely," she whispered—never look back!',
      'en-US',
      false
    );
    expect(colonSentence.speakerHint).toBeNull();
    expect(colonSentence.bodyText).toBe(
      'All I know is this: "Listen closely," she whispered—never look back!'
    );

    const onlyProblem = extractCleanGameDialogue(
      'Only one problem: the bridge has already collapsed.',
      'en-US',
      false
    );
    expect(onlyProblem.speakerHint).toBeNull();

    // Closing quotes must never get a stray space injected after commas/punctuation
    expect(
      repairOcrPunctuationAndSpacing('"Listen to me carefully," she whispered, "we leave at dawn."')
    ).toBe('"Listen to me carefully," she whispered, "we leave at dawn."');

    // Short literary lines with dashes, quotes, or trailing I... must not be deleted as HUD noise
    for (const line of ['-Why?', 'Wait—', '"Stop!"', '"I..."']) {
      const ext = extractCleanGameDialogue(line, 'en-US', false);
      expect(ext.bodyText).toBe(line);
    }

    // Capitalized literary abstractions and speaker role badges must never get mangled as personal names
    expect(
      extractProperNamesFromDialogue(
        'The High Elder spoke of Time, Memory, Destiny, and Destruction before Dawn.'
      )
    ).toEqual([]);
    expect(transliterateLatinNameToArabic('Soldier')).toBe('الجندي');
    expect(transliterateLatinNameToArabic('Guard')).toBe('الحارس');
    expect(transliterateLatinNameToArabic('Narrator')).toBe('الراوي');
    expect(transliterateLatinNameToArabic('Mysterious Voice')).toBe('صوت غامض');

    // "for good" must only become "forever" after leaving/ending verbs, never in "for good and justice"
    expect(rewriteEnglishGameIdiomsForTranslation('We fight for good and justice!')).toBe(
      'We fight for good and justice!'
    );
    expect(rewriteEnglishGameIdiomsForTranslation('She left the city for good.')).toBe(
      'She left the city forever.'
    );
  });

  it('repairs OCR contraction spacing, pipe/l pronoun misreads, and RPG combat/idiom calques', () => {
    expect(repairOcrPunctuationAndSpacing("| don 't think l'm ready for this |")).toBe(
      "I don't think I'm ready for this"
    );
    expect(repairOcrPunctuationAndSpacing("l'll show you why we can' t stop now.")).toBe(
      "I'll show you why we can't stop now."
    );
    expect(repairOcrPunctuationAndSpacing("| Stay behind the gate!")).toBe(
      'Stay behind the gate!'
    );

    expect(
      rewriteEnglishGameIdiomsForTranslation(
        'Keep your silver blade drawn before it lunges from the mist!'
      )
    ).toBe('Keep your silver blade unsheathed before it pounces out of the mist!');
    expect(
      rewriteEnglishGameIdiomsForTranslation("We're barely holding it together as it is.")
    ).toBe("We're barely staying composed as it is.");

    expect(polishArabicGameTranslation('أبقِ نصلك الفضي مرسومًا يا تريل بليزر!')).toBe(
      'أبقِ نصلك الفضي مسلولاً يا الرائد!'
    );
    expect(polishArabicGameTranslation('يتسبب في ضرر حريق بنسبة +30%')).toBe(
      'يتسبب في ضرر ناري بنسبة +30%'
    );
  });
});
