import type { ArabicStyleMode, DialogueTranslation } from '../shared/types';
import {
  areArabicOutputsEquivalent,
  areDialoguesNearDuplicate,
  canonicalizeDialogueForDedup
} from './dialogueExtractor';

export interface ContextLineSummary {
  speaker: string | null;
  speakerOriginal: string | null;
  originalText: string;
  arabicRaw: string;
}

interface CachedTranslationRecord {
  style: ArabicStyleMode;
  lookupSource: string;
  translation: DialogueTranslation;
  fromFallback: boolean;
}

export class DialogueContextMemory {
  private readonly maxContextLines: number;
  private readonly maxCacheEntries: number;
  private recentLines: ContextLineSummary[] = [];
  private cache = new Map<string, CachedTranslationRecord>();

  constructor(maxContextLines = 8, maxCacheEntries = 150) {
    this.maxContextLines = maxContextLines;
    this.maxCacheEntries = maxCacheEntries;
  }

  private buildCacheKey(sourceText: string, style: ArabicStyleMode): string {
    const canonical = canonicalizeDialogueForDedup(sourceText);
    const normalized = canonical || sourceText.trim().replace(/\s+/g, ' ').toLowerCase();
    return `${style}::${normalized}`;
  }

  public record(
    translation: DialogueTranslation,
    style: ArabicStyleMode,
    rawLookupSource?: string,
    fromFallback = false
  ): void {
    if (!translation.hasDialogue || !translation.arabicRaw.trim()) {
      return;
    }

    const origTrimmed = translation.originalText.trim();
    const indexSources = Array.from(
      new Set([rawLookupSource?.trim() ?? '', origTrimmed].filter((s) => s.length > 0))
    );

    for (const sourceStr of indexSources) {
      const key = this.buildCacheKey(sourceStr, style);
      const existing = this.cache.get(key);
      // Never overwrite a verified AI localization with a temporary MT fallback
      if (existing && !existing.fromFallback && fromFallback) {
        continue;
      }
      if (existing) {
        this.cache.delete(key);
      }
      this.cache.set(key, {
        style,
        lookupSource: sourceStr,
        translation,
        fromFallback
      });
      if (this.cache.size > this.maxCacheEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (typeof oldestKey === 'string') {
          this.cache.delete(oldestKey);
        }
      }
    }

    // Do not pollute LLM narrative context memory with raw MT fallbacks
    if (fromFallback) {
      return;
    }

    // Avoid pushing duplicate consecutive context entries even under minor OCR punctuation variance
    const last = this.recentLines[this.recentLines.length - 1];
    if (
      last &&
      (areDialoguesNearDuplicate(last.originalText, origTrimmed) ||
        areArabicOutputsEquivalent(
          last.arabicRaw,
          [],
          translation.arabicRaw,
          translation.choices
        ))
    ) {
      return;
    }

    this.recentLines.push({
      speaker: translation.speaker,
      speakerOriginal: translation.speakerOriginal,
      originalText: origTrimmed,
      arabicRaw: translation.arabicRaw
    });

    if (this.recentLines.length > this.maxContextLines) {
      this.recentLines = this.recentLines.slice(this.recentLines.length - this.maxContextLines);
    }
  }

  public lookupBySource(
    sourceText: string,
    style: ArabicStyleMode,
    includeFallback = false
  ): DialogueTranslation | null {
    const trimmed = sourceText.trim();
    if (!trimmed) return null;

    const key = this.buildCacheKey(trimmed, style);
    const directHit = this.cache.get(key);
    let hitRecord = directHit && (includeFallback || !directHit.fromFallback) ? directHit : undefined;

    if (!hitRecord) {
      // Secondary OCR-jitter resilient scan across cached entries for the active style
      const entries = Array.from(this.cache.values());
      for (let i = entries.length - 1; i >= 0; i--) {
        const candidate = entries[i];
        if (
          candidate.style === style &&
          (includeFallback || !candidate.fromFallback) &&
          areDialoguesNearDuplicate(trimmed, candidate.lookupSource)
        ) {
          hitRecord = candidate;
          break;
        }
      }
    }

    if (!hitRecord) return null;

    return {
      ...hitRecord.translation,
      timestamp: Date.now(),
      latencyMs: 1,
      fromCache: true
    };
  }

  public getRecentContext(): ContextLineSummary[] {
    return [...this.recentLines];
  }

  public clear(): void {
    this.recentLines = [];
    this.cache.clear();
  }
}
