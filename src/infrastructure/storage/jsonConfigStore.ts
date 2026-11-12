import fs from 'node:fs/promises';
import path from 'node:path';
import type { ConfigStorePort } from '../../application/ports';
import { AppSettingsSchema, DEFAULT_APP_SETTINGS } from '../../shared/schemas';
import type { AppSettings } from '../../shared/types';

export class JsonConfigStore implements ConfigStorePort {
  private readonly filePath: string;

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'qalam-settings.json');
  }

  public async load(): Promise<AppSettings> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsedJson: unknown = JSON.parse(raw);
      const validated = AppSettingsSchema.safeParse(parsedJson);
      if (validated.success) {
        const data = validated.data;
        // Auto-upgrade untouched v1.0 legacy defaults to Open GPT & Next-Gen Smooth Voice
        if (data.activeProvider === 'gemini' && !data.credentials.geminiApiKey.trim()) {
          data.activeProvider = 'open_gpt';
        }
        if (data.credentials.openrouterModel === 'google/gemini-2.5-flash') {
          data.credentials.openrouterModel = 'openai/gpt-5.4-mini';
        }
        if (data.credentials.openaiModel === 'gpt-4o-mini') {
          data.credentials.openaiModel = 'gpt-4.1-mini';
        }
        if (
          data.voice.voiceId === 'ar-SA-ZariyahNeural' &&
          Math.abs(data.voice.rate - 1.04) < 0.005
        ) {
          data.voice.voiceId = 'ar-AE-FatimaNeural';
          data.voice.rate = 1.0;
        }
        return data;
      }
      return structuredClone(DEFAULT_APP_SETTINGS);
    } catch {
      return structuredClone(DEFAULT_APP_SETTINGS);
    }
  }

  public async save(settings: AppSettings): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(settings, null, 2), 'utf-8');
    await fs.rename(tempPath, this.filePath);
  }
}
