import type {
  ArabicStyleMode,
  GameGenrePreset,
  GlossaryEntry
} from '../shared/types';
import type { ContextLineSummary } from './dialogueMemory';

const STYLE_DIRECTIVES: Record<ArabicStyleMode, string> = {
  cinematic_fusha: `الأسلوب: تعريب استوديوهات ألعاب AAA (بمستوى The Witcher 3 و God of War و Red Dead Redemption) بفصحى سينمائية حية 100%.
- ممنوع الترجمة الحرفية وممنوع أي ألفاظ عامية (ممنوع دلوقتي/وش/عشان/كذا/ما نقدر): انقل المعنى الدرامي والمشاعر بإيقاع رشيق موجز يناسب سرعة قراءة الترجمة ("Stay sharp! Something's off" ← "خُذ حذرك! هناك أمرٌ مريب"، "Don't push your luck" ← "لا تتمادَ"، "We're sitting ducks!" ← "نحن هدفٌ مكشوف!").
- ضع تشكيلاً خفيفاً ذكياً فقط عند اللبس النحوي (أنتَ/أنتِ أو الشدّة المهمة) بدون إغراق بالسكون.`,

  clear_fusha: `الأسلوب: فصحى معاصرة رشيقة ومباشرة جداً بأسلوب استوديوهات التعريب الاحترافية، مكثفة المعنى، خالية تماماً من الحرفية ومن أي عامية أو لهجات محلية (ممنوع كذا/ما نقدر/عشان/وش).`,

  moroccan_darija: `الأسلوب: الدارجة المغربية القحّة والطبيعية 100% بالحروف العربية (بدون عرنسة/أرقام وبدون خلطها بالمشرقي أو الفصحى المتكلفة).
- استخدم النداء المغربي "أ" فقط عند مخاطبة شخص مباشرةً ("Hey Dutch!" ← "أ داتش!"، "Watch out, Geralt!" ← "ردّ بالك أ جيرالت!")، ولا تضعه في الغائب ("Dutch says" ← "قال لينا داتش"). استعمل تراكيب مغربية أصيلة وسلسة (ردّ بالك، ما تعيّقش، واش من نيتك؟، راه باقا لداخل، دابا، ما نقدروش نبقاو هنا).`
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
      ? `\nسياق الحوارات السابقة مباشرة (لربط الضمائر والجنس الدلالي):\n${ctx.recentContext
          .slice(-4)
          .map(
            (line, idx) =>
              `${idx + 1}. ${line.speakerOriginal ? `[${line.speakerOriginal}] ` : ''}"${
                line.originalText
              }" -> "${line.arabicRaw}"`
          )
          .join('\n')}`
      : '';

  const schemaSample = ctx.compactOutput
    ? `{"hasDialogue":true,"kind":"dialogue","speaker":null,"speakerOriginal":null,"arabic":"الترجمة العربية الطبيعية السلسة","choices":[]}`
    : `{"hasDialogue":true,"kind":"dialogue","speaker":null,"speakerOriginal":null,"arabic":"الترجمة العربية الطبيعية السلسة","choices":[],"original":"Original text"}`;

  return `أنت مخرج تعريب ودبلجة ألعاب فيديو من الدرجة المدفوعة. حوّل الحوار إلى عربية طبيعية 100% كأنها كُتبت بالعربية أصلاً، وأخرج كائن JSON صالحاً فقط.

${STYLE_DIRECTIVES[ctx.style]}
${GENRE_DIRECTIVES[ctx.genre]}${glossaryBlock}${historyBlock}

قواعد حاسمة:
1. أعد كائن JSON واحد فقط { ... } بدون أي شرح أو markdown.
2. تجاهل عدادات FPS والذخيرة والرموز العشوائية وأزرار القوائم المعزولة؛ إن لم يوجد حوار/رسالة واضحة اجعل "hasDialogue": false و"arabic": "" ولا تخمّن.
3. إذا احتوى نص OCR على خطأ حرف طفيف من خلفية اللعبة (مثل l'm بدل I'm أو كلمة ناقصة حرفاً)، صحّح فهمك من السياق بصمت وقدّم الترجمة السليمة مباشرة.
4. افصل اسم المتحدث في "speaker" (منقحراً بالعربية) و"speakerOriginal"، ولا تكرر الاسم في بداية "arabic".
5. أسماء الأعلام (Grace, Will, Price, Soap, Dutch, Faith, Bill, Ash, Rose, Hunter, Yennefer...) تُنقحر صوتياً (غريس، ويل، برايس، سوب، داتش، فيث، ينيفر...) ولا تُترجم حرفياً أبداً.
6. حافظ على أزرار التحكم [RB] [E] [X] داخل "arabic" بصياغة طبيعية بدون "على" قبل الزر ("اضغط [RB] لصدّ الضربة!").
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
