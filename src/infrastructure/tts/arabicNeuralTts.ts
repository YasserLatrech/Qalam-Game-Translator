import crypto from 'node:crypto';
import WebSocket from 'ws';
import type { ArabicVoiceId, TranslatedChoice, VoiceSettings } from '../../shared/types';

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WSS_BASE_URL =
  'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
const SEC_MS_GEC_VERSION = '2-143.0.3650.96';
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';
const AUDIO_DELIM = Buffer.from('Path:audio\r\n', 'utf8');
const IDLE_SOCKET_TTL_MS = 120_000;

export interface SynthesizedSpeechResult {
  audioBase64: string;
  mimeType: 'audio/webm' | 'audio/mpeg';
}

interface PendingTurn {
  chunks: Buffer[];
  timer: NodeJS.Timeout;
  resolve: (audio: Buffer) => void;
  reject: (err: Error) => void;
}

const SWAP_FIRST = {
  swappedWord: 0xef0569fb,
  swappedSum: 0x76f50f34,
  swappedProduct: 0xc3efea97
};
const SWAP_SECOND = {
  swappedWord: 0xc31713db,
  swappedSum: 0x1881ce3c,
  swappedProduct: 0x35bd1ec9
};
const MIX_FIRST = [0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83];
const MIX_SECOND = [0xa27416f5, 0xd38396ff, 0x7c932b89, 0xbfa49f69];

function swapHalves(value: number): number {
  return ((value << 16) | (value >>> 16)) >>> 0;
}

function swapTerm(
  word: number,
  key: number,
  mult: { swappedWord: number; swappedSum: number; swappedProduct: number }
): number {
  const sum = Math.imul(word, key) + Math.imul(swapHalves(word), mult.swappedWord);
  const product = Math.imul(swapHalves(sum), mult.swappedSum) >>> 0;
  return (Math.imul(swapHalves(product), mult.swappedProduct) + product) >>> 0;
}

function swapAndMultiply(value: number, multipliers: number[]): number {
  let acc = value;
  for (const m of multipliers) {
    acc = Math.imul(swapHalves(acc), m) >>> 0;
  }
  return acc;
}

function toUpperHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function computeCs64Checksum(message: Uint8Array, digest: Uint8Array): Uint8Array {
  const digestView = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const firstKey = (digestView.getUint32(0, true) | 1) >>> 0;
  const secondKey = (digestView.getUint32(4, true) | 1) >>> 0;

  const padded = new Uint8Array(Math.ceil(message.length / 8) * 8);
  padded.set(message);
  const words = new DataView(padded.buffer);

  let swapSum = 0;
  let lastSwap = 0;
  let mix = 0;
  let mixSum = 0;

  for (let offset = 0; offset < padded.length; offset += 8) {
    const firstWord = words.getUint32(offset, true);
    const secondWord = words.getUint32(offset + 4, true);
    const firstSwap = swapTerm(firstWord, firstKey, SWAP_FIRST);
    lastSwap = swapTerm(secondWord, secondKey, SWAP_SECOND);
    swapSum = (swapSum + firstSwap + lastSwap) >>> 0;
    mix = swapAndMultiply(Math.imul(mix + firstWord, firstKey), MIX_FIRST);
    mixSum = (mixSum + mix) >>> 0;
    mix = swapAndMultiply(Math.imul(mix + secondWord, secondKey), MIX_SECOND);
    mixSum = (mixSum + mix) >>> 0;
  }

  const checksum = new Uint8Array(8);
  const checksumView = new DataView(checksum.buffer);
  checksumView.setUint32(0, lastSwap ^ mix, true);
  checksumView.setUint32(4, swapSum ^ mixSum, true);
  return checksum;
}

