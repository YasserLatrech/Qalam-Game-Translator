import type {
  ArabicStyleMode,
  GameGenrePreset,
  GlossaryEntry
} from '../shared/types';
import type { ContextLineSummary } from './dialogueMemory';

const STYLE_DIRECTIVES: Record<ArabicStyleMode, string> = {
  cinematic_fusha: `الأسلوب: تعريب ألعاب AAA بالفصحى السينمائية الطبيعية 100% (بمستوى The Witcher 3 و God of War).
- ممنوع الترجمة الحرفية وممنوع أي ألفاظ عامية أو لهجات محلية (مثل "كذا" أو "عشان" أو "ما نقدر" أو "الحين"): انقل المعنى والمشاعر بفصحى أدبية حية كما ينطقها ممثل صوتي متمكّن ("Stay sharp! Something's off" ← "خُذ حذرك! هناك أمرٌ مريب"، "Don't push your luck" ← "لا تتمادَ"، "We're sitting ducks!" ← "نحن هدفٌ مكشوف!").
- ضع تشكيلاً خفيفاً ذكياً فقط عند الحاجة لمنع اللبس (مثل أنتَ/أنتِ أو الشدّة المهمة) بدون إغراق الحروف بالسكون كي ينساب النطق الصوتي متصلاً وطبيعياً.`,

  clear_fusha: `الأسلوب: عربية فصحى معاصرة، رشيقة، ومباشرة جداً بدون أي حرفية أو تكلّف، وخالية تماماً من أي ألفاظ عامية أو خليجية/شامية/مصرية (ممنوع "كذا" أو "ما نقدر" أو "عشان"؛ استخدم فصحى واضحة مثل "لا يمكننا"، "طويلاً"، "لنُنهِ هذا").`,

  moroccan_darija: `الأسلوب: الدارجة المغربية القحّة والطبيعية 100% بالحروف العربية (بدون عرنسة/أرقام وبدون خلطها بالفصحى أو المشرقي).
- استخدم النداء المغربي "أ" فقط عند مخاطبة شخص مباشرةً ("Hey Dutch!" ← "أ داتش!"، "Watch out, Geralt!" ← "ردّ بالك أ جيرالت!")، ولا تضعه أبداً في جملة الغائب ("Dutch says" ← "قال لينا داتش"). استعمل تراكيب مغربية أصيلة وسلسة (ردّ بالك، ما تعيّقش، واش من نيتك؟، راه باقا لداخل، دابا، ما نقدروش نبقاو هنا) بدون سكون مصطنع.`
};

const GENRE_DIRECTIVES: Record<GameGenrePreset, string> = {
  rpg_fantasy: 'عالم اللعبة: فانتازيا وتقمّص أدوار ملحمي (RPG).',
  action_scifi: 'عالم اللعبة: أكشن وتكتيك وخيال علمي سريع الإيقاع.',
  visual_novel: 'عالم اللعبة: رواية مرئية ودراما شخصيات عاطفية.',
  horror_mystery: 'عالم اللعبة: رعب نفسي وغموض متوتر.',
  general: 'عالم اللعبة: عام — استشعر نبرة الموقف تلقائياً.'
};

export interface PromptContextInput {
  style: ArabicStyleMode;
  genre: GameGenrePreset;
  glossary: GlossaryEntry[];
  recentContext: ContextLineSummary[];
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
      ? `\nسياق الحوارات السابقة مباشرة:\n${ctx.recentContext
          .slice(-4)
          .map(
            (line, idx) =>
              `${idx + 1}. ${line.speakerOriginal ? `[${line.speakerOriginal}] ` : ''}"${
                line.originalText
              }" -> "${line.arabicRaw}"`
          )
          .join('\n')}`
      : '';

  return `أنت مخرج تعريب ودبلجة ألعاب فيديو محترف. حوّل حوار اللعبة إلى عربية طبيعية وسلسة 100% كأنها كُتبت بالعربية أصلاً، وأخرج كائن JSON صالحاً فقط.

${STYLE_DIRECTIVES[ctx.style]}
${GENRE_DIRECTIVES[ctx.genre]}${glossaryBlock}${historyBlock}

قواعد حاسمة:
1. أعد كائن JSON واحد فقط { ... } بدون أي شرح أو نص خارجه.
2. تجاهل عدادات FPS والذخيرة والرموز العشوائية؛ إذا كان النص مجرد أرقام أو حروف مقطّعة بلا معنى أو أزرار قوائم أو لا يوجد حوار/رسالة واضحة، اجعل "hasDialogue": false و"arabic": "" ولا تخمّن أي ترجمة.
3. افصل اسم المتحدث في "speaker" (معرّباً) و"speakerOriginal"، ولا تكرره داخل "arabic".
4. أسماء الأعلام (Grace, Will, Price, Soap, Dutch, Faith, Bill, Ash, Rose, Hunter...) تُنقحر صوتياً (غريس، ويل، برايس، سوب، داتش، فيث...) ولا يُترجم معناها المعجمي أبداً.
5. حافظ على أزرار التحكم مثل [RB] أو [E] داخل "arabic" بدون حرف الجر "على" قبلها (اكتب: "اضغط [RB] لصدّ الضربة!" لتبقى سليمة عند القراءة).
6. إذا وُجدت خيارات للاعب اجعل "kind": "choices" وضعها في مصفوفة "choices".

صيغة JSON المطلوبة:
{"hasDialogue":true,"kind":"dialogue","speaker":null,"speakerOriginal":null,"arabic":"الترجمة العربية الطبيعية السلسة","choices":[],"original":"Original text"}`;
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
