import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  AiTranslatorPort,
  ConfigStorePort,
  LicenseVerifierPort,
  LocalOcrPort,
  ScreenCapturePort
} from '../src/application/ports';
import { TranslationService } from '../src/application/translationService';
import {
  countExportableDialogueItems,
  formatDialogueHistoryAsSrt,
  formatDialogueHistoryAsTxt,
  parseGlossaryPackJson,
  serializeGlossaryPackJson
} from '../src/domain/transcriptExporter';
import { LicenseClient, maskLicenseKey } from '../src/infrastructure/licensing/licenseClient';
import { OpenGptProvider } from '../src/infrastructure/providers/openGptProvider';
import { JsonConfigStore } from '../src/infrastructure/storage/jsonConfigStore';
import { AdvancedSettingsModal } from '../src/renderer/views/ControlDeck/components/AdvancedSettingsModal';
import {
  detectCredentialPrefixLabel,
  formatKeyboardEventToAccelerator,
  getMissingKeyVoiceHint,
  hasUserAiKeyConfigured,
  resolveFriendlyEngineDisplay
} from '../src/renderer/utils/friendlyLabels';
import {
  FREE_PROFILE_LIMIT,
  resolveMonetizationConfig,
  toPublicMonetizationStatus
} from '../src/shared/monetization';
import { DEFAULT_APP_SETTINGS, DEFAULT_LICENSE_STATE } from '../src/shared/schemas';
import type { AppSettings, DialogueTranslation } from '../src/shared/types';

function makeTranslation(
  id: string,
  timestamp: number,
  speaker: string | null,
  arabicRaw: string,
  originalText: string,
  choices: DialogueTranslation['choices'] = []
): DialogueTranslation {
  return {
    id,
    timestamp,
    hasDialogue: true,
    kind: choices.length > 0 ? 'choices' : 'dialogue',
    speaker,
    speakerOriginal: speaker,
    arabicRaw,
    arabicFormatted: `\u2067${arabicRaw}\u2069`,
    arabicLines: [arabicRaw],
    choices,
    originalText,
    providerUsed: 'open_gpt',
    latencyMs: 180,
    fromCache: false
  };
}

function createServiceWithLicense(
  initial: Partial<AppSettings> = {},
  licenseVerifier?: LicenseVerifierPort
) {
  let saved: AppSettings = { ...DEFAULT_APP_SETTINGS, ...initial };
  const configStore: ConfigStorePort = {
    load: vi.fn(async () => saved),
    save: vi.fn(async (next) => {
      saved = next;
    })
  };
  const screenCapture: ScreenCapturePort = {
    captureBitmapOnly: vi.fn(async () => ({
      width: 32,
      height: 16,
      rgbaBuffer: new Uint8Array(32 * 16 * 4)
    })),
    captureFullFrame: vi.fn(async () => ({
      width: 32,
      height: 16,
      rgbaBuffer: new Uint8Array(32 * 16 * 4),
      pngBase64: '',
      dataUrl: ''
    }))
  };
  const localOcr: LocalOcrPort = {
    extractText: vi.fn(async () => '')
  };
  const dummyProvider: AiTranslatorPort = {
    id: 'quick_free',
    supportsVision: () => false,
    isConfigured: () => true,
    translateFromVision: vi.fn(),
    translateFromText: vi.fn()
  };

  return new TranslationService(
    configStore,
    screenCapture,
    localOcr,
    [dummyProvider],
    undefined,
    licenseVerifier,
    () => toPublicMonetizationStatus(resolveMonetizationConfig({}))
  );
}

