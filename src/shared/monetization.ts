import type {
  AppSettings,
  LicenseProviderId,
  LicenseState,
  MonetizationPublicStatus
} from './types';

export const FREE_PROFILE_LIMIT = 2;

export interface MonetizationRuntimeConfig {
  supportUrl: string;
  proCheckoutUrl: string;
  cloudPassUrl: string;
  repoUrl: string;
  licenseProvider: LicenseProviderId;
  lemonSqueezyStoreId: string;
  lemonSqueezyProductId: string;
  gumroadProductId: string;
  licenseApiUrl: string;
}

/**
 * Compile-time storefront defaults. Replace empty strings (or pass QALAM_* env vars at runtime)
 * once your Ko-fi / Lemon Squeezy / Gumroad / Cloudflare Worker / public release page URLs are live.
 */
const DEFAULT_STOREFRONT: MonetizationRuntimeConfig = {
  supportUrl: '',
  proCheckoutUrl: '',
  cloudPassUrl: '',
  repoUrl: '',
  licenseProvider: 'lemonsqueezy',
  lemonSqueezyStoreId: '',
  lemonSqueezyProductId: '',
  gumroadProductId: '',
  licenseApiUrl: ''
};

function sanitizeHttpsUrl(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function resolveMonetizationConfig(
  env: Record<string, string | undefined> = typeof process !== 'undefined' && process.env
    ? process.env
    : {}
): MonetizationRuntimeConfig {
  const rawProvider = env.QALAM_LICENSE_PROVIDER?.trim().toLowerCase();
  const licenseProvider: LicenseProviderId =
    rawProvider === 'gumroad' || rawProvider === 'custom_gateway'
      ? rawProvider
      : DEFAULT_STOREFRONT.licenseProvider;

  return {
    supportUrl:
      sanitizeHttpsUrl(env.QALAM_SUPPORT_URL) || sanitizeHttpsUrl(DEFAULT_STOREFRONT.supportUrl),
    proCheckoutUrl:
      sanitizeHttpsUrl(env.QALAM_PRO_CHECKOUT_URL) ||
      sanitizeHttpsUrl(DEFAULT_STOREFRONT.proCheckoutUrl),
    cloudPassUrl:
      sanitizeHttpsUrl(env.QALAM_CLOUD_PASS_URL) ||
      sanitizeHttpsUrl(DEFAULT_STOREFRONT.cloudPassUrl),
    repoUrl:
      sanitizeHttpsUrl(env.QALAM_PUBLIC_REPO_URL) || sanitizeHttpsUrl(DEFAULT_STOREFRONT.repoUrl),
    licenseProvider,
    lemonSqueezyStoreId:
      env.QALAM_LEMONSQUEEZY_STORE_ID?.trim() || DEFAULT_STOREFRONT.lemonSqueezyStoreId,
    lemonSqueezyProductId:
      env.QALAM_LEMONSQUEEZY_PRODUCT_ID?.trim() || DEFAULT_STOREFRONT.lemonSqueezyProductId,
    gumroadProductId: env.QALAM_GUMROAD_PRODUCT_ID?.trim() || DEFAULT_STOREFRONT.gumroadProductId,
    licenseApiUrl:
      sanitizeHttpsUrl(env.QALAM_LICENSE_API_URL) ||
      sanitizeHttpsUrl(DEFAULT_STOREFRONT.licenseApiUrl)
  };
}

export function isLicenseStoreConfigured(cfg: MonetizationRuntimeConfig): boolean {
  if (cfg.licenseProvider === 'lemonsqueezy') {
    return cfg.lemonSqueezyStoreId.length > 0;
  }
  if (cfg.licenseProvider === 'gumroad') {
    return cfg.gumroadProductId.length > 0;
  }
  return cfg.licenseApiUrl.length > 0;
}

export function toPublicMonetizationStatus(
  cfg: MonetizationRuntimeConfig
): MonetizationPublicStatus {
  return {
    supportUrl: cfg.supportUrl,
    proCheckoutUrl: cfg.proCheckoutUrl,
    cloudPassUrl: cfg.cloudPassUrl,
    repoUrl: cfg.repoUrl,
    licenseProvider: cfg.licenseProvider,
    isCheckoutConfigured: cfg.proCheckoutUrl.length > 0,
    isSupportConfigured: cfg.supportUrl.length > 0,
    isCloudPassConfigured: cfg.cloudPassUrl.length > 0,
    isLicenseStoreConfigured: isLicenseStoreConfigured(cfg),
    freeProfileLimit: FREE_PROFILE_LIMIT
  };
}

export function hasProEntitlement(license: LicenseState | undefined | null): boolean {
  return Boolean(license && license.tier === 'pro' && license.status === 'active');
}

export function canSaveProfileAtLimit(
  settings: AppSettings,
  profileName: string
): boolean {
  if (hasProEntitlement(settings.license)) {
    return true;
  }
  const profiles = settings.profiles ?? [];
  const normalizedTarget = profileName.trim().toLowerCase();
  const updatingExisting = profiles.some(
    (p) => p.name.trim().toLowerCase() === normalizedTarget
  );
  if (updatingExisting) {
    return true;
  }
  return profiles.length < FREE_PROFILE_LIMIT;
}
