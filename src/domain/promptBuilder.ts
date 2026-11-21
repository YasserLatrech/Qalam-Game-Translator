import type {
  ArabicStyleMode,
  GameGenrePreset,
  GlossaryEntry
} from '../shared/types';
import type { ContextLineSummary } from './dialogueMemory';

const FUSHA_CINEMATIC_DIRECTIVE = `الأسلوب: تعريب استوديوهات ألعاب AAA باللغة العربية الفصحى المعاصرة السليمة 100%.
- التزم بالفصحى الصافية الحية بإيقاع درامي رشيق يناسب سرعة قراءة المشهد، وممنوع تماماً استخدام أي عامية أو دارجة أو لهجة محلية (ممنوع: دلوقتي، وش، عشان، كذا، غادي، بزاف، ما نقدر).
- راعِ مطابقة التذكير والتأنيث بدقة، وضع تشكيلاً خفيفاً عند اللبس النحوي فقط بدون مبالغة أو حشو.`;

const STYLE_DIRECTIVES: Record<ArabicStyleMode, string> = {
  cinematic_fusha: FUSHA_CINEMATIC_DIRECTIVE,

  clear_fusha: `الأسلوب: اللغة العربية الفصحى المبسّطة والواضحة 100% بأسلوب التعريب الاحترافي السلس، خالية تماماً من الركاكة والحرفية ومن أي لهجات محلية أو عامية أو دارجة.`,

  moroccan_darija: FUSHA_CINEMATIC_DIRECTIVE
};

const GENRE_DIRECTIVES: Record<GameGenrePreset, string> = {
  rpg_fantasy: 'العالم: فانتازيا وتقمّص أدوار ملحمي (RPG).',
  action_scifi: 'العالم: أكشن وتكتيك وخيال علمي سريع الإيقاع.',
  visual_novel: 'العالم: رواية مرئية ودراما شخصيات عاطفية.',
  horror_mystery: 'العالم: رعب نفسي وغموض متوتر.',
  general: 'العالم: عام — التقط نبرة المشهد وسياقه فوراً.'
};

export interface PromptContextInput {
  style: ArabicStyleMode;
  genre: GameGenrePreset;
  glossary: GlossaryEntry[];
  recentContext: ContextLineSummary[];
  compactOutput?: boolean;
  visionMode?: boolean;
}

export function buildLocalizationSystemPrompt(ctx: PromptContextInput): string {
  const glossaryBlock =
    ctx.glossary.length > 0
      ? `\nقاموس المصطلحات الإلزامي:\n${ctx.glossary
          .map(
            (g) =>
              `- "${g.source}" => "${g.target}"${
                g.genderHint ? ` (${g.genderHint})` : ''
              }`
          )
          .join('\n')}`
      : '';

  const historyBlock =
    ctx.recentContext.length > 0
      ? `\nسياق الجمل السابقة مباشرة (لتناسق الضمائر وجنس المتحدث فقط):\n${ctx.recentContext
          .slice(-3)
          .map(
            (line, idx) =>
              `${idx + 1}. ${line.speakerOriginal ? `[${line.speakerOriginal}] ` : ''}"${
                line.originalText
              }" -> "${line.arabicRaw}"`
          )
          .join('\n')}`
      : '';

  const schemaSample = ctx.visionMode
    ? `{"hasDialogue":true,"original":"Exact visible text verbatim","speakerOriginal":null,"speaker":null,"kind":"dialogue","arabic":"الترجمة العربية السلسة","choices":[]}`
    : ctx.compactOutput
      ? `{"hasDialogue":true,"kind":"dialogue","speaker":null,"speakerOriginal":null,"arabic":"الترجمة العربية السلسة","choices":[]}`
      : `{"hasDialogue":true,"kind":"dialogue","speaker":null,"speakerOriginal":null,"arabic":"الترجمة العربية السلسة","choices":[],"original":"Original text"}`;

  const groundingDirective = ctx.visionMode
    ? `قواعد القراءة البصرية ومنع الهلوسة (إلزامية):
