const RECENT_SEARCHES_STORAGE_KEY = 'ghosti_recent_searches_v1';
const MAX_RECENT_SEARCHES = 5;

export function syncRecentSearchesToZCore(queries?: string[]): void {
  if (typeof window === 'undefined') return;
  const list = Array.isArray(queries) ? queries : [];
  if (!list.length) return;
  try {
    void fetch('http://127.0.0.1:5199/__merlin/sync-recent-searches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: list.slice(0, MAX_RECENT_SEARCHES) }),
      signal: AbortSignal.timeout(1500),
    }).catch(() => {});
  } catch {
    /* ignore offline Z-Core */
  }
}

export function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function pushRecentSearch(query: string): string[] {
  const clean = String(query || '').trim();
  if (!clean || typeof window === 'undefined') return loadRecentSearches();
  const prev = loadRecentSearches();
  const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(
    0,
    MAX_RECENT_SEARCHES
  );
  try {
    window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota */
  }
  // [예전 검색어 부활 방지] 전체 구 목록이 아니라 방금 새로 검색한 1건만 Z-Core로 동기화합니다.
  syncRecentSearchesToZCore([clean]);
  return next;
}

export function removeRecentSearch(query: string): string[] {
  const clean = String(query || '').trim();
  const prev = loadRecentSearches();
  const next = prev.filter((item) => item.toLowerCase() !== clean.toLowerCase());
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    /* ignore */
  }
  return next;
}

export function clearAllRecentSearches(): string[] {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, '[]');
    }
  } catch {
    /* ignore */
  }
  return [];
}
