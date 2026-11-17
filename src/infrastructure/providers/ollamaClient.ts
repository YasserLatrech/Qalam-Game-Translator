import type { AppSettings } from '../../shared/types';
import { modelSupportsVision } from './openaiCompatProvider';

/**
 * Local Ollama server discovery cache inspecting loaded Vision and Chat models
 * with short timeouts and 60s caching so offline gaming incurs zero stalls.
 */
export class OllamaClient {
  private checkedAt = 0;
  private checkedUrl = '';
  public visionModel = '';
  public textModel = '';

  public clearCache(): void {
    this.checkedAt = 0;
  }

  public getBaseUrl(settings: AppSettings): string {
    return (settings.credentials.ollamaBaseUrl.trim() || 'http://127.0.0.1:11434').replace(
      /\/+$/,
      ''
    );
  }

  public async discover(settings: AppSettings, fetchFn: typeof fetch): Promise<void> {
    if (fetchFn !== fetch) return;

    const baseUrl = this.getBaseUrl(settings);
    if (this.checkedUrl === baseUrl && Date.now() - this.checkedAt < 60_000) {
      return;
    }

    this.checkedUrl = baseUrl;
    this.checkedAt = Date.now();
    try {
      const res = await fetchFn(`${baseUrl}/api/tags`, {
        method: 'GET',
        signal: AbortSignal.timeout(280)
      });
      if (!res.ok) {
        this.visionModel = '';
        this.textModel = '';
        return;
      }
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      const names = (data.models ?? []).map((m) => String(m.name ?? '').trim()).filter(Boolean);
      const preferred = settings.credentials.ollamaModel.trim();
      const ordered = preferred ? [preferred, ...names.filter((n) => n !== preferred)] : names;
      this.visionModel = ordered.find((n) => modelSupportsVision('ollama', n)) ?? '';
      this.textModel = ordered[0] ?? '';
    } catch {
      this.visionModel = '';
      this.textModel = '';
    }
  }
}
