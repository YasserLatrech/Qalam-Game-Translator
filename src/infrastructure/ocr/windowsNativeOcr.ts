import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { AppError, type LocalOcrPort } from '../../application/ports';
import type { SourceOcrLanguage } from '../../shared/types';

interface PendingOcrRequest {
  resolve: (text: string) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface WorkerResponsePayload {
  id?: string;
  ok?: boolean;
  text?: string;
  error?: string;
}

export class WindowsNativeOcr implements LocalOcrPort {
  private worker: ChildProcessWithoutNullStreams | null = null;
  private readonly pending = new Map<string, PendingOcrRequest>();

  constructor(private readonly scriptPath: string) {}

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
          entry.resolve(parsed.text ?? '');
        } else {
          entry.reject(new Error(parsed.error ?? 'Windows OCR failed'));
        }
      } catch {
        // Ignore non-JSON stdout noise
      }
    });

    child.on('exit', () => {
      this.worker = null;
      for (const [, req] of this.pending) {
        clearTimeout(req.timer);
        req.reject(new Error('Windows OCR worker exited unexpectedly'));
      }
      this.pending.clear();
    });

    this.worker = child;
    return child;
  }

  public async extractText(pngBase64: string, language: SourceOcrLanguage): Promise<string> {
    const worker = this.ensureWorker();
    const id = crypto.randomUUID();

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new AppError(
            'Windows Native OCR timed out',
            'OCR_TIMEOUT',
            'انتهت مهلة قراءة النص من الشاشة'
          )
        );
      }, 6000);

      this.pending.set(id, { resolve, reject, timer });

      const payload = JSON.stringify({
        id,
        base64: pngBase64,
        lang: language === 'auto' ? 'en-US' : language
      });
      worker.stdin.write(`${payload}\n`, 'utf-8');
    });
  }

  public dispose(): void {
    if (this.worker && !this.worker.killed) {
      this.worker.kill();
      this.worker = null;
    }
  }
}
