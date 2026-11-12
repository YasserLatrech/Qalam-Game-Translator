import type { ArabicStyleMode, DialogueTranslation } from '../shared/types';

export interface ContextLineSummary {
  speaker: string | null;
  speakerOriginal: string | null;
  originalText: string;
  arabicRaw: string;
}

export class DialogueContextMemory {
  private readonly maxContextLines: number;
  private readonly maxCacheEntries: number;
  private recentLines: ContextLineSummary[] = [];
  private cache = new Map<string, DialogueTranslation>();

  constructor(maxContextLines = 8, maxCacheEntries = 150) {
    this.maxContextLines = maxContextLines;
    this.maxCacheEntries = maxCacheEntries;
  }

  private buildCacheKey(sourceText: string, style: ArabicStyleMode): string {
    const normalized = sourceText.trim().replace(/\s+/g, ' ').toLowerCase();
    return `${style}::${normalized}`;
  }

  public record(translation: DialogueTranslation, style: ArabicStyleMode): void {
    if (!translation.hasDialogue || !translation.arabicRaw.trim()) {
      return;
    }

    const origTrimmed = translation.originalText.trim();
    if (origTrimmed.length > 0) {
      const key = this.buildCacheKey(origTrimmed, style);
      if (this.cache.has(key)) {
        this.cache.delete(key);
      }
      this.cache.set(key, translation);
      if (this.cache.size > this.maxCacheEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (typeof oldestKey === 'string') {
          this.cache.delete(oldestKey);
        }
      }
    }

    // Avoid pushing duplicate consecutive context entries
    const last = this.recentLines[this.recentLines.length - 1];
    if (last && last.originalText === origTrimmed && last.arabicRaw === translation.arabicRaw) {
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
    style: ArabicStyleMode
  ): DialogueTranslation | null {
    const trimmed = sourceText.trim();
    if (!trimmed) return null;

    const key = this.buildCacheKey(trimmed, style);
    const hit = this.cache.get(key);
    if (!hit) return null;

    return {
      ...hit,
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
