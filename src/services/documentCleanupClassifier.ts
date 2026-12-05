import type { LocalDocumentFile } from '../types/saysee';

export type DocumentCleanupReason = 'zero_byte' | 'duplicate_hash' | 'old_version';

export interface DocumentCleanupCandidate {
  doc: LocalDocumentFile;
  reason: DocumentCleanupReason;
  reasonLabel: string;
  reasonDetail: string;
  reasonTone: 'rose' | 'amber' | 'indigo';
  defaultSelected: boolean;
  sizeBytes: number;
  quarantineKey: string;
  keptPeerName?: string;
  keptPeerFolder?: string;
  candidateFolder?: string;
  isSameFolderDuplicate?: boolean;
}

const KEPT_DOCS_STORAGE_KEY = 'ghosti_kept_doc_ids_v1';

export function loadKeptDocIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(KEPT_DOCS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => String(x))) : new Set();
  } catch {
    return new Set();
  }
}

export function markDocsAsKept(keys: string[]): void {
  if (typeof window === 'undefined' || keys.length === 0) return;
  try {
    const cur = loadKeptDocIds();
    for (const k of keys) {
      if (k) cur.add(String(k));
    }
    window.localStorage.setItem(KEPT_DOCS_STORAGE_KEY, JSON.stringify(Array.from(cur).slice(-2000)));
  } catch {
    /* ignore */
  }
}

export function unmarkDocsFromKept(keys: string[]): void {
  if (typeof window === 'undefined' || keys.length === 0) return;
  try {
    const cur = loadKeptDocIds();
    let changed = false;
    for (const k of keys) {
      if (cur.delete(String(k))) changed = true;
    }
    if (changed) {
      window.localStorage.setItem(KEPT_DOCS_STORAGE_KEY, JSON.stringify(Array.from(cur)));
    }
  } catch {
    /* ignore */
  }
}

