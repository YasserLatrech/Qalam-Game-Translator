import crypto from 'node:crypto';
import WebSocket from 'ws';
import type { ArabicVoiceId, TranslatedChoice, VoiceSettings } from '../../shared/types';

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WSS_BASE_URL =
  'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
const SEC_MS_GEC_VERSION = '2-143.0.3650.96';
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';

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

/**
 * Cleans translated game text for natural feminine Arabic narration:
 * strips BiDi isolate characters and controller key tags like [RB] or [E].
 */
export function prepareArabicSpeechText(
  arabicRaw: string,
  choices: TranslatedChoice[] = [],
  readChoices = false
): string {
  let clean = arabicRaw
    .replace(/[\u2066\u2067\u2068\u2069\u200E\u200F]/g, '')
    .replace(/\[[A-Za-z0-9+_/\-\s]{1,14}\]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (readChoices && choices.length > 0) {
    const choiceText = choices
      .map((c) =>
        c.arabic
          .replace(/[\u2066\u2067\u2068\u2069\u200E\u200F]/g, '')
          .replace(/\[[A-Za-z0-9+_/\-\s]{1,14}\]/g, ' ')
          .trim()
      )
      .filter(Boolean)
      .join(' ، أو ');
    if (choiceText) {
      clean = clean ? `${clean} ... ${choiceText}` : choiceText;
    }
  }

  return clean;
}

export class ArabicNeuralTts {
  private clockOffsetMs = 0;
  private readonly audioCache = new Map<string, string>();

  private putCache(key: string, b64: string): void {
    if (this.audioCache.size >= 10) {
      const oldest = this.audioCache.keys().next().value;
      if (oldest !== undefined) {
        this.audioCache.delete(oldest);
      }
    }
    this.audioCache.set(key, b64);
  }

  private synthesizeEdgeNeuralOnce(
    text: string,
    voiceId: ArabicVoiceId,
    rateMultiplier: number,
    allowClockRetry: boolean
  ): Promise<Buffer> {
    const connId = crypto.randomUUID().replace(/-/g, '');
    const reqId = crypto.randomBytes(16).toString('hex');
    const secMsGec = generateSecMsGecV2(this.clockOffsetMs);
    const url = `${WSS_BASE_URL}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connId}`;

    const localeMatch = voiceId.match(/^[a-z]{2}-[A-Z]{2}/);
    const xmlLang = localeMatch ? localeMatch[0] : 'ar-SA';
    const ratePct = Math.round((rateMultiplier - 1) * 100);
    const rateStr = ratePct >= 0 ? `+${ratePct}%` : `${ratePct}%`;

    return new Promise<Buffer>((resolve, reject) => {
      let settled = false;
      let serverDateHeader: string | undefined;
      let rejectedStatus: number | undefined;
      const audioChunks: Buffer[] = [];

      const ws = new WebSocket(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold'
        },
        handshakeTimeout: 6500
      });

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.terminate();
          reject(new Error('Edge Neural TTS timed out'));
        }
      }, 9000);

      ws.once('unexpected-response', (req, res) => {
        rejectedStatus = res.statusCode;
        serverDateHeader =
          typeof res.headers.date === 'string' ? res.headers.date : undefined;
        req.destroy();
        res.destroy();
      });

      ws.on('open', () => {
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
                  outputFormat: 'audio-24khz-48kbitrate-mono-mp3'
                }
              }
            }
          });
        ws.send(configFrame);

        const ssml =
          `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${xmlLang}">` +
          `<voice name="${voiceId}">` +
          `<prosody pitch="+1Hz" rate="${rateStr}" volume="+0%">${escapeXml(text)}</prosody>` +
          `</voice></speak>`;

        const ssmlFrame =
          `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n` +
          ssml;
        ws.send(ssmlFrame);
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
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              ws.close();
              const combined = Buffer.concat(audioChunks);
              if (combined.length > 0) {
                resolve(combined);
              } else {
                reject(new Error('Empty neural audio stream'));
              }
            }
          }
          return;
        }

        const delim = Buffer.from('Path:audio\r\n', 'utf8');
        const idx = buf.indexOf(delim);
        if (idx !== -1) {
          audioChunks.push(buf.subarray(idx + delim.length));
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        ws.terminate();

        if (allowClockRetry && rejectedStatus === 403 && serverDateHeader) {
          const parsedServer = Date.parse(serverDateHeader);
          if (Number.isFinite(parsedServer)) {
            this.clockOffsetMs = parsedServer - Date.now();
            this.synthesizeEdgeNeuralOnce(text, voiceId, rateMultiplier, false).then(
              resolve,
              reject
            );
            return;
          }
        }
        reject(err);
      });

      ws.on('close', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('Edge Neural WebSocket closed before completion'));
        }
      });
    });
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

  public async synthesizeBase64Mp3(
    rawSpeechText: string,
    voiceSettings: VoiceSettings
  ): Promise<string | null> {
    const cleaned = rawSpeechText.trim();
    if (!cleaned) return null;

    const cacheKey = `${voiceSettings.voiceId}|${voiceSettings.rate.toFixed(2)}|${cleaned}`;
    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    let mp3Buffer: Buffer;
    try {
      mp3Buffer = await this.synthesizeEdgeNeuralOnce(
        cleaned,
        voiceSettings.voiceId,
        voiceSettings.rate,
        true
      );
    } catch {
      mp3Buffer = await this.synthesizeGoogleFallbackMp3(cleaned);
    }

    if (mp3Buffer.length === 0) {
      return null;
    }

    const base64 = mp3Buffer.toString('base64');
    this.putCache(cacheKey, base64);
    return base64;
  }
}
