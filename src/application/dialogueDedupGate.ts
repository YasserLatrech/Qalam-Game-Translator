import {
  areArabicOutputsEquivalent,
  areDialoguesNearDuplicate,
  areDialoguesSameActiveLine,
  computeBigramDiceSimilarity,
  isDialoguePrefixExtension,
  type ExtractedGameDialogue
} from '../domain/dialogueExtractor';
import type { ArabicStyleMode, DialogueTranslation } from '../shared/types';

export const REAPPEAR_SUPPRESS_MS = 60_000;
const MAX_ACTIVE_ALIASES = 4;

export interface DedupSourceSnapshot {
  style: ArabicStyleMode;
  speakerHint: string | null;
  bodyKey: string;
  compositeKey: string;
}

export interface PublishedEntryRecord extends DedupSourceSnapshot {
  translation: DialogueTranslation;
  publishedAt: number;
}

export type PublishAction =
  | { kind: 'skip_identical'; preserved: DialogueTranslation }
  | { kind: 'publish'; speak: boolean; replaceTopHistoryId?: string };

export function buildLookupKeyFromExtracted(extracted: ExtractedGameDialogue): string {
  return extracted.choicesHint.length > 0
    ? `${extracted.bodyText}\n${extracted.choicesHint.join('\n')}`
    : extracted.bodyText;
}

export function toDedupSourceSnapshot(
  extracted: ExtractedGameDialogue,
  style: ArabicStyleMode
): DedupSourceSnapshot {
  const bodyKey = buildLookupKeyFromExtracted(extracted).trim();
  const speaker = extracted.speakerHint?.trim() || null;
  return {
    style,
    speakerHint: speaker,
    bodyKey,
    compositeKey: speaker ? `${speaker}: ${bodyKey}` : bodyKey
  };
}

function isExtractedSameDialogue(
  extracted: ExtractedGameDialogue,
  style: ArabicStyleMode,
  candidate: DedupSourceSnapshot,
  aliases: ReadonlyArray<string> = []
): boolean {
  if (candidate.style !== style) {
    return false;
  }
  const current = toDedupSourceSnapshot(extracted, style);
  const bodyMatches =
    areDialoguesNearDuplicate(current.bodyKey, candidate.bodyKey) ||
    areDialoguesNearDuplicate(current.compositeKey, candidate.compositeKey) ||
    areDialoguesSameActiveLine(candidate.bodyKey, current.bodyKey) ||
    aliases.some(
      (alias) =>
        areDialoguesNearDuplicate(current.bodyKey, alias) ||
        areDialoguesSameActiveLine(alias, current.bodyKey)
    );
  if (!bodyMatches) {
    return false;
  }

  const speakerA = extracted.speakerHint?.trim().toLowerCase() ?? '';
  const speakerB = candidate.speakerHint?.trim().toLowerCase() ?? '';
  if (speakerA && speakerB && speakerA !== speakerB) {
    const relatedSpeaker =
      speakerA.includes(speakerB) ||
      speakerB.includes(speakerA) ||
      computeBigramDiceSimilarity(speakerA, speakerB) >= 0.72;
    if (!relatedSpeaker && current.bodyKey.length < 22) {
      return false;
    }
  }
  return true;
}

/**
 * Stateful subtitle/voice deduplication gate preventing repeated translations or speech
 * across 3D scene jitter, brief empty flickers, noisy partial OCR wobbles, and pauses.
 */
export class DialogueDedupGate {
  private lastActiveSource: DedupSourceSnapshot | null = null;
  private lastPublishedEntry: PublishedEntryRecord | null = null;
  private activeAliases: string[] = [];

  public clearActiveOnly(): void {
    // Preserve lastPublishedEntry so transient 1-frame empty cutscene flickers never replay voice
    this.lastActiveSource = null;
  }

  public reset(): void {
    this.lastActiveSource = null;
    this.lastPublishedEntry = null;
    this.activeAliases = [];
  }

  public markActiveSource(snapshot: DedupSourceSnapshot): void {
    // Preserve longer clean bodyKey over shorter noisy OCR flickers
    if (
      this.lastActiveSource &&
      this.lastActiveSource.style === snapshot.style &&
      areDialoguesSameActiveLine(this.lastActiveSource.bodyKey, snapshot.bodyKey)
    ) {
      this.recordActiveAlias(snapshot.bodyKey);
      if (snapshot.bodyKey.length < this.lastActiveSource.bodyKey.length) {
        return;
      }
    }
    this.lastActiveSource = snapshot;
  }

