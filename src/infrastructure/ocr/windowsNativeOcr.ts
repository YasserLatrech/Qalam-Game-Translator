import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import readline from 'node:readline';
import {
  AppError,
  type LocalOcrPort,
  type OcrLineBox,
  type StructuredOcrResult
} from '../../application/ports';
import type { SourceOcrLanguage } from '../../shared/types';

interface WorkerResponsePayload {
  id?: string;
  ok?: boolean;
  text?: string;
  bitmapWidth?: number;
  bitmapHeight?: number;
  lines?: OcrLineBox[];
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

export class WindowsNativeOcr implements LocalOcrPort {
  private worker: ChildProcessWithoutNullStreams | null = null;
  private idleSleepTimer: NodeJS.Timeout | null = null;
  private readonly pending = new Map<string, PendingWorkerRequest>();

  constructor(private readonly scriptPath: string) {}

  private bumpIdleSleepTimer(): void {
    if (this.idleSleepTimer) {
      clearTimeout(this.idleSleepTimer);
    }
    // Automatically release the PowerShell OCR worker RAM if unused for 90 seconds
    this.idleSleepTimer = setTimeout(() => {
      if (this.pending.size === 0) {
        this.dispose();
      }
    }, 90_000);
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

    const rl = readline.createInterface({ input: child.stdout });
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
    timeoutMs = 7000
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
    if (this.worker && !this.worker.killed) {
      this.worker.kill();
      this.worker = null;
    }
  }
}
