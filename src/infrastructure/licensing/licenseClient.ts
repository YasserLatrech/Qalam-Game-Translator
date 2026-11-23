import os from 'node:os';
import { AppError, type LicenseVerifierPort } from '../../application/ports';
import {
  isLicenseStoreConfigured,
  resolveMonetizationConfig,
  type MonetizationRuntimeConfig
} from '../../shared/monetization';
import { DEFAULT_LICENSE_STATE } from '../../shared/schemas';
import type { LicenseState } from '../../shared/types';

export interface LicenseClientOptions {
  config?: MonetizationRuntimeConfig;
  fetchImpl?: typeof fetch;
}

interface LemonSqueezyActivateResponse {
  activated?: boolean;
  valid?: boolean;
  error?: string | null;
  license_key?: {
    status?: string;
    key?: string;
    expires_at?: string | null;
  };
  instance?: {
    id?: string;
    name?: string;
  };
  meta?: {
    store_id?: number;
    product_id?: number;
    product_name?: string;
    customer_name?: string;
    customer_email?: string;
  };
}

interface GumroadVerifyResponse {
  success?: boolean;
  message?: string;
  uses?: number;
  purchase?: {
    full_name?: string;
    email?: string;
    refunded?: boolean;
    chargebacked?: boolean;
    disputed?: boolean;
    subscription_ended_at?: string | null;
    subscription_cancelled_at?: string | null;
  };
}

interface CustomGatewayResponse {
  active?: boolean;
  error?: string;
  customerLabel?: string;
  instanceId?: string;
}

export function maskLicenseKey(rawKey: string): string {
  const cleaned = rawKey.trim();
  if (cleaned.length <= 8) {
    return `${cleaned.slice(0, 2)}••••${cleaned.slice(-2)}`;
  }
  const prefix = cleaned.slice(0, 4).replace(/-+$/, '');
  const suffix = cleaned.slice(-4).replace(/^-+/, '');
  return `${prefix}-••••-${suffix}`;
}

/**
 * Verifies commercial Pro / Supporter license keys cleanly against Lemon Squeezy,
 * Gumroad, or a custom Cloudflare/Vercel gateway without storing full unmasked secrets.
 */
export class LicenseClient implements LicenseVerifierPort {
  private readonly cfg: MonetizationRuntimeConfig;
  private readonly fetchFn: typeof fetch;

  constructor(options: LicenseClientOptions = {}) {
    this.cfg = options.config ?? resolveMonetizationConfig();
    this.fetchFn = options.fetchImpl ?? fetch;
  }

  public async activate(licenseKey: string, deviceName?: string): Promise<LicenseState> {
    const trimmed = licenseKey.trim();
    if (trimmed.length < 6) {
      throw new AppError(
        'License key too short',
        'INVALID_LICENSE_FORMAT',
        'يرجى إدخال مفتاح تفعيل صالح المكوّن من 6 أحرف على الأقل'
      );
    }

    if (!isLicenseStoreConfigured(this.cfg)) {
      throw new AppError(
        'License storefront ID is not configured in this build',
        'STORE_NOT_CONFIGURED',
        'نظام التفعيل غير متاح في هذه النسخة التجريبية حالياً — جرّب النسخة الرسمية المنشورة'
      );
    }

    const instanceName = deviceName?.trim() || os.hostname() || 'Qalam-PC';

    switch (this.cfg.licenseProvider) {
      case 'lemonsqueezy':
        return this.activateLemonSqueezy(trimmed, instanceName);
      case 'gumroad':
        return this.activateGumroad(trimmed, instanceName);
      case 'custom_gateway':
        return this.activateCustomGateway(trimmed, instanceName);
    }
  }

  public async deactivate(_current: LicenseState): Promise<LicenseState> {
    return structuredClone(DEFAULT_LICENSE_STATE);
  }

  private async activateLemonSqueezy(
    licenseKey: string,
    instanceName: string
  ): Promise<LicenseState> {
    let res: Response;
    try {
      res = await this.fetchFn('https://api.lemonsqueezy.com/v1/licenses/activate', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          license_key: licenseKey,
          instance_name: instanceName
        }),
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      throw new AppError(
        'Lemon Squeezy activation request failed',
        'LICENSE_NETWORK_ERROR',
        'تعذر الوصول إلى خادم التحقق — تأكد من اتصالك بالإنترنت وحاول مجدداً'
      );
    }

    const data = (await res.json().catch(() => ({}))) as LemonSqueezyActivateResponse;
    if (!res.ok || !data.activated) {
      const reason = data.error ?? `HTTP ${res.status}`;
      throw new AppError(
        reason,
        'LICENSE_REJECTED',
        /limit/i.test(reason)
          ? 'بلغ هذا المفتاح الحد الأقصى للأجهزة المفعّلة'
          : 'مفتاح التفعيل غير صالح أو منتهي الصلاحية'
      );
    }

    const expectedStoreId = Number(this.cfg.lemonSqueezyStoreId);
    if (
      !Number.isFinite(expectedStoreId) ||
      expectedStoreId <= 0 ||
      data.meta?.store_id !== expectedStoreId
    ) {
      throw new AppError(
        'License store mismatch',
        'LICENSE_STORE_MISMATCH',
        'هذا المفتاح لا ينتمي إلى متجر قَلَم المعتمد'
      );
    }

