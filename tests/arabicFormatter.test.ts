import { describe, it, expect } from 'vitest';
import {
  formatArabicSubtitle,
  balanceArabicSubtitleLines,
  parseAiStructuredResponse
} from '../src/domain/arabicFormatter';

describe('ArabicSubtitleFormatter', () => {
  it('converts Latin punctuation adjacent to Arabic into proper Arabic punctuation without corrupting numbers', () => {
    const raw = 'هل أنت مستعد, يا جيرالت? لقد خسرت 1,250 ذهبية; انتبه!';
    const formatted = formatArabicSubtitle(raw);

    expect(formatted).toContain('مستعد،');
    expect(formatted).toContain('جيرالت؟');
    expect(formatted).toContain('ذهبية؛');
    expect(formatted).toContain('1,250');
  });

  it('wraps embedded game button prompts and Latin stats in Unicode LTR isolates so brackets never flip', () => {
    const raw = 'اضغط على [RB] لتفادي الهجوم واستعادة +250 HP فوراً!';
    const formatted = formatArabicSubtitle(raw);

    // LRI (\u2066) ... PDI (\u2069) around [RB] and +250 HP
    expect(formatted).toContain('\u2066[RB]\u2069');
    expect(formatted).toContain('+250 HP');
    expect(formatted.startsWith('\u2067')).toBe(true);
    expect(formatted.endsWith('\u2069')).toBe(true);
  });

  it('strips markdown bold markers and stray outer quotes cleanly', () => {
    const raw = '"**لا تقترب من البوابة المظلمة!**"';
    const formatted = formatArabicSubtitle(raw);

    expect(formatted).not.toContain('**');
    expect(formatted).toContain('لا تقترب من البوابة المظلمة!');
  });

  it('balances long Arabic subtitles into two visually even lines instead of leaving an orphan word', () => {
    const text =
      'لقد انتظرنا عودتك طويلاً أيها المحارب الشجاع في هذه القلعة المهجورة منذ قرون';
    const lines = balanceArabicSubtitleLines(text, 46);

    expect(lines.length).toBe(2);
    const diff = Math.abs(lines[0].length - lines[1].length);
    expect(diff).toBeLessThan(22);
  });

  it('parses fenced JSON from AI responses and falls back gracefully on plain Arabic text', () => {
    const fenced = '```json\n{"hasDialogue":true,"kind":"dialogue","speaker":"آرثر","speakerOriginal":"Arthur","arabic":"احذروا الكمين!","original":"Watch out for the ambush!"}\n```';
    const parsed = parseAiStructuredResponse(fenced);

    expect(parsed.hasDialogue).toBe(true);
    expect(parsed.speaker).toBe('آرثر');
    expect(parsed.arabic).toBe('احذروا الكمين!');

    const plainFallback = 'توقف مكانك ولا تتحرك!';
    const fallbackParsed = parseAiStructuredResponse(plainFallback);
    expect(fallbackParsed.hasDialogue).toBe(true);
    expect(fallbackParsed.arabic).toBe('توقف مكانك ولا تتحرك!');
  });

  it('keeps multi-word Latin phrases in a single LRI span, handles punctuation after quotes/names, and rejects leaked JSON wrappers', () => {
    const formatted = formatArabicSubtitle('هل شاهدت "Astral Express"? اذهب إلى محطة Lady Evelyn; الآن.');
    expect(formatted).toContain('"\u2066Astral Express\u2069"؟');
    expect(formatted).toContain('\u2066Lady Evelyn\u2069؛');
    expect(formatArabicSubtitle('"استمع عن كثب," همست.')).toBe('\u2067"استمع عن كثب،" همست.\u2069');

    const malformedWithInnerQuotes =
      '{"hasDialogue":true,"kind":"dialogue","speaker":null,"speakerOriginal":null,"arabic":"قالت: "ابقَ هنا" ثم رحلت.","original":"She said: \\"Stay here\\" and left."}';
    const recovered = parseAiStructuredResponse(malformedWithInnerQuotes);
    expect(recovered.hasDialogue).toBe(true);
    expect(recovered.arabic).toContain('ابقَ هنا');

    const leakedJsonText = 'Here is the JSON:\n{"hasDialogue":true,"arabic":"غير مكتمل';
    expect(parseAiStructuredResponse(leakedJsonText).hasDialogue).toBe(false);
  });
});
