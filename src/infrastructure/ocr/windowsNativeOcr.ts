import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import readline from 'node:readline';
import {
  AppError,
  type BitmapFrame,
  type DirectRegionOcrResult,
  type LocalOcrPort,
  type OcrLineBox,
  type StructuredOcrResult
} from '../../application/ports';
import type { CaptureRegion, SourceOcrLanguage } from '../../shared/types';

interface WorkerResponsePayload {
  id?: string;
  ok?: boolean;
  text?: string;
  bitmapWidth?: number;
  bitmapHeight?: number;
  lines?: OcrLineBox[];
  previewBase64?: string | null;
  blank?: boolean;
  gridBase64?: string | null;
  base64?: string;
  width?: number;
  height?: number;
  error?: string;
}

interface PendingWorkerRequest {
  resolve: (payload: WorkerResponsePayload) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export type PhysicalRegionResolver = (
  region: CaptureRegion | null
) => Promise<{ x: number; y: number; width: number; height: number }>;

export class WindowsNativeOcr implements LocalOcrPort {
  private worker: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private idleSleepTimer: NodeJS.Timeout | null = null;
  private physicalRegionResolver: PhysicalRegionResolver | null = null;
  private manualCloakHook: (() => Promise<() => void>) | null = null;
  private readonly pending = new Map<string, PendingWorkerRequest>();

  constructor(private readonly scriptPath: string) {}

  public setPhysicalRegionResolver(resolver: PhysicalRegionResolver | null): void {
    this.physicalRegionResolver = resolver;
  }

  public setManualCloakHook(hook: (() => Promise<() => void>) | null): void {
    this.manualCloakHook = hook;
  }

  /**
   * Spawns the native PowerShell + WinRT OCR worker on demand with fast idle sleep.
   */
  public prewarm(): void {
    this.bumpIdleSleepTimer();
    this.ensureWorker();
  }

  private bumpIdleSleepTimer(): void {
    if (this.idleSleepTimer) {
      clearTimeout(this.idleSleepTimer);
    }
    // Automatically reclaim the PowerShell worker after 120s idle so RAM stays minimal
    this.idleSleepTimer = setTimeout(() => {
      if (this.pending.size === 0) {
        this.dispose();
      }
    }, 120_000);
    this.idleSleepTimer.unref?.();
  }

  private ensureWorker(): ChildProcessWithoutNullStreams {
    if (this.worker && !this.worker.killed) {
      return this.worker;
    }

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      }
    );
    try {
      if (child.pid) {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
      }
    } catch {
      // Ignore if OS priority adjustment is restricted
    }

