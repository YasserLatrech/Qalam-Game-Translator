import fs from 'node:fs/promises';
import path from 'node:path';
import type { ConfigStorePort } from '../../application/ports';
import {
  ArabicVoiceIdSchema,
  AppSettingsSchema,
  DEFAULT_APP_SETTINGS
} from '../../shared/schemas';
import type { AppSettings } from '../../shared/types';

export class JsonConfigStore implements ConfigStorePort {
  private readonly filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'qalam-settings.json');
  }

  public async load(): Promise<AppSettings> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsedObj = JSON.parse(raw) as Record<string, unknown>;

      // Normalize legacy voice IDs before schema validation so user region/glossary are preserved
      if (parsedObj.voice && typeof parsedObj.voice === 'object') {
        const v = parsedObj.voice as Record<string, unknown>;
        if (!ArabicVoiceIdSchema.safeParse(v.voiceId).success) {
          v.voiceId = 'ar-JO-SanaNeural';
          v.rate = 0.98;
        }
      }

      const validated = AppSettingsSchema.safeParse(parsedObj);
      if (validated.success) {
        const data = validated.data;

        if (data.activeProvider === 'gemini' && !data.credentials.geminiApiKey.trim()) {
          data.activeProvider = 'open_gpt';
        }
        if (data.arabicStyle === 'moroccan_darija') {
          data.arabicStyle = 'cinematic_fusha';
        }
        if (data.watchIntervalMs === 450) {
          data.watchIntervalMs = 260;
        } else if (data.watchIntervalMs < 240) {
          // Upgrade aggressive 180ms defaults to 340ms so games experience zero FPS/DXGI stutter
          data.watchIntervalMs = 340;
        }
        if (data.credentials.openrouterModel === 'openai/gpt-5.4-mini') {
          data.credentials.openrouterModel = 'google/gemini-2.5-flash';
        }
        if (data.credentials.openaiModel === 'gpt-4o-mini') {
          data.credentials.openaiModel = 'gpt-4.1-mini';
        }
        if (
          (data.voice.voiceId === 'ar-SA-ZariyahNeural' &&
            Math.abs(data.voice.rate - 1.04) < 0.01) ||
          (data.voice.voiceId === 'ar-AE-FatimaNeural' &&
            Math.abs(data.voice.rate - 1.0) < 0.01)
        ) {
          data.voice.voiceId = 'ar-JO-SanaNeural';
          data.voice.rate = 0.98;
        }

        return data;
      }
      return structuredClone(DEFAULT_APP_SETTINGS);
    } catch {
      return structuredClone(DEFAULT_APP_SETTINGS);
    }
  }

  public save(settings: AppSettings): Promise<void> {
    const payload = JSON.stringify(settings, null, 2);
    const nextWrite = this.writeQueue.then(async () => {
      const dir = path.dirname(this.filePath);
      await fs.mkdir(dir, { recursive: true });
      const tempPath = `${this.filePath}.tmp`;
      await fs.writeFile(tempPath, payload, 'utf-8');
      await fs.rename(tempPath, this.filePath);
    });
    this.writeQueue = nextWrite.catch(() => undefined);
    return nextWrite;
  }
}
