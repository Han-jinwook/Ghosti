/**
 * Ghosti 모바일 자체 무료 OTA 웹 번들 빌더 (외부 패키지 0 · OS 무관 순수 Node.js)
 *
 * `npm run build` 직후 자동 실행되어 `dist/ota/web_bundle.zip` (~1.8MB)과
 * `dist/ota/manifest.json` (SHA-256 해시 + bundleId + minNativeVersion)을 생성합니다.
 *
 * - 포함 대상: index.html, assets/* (JS/CSS/아이콘 — 대형 *.wasm 제외), manifest*, mobile_bloat_cleaners_db.json
 * - 제외 대상: Merlin_Z_Core.zip (PC용), showroom/shorts/*.mp4, poc/*, models/*, *.wasm
 *   (정적 대형 에셋은 모바일 기기 내장 번들에서 0바이트 로컬 복사/하드링크로 자동 연결)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OTA_DIR = path.join(DIST_DIR, 'ota');

const OTA_PUBLIC_BASE_URL = 'https://ghosti.sundreamer.app/ota';
const MIN_NATIVE_VERSION = '1.0.191';

// CRC32 테이블 (표준 ZIP 포맷용)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { relPath, data } of entries) {
    const nameBuf = Buffer.from(relPath, 'utf8');
    const crc = crc32(data);
    const compressed = zlib.deflateRawSync(data, { level: 6 });

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(8, 8); // deflate
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, compressed);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function collectOtaEntries(dir, baseDir = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    const rel = path.relative(baseDir, full).split(path.sep).join('/');
    if (ent.isDirectory()) {
      if (rel === 'ota' || rel === 'models' || rel === 'poc' || rel === 'showroom' || rel === 'hub_assets') {
        continue;
      }
      collectOtaEntries(full, baseDir, out);
    } else if (ent.isFile()) {
      const include =
        rel === 'index.html' ||
        rel === 'manifest.json' ||
        rel === 'manifest.webmanifest' ||
        rel === 'mobile_bloat_cleaners_db.json' ||
        (rel.startsWith('assets/') && !rel.endsWith('.wasm'));
      if (include) {
        out.push({ relPath: rel, data: fs.readFileSync(full) });
      }
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(DIST_DIR) || !fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.warn('[OTA] dist/index.html not found — skipping OTA bundle generation.');
    return;
  }

  const entries = collectOtaEntries(DIST_DIR);
  entries.sort((a, b) => a.relPath.localeCompare(b.relPath));

  const zipBuf = buildZipBuffer(entries);
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const shortHash = sha256.slice(0, 10);

  // 결정적(내용 기반) bundleId: 코드가 실제로 바뀌었을 때만 새 bundleId 생성!
  const bundleId = `web-${shortHash}`;

  fs.mkdirSync(OTA_DIR, { recursive: true });
  const zipPath = path.join(OTA_DIR, 'web_bundle.zip');
  fs.writeFileSync(zipPath, zipBuf);

  const manifest = {
    bundleId,
    builtAt: new Date().toISOString(),
    zipUrl: `${OTA_PUBLIC_BASE_URL}/web_bundle.zip?v=${shortHash}`,
    sha256,
    sizeBytes: zipBuf.length,
    fileCount: entries.length,
    minNativeVersion: MIN_NATIVE_VERSION,
  };
  fs.writeFileSync(path.join(OTA_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  console.log(
    `[OTA] Built dist/ota/web_bundle.zip (${(zipBuf.length / 1048576).toFixed(2)} MB, ${entries.length} files, bundleId=${bundleId})`
  );
}

main();
