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
        return validated.data;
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