    const rl = readline.createInterface({ input: child.stdout });
    this.rl = rl;
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const parsed = JSON.parse(trimmed) as WorkerResponsePayload;
        if (!parsed.id) return;
        const entry = this.pending.get(parsed.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(parsed.id);

        if (parsed.ok) {
          entry.resolve(parsed);
        } else {
          entry.reject(new Error(parsed.error ?? 'Windows worker operation failed'));
        }
      } catch {
        // Ignore non-JSON stdout noise
      }
    });

    child.on('exit', () => {
      this.worker = null;
      for (const [, req] of this.pending) {
        clearTimeout(req.timer);
        req.reject(new Error('Windows native worker exited unexpectedly'));
      }
      this.pending.clear();
    });

    this.worker = child;
    return child;
  }

  private sendRequest(
    requestBody: Record<string, unknown>,
    timeoutMs = 5500
  ): Promise<WorkerResponsePayload> {
    this.bumpIdleSleepTimer();
    const worker = this.ensureWorker();
    const id = crypto.randomUUID();

    return new Promise<WorkerResponsePayload>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new AppError(
            'Windows Native OCR/Capture worker timed out',
            'OCR_TIMEOUT',
            'انتهت مهلة قراءة الشاشة المحلية'
          )
        );
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ id, ...requestBody });
      worker.stdin.write(`${payload}\n`, 'utf-8');
    });
  }

  public async probeScreenRegionGrid(
    region: CaptureRegion | null
  ): Promise<BitmapFrame | null> {
    if (!this.physicalRegionResolver) {
      return null;
    }
    try {
      const rect = await this.physicalRegionResolver(region);
      const resp = await this.sendRequest(
        {
          cmd: 'probe_grid',
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.max(20, Math.round(rect.width)),
          height: Math.max(20, Math.round(rect.height))
        },
        1400
      );
      if (resp.blank || !resp.gridBase64) {
        return null;
      }
      const grid = Buffer.from(resp.gridBase64, 'base64');
      if (grid.length !== 32 * 12) {
        return null;
      }
      const rgbaBuffer = new Uint8Array(32 * 12 * 4);
      for (let i = 0; i < 32 * 12; i++) {
        const lum = grid[i];
        const off = i * 4;
        rgbaBuffer[off] = lum;
        rgbaBuffer[off + 1] = lum;
        rgbaBuffer[off + 2] = lum;
        rgbaBuffer[off + 3] = 255;
      }
      return { width: 32, height: 12, rgbaBuffer };
    } catch {
      return null;
    }
  }

  public async extractFromScreenRegion(
    region: CaptureRegion | null,
    language: SourceOcrLanguage,
    includePreview = false
  ): Promise<DirectRegionOcrResult | null> {
    if (!this.physicalRegionResolver) {
      return null;
    }

    const rect = await this.physicalRegionResolver(region);
    // Cloak ControlDeck strictly for the brief pixel-grab window when user triggered manual Translate Now
    const restoreCloak = includePreview && this.manualCloakHook
      ? await this.manualCloakHook()
      : null;
    let resp: WorkerResponsePayload;
    try {
      resp = await this.sendRequest(
        {
          cmd: 'ocr_region',
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.max(20, Math.round(rect.width)),
          height: Math.max(20, Math.round(rect.height)),
          lang: language,
          includePreview
        },
        4500
      );
    } finally {
      if (restoreCloak) {
        restoreCloak();
      }
    }

    return {
      text: resp.text ?? '',
      bitmapWidth: resp.bitmapWidth ?? 0,
      bitmapHeight: resp.bitmapHeight ?? 0,
      lines: Array.isArray(resp.lines) ? resp.lines : [],
      previewDataUrl: resp.previewBase64
        ? `data:image/jpeg;base64,${resp.previewBase64}`
        : undefined,
      blank: Boolean(resp.blank)
    };
  }

  public async extractStructured(
    pngBase64: string,
    language: SourceOcrLanguage
  ): Promise<StructuredOcrResult> {
    const resp = await this.sendRequest({
      cmd: 'ocr',
      base64: pngBase64,
      lang: language
    });

    return {
      text: resp.text ?? '',
      bitmapWidth: resp.bitmapWidth ?? 0,
      bitmapHeight: resp.bitmapHeight ?? 0,
      lines: Array.isArray(resp.lines) ? resp.lines : []
    };
  }

  public async extractText(pngBase64: string, language: SourceOcrLanguage): Promise<string> {
    const structured = await this.extractStructured(pngBase64, language);
    return structured.text;
  }

  /**
   * Native Win32 GDI CopyFromScreen fallback for GPUs/drivers where Chromium
   * desktopCapturer returns an empty or solid-black frame.
   */
  public async captureScreenRegionPng(
    x: number,
    y: number,
    width: number,
    height: number
  ): Promise<Buffer> {
    const resp = await this.sendRequest(
      {
        cmd: 'capture',
        x: Math.round(x),
        y: Math.round(y),
        width: Math.max(20, Math.round(width)),
        height: Math.max(20, Math.round(height))
      },
      4500
    );

    if (!resp.base64) {
      throw new AppError(
        'Native GDI screen capture returned empty buffer',
        'EMPTY_CAPTURE',
        'تعذر التقاط صورة الشاشة'
      );
    }

    return Buffer.from(resp.base64, 'base64');
  }

  public dispose(): void {
    if (this.idleSleepTimer) {
      clearTimeout(this.idleSleepTimer);
      this.idleSleepTimer = null;
    }
    if (this.rl) {
      try {
        this.rl.close();
      } catch {
        // ignore close errors
      }
      this.rl = null;
    }
    for (const [, req] of this.pending) {
      clearTimeout(req.timer);
      req.reject(new Error('Windows native worker disposed'));
    }
    this.pending.clear();
    if (this.worker && !this.worker.killed) {
      this.worker.kill();
      this.worker = null;
    }
  }
}
