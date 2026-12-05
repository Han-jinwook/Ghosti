import { setCachedOfflineEd25519License } from './proFeatureGate';
import { getZCoreUrl, zCoreBridge } from './zCoreBridge';

export interface OfflineLicenseApiResponse {
  ok: boolean;
  active: boolean;
  inGrace?: boolean;
  machineId?: string;
  licenseId?: string;
  holder?: string;
  plan?: string;
  maxDevices?: number;
  expiresAt?: string;
  graceUntil?: string;
  reason?: string;
  message?: string;
  error?: string;
}

function syncLicenseResponseToCache(res: OfflineLicenseApiResponse | null): void {
  if (res && res.active) {
    setCachedOfflineEd25519License({
      active: true,
      inGrace: Boolean(res.inGrace),
      licenseId: res.licenseId,
      holder: res.holder,
      expiresAt: res.expiresAt,
      graceUntil: res.graceUntil,
    });
  } else {
    setCachedOfflineEd25519License(null);
  }
}

export async function fetchOfflineLicenseStatusFromZCore(): Promise<OfflineLicenseApiResponse> {
  if (!zCoreBridge.isConnected) {
    return {
      ok: false,
      active: false,
      reason: 'ZCORE_OFFLINE',
      message: 'PC 엔진(Merlin Z-Core)이 실행 중일 때 오프라인 인증키를 확인할 수 있습니다.',
    };
  }
  try {
    const res = await fetch(getZCoreUrl('/api/license/status'), {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    const data = (await res.json()) as OfflineLicenseApiResponse;
    syncLicenseResponseToCache(data);
    return data;
  } catch {
    return {
      ok: false,
      active: false,
      reason: 'FETCH_FAILED',
      message: '로컬 PC 엔진에서 오프라인 인증키 상태를 읽지 못했습니다.',
    };
  }
}

export async function activateOfflineLicenseKeyOnZCore(
  licenseKey: string
): Promise<OfflineLicenseApiResponse> {
  if (!zCoreBridge.isConnected) {
    return {
      ok: false,
      active: false,
      reason: 'ZCORE_OFFLINE',
      message: '먼저 내 PC에 Merlin Z-Core 엔진을 설치·실행해 주세요.',
    };
  }
  try {
    const res = await fetch(getZCoreUrl('/api/license/activate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: String(licenseKey || '').trim() }),
      signal: AbortSignal.timeout(4000),
    });
    const data = (await res.json()) as OfflineLicenseApiResponse;
    if (data.ok && data.active) {
      syncLicenseResponseToCache(data);
    }
    return data;
  } catch {
    return {
      ok: false,
      active: false,
      reason: 'ACTIVATE_FAILED',
      message: '오프라인 인증키 등록 중 통신 오류가 발생했습니다.',
    };
  }
}

export async function deactivateOfflineLicenseOnZCore(): Promise<OfflineLicenseApiResponse> {
  if (!zCoreBridge.isConnected) {
    setCachedOfflineEd25519License(null);
    return {
      ok: true,
      active: false,
      reason: 'DEACTIVATED_LOCAL',
      message: '로컬 오프라인 인증키 캐시를 해제했습니다.',
    };
  }
  try {
    const res = await fetch(getZCoreUrl('/api/license/deactivate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(3000),
    });
    const data = (await res.json()) as OfflineLicenseApiResponse;
    syncLicenseResponseToCache(null);
    return data;
  } catch {
    setCachedOfflineEd25519License(null);
    return {
      ok: false,
      active: false,
      reason: 'DEACTIVATE_FAILED',
      message: '오프라인 인증키 해제 중 오류가 발생했습니다.',
    };
  }
}
