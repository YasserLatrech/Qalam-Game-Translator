import { AppError, type AiTranslatorPort } from '../../application/ports';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings } from '../../shared/types';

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

  private async translateSingleSegment(
    text: string,
    sourceLang: 'en' | 'fr'
  ): Promise<string> {
    const trimmed = text.trim();
    if (!trimmed) return '';

    // Protect game button tokens like [RB], [E], [L1] with numeric placeholders during MT
    const tokens: string[] = [];
    const masked = trimmed.replace(/\[[A-Za-z0-9+_/\-\s]+\]/g, (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `{{BTN_${idx}}}`;
    });

    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      masked.slice(0, 480)
    )}&langpair=${sourceLang}|ar`;

    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(10000)
    });

    if (!res.ok) {
      throw new AppError(
        `QuickFree HTTP ${res.status}`,
        'FREE_TRANSLATE_ERROR',
        'تعذر الاتصال بخدمة الترجمة السريعة المجانية — يُنصح بإضافة مفتاح Gemini أو Groq المجاني'
      );
    }

    const data = (await res.json()) as MyMemoryApiResponse;
    let translated = data.responseData?.translatedText?.trim() ?? '';

    if (!translated) {
      throw new AppError(
        'Empty response from free translation endpoint',
        'EMPTY_FREE_TRANSLATION',
        'لم تُرجع الخدمة المجانية نصاً — أضف مفتاح Gemini أو Groq المجاني لأفضل جودة'
      );
    }

    // Restore protected button tokens
    translated = translated.replace(/\{\{\s*BTN_(\d+)\s*\}\}/gi, (_, numStr: string) => {
      const idx = Number.parseInt(numStr, 10);
      return tokens[idx] ?? '';
    });

    return translated;
  }

  public async translateFromText(
    userPrompt: string,
    _systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    const { speaker, dialogue, choices } = extractDialogueAndChoicesFromPrompt(userPrompt);
    const isFrench =
      settings.sourceLanguage === 'fr-FR' ||
      /[éèêàùçœîô]/i.test(dialogue);
    const langCode: 'en' | 'fr' = isFrench ? 'fr' : 'en';

    const arabicDialogue = await this.translateSingleSegment(dialogue, langCode);

    const translatedChoices = await Promise.all(
      choices.map(async (c, index) => ({
        index: index + 1,
        arabic: await this.translateSingleSegment(c, langCode),
        original: c
      }))
    );

    return {
      hasDialogue: arabicDialogue.length > 0 || translatedChoices.length > 0,
      kind: translatedChoices.length > 0 ? 'choices' : 'dialogue',
      speaker: speaker,
      speakerOriginal: speaker,
      arabic: arabicDialogue,
      choices: translatedChoices,
      original: dialogue
    };
  }
}