describe('External Non-Dev UX, Monetization & Pro Extras', () => {
  it('verifies Lemon Squeezy, Gumroad & Custom Gateway licenses securely and rejects cross-store or refunded keys', async () => {
    expect(maskLicenseKey('QLM-ABCD-EFGH-9999')).toBe('QLM-••••-9999');

    const unconfiguredCfg = resolveMonetizationConfig({});
    expect(unconfiguredCfg.repoUrl).toBe('');
    expect(toPublicMonetizationStatus(unconfiguredCfg).repoUrl).toBe('');

    const unconfiguredClient = new LicenseClient({
      config: unconfiguredCfg,
      fetchImpl: vi.fn() as unknown as typeof fetch
    });
    await expect(unconfiguredClient.activate('ABC')).rejects.toMatchObject({
      code: 'INVALID_LICENSE_FORMAT'
    });
    await expect(unconfiguredClient.activate('QLM-VALID-1234-5678')).rejects.toMatchObject({
      code: 'STORE_NOT_CONFIGURED'
    });

    // Rejects non-HTTPS checkout/support/public-repo URLs cleanly
    const badUrlsCfg = resolveMonetizationConfig({
      QALAM_SUPPORT_URL: 'http://insecure.example.com',
      QALAM_PRO_CHECKOUT_URL: 'javascript:alert(1)',
      QALAM_CLOUD_PASS_URL: 'https://qalam.example.com/cloud-pass',
      QALAM_PUBLIC_REPO_URL: 'http://not-https.example.com/qalam',
      QALAM_LEMONSQUEEZY_STORE_ID: '4242',
      QALAM_LEMONSQUEEZY_PRODUCT_ID: '777'
    });
    expect(badUrlsCfg.supportUrl).toBe('');
    expect(badUrlsCfg.proCheckoutUrl).toBe('');
    expect(badUrlsCfg.repoUrl).toBe('');
    expect(toPublicMonetizationStatus(badUrlsCfg).isCloudPassConfigured).toBe(true);

    const publicRepoCfg = resolveMonetizationConfig({
      QALAM_PUBLIC_REPO_URL: 'https://qalam.example.com/releases'
    });
    expect(publicRepoCfg.repoUrl).toBe('https://qalam.example.com/releases');
    expect(toPublicMonetizationStatus(publicRepoCfg).repoUrl).toBe(
      'https://qalam.example.com/releases'
    );

    // Lemon Squeezy valid key, matching store_id & product_id
    const lsFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          activated: true,
          license_key: { status: 'active', expires_at: null },
          instance: { id: 'inst-99', name: 'Gaming-PC' },
          meta: { store_id: 4242, product_id: 777, customer_name: 'Tariq Gamer' }
        }),
        { status: 200 }
      )
    );
    const lsClient = new LicenseClient({
      config: badUrlsCfg,
      fetchImpl: lsFetch as unknown as typeof fetch
    });
    const activated = await lsClient.activate('QLM-1111-2222-3333', 'Gaming-PC');
    expect(activated.tier).toBe('pro');
    expect(activated.status).toBe('active');
    expect(activated.provider).toBe('lemonsqueezy');
    expect(activated.customerLabel).toBe('Tariq Gamer');
    expect(activated.licenseKeyMasked).toBe('QLM-••••-3333');

    // Wrong product inside same store rejected
    const wrongProdFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          activated: true,
          license_key: { status: 'active' },
          meta: { store_id: 4242, product_id: 888 }
        }),
        { status: 200 }
      )
    );
    await expect(
      new LicenseClient({
        config: badUrlsCfg,
        fetchImpl: wrongProdFetch as unknown as typeof fetch
      }).activate('WRONG-PROD-999')
    ).rejects.toMatchObject({ code: 'LICENSE_PRODUCT_MISMATCH' });

    // Expired license timestamp rejected
    const expiredFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          activated: true,
          license_key: { status: 'active', expires_at: '2020-01-01T00:00:00Z' },
          meta: { store_id: 4242, product_id: 777 }
        }),
        { status: 200 }
      )
    );
    await expect(
      new LicenseClient({
        config: badUrlsCfg,
        fetchImpl: expiredFetch as unknown as typeof fetch
      }).activate('EXPIRED-KEY-999')
    ).rejects.toMatchObject({ code: 'LICENSE_EXPIRED' });

    // Cross-store spoofing & malformed non-numeric store ID rejection
    const badStoreIdClient = new LicenseClient({
      config: resolveMonetizationConfig({
        QALAM_LEMONSQUEEZY_STORE_ID: 'not-a-number'
      }),
      fetchImpl: lsFetch as unknown as typeof fetch
    });
    await expect(badStoreIdClient.activate('QLM-1111-2222-3333')).rejects.toMatchObject({
      code: 'LICENSE_STORE_MISMATCH'
    });

    const spoofFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          activated: true,
          license_key: { status: 'active' },
          meta: { store_id: 9999 }
        }),
        { status: 200 }
      )
    );
    const spoofClient = new LicenseClient({
      config: badUrlsCfg,
      fetchImpl: spoofFetch as unknown as typeof fetch
    });
    await expect(spoofClient.activate('OTHER-STORE-KEY-999')).rejects.toMatchObject({
      code: 'LICENSE_STORE_MISMATCH'
    });

    // Gumroad refunded purchase rejection
    const gumroadCfg = resolveMonetizationConfig({
      QALAM_LICENSE_PROVIDER: 'gumroad',
      QALAM_GUMROAD_PRODUCT_ID: 'prod-qalam'
    });
    const gumroadRefundFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          purchase: { refunded: true }
        }),
        { status: 200 }
      )
    );
    const gumroadClient = new LicenseClient({
      config: gumroadCfg,
      fetchImpl: gumroadRefundFetch as unknown as typeof fetch
    });
    await expect(gumroadClient.activate('GUM-REFUND-KEY-123')).rejects.toMatchObject({
      code: 'LICENSE_REVOKED'
    });

    const gumroadAbuseFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          uses: 9,
          purchase: { refunded: false }
        }),
        { status: 200 }
      )
    );
    await expect(
      new LicenseClient({
        config: gumroadCfg,
        fetchImpl: gumroadAbuseFetch as unknown as typeof fetch
      }).activate('GUM-SHARED-KEY-999')
    ).rejects.toMatchObject({ code: 'LICENSE_LIMIT_EXCEEDED' });
  });

  it('exports chronological TXT and monotonic non-overlapping SRT subtitles, and validates Glossary JSON packs', () => {
    // History is stored newest-first internally
    const newestFirst: DialogueTranslation[] = [
      makeTranslation(
        '2',
        1_700_000_005_000,
        'جيرالت',
        '\u2067اضغط \u2066[RB]\u2069 الآن!\u2069',
        'Press [RB] now!',
        [{ index: 1, arabic: '\u2067سحب السيف\u2069', original: 'Draw sword' }]
      ),
      makeTranslation('1', 1_700_000_005_000, 'فيزيمير', 'انتبه أيها الفتى.', 'Stay sharp, boy.')
    ];

    const txt = formatDialogueHistoryAsTxt(newestFirst);
    expect(txt.indexOf('فيزيمير')).toBeLessThan(txt.indexOf('جيرالت'));
    expect(txt).not.toContain('\u2066');
    expect(txt).toContain('[RB]');
    expect(txt).toContain('سحب السيف');

    const srt = formatDialogueHistoryAsSrt(newestFirst);
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:02,200\nفيزيمير: انتبه أيها الفتى.');
    // Identical timestamps still yield strictly monotonic cue start >= prev end and preserve choices
    expect(srt).toContain('2\n00:00:02,200 --> 00:00:04,720\nجيرالت: اضغط [RB] الآن!\n[1] سحب السيف');
    expect(formatDialogueHistoryAsSrt([])).toBe('');

    // Choice-only dialogue produces valid non-empty SRT cue & accurate export count
    const choiceOnly = makeTranslation('3', 1_700_000_009_000, 'تاكيمورا', '', '', [
      { index: 1, arabic: 'نعم، لنتسلل الآن.' }
    ]);
    const choiceOnlySrt = formatDialogueHistoryAsSrt([choiceOnly]);
    expect(choiceOnlySrt).toContain('تاكيمورا: [1] نعم، لنتسلل الآن.');
    expect(countExportableDialogueItems([choiceOnly, makeTranslation('4', 1_700_000_010_000, null, '', '')])).toBe(1);

    const packed = serializeGlossaryPackJson([
      { id: '1', source: 'Tarnished', target: 'المشوّه', genderHint: 'male' },
      { id: '2', source: 'tarnished', target: 'مكرر', genderHint: 'neutral' },
      { id: '3', source: 'Melina', target: 'ميلينا', genderHint: 'female' }
    ]);
    const parsed = parseGlossaryPackJson(packed);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].source).toBe('Tarnished');
    expect(parsed[1].genderHint).toBe('female');
    expect(() => parseGlossaryPackJson('not-json')).toThrow();
    expect(() => parseGlossaryPackJson('{"entries": [{"source": ""}]}')).toThrow();
  });

  it('manages per-game profiles cleanly, enforces Pro gating on 3rd profile & glossary import, and unlocks on activation', async () => {
    const fakeVerifier: LicenseVerifierPort = {
      activate: vi.fn(async (key: string) => ({
        tier: 'pro' as const,
        provider: 'lemonsqueezy' as const,
        status: 'active' as const,
        licenseKeyMasked: maskLicenseKey(key),
        instanceId: 'pc-1',
        customerLabel: 'Yasser',
        verifiedAt: Date.now()
      })),
      deactivate: vi.fn(async () => ({ ...DEFAULT_LICENSE_STATE }))
    };

    const service = createServiceWithLicense(
      {
        gameGenre: 'rpg_fantasy',
        captureRegion: {
          displayId: 1,
          x: 100,
          y: 700,
          width: 1000,
          height: 180,
          scaleFactor: 1
        }
      },
      fakeVerifier
    );
    await service.initialize();

    expect(FREE_PROFILE_LIMIT).toBe(2);
    await expect(service.saveCurrentAsProfile('   ')).rejects.toMatchObject({
      code: 'INVALID_PROFILE_NAME'
    });

    const p1 = await service.saveCurrentAsProfile('The Witcher 3');
    await service.updateSettings({ gameGenre: 'visual_novel', sourceLanguage: 'fr-FR' });
    const p2 = await service.saveCurrentAsProfile('Honkai Star Rail');

    // Updating an existing profile name at 2/2 limit still succeeds on Free!
    const p1Updated = await service.saveCurrentAsProfile('the witcher 3');
    expect(p1Updated.id).toBe(p1.id);

    // 3rd distinct profile requires Pro
    await expect(service.saveCurrentAsProfile('Elden Ring')).rejects.toMatchObject({
      code: 'PRO_REQUIRED'
    });
    await expect(
      service.importGlossaryEntries([{ id: 'x', source: 'Geralt', target: 'جيرالت' }])
    ).rejects.toMatchObject({
      code: 'PRO_REQUIRED'
    });

    // Activate Pro -> unlocks unlimited profiles & glossary pack import
    const lic = await service.activateLicense('QLM-PRO-2026-9999');
    expect(lic.tier).toBe('pro');
    expect(service.hasProFeatures()).toBe(true);

    const p3 = await service.saveCurrentAsProfile('Elden Ring');
    expect(service.getSettings().profiles).toHaveLength(3);

    const impRes = await service.importGlossaryEntries([
      { id: 'g1', source: 'Geralt', target: 'جيرالت', genderHint: 'male' },
      { id: 'g2', source: 'geralt', target: 'مكرر' },
      { id: 'g3', source: 'Ciri', target: 'سيري', genderHint: 'female' }
    ]);
    expect(impRes).toEqual({ added: 2, total: 2 });

    // Switching profile restores saved gameGenre & language cleanly
    await service.applyProfile(p2.id);
    expect(service.getSettings().gameGenre).toBe('visual_novel');
    expect(service.getSettings().sourceLanguage).toBe('fr-FR');
    expect(service.getSettings().activeProfileId).toBe(p2.id);

    await service.deleteProfile(p3.id);
    expect(service.getSettings().profiles).toHaveLength(2);

    const deactivated = await service.deactivateLicense();
    expect(deactivated.tier).toBe('free');
    expect(service.hasProFeatures()).toBe(false);
  });

  it('produces jargon-free gamer labels, voice key hints, hotkey recordings, and migrates legacy settings safely', async () => {
    const outOfBoxDisplay = resolveFriendlyEngineDisplay({
      settings: DEFAULT_APP_SETTINGS,
      isAutoWatching: false,
      overlayState: { status: 'idle', current: null },
      history: [],
      lastCaptureDataUrl: null,
      openGptStatus: {
        activeTierLabel: 'Open GPT العام (نصي بدون رؤية AI)',
        hasOpenAiKey: false,
        hasOpenRouterKey: false,
        visionActive: false
      }
    });
    expect(outOfBoxDisplay.chipLabel).toBe('الوضع المجاني الفوري');
    expect(outOfBoxDisplay.headlineAr).not.toMatch(/OCR|Open GPT|Pollinations/i);

    const withGeminiKey = {
      ...DEFAULT_APP_SETTINGS,
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        geminiApiKey: 'AIzaSyTestKey1234567890123456'
      }
    };
    const smartDisplay = resolveFriendlyEngineDisplay({
      settings: withGeminiKey,
      isAutoWatching: true,
      overlayState: { status: 'idle', current: null },
      history: [],
      lastCaptureDataUrl: null
    });
    expect(smartDisplay.modeKind).toBe('smart_key');
    expect(smartDisplay.chipLabel).toBe('الترجمة الذكية الفائقة');

    expect(getMissingKeyVoiceHint('ar-JO-SanaNeural', DEFAULT_APP_SETTINGS)).toBeNull();
    expect(getMissingKeyVoiceHint('gemini-aoede', DEFAULT_APP_SETTINGS)).toContain('Gemini');
    expect(getMissingKeyVoiceHint('gemini-aoede', withGeminiKey)).toBeNull();

    expect(
      formatKeyboardEventToAccelerator({
        key: 'q',
        ctrlKey: false,
        altKey: true,
        shiftKey: false,
        metaKey: false
      })
    ).toBe('Alt+Q');
    expect(
      formatKeyboardEventToAccelerator({
        key: 'F9',
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false
      })
    ).toBe('F9');
    expect(
      formatKeyboardEventToAccelerator({
        key: 'Alt',
        ctrlKey: false,
        altKey: true,
        shiftKey: false,
        metaKey: false
      })
    ).toBeNull();
    expect(
      formatKeyboardEventToAccelerator({
        key: 'a',
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false
      })
    ).toBeNull();

    // Legacy settings without profiles/license/onboardingDismissed still load cleanly
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qalam-legacy-v1-'));
    try {
      const legacyV1 = {
        activeProvider: 'open_gpt',
        captureRegion: { displayId: 1, x: 10, y: 20, width: 600, height: 150, scaleFactor: 1 },
        glossary: [{ id: '1', source: 'Vesemir', target: 'فيزيمير' }]
      };
      await fs.writeFile(path.join(tempDir, 'qalam-settings.json'), JSON.stringify(legacyV1));
      const store = new JsonConfigStore(tempDir);
      const loaded = await store.load();
      expect(loaded.captureRegion?.width).toBe(600);
      expect(loaded.glossary).toHaveLength(1);
      expect(loaded.profiles).toEqual([]);
      expect(loaded.license?.tier).toBe('free');
      expect(loaded.onboardingDismissed).toBe(false);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects invalid user keys in testConnection, preserves >15 history items, normalizes Arabic keyboard hotkeys, and serializes concurrent config saves', async () => {
    // 1. Invalid Gemini key in OpenGptProvider.testConnection must FAIL honestly (not hide behind QuickFree fallback)
    const badGeminiFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ error: { code: 400, message: 'API key not valid' } }),
        { status: 400 }
      )
    );
    const openGpt = new OpenGptProvider({
      fetchImpl: badGeminiFetch as unknown as typeof fetch,
      fallbackProvider: {
        id: 'quick_free',
        supportsVision: () => false,
        isConfigured: () => true,
        translateFromVision: vi.fn(),
        translateFromText: vi.fn(async () => ({
          hasDialogue: true,
          kind: 'dialogue' as const,
          speaker: null,
          speakerOriginal: null,
          arabic: 'نجح الاحتياطي',
          choices: [],
          original: 'ok'
        }))
      }
    });

    await expect(
      openGpt.testConnection('hi', 'sys', {
        ...DEFAULT_APP_SETTINGS,
        credentials: {
          ...DEFAULT_APP_SETTINGS.credentials,
          geminiApiKey: 'AIzaSyBrokenKey1234567890123456'
        }
      })
    ).rejects.toMatchObject({ code: 'KEY_TEST_FAILED' });

    // 2. Session history retains >15 lines for Pro TXT/SRT export
    const tempConfig = await fs.mkdtemp(path.join(os.tmpdir(), 'qalam-hist-cap-'));
    try {
      const memStore: ConfigStorePort = {
        load: vi.fn(async () => ({ ...DEFAULT_APP_SETTINGS, activeProvider: 'quick_free' as const })),
        save: vi.fn(async () => undefined)
      };
      let seq = 0;
      const histService = new TranslationService(
        memStore,
        {
          captureBitmapOnly: vi.fn(),
          captureFullFrame: vi.fn()
        },
        { extractText: vi.fn() },
        [
          {
            id: 'quick_free',
            supportsVision: () => false,
            isConfigured: () => true,
            translateFromVision: vi.fn(),
            translateFromText: vi.fn(async () => {
              seq += 1;
              const nouns = [
                'القلعة', 'الميناء', 'الصحراء', 'الغابة', 'البرج', 'النهر', 'المعبد', 'السوق',
                'الجزيرة', 'الكهف', 'الجبل', 'الوادي', 'السفينة', 'القصر', 'الميدان', 'الجسر',
                'الحديقة', 'المكتبة', 'المرصد', 'المصنع', 'المرفأ', 'الثكنة'
              ];
              return {
                hasDialogue: true,
                kind: 'dialogue' as const,
                speaker: 'جيرالت',
                speakerOriginal: 'Geralt',
                arabic: `تحرك سريعاً نحو ${nouns[(seq - 1) % nouns.length]} قبل حلول الظلام.`,
                choices: [],
                original: `Move toward ${nouns[(seq - 1) % nouns.length]} line ${seq}`
              };
            })
          }
        ]
      );
      await histService.initialize();
      for (let i = 1; i <= 22; i++) {
        await histService.runSampleScene({
          id: `scene-${i}`,
          title: `Scene ${i}`,
          genre: 'rpg_fantasy',
          speakerOriginal: 'Geralt',
          originalText: `Dialogue line ${i}`
        });
      }
      expect(histService.getHistory().length).toBe(22);

      // 3. Arabic / non-Latin Windows IME hotkey normalization & forbidden combo guard
      expect(
        formatKeyboardEventToAccelerator({
          key: 'ر',
          code: 'KeyR',
          ctrlKey: false,
          altKey: true,
          shiftKey: false,
          metaKey: false
        })
      ).toBe('Alt+R');
      expect(
        formatKeyboardEventToAccelerator({
          key: '!',
          code: 'Digit1',
          ctrlKey: false,
          altKey: false,
          shiftKey: true,
          metaKey: false
        })
      ).toBe('Shift+1');
      expect(
        formatKeyboardEventToAccelerator({
          key: 'ض',
          ctrlKey: false,
          altKey: true,
          shiftKey: false,
          metaKey: false
        })
      ).toBeNull();
      expect(
        formatKeyboardEventToAccelerator({
          key: 'F4',
          code: 'F4',
          ctrlKey: false,
          altKey: true,
          shiftKey: false,
          metaKey: false
        })
      ).toBeNull();
      expect(
        formatKeyboardEventToAccelerator({
          key: 'd',
          code: 'KeyD',
          ctrlKey: false,
          altKey: true,
          shiftKey: false,
          metaKey: false
        })
      ).toBeNull();

      expect(detectCredentialPrefixLabel('AIzaTest123')).toBe('Google Gemini');
      expect(detectCredentialPrefixLabel('gsk_Test123')).toBe('Groq');
      expect(detectCredentialPrefixLabel('random-bad-text')).toBeNull();
      expect(
        hasUserAiKeyConfigured({
          ...DEFAULT_APP_SETTINGS,
          credentials: {
            ...DEFAULT_APP_SETTINGS.credentials,
            openaiApiKey: 'random-bad-text'
          }
        })
      ).toBe(false);
      expect(
        hasUserAiKeyConfigured({
          ...DEFAULT_APP_SETTINGS,
          credentials: {
            ...DEFAULT_APP_SETTINGS.credentials,
            openaiApiKey: 'sk-proj-validTestKey123456'
          }
        })
      ).toBe(true);

      // 4. Concurrent JsonConfigStore.save() calls never throw ENOENT/EPERM
      const concurrentStore = new JsonConfigStore(tempConfig);
      await Promise.all(
        Array.from({ length: 12 }, (_, idx) =>
          concurrentStore.save({
            ...DEFAULT_APP_SETTINGS,
            watchIntervalMs: 300 + idx
          })
        )
      );
      const finalLoaded = await concurrentStore.load();
      expect(finalLoaded.watchIntervalMs).toBe(311);
    } finally {
      await fs.rm(tempConfig, { recursive: true, force: true });
    }
  });

  it('hides private repository links in Support tab unless QALAM_PUBLIC_REPO_URL is explicitly set and renders hotkey recorder buttons', () => {
    const baseProps = {
      isOpen: true,
      settings: DEFAULT_APP_SETTINGS,
      hotkeyConflicts: [],
      history: [],
      lastCaptureDataUrl: null,
      isTestingConn: false,
      isActivatingLicense: false,
      onClose: vi.fn(),
      onChangeTab: vi.fn(),
      onPatchSettings: vi.fn(),
      onTestConnection: vi.fn(),
      onClearHistory: vi.fn(),
      onExportHistory: vi.fn(),
      onExportGlossary: vi.fn(),
      onImportGlossary: vi.fn(),
      onActivateLicense: vi.fn(async () => false),
      onDeactivateLicense: vi.fn(),
      onOpenExternal: vi.fn(),
      onResetHotkeys: vi.fn()
    };

    const privateSupportHtml = renderToStaticMarkup(
      React.createElement(AdvancedSettingsModal, {
        ...baseProps,
        activeTab: 'support',
        monetization: toPublicMonetizationStatus(resolveMonetizationConfig({}))
      })
    );
    expect(privateSupportHtml).not.toContain('صفحة المشروع والتحديثات');
    expect(privateSupportHtml).not.toContain('YasserLatrech');
    expect(privateSupportHtml).not.toContain('GitHub');
    expect(privateSupportHtml).not.toContain('support-action-row');

    const publicSupportHtml = renderToStaticMarkup(
      React.createElement(AdvancedSettingsModal, {
        ...baseProps,
        activeTab: 'support',
        monetization: toPublicMonetizationStatus(
          resolveMonetizationConfig({
            QALAM_PUBLIC_REPO_URL: 'https://qalam.example.com/releases'
          })
        )
      })
    );
    expect(publicSupportHtml).toContain('صفحة المشروع والتحديثات');
    expect(publicSupportHtml).toContain('support-action-row');

    const historyTabHtml = renderToStaticMarkup(
      React.createElement(AdvancedSettingsModal, {
        ...baseProps,
        activeTab: 'history',
        statusBanner: { kind: 'err', text: 'فشل اختبار الاتصال' },
        monetization: toPublicMonetizationStatus(resolveMonetizationConfig({}))
      })
    );
    const recorderMatches = historyTabHtml.match(/hotkey-record-btn/g) ?? [];
    expect(recorderMatches).toHaveLength(6);
    expect(historyTabHtml).toContain('hotkey-status-slot');
    expect(historyTabHtml).toContain('modal-inline-toast');
    expect(historyTabHtml).toContain('فشل اختبار الاتصال');
  });
});