    if (this.cfg.lemonSqueezyProductId) {
      const expectedProductId = Number(this.cfg.lemonSqueezyProductId);
      if (
        !Number.isFinite(expectedProductId) ||
        expectedProductId <= 0 ||
        data.meta?.product_id !== expectedProductId
      ) {
        throw new AppError(
          'License product mismatch',
          'LICENSE_PRODUCT_MISMATCH',
          'هذا المفتاح مخصّص لمنتج آخر ولا يفتح باقة قَلَم بلس'
        );
      }
    }

    const expiresAtRaw = data.license_key?.expires_at;
    if (expiresAtRaw) {
      const expiresAtMs = Date.parse(expiresAtRaw);
      if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
        throw new AppError(
          'License key expired',
          'LICENSE_EXPIRED',
          'انتهت صلاحية مفتاح التفعيل هذا'
        );
      }
    }

    const status = data.license_key?.status;
    if (status && status !== 'active' && status !== 'inactive') {
      throw new AppError(
        `License status is ${status}`,
        'LICENSE_INACTIVE',
        'انتهت صلاحية هذا المفتاح أو تم تعطيله'
      );
    }

    return {
      tier: 'pro',
      provider: 'lemonsqueezy',
      status: 'active',
      licenseKeyMasked: maskLicenseKey(licenseKey),
      instanceId: data.instance?.id ?? '',
      customerLabel:
        data.meta?.customer_name?.trim() ||
        data.meta?.customer_email?.trim() ||
        'داعم قَلَم بلس',
      verifiedAt: Date.now()
    };
  }

  private async activateGumroad(
    licenseKey: string,
    instanceName: string
  ): Promise<LicenseState> {
    let res: Response;
    try {
      const form = new URLSearchParams({
        product_id: this.cfg.gumroadProductId,
        license_key: licenseKey,
        increment_uses_count: 'true'
      });
      res = await this.fetchFn('https://api.gumroad.com/v2/licenses/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      throw new AppError(
        'Gumroad verification request failed',
        'LICENSE_NETWORK_ERROR',
        'تعذر الوصول إلى خادم التحقق — تأكد من اتصالك بالإنترنت وحاول مجدداً'
      );
    }

    const data = (await res.json().catch(() => ({}))) as GumroadVerifyResponse;
    if (!res.ok || !data.success) {
      throw new AppError(
        data.message ?? `Gumroad HTTP ${res.status}`,
        'LICENSE_REJECTED',
        'مفتاح التفعيل غير صالح أو غير موجود'
      );
    }

    const purchase = data.purchase;
    if (purchase?.refunded || purchase?.chargebacked || purchase?.disputed) {
      throw new AppError(
        'Purchase refunded or disputed',
        'LICENSE_REVOKED',
        'تم إلغاء أو استرداد هذا المفتاح مسبقاً'
      );
    }
    if (purchase?.subscription_ended_at || purchase?.subscription_cancelled_at) {
      throw new AppError(
        'Subscription ended',
        'LICENSE_EXPIRED',
        'انتهى اشتراك هذا المفتاح'
      );
    }
    if (typeof data.uses === 'number' && data.uses > 8) {
      throw new AppError(
        'License activation limit exceeded',
        'LICENSE_LIMIT_EXCEEDED',
        'بلغ هذا المفتاح الحد الأقصى للتفعيل على الأجهزة'
      );
    }

    return {
      tier: 'pro',
      provider: 'gumroad',
      status: 'active',
      licenseKeyMasked: maskLicenseKey(licenseKey),
      instanceId: instanceName,
      customerLabel:
        purchase?.full_name?.trim() || purchase?.email?.trim() || 'داعم قَلَم بلس',
      verifiedAt: Date.now()
    };
  }

  private async activateCustomGateway(
    licenseKey: string,
    instanceName: string
  ): Promise<LicenseState> {
    let res: Response;
    try {
      const base = this.cfg.licenseApiUrl.replace(/\/+$/, '');
      res = await this.fetchFn(`${base}/activate`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          licenseKey,
          instanceName
        }),
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      throw new AppError(
        'Custom gateway request failed',
        'LICENSE_NETWORK_ERROR',
        'تعذر الاتصال بخادم التفعيل — حاول مجدداً بعد قليل'
      );
    }

    const data = (await res.json().catch(() => ({}))) as CustomGatewayResponse;
    if (!res.ok || !data.active) {
      throw new AppError(
        data.error ?? `Gateway HTTP ${res.status}`,
        'LICENSE_REJECTED',
        'مفتاح التفعيل غير صالح أو منتهي الصلاحية'
      );
    }

    return {
      tier: 'pro',
      provider: 'custom_gateway',
      status: 'active',
      licenseKeyMasked: maskLicenseKey(licenseKey),
      instanceId: data.instanceId ?? instanceName,
      customerLabel: data.customerLabel?.trim() || 'داعم قَلَم بلس',
      verifiedAt: Date.now()
    };
  }
}
