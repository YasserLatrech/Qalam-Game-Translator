import type {
  ArabicStyleMode,
  GameGenrePreset,
  GlossaryEntry
} from '../shared/types';
import type { ContextLineSummary } from './dialogueMemory';

const STYLE_DIRECTIVES: Record<ArabicStyleMode, string> = {
  cinematic_fusha: `الأسلوب المطلوب: تعريب ألعاب احترافي بالفصحى السينمائية السلسة (مثل التعريب الرسمي لألعاب The Witcher 3 و God of War و Ghost of Tsushima).
- تجنّب الترجمة الحرفية الركيكة تماماً؛ انقل المعنى، النبرة العاطفية، السخرية، أو التوتر الدرامي بعربية طبيعية بليغة ومباشرة.
- أضف التشكيل الجزئي الذكي فقط عند الضرورة لمنع اللبس (مثل: أنتَ / أنتِ، المبني للمجهول مثل قُتِلَ، أو الشدّة المهمة) ولا تُفرط في التشكيل الكامل كي تظل القراءة سريعة ومريحة للعين أثناء اللعب.
- راعِ التذكير والتأنيث بدقة بناءً على سياق الحوار السابق وهوية المتحدث والمخاطَب.`,

  clear_fusha: `الأسلوب المطلوب: عربية فصحى معاصرة واضحة، سريعة القراءة، ومباشرة جداً (مثالية للقوائم، المهام، الحوارات السريعة، وشرح المهارات).
- استخدم جملاً قصيرة مكثفة وواضحة المعنى بدون تعقيد لفظي.
- حافظ على مصطلحات اللعب المختصرة مثل [RB] أو HP كما هي عند الحاجة.`,

  moroccan_darija: `الأسلوب المطلوب: الدارجة المغربية الطبيعية المكتوبة بالحروف العربية الفصيحة الواضحة (بدون عرنسة/أرقام).
- اجعل الحوار عفوياً، حماسياً، وطبيعياً كما يتحدث اللاعبون المغاربة، مع الحفاظ على هيبة المشاهد الدرامية أو روح الدعابة حسب الموقف.
- اكتب الكلمات بحروف عربية مقروءة بوضوح تام (مثال: "رد بالك! كاين شي حد مورا الباب!"، "اش كدير هنا؟").`
};

const GENRE_DIRECTIVES: Record<GameGenrePreset, string> = {
  rpg_fantasy:
    'نوع اللعبة: تقمّص أدوار وعوالم خيالية (RPG / Fantasy). استخدم مفردات تناسب العوالم الملحمية، السيوف، السحر، الطوائف، والممالك.',
  action_scifi:
    'نوع اللعبة: أكشن وخيال علمي (Action / Sci-Fi / Cyberpunk). استخدم لغة حادة وسريعة تناسب التكنولوجيا، العمليات التكتيكية، والقتال.',
  visual_novel:
    'نوع اللعبة: رواية مرئية / أنمي / دراما شخصيات (Visual Novel / JRPG). اهتم جداً بنبرة المشاعر، علاقة الشخصيات، والخيارات الحوارية.',
  horror_mystery:
    'نوع اللعبة: رعب وغموض وتحقيق (Horror / Mystery). حافظ على التوتر النفسي، الغموض، والهدوء المقلق في صياغة الجمل.',
  general:
    'نوع اللعبة: عام. اختر النبرة الأنسب تلقائياً حسب مضمون النص الظاهر.'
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
      ? `\nقاموس المصطلحات والشخصيات الإلزامي (التزم به حرفياً):\n${ctx.glossary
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
      ? `\nسياق الحوارات السابقة مباشرة في نفس المشهد (للحفاظ على استمرارية الضمائر والتذكير/التأنيث وأسماء الشخصيات):\n${ctx.recentContext
          .map(
            (line, idx) =>
              `${idx + 1}. ${line.speakerOriginal ? `[${line.speakerOriginal}] ` : ''}"${
                line.originalText
              }" -> "${line.arabicRaw}"`
          )
          .join('\n')}`
      : '';

  return `أنت كبير مترجمي حوارات ألعاب الفيديو (Lead Game Localization Director) إلى اللغة العربية.
مهمتك قراءة حوار اللعبة الظاهر (من الصورة أو النص المستخرج) وإنتاج ترجمة عربية متقنة، طبيعية، وسينمائية.

${STYLE_DIRECTIVES[ctx.style]}
${GENRE_DIRECTIVES[ctx.genre]}${glossaryBlock}${historyBlock}

قواعد صارمة للإخراج:
1. أجب بملف JSON صالح فقط بدون أي شرح إضافي قبله أو بعده.
2. إذا كانت الصورة تلتقط شاشة اللعبة كاملةً، تجاهل تماماً عدادات الإطارات (FPS)، البوصلة، أرقام الدم/الذخيرة الجانبية، وعناوين النوافذ، وركّز حصراً على صندوق الحوار الرئيسي، الترجمة السفلية (Subtitles)، رسائل القصة، أو خيارات اللاعب.
3. إذا كانت الصورة/النص فارغاً من أي حوار أو رسالة لعبة قابلة للقراءة، اجعل "hasDialogue": false.
4. افصل اسم الشخصية المتحدثة (إن وجد في أعلى صندوق الحوار أو قبل نقطتين) في حقل "speaker" (معرّباً أو منقحراً بالعربية) و"speakerOriginal" (باللغة الأصلية)، ولا تكرر اسم المتحدث داخل حقل "arabic".
5. إذا كان المعروض قائمة خيارات للاعب (Dialogue Choices)، ضع سؤال/جملة الموقف إن وجدت في "arabic" وضع كل خيار مترجماً في مصفوفة "choices" مع جعل "kind": "choices".
6. حافظ على رموز أزرار التحكم مثل [E] أو [RB] أو [L1] كما هي بين أقواسها دون ترجمة حروف الأزرار.
7. قاعدة الأسماء العلم (Proper Names): أي اسم يبدأ بحرف كبير (Capital Letter) في وسط الجملة أو بعد فاصلة للمخاطبة (مثل: Grace, Will, Price, Soap, Dutch, Faith, Bill, Ash, Rose, Hunter) هو اسم شخصية أو مكان — إيّاك أن تترجم معناه الحرفي ككلمة عادية (مثلاً لا تترجم Price إلى "سعر"، ولا Will إلى "سوف"، ولا Grace إلى "نعمة"، ولا Soap إلى "صابون"، ولا Dutch إلى "هولندي")؛ بل اكتبه منقحراً بالعربية بدقة (برايس، ويل، غريس، سوب، داتش، فيث...) ما لم يرد له تعريب صريح في القاموس أعلاه.
8. قاعدة علامات الترقيم (النقط والفواصل): احترم حدود الجمل عند النقطة (.)، وسكتات الترقّب عند النقاط الثلاث (...)، والفواصل السياقية (،) بدقة تامة دون دمج جملتين معاً أو حذف أي شطر بعد النقطة أو الفاصلة.

صيغة JSON المطلوبة حصراً:
{
  "hasDialogue": true,
  "kind": "dialogue",
  "speaker": "اسم المتحدث بالعربية أو null",
  "speakerOriginal": "Original Speaker Name or null",
  "arabic": "الترجمة العربية المتقنة للحوار هنا",
  "choices": [
    { "index": 1, "arabic": "ترجمة الخيار الأول", "original": "First choice" }
  ],
  "original": "النص الأصلي المستخرج بدقة"
}`;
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
  return `ترجم نص حوار اللعبة التالي وفق التعليمات وأعد JSON فقط:\n\n${parts.join('\n\n')}`;
}
