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
2. انسخ في "original" الكلمات الواضحة والظاهرة فعلاً في صورة اللعبة فقط. ممنوع تماماً اختراع كلمات أو استكمال جمل غير مرئية أو تخمين حوار غير مقروء.
3. تجاهل عدادات FPS والصحة والذخيرة والخريطة المصغرة وأزرار التحكم المنفردة المعزولة؛ وإذا خلت الصورة من حوار أو سرد أو خيارات واضحة أعد فوراً: {"hasDialogue":false} ولا تكتب اعتذاراً داخل "arabic".`
    : `قواعد حاسمة لمنع الهلوسة:
1. أعد كائن JSON واحد فقط { ... } بدون أي شرح أو markdown.
2. ترجم فقط المعنى الموجود حرفياً في النص المزوّد، وممنوع تماماً إضافة جمل أو أحداث أو أسماء غير موجودة في النص.
3. تجاهل عدادات FPS والذخيرة والرموز العشوائية وأزرار القوائم المعزولة؛ إن لم يوجد حوار واضح أعد: {"hasDialogue":false} فقط.`;

  return `أنت مخرج تعريب ودبلجة ألعاب فيديو محترف. حوّل الحوار إلى عربية طبيعية 100% سلسة الفهم، وأخرج JSON صالحاً فقط.

${STYLE_DIRECTIVES[ctx.style]}
${GENRE_DIRECTIVES[ctx.genre]}${glossaryBlock}${historyBlock}

${groundingDirective}
4. افصل اسم المتحدث في "speaker" (منقحراً صوتياً بالعربية) و"speakerOriginal"، ولا تكرر الاسم في بداية "arabic".
5. أسماء الأعلام الشخصية تُنقحر صوتياً بالحروف العربية ولا تُترجم بمعناها المعجمي.
6. حافظ على أزرار التحكم داخل أقواس [RB] [E] [X] بشكل طبيعي بدون حشو ("اضغط [RB] الآن!").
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