  private recordActiveAlias(bodyKey: string): void {
    const trimmed = bodyKey.trim();
    if (!trimmed || this.activeAliases.includes(trimmed)) return;
    this.activeAliases.push(trimmed);
    if (this.activeAliases.length > MAX_ACTIVE_ALIASES) {
      this.activeAliases.shift();
    }
  }

  public findUninterruptedRepeat(
    extracted: ExtractedGameDialogue,
    style: ArabicStyleMode,
    isFromAutoWatch: boolean,
    previousCurrent: DialogueTranslation | null
  ): DialogueTranslation | null {
    if (
      previousCurrent &&
      this.lastActiveSource &&
      isExtractedSameDialogue(extracted, style, this.lastActiveSource, this.activeAliases)
    ) {
      return previousCurrent;
    }

    if (
      this.lastPublishedEntry &&
      (isFromAutoWatch ||
        Date.now() - this.lastPublishedEntry.publishedAt <= REAPPEAR_SUPPRESS_MS) &&
      isExtractedSameDialogue(extracted, style, this.lastPublishedEntry, this.activeAliases)
    ) {
      return this.lastPublishedEntry.translation;
    }

    return null;
  }

  public evaluateCachedHit(
    cached: DialogueTranslation,
    activeSource: DedupSourceSnapshot
  ): { speak: boolean } {
    const prev = this.lastPublishedEntry;
    const isUninterruptedSame =
      prev !== null &&
      prev.style === activeSource.style &&
      (areDialoguesNearDuplicate(activeSource.bodyKey, prev.bodyKey) ||
        areArabicOutputsEquivalent(
          cached.arabicRaw,
          cached.choices,
          prev.translation.arabicRaw,
          prev.translation.choices
        ));

    this.lastActiveSource = activeSource;
    this.lastPublishedEntry = {
      ...activeSource,
      translation: cached,
      publishedAt: Date.now()
    };

    return { speak: !isUninterruptedSame };
  }

  public evaluatePublish(
    finalized: DialogueTranslation,
    style: ArabicStyleMode,
    sourceSnap: DedupSourceSnapshot | null,
    isContinuousAutoScreen: boolean
  ): PublishAction {
    const prev = this.lastPublishedEntry;
    const withinWindow =
      prev !== null &&
      (isContinuousAutoScreen || Date.now() - prev.publishedAt <= REAPPEAR_SUPPRESS_MS);
    const sameArabic = Boolean(
      prev &&
        areArabicOutputsEquivalent(
          finalized.arabicRaw,
          finalized.choices,
          prev.translation.arabicRaw,
          prev.translation.choices
        )
    );
    const sameSource = Boolean(
      sourceSnap &&
        prev?.bodyKey &&
        (areDialoguesNearDuplicate(sourceSnap.bodyKey, prev.bodyKey) ||
          areDialoguesSameActiveLine(prev.bodyKey, sourceSnap.bodyKey))
    );

    if (prev && prev.style === style && withinWindow && (sameArabic || sameSource)) {
      return { kind: 'skip_identical', preserved: prev.translation };
    }

    const isContinuation = Boolean(
      isContinuousAutoScreen &&
        prev &&
        prev.style === style &&
        Date.now() - prev.publishedAt <= 4500 &&
        sourceSnap?.bodyKey &&
        prev.bodyKey &&
        isDialoguePrefixExtension(prev.bodyKey, sourceSnap.bodyKey)
    );
    const suppressContinuationVoice = Boolean(
      isContinuation &&
        prev &&
        prev.translation.arabicRaw.length >= 26 &&
        prev.translation.arabicRaw.length / Math.max(1, finalized.arabicRaw.length) >= 0.55
    );

    const effectiveSnap: DedupSourceSnapshot = sourceSnap ?? {
      style,
      speakerHint: finalized.speakerOriginal,
      bodyKey: finalized.originalText,
      compositeKey: finalized.speakerOriginal
        ? `${finalized.speakerOriginal}: ${finalized.originalText}`
        : finalized.originalText
    };
    if (!isContinuation && !sameSource) {
      this.activeAliases = [effectiveSnap.bodyKey];
    } else {
      this.recordActiveAlias(effectiveSnap.bodyKey);
    }
    this.lastActiveSource = effectiveSnap;
    this.lastPublishedEntry = {
      ...effectiveSnap,
      translation: finalized,
      publishedAt: Date.now()
    };

    return {
      kind: 'publish',
      speak: !suppressContinuationVoice,
      replaceTopHistoryId: isContinuation ? prev?.translation.id : undefined
    };
  }
}