export function clearAllKeptDocIds(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(KEPT_DOCS_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function getDocQuarantineKey(d: LocalDocumentFile): string {
  return String(d.path || d.id || d.fileName || '').trim();
}

export function getDocSizeBytes(d: LocalDocumentFile): number {
  if (typeof d.size === 'number' && Number.isFinite(d.size) && d.size >= 0) {
    return Math.round(d.size);
  }
  const kb = typeof d.sizeKB === 'number' && Number.isFinite(d.sizeKB) ? d.sizeKB : 0;
  return Math.max(0, Math.round(kb * 1024));
}

export function countKeptDocCandidates(docs: LocalDocumentFile[]): number {
  if (!Array.isArray(docs) || docs.length === 0) return 0;
  const keptSet = loadKeptDocIds();
  if (keptSet.size === 0) return 0;
  let count = 0;
  const seen = new Set<string>();
  for (const d of docs) {
    if (!d || !d.id) continue;
    const qKey = getDocQuarantineKey(d);
    if (!qKey || seen.has(qKey)) continue;
    if (keptSet.has(d.id) || keptSet.has(qKey)) {
      seen.add(qKey);
      count++;
    }
  }
  return count;
}

function parseDocTimestampMs(d: LocalDocumentFile): number {
  const mod = String(d.modified || '').trim();
  if (mod) {
    const parsed = Date.parse(mod.replace(/\./g, '-').replace(' ', 'T'));
    if (Number.isFinite(parsed)) return parsed;
  }
  const dt = String(d.date || '').trim();
  if (dt) {
    const parsed = Date.parse(dt.replace(/\./g, '-'));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function getParentDirLower(filePath: string): string {
  const norm = filePath.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  return idx > 0 ? norm.slice(0, idx).toLowerCase() : '';
}

function formatCompactFolderPath(filePath?: string): string {
  const norm = String(filePath || '').replace(/\\/g, '/').trim();
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return '(루트)';
  const dir = norm.slice(0, idx);
  const parts = dir.split('/').filter(Boolean);
  if (parts.length <= 2) return parts.join('/');
  return `…/${parts.slice(-2).join('/')}`;
}

function isCopyLikeFileName(fileName: string): boolean {
  const { stem } = splitStemAndExt(fileName);
  return /(\(\d+\)|[-–\s](복사본|사본|copy)(\s*\(\d+\))?)$/i.test(stem.trim());
}

function splitStemAndExt(fileName: string): { stem: string; ext: string } {
  const dot = fileName.lastIndexOf('.');
  if (dot > 0 && dot < fileName.length - 1) {
    return {
      stem: fileName.slice(0, dot),
      ext: fileName.slice(dot + 1).toLowerCase(),
    };
  }
  return { stem: fileName, ext: '' };
}

/**
 * 같은 폴더 내 '최종 / 진짜최종 / 수정 / v1 / (1) / 복사본' 같은 구버전 문서의 공통 베이스 이름을 추출합니다.
 * 버전 꼬리표가 실제로 제거된 경우에만 versionTagged=true를 반환해 무관한 연번 문서(예: 1월, 2월)를 오분류하지 않습니다.
 */
export function extractVersionBaseStem(stem: string): {
  baseStem: string;
  versionTagged: boolean;
  versionScore: number;
} {
  let cur = stem.trim();
  let versionTagged = false;
  let versionScore = 0;

  const patterns: Array<{ re: RegExp; score: number }> = [
    { re: /[\s_\-\.]+(진짜[\s_\-]*최종[\s_\-]*본?|최종[\s_\-]*확정[\s_\-]*본?|최종[\s_\-]*완료|final[\s_\-]*final)$/i, score: 50 },
    { re: /[\s_\-\.]+(최종[\s_\-]*본?|완성[\s_\-]*본?|확정[\s_\-]*본?|final)$/i, score: 35 },
    { re: /[\s_\-\.]+(수정[\s_\-]*본?\d*|개정[\s_\-]*본?\d*|검토[\s_\-]*본?\d*|보완[\s_\-]*본?\d*|초안\d*|draft\d*)$/i, score: 15 },
    { re: /[\s_\-\.]*(?:v|ver|rev)[\s_\-\.]*(\d+(?:\.\d+)?)$/i, score: 20 },
    { re: /\s*[-–]\s*(복사본|사본|copy)(\s*\(\d+\))?$/i, score: 5 },
    { re: /\s*\((\d+)\)$/, score: 10 },
  ];

  // 반복 꼬리표(예: 보고서_최종_진짜최종_v2)를 최대 4회까지 벗겨냄
  for (let pass = 0; pass < 4; pass++) {
    let matchedAny = false;
    for (const p of patterns) {
      const m = cur.match(p.re);
      if (m) {
        const next = cur.slice(0, m.index).trim().replace(/[\s_\-\.]+$/, '');
        if (next.length >= 2) {
          cur = next;
          versionTagged = true;
          versionScore += p.score;
          if (m[1] && /^\d+(\.\d+)?$/.test(m[1])) {
            versionScore += Math.min(99, parseFloat(m[1]));
          }
          matchedAny = true;
          break;
        }
      }
    }
    if (!matchedAny) break;
  }

  return {
    baseStem: cur.toLowerCase(),
    versionTagged,
    versionScore,
  };
}

/**
 * [06 중복·구버전·깨진 문서 정리]
 * 1) 깨진·0바이트 문서 (`size === 0`) ➔ 기본 체크
 * 2) 해시 동일 중복 문서 (`contentHash` 일치, 최신 1개 자동 보존) ➔ 기본 체크
 * 3) 같은 폴더 구버전 문서 (`최종_진짜최종`, `v1/v2`, `(1)` 등, 최신 1개 자동 보호) ➔ 기본 체크 해제
 */
export function classifyDocumentCleanupCandidates(
  docs: LocalDocumentFile[],
  quarantinedKeys?: Set<string>
): DocumentCleanupCandidate[] {
  if (!Array.isArray(docs) || docs.length === 0) return [];
  const keptSet = loadKeptDocIds();

  // 원격 섀도우·샘플 문서 제외, 실 로컬 PC 문서만 대상
  const realDocs: LocalDocumentFile[] = [];
  const seenKeys = new Set<string>();
  for (const d of docs) {
    if (!d || !d.id || !d.path) continue;
    const idStr = String(d.id);
    if (idStr.startsWith('shadow-remote-') || idStr.startsWith('photo_doc_')) continue;
    const qKey = getDocQuarantineKey(d);
    if (!qKey || seenKeys.has(qKey)) continue;
    if (quarantinedKeys && (quarantinedKeys.has(d.id) || quarantinedKeys.has(qKey))) continue;
    seenKeys.add(qKey);
    realDocs.push(d);
  }

  const out: DocumentCleanupCandidate[] = [];
  const assignedKeys = new Set<string>();

  // 1) 깨진·0바이트 문서
  for (const d of realDocs) {
    const qKey = getDocQuarantineKey(d);
    const sizeBytes = getDocSizeBytes(d);
    if (sizeBytes === 0) {
      assignedKeys.add(qKey);
      if (keptSet.has(d.id) || keptSet.has(qKey)) continue;
      out.push({
        doc: d,
        reason: 'zero_byte',
        reasonLabel: '깨진·0바이트',
        reasonDetail: '내용이 비어 있는 0바이트 손상 문서입니다.',
        reasonTone: 'rose',
        defaultSelected: true,
        sizeBytes: 0,
        quarantineKey: qKey,
      });
    }
  }

  // 2) 해시 동일 중복 문서 (contentHash 일치 그룹 — 가장 최신 1개 자동 보존)
  const hashGroups = new Map<string, LocalDocumentFile[]>();
  for (const d of realDocs) {
    const qKey = getDocQuarantineKey(d);
    if (assignedKeys.has(qKey)) continue;
    const h = String(d.contentHash || '').trim();
    if (!h) continue;
    const arr = hashGroups.get(h) || [];
    arr.push(d);
    hashGroups.set(h, arr);
  }

  for (const [, group] of hashGroups) {
    if (group.length < 2) continue;
    // 보존 우선순위: 1) (1)/복사본/copy 꼬리표가 없는 원본 파일명 2) 최신 수정시각 3) 경로가 짧은 파일
    const sorted = [...group].sort((a, b) => {
      const aCopy = isCopyLikeFileName(a.fileName || '') ? 1 : 0;
      const bCopy = isCopyLikeFileName(b.fileName || '') ? 1 : 0;
      if (aCopy !== bCopy) return aCopy - bCopy;
      const dtDiff = parseDocTimestampMs(b) - parseDocTimestampMs(a);
      if (dtDiff !== 0) return dtDiff;
      return String(a.path || '').length - String(b.path || '').length;
    });
    const keeper = sorted[0];
    const keeperDirLower = getParentDirLower(String(keeper.path || ''));
    const keeperFolder = formatCompactFolderPath(keeper.path);
    for (let i = 1; i < sorted.length; i++) {
      const dup = sorted[i];
      const qKey = getDocQuarantineKey(dup);
      assignedKeys.add(qKey);
      if (keptSet.has(dup.id) || keptSet.has(qKey)) continue;
      const dupDirLower = getParentDirLower(String(dup.path || ''));
      const dupFolder = formatCompactFolderPath(dup.path);
      const sameFolder = Boolean(keeperDirLower && keeperDirLower === dupDirLower);
      out.push({
        doc: dup,
        reason: 'duplicate_hash',
        reasonLabel: sameFolder ? '같은 폴더 중복' : '다른 폴더 중복',
        reasonDetail: `보존됨: ${keeper.fileName}`,
        reasonTone: 'amber',
        // [비서·멀린님 확정 B안] 같은 폴더 내 100% 중복만 기본 체크, 다른 폴더 간 중복은 백업 오삭제 방지를 위해 기본 체크 해제
        defaultSelected: sameFolder,
        sizeBytes: getDocSizeBytes(dup),
        quarantineKey: qKey,
        keptPeerName: keeper.fileName,
        keptPeerFolder: keeperFolder,
        candidateFolder: dupFolder,
        isSameFolderDuplicate: sameFolder,
      });
    }
  }

  // 3) 같은 폴더 구버전 문서 (최종_진짜최종 / v1·v2 / (1) — 최신 1개 자동 보호)
  const versionGroups = new Map<
    string,
    Array<{ doc: LocalDocumentFile; versionTagged: boolean; versionScore: number }>
  >();

  for (const d of realDocs) {
    const qKey = getDocQuarantineKey(d);
    if (assignedKeys.has(qKey)) continue;
    const parentDir = getParentDirLower(String(d.path || ''));
    if (!parentDir) continue;
    const { stem, ext } = splitStemAndExt(d.fileName || '');
    if (!stem || !ext) continue;
    const { baseStem, versionTagged, versionScore } = extractVersionBaseStem(stem);
    if (baseStem.length < 2) continue;
    const groupKey = `${parentDir}||${ext}||${baseStem}`;
    const arr = versionGroups.get(groupKey) || [];
    arr.push({ doc: d, versionTagged, versionScore });
    versionGroups.set(groupKey, arr);
  }

  for (const [, group] of versionGroups) {
    if (group.length < 2) continue;
    // 최소 1개 이상이 실제 버전 꼬리표(최종/수정/v2/(1)/복사본 등)를 가진 묶음만 구버전 후보로 인정
    if (!group.some((item) => item.versionTagged)) continue;

    // 최신 수정시각 1순위, 동시간이면 버전 점수(최종·높은 숫자) 높은 순으로 대표 1개 자동 보호
    const sorted = [...group].sort((a, b) => {
      const dtDiff = parseDocTimestampMs(b.doc) - parseDocTimestampMs(a.doc);
      if (dtDiff !== 0) return dtDiff;
      return b.versionScore - a.versionScore;
    });
    const newest = sorted[0].doc;
    for (let i = 1; i < sorted.length; i++) {
      const oldDoc = sorted[i].doc;
      const qKey = getDocQuarantineKey(oldDoc);
      assignedKeys.add(qKey);
      if (keptSet.has(oldDoc.id) || keptSet.has(qKey)) continue;
      out.push({
        doc: oldDoc,
        reason: 'old_version',
        reasonLabel: '이전 버전 문서',
        reasonDetail: `최신본 '${newest.fileName}' 자동 보호`,
        reasonTone: 'indigo',
        defaultSelected: false,
        sizeBytes: getDocSizeBytes(oldDoc),
        quarantineKey: qKey,
        keptPeerName: newest.fileName,
      });
    }
  }

  const rank: Record<DocumentCleanupReason, number> = {
    zero_byte: 0,
    duplicate_hash: 1,
    old_version: 2,
  };
  out.sort((a, b) => rank[a.reason] - rank[b.reason] || b.sizeBytes - a.sizeBytes);
  return out;
}