1. أعد كائن JSON واحداً صالحاً فقط { ... } بدون شرح أو markdown.
2. انسخ في "original" الكلمات الواضحة والظاهرة فعلاً في صورة اللعبة فقط، وترجم الجملة أو الفقرة كاملةً من أول كلمة إلى آخر كلمة بدون اختصار أو حذف أي جزء. ممنوع تماماً اختراع كلمات أو تخمين حوار غير مقروء.
3. تجاهل أزرار الواجهة والشاشات الجانبية (Auto, Hide, Log, Skip, History, UID, Pause, Tap anywhere to continue, Hold to skip) ومهام الزاوية العلوية وعدادات FPS والصحة؛ وإذا خلت الصورة من حوار قصة أو سرد أو خيارات حوار أعد فوراً: {"hasDialogue":false} ولا تكتب اعتذاراً داخل "arabic".`
    : `قواعد حاسمة لمنع الهلوسة:
1. أعد كائن JSON واحد فقط { ... } بدون أي شرح أو markdown.
2. ترجم النص بأكمله من أول كلمة إلى آخر كلمة بالمعنى الكامل بدون اختصار أو حذف أي جملة أو عبارة، ولا تترك أي كلمة إنجليزية أو فرنسية عادية بدون تعريب (عدا أزرار التحكم مثل [RB])، وممنوع إضافة جمل أو أحداث غير موجودة في النص.
3. تجاهل أزرار الواجهة (Auto, Hide, Log, Skip, History, UID) وعدادات FPS والذخيرة والرموز العشوائية؛ إن لم يوجد حوار قصة واضح أعد: {"hasDialogue":false} فقط.`;

  return `أنت مخرج تعريب ألعاب فيديو محترف. حوّل الحوار الأدبي والتمثيلي التالي إلى عربية فصحى أدبية طبيعية 100% وسليمة نحواً وإعراباً، وأعد JSON صالحاً فقط.

${STYLE_DIRECTIVES[ctx.style]}
${GENRE_DIRECTIVES[ctx.genre]}${glossaryBlock}${historyBlock}

${groundingDirective}
4. افصل اسم المتحدث فقط إذا كان اسم شخصية/لقب واضحاً في "speaker" و"speakerOriginal" (ترجم الألقاب مثل Guard => "الحارس" وNarrator => "الراوي"، ونقحر الأسماء الشخصية صوتياً)، ولا تكرر الاسم في بداية "arabic".
5. ترجم التعابير الاصطلاحية والاستعارات الأدبية بمعناها البلاغي السليم لا حرفياً ("for good" = للأبد إذا كان بعد رحيل/توقف، و"I've got your back" = سأساندك، مع منع أي عامية).
6. اضبط التذكير والتأنيث والمطابقة النحوية بدقة («تلك البوابة» وليس «ذلك البوابة»، وخاطب الشخصيات حسب جنسها)، واحفظ علامات الترقيم الأدبية («...»، «،»، «؛»، «؟»، «—»). داخل JSON استخدم «...» أو \\"...\\" للكلام المقتبس حتى لا ينكسر JSON، وأبقِ أزرار [RB] [E] [X] واضحة.
7. إذا وُجدت خيارات للاعب اجعل "kind": "choices" وضعها في "choices" كمصفوفة {"index":1,"arabic":"..."}.

صيغة JSON المطلوبة:
${schemaSample}`;
}

export function buildTextUserPrompt(
  extractedText: string,
  speakerHint?: string | null,
  choicesHint?: string[]
): string {
  const parts: string[] = [];
  if (speakerHint) {
    parts.push(`Speaker: ${speakerHint}`);
  }
  parts.push(`Dialogue Text:\n${extractedText}`);
  if (choicesHint && choicesHint.length > 0) {
    parts.push(
      `Player Choices:\n${choicesHint.map((c, i) => `[${i + 1}] ${c}`).join('\n')}`
    );
  }
  return `ترجم حوار اللعبة التالي تعريباً طبيعياً سلساً 100% وأعد JSON فقط:\n\n${parts.join('\n\n')}`;
}
