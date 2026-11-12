import { AppError, type AiTranslatorPort } from '../../application/ports';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings, GlossaryEntry } from '../../shared/types';

interface MyMemoryApiResponse {
  responseData?: {
    translatedText?: string;
  };
  responseStatus?: number | string;
}

function extractDialogueAndChoicesFromPrompt(userPrompt: string): {
  speaker: string | null;
  dialogue: string;
  choices: string[];
} {
  let speaker: string | null = null;
  const speakerMatch = userPrompt.match(/Speaker:\s*(.+)/i);
  if (speakerMatch) {
    speaker = speakerMatch[1].trim();
  }

  let dialogue = userPrompt;
  const dialogueMatch = userPrompt.match(/Dialogue Text:\s*([\s\S]*?)(?:\n\nPlayer Choices:|$)/i);
  if (dialogueMatch) {
    dialogue = dialogueMatch[1].trim();
  }

  const choices: string[] = [];
  const choicesMatch = userPrompt.match(/Player Choices:\s*([\s\S]*)$/i);
  if (choicesMatch) {
    const rawLines = choicesMatch[1]
      .split(/\r?\n/)
      .map((l) => l.replace(/^\[\d+\]\s*/, '').trim())
      .filter(Boolean);
    choices.push(...rawLines);
  }

  return { speaker, dialogue, choices };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class QuickFreeProvider implements AiTranslatorPort {
  public readonly id = 'quick_free' as const;

  public supportsVision(): boolean {
    return false;
  }

  public isConfigured(): boolean {
    return true;
  }

  public async translateFromVision(): Promise<AiStructuredPayload> {
    throw new AppError(
      'QuickFreeProvider requires local OCR text extraction first',
      'VISION_UNSUPPORTED',
      'الوضع السريع يعتمد على القراءة النصية المحلية'
    );
  }

  private async callGoogleGtx(maskedText: string, sourceLang: string): Promise<string> {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sourceLang
    )}&tl=ar&dt=t&q=${encodeURIComponent(maskedText)}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(7500)
    });

    if (!res.ok) {
      throw new Error(`GTX HTTP ${res.status}`);
    }

    const raw: unknown = await res.json();
    if (!Array.isArray(raw) || !Array.isArray(raw[0])) {
      throw new Error('Unexpected GTX payload shape');
    }

    const segments = raw[0] as unknown[];
    const joined = segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();

    if (!joined) {
      throw new Error('Empty GTX translation');
    }
    return joined;
  }

  private async callMyMemoryFallback(
    maskedText: string,
    sourceLang: 'en' | 'fr'
  ): Promise<string> {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      maskedText.slice(0, 440)
    )}&langpair=${sourceLang}|ar`;

    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(9000)
    });

    if (!res.ok) {
      throw new Error(`MyMemory HTTP ${res.status}`);
    }

    const data = (await res.json()) as MyMemoryApiResponse;
    const translated = data.responseData?.translatedText?.trim() ?? '';
    if (
      !translated ||
      /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(translated)
    ) {
      throw new Error('MyMemory quota or length error');
    }
    return translated;
  }

  private async translateSingleSegment(
    text: string,
    settings: AppSettings
  ): Promise<string> {
    const trimmed = text.trim();
    if (!trimmed) return '';

    // Protect game button tokens like [RB], [E], [L1] and custom glossary terms before MT
    const protectedTokens: string[] = [];
    let masked = trimmed.replace(/\[[A-Za-z0-9+_/\-\s]{1,14}\]/g, (match) => {
      const idx = protectedTokens.length;
      protectedTokens.push(match);
      return `⟦${idx}⟧`;
    });

    const sortedGlossary: GlossaryEntry[] = [...settings.glossary].sort(
      (a, b) => b.source.length - a.source.length
    );
    for (const entry of sortedGlossary) {
      const src = entry.source.trim();
      const tgt = entry.target.trim();
      if (!src || !tgt) continue;
      const rx = new RegExp(`\\b${escapeRegExp(src)}\\b`, 'gi');
      masked = masked.replace(rx, () => {
        const idx = protectedTokens.length;
        protectedTokens.push(tgt);
        return `⟦${idx}⟧`;
      });
    }

    const gtxSourceLang =
      settings.sourceLanguage === 'fr-FR'
        ? 'fr'
        : settings.sourceLanguage === 'en-US'
          ? 'en'
          : 'auto';

    let translated = '';
    try {
      translated = await this.callGoogleGtx(masked, gtxSourceLang);
    } catch {
      const isFrench =
        settings.sourceLanguage === 'fr-FR' || /[éèêàùçœîô]/i.test(masked);
      try {
        translated = await this.callMyMemoryFallback(masked, isFrench ? 'fr' : 'en');
      } catch {
        throw new AppError(
          'Free translation endpoints unreachable',
          'FREE_TRANSLATE_ERROR',
          'تعذر الاتصال بخدمة الترجمة المجانية — تأكد من الاتصال بالإنترنت أو أضف مفتاح Gemini / Groq'
        );
      }
    }

    // Restore protected button tokens & glossary replacements
    translated = translated.replace(/⟦\s*(\d+)\s*⟧/g, (_, numStr: string) => {
      const idx = Number.parseInt(numStr, 10);
      return protectedTokens[idx] ?? '';
    });

    return translated.trim();
  }

  public async translateFromText(
    userPrompt: string,
    _systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    const { speaker, dialogue, choices } = extractDialogueAndChoicesFromPrompt(userPrompt);

    const [arabicDialogue, translatedChoices, translatedSpeaker] = await Promise.all([
      dialogue.trim() ? this.translateSingleSegment(dialogue, settings) : Promise.resolve(''),
      Promise.all(
        choices.map(async (c, index) => ({
          index: index + 1,
          arabic: await this.translateSingleSegment(c, settings),
          original: c
        }))
      ),
      speaker && speaker.length >= 2 && speaker.length <= 28
        ? this.translateSingleSegment(speaker, settings).catch(() => speaker)
        : Promise.resolve(speaker)
    ]);

    return {
      hasDialogue: arabicDialogue.length > 0 || translatedChoices.length > 0,
      kind: translatedChoices.length > 0 ? 'choices' : 'dialogue',
      speaker: translatedSpeaker || speaker,
      speakerOriginal: speaker,
      arabic: arabicDialogue,
      choices: translatedChoices,
      original: dialogue
    };
  }
}
