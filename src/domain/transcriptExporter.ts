import { z } from 'zod';
import type { DialogueTranslation, GlossaryEntry } from '../shared/types';
import { stripDirectionalIsolates } from './arabicFormatter';

const IncomingGlossaryItemSchema = z.object({
  id: z.string().min(1).optional(),
  source: z.string().trim().min(1).max(120),
  target: z.string().trim().min(1).max(120),
  genderHint: z.enum(['male', 'female', 'neutral']).optional()
});

const IncomingGlossaryPackSchema = z.union([
  z.array(IncomingGlossaryItemSchema),
  z.object({
    entries: z.array(IncomingGlossaryItemSchema)
  })
]);

function formatSrtTimestamp(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(safeMs / 3_600_000);
  const minutes = Math.floor((safeMs % 3_600_000) / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function countExportableDialogueItems(
  historyNewestFirst: DialogueTranslation[]
): number {
  return historyNewestFirst.filter(
    (item) => item.arabicRaw.trim().length > 0 || item.choices.length > 0
  ).length;
}

/**
 * Formats session dialogue history chronologically (oldest to newest) as readable UTF-8 text.
 */
export function formatDialogueHistoryAsTxt(historyNewestFirst: DialogueTranslation[]): string {
  const chronological = [...historyNewestFirst]
    .filter((item) => item.arabicRaw.trim().length > 0 || item.choices.length > 0)
    .reverse();

  if (chronological.length === 0) {
    return '';
  }

  return chronological
    .map((item) => {
      const timeStr = new Date(item.timestamp).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      const speaker = item.speaker?.trim() || item.speakerOriginal?.trim() || '';
      const header = speaker ? `[${timeStr}] ${speaker}:` : `[${timeStr}]`;
      const body = stripDirectionalIsolates(item.arabicRaw).trim();
      const choicesLines = item.choices
        .map((c) => {
          const text = stripDirectionalIsolates(c.arabic).trim();
          return text ? `  - [${c.index}] ${text}` : '';
        })
        .filter(Boolean);
      const originalLine = item.originalText.trim() ? `  (${item.originalText.trim()})` : '';
      return [header, body, ...choicesLines, originalLine].filter(Boolean).join('\n');
    })
    .join('\n\n');
}

/**
 * Formats session dialogue history chronologically as standard SubRip (.srt) cues
 * with strictly monotonic relative timestamps from the first captured line.
 */
export function formatDialogueHistoryAsSrt(historyNewestFirst: DialogueTranslation[]): string {
  const chronological = [...historyNewestFirst]
    .filter((item) => item.arabicRaw.trim().length > 0 || item.choices.length > 0)
    .reverse();

  if (chronological.length === 0) {
    return '';
  }

  const baseTimestamp = chronological[0].timestamp;
  let lastEndMs = 0;

  return chronological
    .map((item, idx) => {
      const speaker = item.speaker?.trim() || item.speakerOriginal?.trim() || '';
      const rawBodyLines =
        item.arabicRaw.trim().length > 0
          ? item.arabicLines.length > 0
            ? item.arabicLines.map((l) => stripDirectionalIsolates(l).trim()).filter(Boolean)
            : [stripDirectionalIsolates(item.arabicRaw).trim()].filter(Boolean)
          : [];
      const choiceLines = item.choices
        .map((c) => {
          const text = stripDirectionalIsolates(c.arabic).trim();
          return text ? `[${c.index}] ${text}` : '';
        })
        .filter(Boolean);

      const combinedLines = [...rawBodyLines, ...choiceLines];
      if (combinedLines.length === 0) {
        return '';
      }

      const textBlock = [
        speaker ? `${speaker}: ${combinedLines[0]}`.trim() : combinedLines[0],
        ...combinedLines.slice(1)
      ]
        .filter(Boolean)
        .join('\n');

      const rawStart = Math.max(0, item.timestamp - baseTimestamp);
      const startMs = Math.max(lastEndMs, rawStart);
      const wordsEstimate = Math.max(2, textBlock.split(/\s+/).length);
      const durationMs = Math.min(8000, Math.max(2200, wordsEstimate * 360));
      const endMs = startMs + durationMs;
      lastEndMs = endMs;

      return `${idx + 1}\n${formatSrtTimestamp(startMs)} --> ${formatSrtTimestamp(endMs)}\n${textBlock}`;
    })
    .filter(Boolean)
    .join('\n\n');
}

export function serializeGlossaryPackJson(entries: GlossaryEntry[]): string {
  return JSON.stringify(
    {
      format: 'qalam-glossary-v1',
      exportedAt: new Date().toISOString(),
      entries: entries.map((e) => ({
        source: e.source.trim(),
        target: e.target.trim(),
        genderHint: e.genderHint ?? 'neutral'
      }))
    },
    null,
    2
  );
}

/**
 * Parses and validates an imported Qalam glossary pack (.json), deduplicating by source term.
 */
export function parseGlossaryPackJson(rawJson: string): GlossaryEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON glossary file');
  }

  const validated = IncomingGlossaryPackSchema.safeParse(parsed);
  if (!validated.success) {
    throw new Error('Invalid glossary pack schema');
  }

  const rawItems = Array.isArray(validated.data) ? validated.data : validated.data.entries;
  const seen = new Set<string>();
  const normalized: GlossaryEntry[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    const key = item.source.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    normalized.push({
      id: item.id?.trim() || `imp-${Date.now()}-${i}`,
      source: item.source.trim(),
      target: item.target.trim(),
      genderHint: item.genderHint ?? 'neutral'
    });
  }

  return normalized;
}