function generateSecMsGecV2(clockOffsetMs: number): string {
  const ticks = Math.floor((Date.now() + clockOffsetMs) / 1000) + 11644473600;
  const rounded = ticks - (ticks % 300);
  const windowsTicks = rounded * 10000000;
  const ticksAndToken = `${windowsTicks}${TRUSTED_CLIENT_TOKEN}`;

  const message = new TextEncoder().encode(EDGE_COPYRIGHT + ticksAndToken);
  const digestBuf = crypto.createHash('sha256').update(message).digest();
  const digest = new Uint8Array(digestBuf.buffer, digestBuf.byteOffset, digestBuf.byteLength);
  const cs = computeCs64Checksum(message, digest);
  return `${toUpperHex(cs)}-${toUpperHex(digest)}`;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractRequestIdFromHeader(headerText: string): string | null {
  const match = headerText.match(/X-RequestId:\s*([A-Fa-f0-9]+)/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Cleans translated game text for natural feminine Arabic narration:
 * strips BiDi isolate characters and controller key tags like [RB] or [E],
 * softens abrupt em-dashes into natural breathing commas, and preserves Arabic tashkeel.
 */
export function prepareArabicSpeechText(
  arabicText: string,
  choices: TranslatedChoice[] = [],
  readChoices = false
): string {
  let clean = arabicText
    .replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u200B\u200C\u200D\uFEFF\u0670]/g, '')
    .replace(/\[[A-Za-z0-9+_/\-\s]{1,24}\]/g, ' ')
    .replace(/\([A-Za-z][A-Za-z\s]{1,22}\)/g, ' ')
    .replace(/[*_`~«»"]+/g, ' ')
    .replace(/\s*(?:—|--)\s*/g, '، ')
    .replace(/\s*(?:\.{2,}|…)\s*/g, '، ')
    .replace(/[!！]{2,}/g, '!')
    .replace(/[؟?]{2,}/g, '؟')
    .replace(/[،]{2,}/g, '،')
    .replace(/^\s*[•▪–—-]+\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[،\s]+|[،\s]+$/g, (m) => (m.includes('،') ? '' : m))
    .trim();

  if (readChoices && choices.length > 0) {
    const choiceText = choices
      .map((c) =>
        c.arabic
          .replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u200B\u200C\u200D\uFEFF]/g, '')
          .replace(/\[[A-Za-z0-9+_/\-\s]{1,24}\]/g, ' ')
          .replace(/^\s*(?:\d+\s*[.)\-:]\s*)/, '')
          .trim()
      )
      .filter(Boolean)
      .join('، أو ');
    if (choiceText) {
      clean = clean
        ? /[.!؟]$/.test(clean)
          ? `${clean} ${choiceText}`
          : `${clean}. ${choiceText}`
        : choiceText;
    }
  }

  return clean;
}

/**
 * Splits long multi-sentence Arabic dialogue into [firstSentence, remainder] cleanly on sentence
 * boundaries (and only on commas for 105+ char lines) so Clause 1 starts fast while preserving natural prosody.
 */
export function splitArabicIntoSmoothClauses(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= 58) return [trimmed];

  const sentenceSlice = trimmed.slice(14, 96);
  const sentenceMatch = sentenceSlice.match(/(?:\.{3}|[.!؟])\s+/);
  if (sentenceMatch && sentenceMatch.index !== undefined) {
    const splitAt = 14 + sentenceMatch.index + sentenceMatch[0].length;
    const first = trimmed.slice(0, splitAt).trim();
    const rest = trimmed.slice(splitAt).trim();
    if (first.length >= 12 && rest.length >= 8) {
      return [first, rest];
    }
  }

  if (trimmed.length > 105) {
    const commaSlice = trimmed.slice(24, 96);
    const commaMatch = commaSlice.match(/[،؛]\s+/);
    if (commaMatch && commaMatch.index !== undefined) {
      const splitAt = 24 + commaMatch.index + commaMatch[0].length;
      const first = trimmed.slice(0, splitAt).trim();
      const rest = trimmed.slice(splitAt).trim();
      if (first.length >= 16 && rest.length >= 10) {
        return [first, rest];
      }
    }
  }

  return [trimmed];
}

export class ArabicNeuralTts {
  private clockOffsetMs = 0;
  private warmSocket: WebSocket | null = null;
  private connectingPromise: Promise<WebSocket> | null = null;
  private idleCloseTimer: NodeJS.Timeout | null = null;
  private readonly pendingTurns = new Map<string, PendingTurn>();
  private readonly audioCache = new Map<string, SynthesizedSpeechResult>();

  private putCache(key: string, value: SynthesizedSpeechResult): void {
    if (this.audioCache.size >= 14) {
      const oldest = this.audioCache.keys().next().value;
      if (oldest !== undefined) {
        this.audioCache.delete(oldest);
      }
    }
    this.audioCache.set(key, value);
  }

  private refreshIdleTimer(): void {
    if (this.idleCloseTimer) {
      clearTimeout(this.idleCloseTimer);
      this.idleCloseTimer = null;
    }
    this.idleCloseTimer = setTimeout(() => {
      if (this.pendingTurns.size === 0 && this.warmSocket) {
        try {
          this.warmSocket.close();
        } catch {
          // ignore close errors
        }
        this.warmSocket = null;
      }
    }, IDLE_SOCKET_TTL_MS);
    this.idleCloseTimer.unref?.();
  }

  private failAllPendingTurns(reason: Error): void {
    for (const [reqId, turn] of this.pendingTurns.entries()) {
      clearTimeout(turn.timer);
      this.pendingTurns.delete(reqId);
      turn.reject(reason);
    }
  }

  public prewarm(): void {
    void this.ensureWarmSocket(true).catch(() => undefined);
  }

  public dispose(): void {
    if (this.idleCloseTimer) {
      clearTimeout(this.idleCloseTimer);
      this.idleCloseTimer = null;
    }
    this.failAllPendingTurns(new Error('TTS engine disposed'));
    if (this.warmSocket) {
      try {
        this.warmSocket.terminate();
      } catch {
        // ignore
      }
      this.warmSocket = null;
    }
  }

  private ensureWarmSocket(allowClockRetry: boolean): Promise<WebSocket> {
    if (this.warmSocket && this.warmSocket.readyState === WebSocket.OPEN) {
      this.refreshIdleTimer();
      return Promise.resolve(this.warmSocket);
    }
    if (this.connectingPromise) {
      return this.connectingPromise;
    }

    const connId = crypto.randomUUID().replace(/-/g, '');
    const secMsGec = generateSecMsGecV2(this.clockOffsetMs);
    const url = `${WSS_BASE_URL}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connId}`;

    this.connectingPromise = new Promise<WebSocket>((resolve, reject) => {
      let opened = false;
      let serverDateHeader: string | undefined;
      let rejectedStatus: number | undefined;

      // Force IPv4 (`family: 4`) so dual-stack ISPs never stall 7s on broken IPv6 routes!
      const ws = new WebSocket(url, {
        family: 4,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold'
        },
        handshakeTimeout: 4500
      });

      ws.once('unexpected-response', (req, res) => {
        rejectedStatus = res.statusCode;
        serverDateHeader =
          typeof res.headers.date === 'string' ? res.headers.date : undefined;
        req.destroy();
        res.destroy();
      });

      ws.once('open', () => {
        opened = true;
        this.connectingPromise = null;
        this.warmSocket = ws;
        this.refreshIdleTimer();
        resolve(ws);
      });

      ws.on('message', (data: WebSocket.RawData, isBinary: boolean) => {
        const buf = Buffer.isBuffer(data)
          ? data
          : data instanceof ArrayBuffer
            ? Buffer.from(data)
            : Buffer.concat(data);

        if (!isBinary) {
          const msg = buf.toString('utf8');
          if (msg.includes('Path:turn.end')) {
            const reqId = extractRequestIdFromHeader(msg);
            const turn = reqId ? this.pendingTurns.get(reqId) : undefined;
            if (turn && reqId) {
              clearTimeout(turn.timer);
              this.pendingTurns.delete(reqId);
              this.refreshIdleTimer();
              const combined = Buffer.concat(turn.chunks);
              if (combined.length > 0) {
                turn.resolve(combined);
              } else {
                turn.reject(new Error('Empty neural Opus audio stream'));
              }
            }
          }
          return;
        }

        const idx = buf.indexOf(AUDIO_DELIM);
        if (idx !== -1) {
          const headerText = buf.subarray(0, idx).toString('latin1');
          const reqId = extractRequestIdFromHeader(headerText);
          const turn = reqId ? this.pendingTurns.get(reqId) : undefined;
          if (turn) {
            turn.chunks.push(buf.subarray(idx + AUDIO_DELIM.length));
          }
        }
      });

      ws.on('error', (err) => {
        if (!opened) {
          this.connectingPromise = null;
          ws.terminate();
          if (allowClockRetry && rejectedStatus === 403 && serverDateHeader) {
            const parsedServer = Date.parse(serverDateHeader);
            if (Number.isFinite(parsedServer)) {
              this.clockOffsetMs = parsedServer - Date.now();
              this.ensureWarmSocket(false).then(resolve, reject);
              return;
            }
          }
          reject(err);
          return;
        }

        if (this.warmSocket === ws) {
          this.warmSocket = null;
        }
        this.failAllPendingTurns(err instanceof Error ? err : new Error('WebSocket error'));
      });

      ws.on('close', () => {
        if (!opened) {
          this.connectingPromise = null;
          reject(new Error('Edge Neural WebSocket closed during handshake'));
          return;
        }
        if (this.warmSocket === ws) {
          this.warmSocket = null;
        }
        this.failAllPendingTurns(
          new Error('Edge Neural WebSocket closed before synthesis turn completed')
        );
      });
    });

    return this.connectingPromise;
  }

  private async synthesizeEdgeOpusTurn(
    text: string,
    edgeVoiceName: string,
    rateMultiplier: number
  ): Promise<Buffer> {
    const ws = await this.ensureWarmSocket(true);
    const reqId = crypto.randomBytes(16).toString('hex');
    const localeMatch = edgeVoiceName.match(/^[a-z]{2}-[A-Z]{2}/);
    const xmlLang = localeMatch ? localeMatch[0] : 'ar-SA';
    const clampedRate = Math.max(0.7, Math.min(1.5, rateMultiplier));
    const ratePct = Math.round((clampedRate - 1) * 100);
    const rateStr = ratePct >= 0 ? `+${ratePct}%` : `${ratePct}%`;

    const configFrame =
      'Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n' +
      JSON.stringify({
        context: {
          synthesis: {
            audio: {
              metadataoptions: {
                sentenceBoundaryEnabled: 'false',
                wordBoundaryEnabled: 'false'
              },
              outputFormat: 'audio-24khz-96kbitrate-mono-mp3'
            }
          }
        }
      });

    // Subtle -1Hz warm studio tone for relaxed, velvety human narration without robotic harshness
    const ssml =
      `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${xmlLang}">` +
      `<voice name="${edgeVoiceName}">` +
      `<prosody pitch="-1Hz" rate="${rateStr}">${escapeXml(text)}</prosody>` +
      `</voice></speak>`;

    const ssmlFrame =
      `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n` +
      ssml;

    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingTurns.delete(reqId);
        if (this.warmSocket === ws) {
          try {
            ws.terminate();
          } catch {
            // ignore
          }
          this.warmSocket = null;
        }
        reject(new Error('Edge Neural Opus turn timed out'));
      }, 6500);

      this.pendingTurns.set(reqId, {
        chunks: [],
        timer,
        resolve,
        reject
      });

      ws.send(configFrame);
      ws.send(ssmlFrame, (sendErr) => {
        if (sendErr) {
          clearTimeout(timer);
          this.pendingTurns.delete(reqId);
          if (this.warmSocket === ws) {
            this.warmSocket = null;
          }
          reject(sendErr);
        }
      });
    });
  }

  private async synthesizeEdgeOpusWithRetry(
    text: string,
    edgeVoiceName: string,
    rateMultiplier: number
  ): Promise<Buffer> {
    try {
      return await this.synthesizeEdgeOpusTurn(text, edgeVoiceName, rateMultiplier);
    } catch {
      // Stale socket recovery: drop warmSocket and retry immediately on a fresh connection
      if (this.warmSocket) {
        try {
          this.warmSocket.terminate();
        } catch {
          // ignore
        }
        this.warmSocket = null;
      }
      return this.synthesizeEdgeOpusTurn(text, edgeVoiceName, rateMultiplier);
    }
  }

  private async synthesizeOpenAiHdMp3(
    text: string,
    voice: 'coral' | 'nova',
    rateMultiplier: number,
    openAiApiKey: string
  ): Promise<Buffer> {
    const speed = Math.max(0.75, Math.min(1.4, rateMultiplier));
    const response = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openAiApiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini-tts',
        voice,
        input: text,
        speed,
        response_format: 'mp3',
        instructions:
          'Speak in a warm, silky-smooth, 100% natural feminine Arabic voice like an AAA narrative video game voice actress, with calm emotion, soft breathing at commas, and natural flow.'
      }),
      signal: AbortSignal.timeout(9500)
    });

    if (!response.ok) {
      throw new Error(`OpenAI TTS HTTP ${response.status}`);
    }

    return Buffer.from(await response.arrayBuffer());
  }

  private async synthesizeGoogleFallbackMp3(text: string): Promise<Buffer> {
    const chunks = text
      .match(/.{1,180}(?:\s|[،.!؟]|$)/g)
      ?.map((s) => s.trim())
      .filter(Boolean) ?? [text.slice(0, 180)];

    const buffers: Buffer[] = [];
    for (const chunk of chunks) {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=ar&q=${encodeURIComponent(
        chunk
      )}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
      if (!res.ok) {
        throw new Error(`Google TTS HTTP ${res.status}`);
      }
      buffers.push(Buffer.from(await res.arrayBuffer()));
    }
    return Buffer.concat(buffers);
  }

  public async synthesizeSmoothAudio(
    rawSpeechText: string,
    voiceSettings: VoiceSettings,
    openAiApiKey = ''
  ): Promise<SynthesizedSpeechResult | null> {
    const cleaned = rawSpeechText.trim();
    if (!cleaned) return null;

    const voiceId: ArabicVoiceId = voiceSettings.voiceId;
    const isOpenAiVoice = voiceId === 'openai-coral' || voiceId === 'openai-nova';
    const hasOpenAiKey = Boolean(openAiApiKey.trim());
    const cacheKey = `${voiceId}|${hasOpenAiKey ? 'oa' : 'ed'}|${voiceSettings.rate.toFixed(
      2
    )}|${cleaned}`;

    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // Optional OpenAI GPT-4o-mini-tts HD voices when an OpenAI key is present,
    // gracefully falling back to Next-Gen Vivienne Multilingual HD Opus otherwise.
    if (isOpenAiVoice && hasOpenAiKey) {
      try {
        const oaVoice = voiceId === 'openai-coral' ? 'coral' : 'nova';
        const mp3Buf = await this.synthesizeOpenAiHdMp3(
          cleaned,
          oaVoice,
          voiceSettings.rate,
          openAiApiKey.trim()
        );
        if (mp3Buf.length > 0) {
          const result: SynthesizedSpeechResult = {
            audioBase64: mp3Buf.toString('base64'),
            mimeType: 'audio/mpeg'
          };
          this.putCache(cacheKey, result);
          return result;
        }
      } catch {
        // Fall through seamlessly to Vivienne Multilingual HD Opus
      }
    }

    const edgeVoiceName = isOpenAiVoice ? 'ar-JO-SanaNeural' : voiceId;

    try {
      const mp3Buf = await this.synthesizeEdgeOpusWithRetry(
        cleaned,
        edgeVoiceName,
        voiceSettings.rate
      );
      if (mp3Buf.length > 0) {
        const result: SynthesizedSpeechResult = {
          audioBase64: mp3Buf.toString('base64'),
          mimeType: 'audio/mpeg'
        };
        this.putCache(cacheKey, result);
        return result;
      }
    } catch {
      const fallbackMp3 = await this.synthesizeGoogleFallbackMp3(cleaned);
      if (fallbackMp3.length > 0) {
        const result: SynthesizedSpeechResult = {
          audioBase64: fallbackMp3.toString('base64'),
          mimeType: 'audio/mpeg'
        };
        this.putCache(cacheKey, result);
        return result;
      }
    }

    return null;
  }

  public async synthesizeBase64Mp3(
    rawSpeechText: string,
    voiceSettings: VoiceSettings
  ): Promise<string | null> {
    const res = await this.synthesizeSmoothAudio(rawSpeechText, voiceSettings);
    return res ? res.audioBase64 : null;
  }
}
