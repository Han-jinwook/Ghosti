package app.sundreamer.ghosti;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.AssetManager;
import android.os.Build;
import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Ghosti 모바일 자체 무료 OTA 웹 번들 매니저 (Android)
 *
 * - 네이티브 엔진(MediaStore, UsageStats, 클립보드, 푸시)은 스토어 바이너리에 유지하고,
 *   웹 UI/비서/문구 번들(~1.8MB)만 https://ghosti.sundreamer.app/ota/manifest.json 에서 무심사 자동 갱신합니다.
 * - 3중 안전장치:
 *   1) SHA-256 해시 + Zip Slip 경로 검증 + index.html 무결성 검사
 *   2) 2회 연속 부팅 확인 실패(confirmBootSuccess 미호출) 시 즉시 내장 안전 번들로 자동 롤백
 *   3) 스토어 네이티브 앱 버전(versionCode) 상승 시 구형 OTA 캐시 자동 폐기
 */
public final class GhostiWebOtaManager {
    private static final String TAG = "GhostiWebOta";
    private static final String PREFS_NAME = "ghosti_web_ota_v1";
    private static final String KEY_ACTIVE_BUNDLE_ID = "active_bundle_id";
    private static final String KEY_PENDING_VERIFY_ID = "pending_verify_id";
    private static final String KEY_UNCONFIRMED_BOOTS = "unconfirmed_boots";
    private static final String KEY_LAST_NATIVE_VERSION_CODE = "last_native_version_code";

    private static final String MANIFEST_URL = "https://ghosti.sundreamer.app/ota/manifest.json";
    private static final Object LOCK = new Object();
    private static volatile boolean checkRunning = false;

    public interface OnOtaStagedListener {
        void onOtaStaged(String bundleId);
    }

    private GhostiWebOtaManager() {}

    private static File getOtaRootDir(Context ctx) {
        return new File(ctx.getFilesDir(), "ghosti_ota");
    }

    private static long getCurrentVersionCode(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return pi.getLongVersionCode();
            }
            //noinspection deprecation
            return pi.versionCode;
        } catch (Exception e) {
            return 0L;
        }
    }

    private static String getCurrentVersionName(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pi.versionName != null ? pi.versionName : "1.0.0";
        } catch (Exception e) {
            return "1.0.0";
        }
    }

    private static boolean isVersionAtLeast(String current, String minimum) {
        if (minimum == null || minimum.trim().isEmpty()) return true;
        String[] curParts = (current != null ? current : "0").split("\\.");
        String[] minParts = minimum.trim().split("\\.");
        int len = Math.max(curParts.length, minParts.length);
        for (int i = 0; i < len; i++) {
            int c = parseDigits(i < curParts.length ? curParts[i] : "0");
            int m = parseDigits(i < minParts.length ? minParts[i] : "0");
            if (c > m) return true;
            if (c < m) return false;
        }
        return true;
    }

    private static int parseDigits(String s) {
        if (s == null) return 0;
        String digits = s.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) return 0;
        try {
            return Integer.parseInt(digits);
        } catch (Exception e) {
            return 0;
        }
    }

    /**
     * 앱 시작 시 호출: 유효한 OTA 번들 경로가 있으면 반환하고,
     * 새 스토어 버전이 설치되었거나 2회 연속 부팅 확인에 실패했으면 내장 번들로 안전 롤백(null 반환)합니다.
     */
    public static String resolveActiveOtaPath(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long curVerCode = getCurrentVersionCode(ctx);
            long savedVerCode = prefs.getLong(KEY_LAST_NATIVE_VERSION_CODE, -1L);

            if (savedVerCode != -1L && curVerCode > 0L && curVerCode != savedVerCode) {
                Log.i(TAG, "Native versionCode changed (" + savedVerCode + " -> " + curVerCode + "), resetting OTA cache.");
                clearAllOtaBundles(ctx);
                prefs.edit()
                    .putLong(KEY_LAST_NATIVE_VERSION_CODE, curVerCode)
                    .remove(KEY_ACTIVE_BUNDLE_ID)
                    .remove(KEY_PENDING_VERIFY_ID)
                    .putInt(KEY_UNCONFIRMED_BOOTS, 0)
                    .apply();
                return null;
            }
            if (savedVerCode == -1L && curVerCode > 0L) {
                prefs.edit().putLong(KEY_LAST_NATIVE_VERSION_CODE, curVerCode).apply();
            }

            String activeId = prefs.getString(KEY_ACTIVE_BUNDLE_ID, "");
            if (activeId == null || activeId.isEmpty()) {
                return null;
            }

            File bundleDir = new File(getOtaRootDir(ctx), "bundle_" + activeId);
            File indexHtml = new File(bundleDir, "index.html");
            if (!bundleDir.isDirectory() || !indexHtml.isFile()) {
                prefs.edit().remove(KEY_ACTIVE_BUNDLE_ID).remove(KEY_PENDING_VERIFY_ID).putInt(KEY_UNCONFIRMED_BOOTS, 0).apply();
                return null;
            }

            String pendingId = prefs.getString(KEY_PENDING_VERIFY_ID, "");
            int unconfirmed = prefs.getInt(KEY_UNCONFIRMED_BOOTS, 0);
            if (activeId.equals(pendingId)) {
                if (unconfirmed >= 2) {
                    Log.w(TAG, "OTA bundle " + activeId + " failed boot verification twice -> rolling back to built-in bundle.");
                    deleteRecursively(bundleDir);
                    prefs.edit()
                        .remove(KEY_ACTIVE_BUNDLE_ID)
                        .remove(KEY_PENDING_VERIFY_ID)
                        .putInt(KEY_UNCONFIRMED_BOOTS, 0)
                        .apply();
                    return null;
                }
                prefs.edit().putInt(KEY_UNCONFIRMED_BOOTS, unconfirmed + 1).apply();
            }

            Log.i(TAG, "Activating verified/pending OTA web bundle: " + activeId);
            return bundleDir.getAbsolutePath();
        }
    }

    /** 프론트엔드 React 마운트 완료 시 호출되어 현재 OTA 번들을 정상 부팅으로 확정합니다. */
    public static String confirmBootSuccess(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String activeId = prefs.getString(KEY_ACTIVE_BUNDLE_ID, "");
            prefs.edit()
                .remove(KEY_PENDING_VERIFY_ID)
                .putInt(KEY_UNCONFIRMED_BOOTS, 0)
                .apply();
            return activeId != null ? activeId : "";
        }
    }

    public static String getActiveBundleId(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String id = prefs.getString(KEY_ACTIVE_BUNDLE_ID, "");
        return id != null ? id : "";
    }

    /** 백그라운드에서 최신 OTA 매니페스트를 확인하고 새 웹 번들을 무소음 스테이징합니다. */
    public static void checkAndStageUpdateAsync(Context ctx, OnOtaStagedListener listener) {
        if (checkRunning) return;
        checkRunning = true;
        final Context appCtx = ctx.getApplicationContext();
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(2500L);
                runUpdateCheckSync(appCtx, listener);
            } catch (Exception e) {
                Log.w(TAG, "Background OTA check skipped: " + e.getMessage());
            } finally {
                checkRunning = false;
            }
        }, "GhostiWebOtaCheck");
        t.setDaemon(true);
        t.start();
    }

    private static void runUpdateCheckSync(Context ctx, OnOtaStagedListener listener) throws Exception {
        String jsonStr = httpGetString(MANIFEST_URL + "?t=" + System.currentTimeMillis());
        if (jsonStr == null || jsonStr.isEmpty()) return;

        JSONObject manifest = new JSONObject(jsonStr);
        String bundleId = manifest.optString("bundleId", "").trim();
        String zipUrl = manifest.optString("zipUrl", "").trim();
        String expectedSha256 = manifest.optString("sha256", "").trim().toLowerCase(Locale.US);
        String minNative = manifest.optString("minNativeVersion", "").trim();

        if (bundleId.isEmpty() || zipUrl.isEmpty() || expectedSha256.length() != 64) {
            return;
        }
        if (!zipUrl.startsWith("https://ghosti.sundreamer.app/")) {
            Log.w(TAG, "Rejected untrusted OTA zipUrl: " + zipUrl);
            return;
        }
        String curVerName = getCurrentVersionName(ctx);
        if (!isVersionAtLeast(curVerName, minNative)) {
            Log.i(TAG, "Skipping OTA " + bundleId + " (requires native >= " + minNative + ", current=" + curVerName + ")");
            return;
        }

        String currentActive = getActiveBundleId(ctx);
        if (bundleId.equals(currentActive)) {
            return;
        }

        File tmpZip = new File(ctx.getCacheDir(), "ghosti_ota_" + bundleId + ".zip");
        try {
            String actualSha = httpDownloadWithSha256(zipUrl, tmpZip);
            if (!expectedSha256.equalsIgnoreCase(actualSha)) {
                Log.w(TAG, "OTA SHA-256 mismatch! expected=" + expectedSha256 + " actual=" + actualSha);
                return;
            }

            File root = getOtaRootDir(ctx);
            if (!root.exists()) root.mkdirs();
            File stagingDir = new File(root, "staging_" + bundleId);
            deleteRecursively(stagingDir);
            stagingDir.mkdirs();

            extractZipSafely(tmpZip, stagingDir);
            File indexFile = new File(stagingDir, "index.html");
            if (!indexFile.isFile() || indexFile.length() < 100) {
                Log.w(TAG, "OTA bundle missing valid index.html, aborting.");
                deleteRecursively(stagingDir);
                return;
            }

            // 정적 대용량 파일(models, hub_assets, *.wasm, 아이콘)은 APK 내장 public/에서 로컬 복사 (네트워크 0바이트)
            copyStaticBuiltInAssets(ctx.getAssets(), stagingDir);

            File finalDir = new File(root, "bundle_" + bundleId);
            deleteRecursively(finalDir);
            if (!stagingDir.renameTo(finalDir)) {
                Log.w(TAG, "Failed to promote OTA staging dir to " + finalDir.getAbsolutePath());
                deleteRecursively(stagingDir);
                return;
            }

            synchronized (LOCK) {
                SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit()
                    .putString(KEY_ACTIVE_BUNDLE_ID, bundleId)
                    .putString(KEY_PENDING_VERIFY_ID, bundleId)
                    .putInt(KEY_UNCONFIRMED_BOOTS, 0)
                    .putLong(KEY_LAST_NATIVE_VERSION_CODE, getCurrentVersionCode(ctx))
                    .apply();
            }

            pruneOldBundles(root, finalDir.getName());
            Log.i(TAG, "Staged OTA web bundle successfully: " + bundleId);
            if (listener != null) {
                listener.onOtaStaged(bundleId);
            }
        } finally {
            if (tmpZip.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmpZip.delete();
            }
        }
    }

    private static void copyStaticBuiltInAssets(AssetManager am, File targetDir) {
        String[] staticDirs = new String[] { "models", "hub_assets" };
        for (String dir : staticDirs) {
            copyAssetDirRecursive(am, "public/" + dir, new File(targetDir, dir));
        }
        String[] staticRootFiles = new String[] { "favicon.ico", "logo-symbol.png", "logo.png" };
        for (String f : staticRootFiles) {
            File dst = new File(targetDir, f);
            if (!dst.exists()) {
                copySingleAssetQuiet(am, "public/" + f, dst);
            }
        }
        // 정적 대형 WASM 파일(ort-wasm-*.wasm)을 내장 assets/에서 로컬 복사
        try {
            String[] builtInAssets = am.list("public/assets");
            if (builtInAssets != null) {
                File dstAssets = new File(targetDir, "assets");
                if (!dstAssets.exists()) dstAssets.mkdirs();
                for (String name : builtInAssets) {
                    if (name.endsWith(".wasm")) {
                        File dst = new File(dstAssets, name);
                        if (!dst.exists()) {
                            copySingleAssetQuiet(am, "public/assets/" + name, dst);
                        }
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private static void copyAssetDirRecursive(AssetManager am, String assetPath, File dstDir) {
        try {
            String[] children = am.list(assetPath);
            if (children == null || children.length == 0) {
                copySingleAssetQuiet(am, assetPath, dstDir);
                return;
            }
            if (!dstDir.exists()) dstDir.mkdirs();
            for (String child : children) {
                copyAssetDirRecursive(am, assetPath + "/" + child, new File(dstDir, child));
            }
        } catch (Exception ignored) {}
    }

    private static void copySingleAssetQuiet(AssetManager am, String assetPath, File dstFile) {
        try (InputStream in = am.open(assetPath)) {
            File parent = dstFile.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            try (FileOutputStream out = new FileOutputStream(dstFile)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
            }
        } catch (Exception ignored) {}
    }

    private static void extractZipSafely(File zipFile, File destDir) throws IOException {
        String destCanonical = destDir.getCanonicalPath() + File.separator;
        byte[] buf = new byte[16384];
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                File outFile = new File(destDir, entry.getName());
                String outCanonical = outFile.getCanonicalPath();
                if (!outCanonical.startsWith(destCanonical)) {
                    throw new IOException("Blocked Zip Slip entry: " + entry.getName());
                }
                if (entry.isDirectory()) {
                    outFile.mkdirs();
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int n;
                        while ((n = zis.read(buf)) > 0) {
                            fos.write(buf, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static String httpGetString(String urlStr) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(5000);
        conn.setReadTimeout(8000);
        conn.setUseCaches(false);
        conn.setRequestProperty("User-Agent", "GhostiMobileOta/1.0");
        try {
            if (conn.getResponseCode() != 200) return null;
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) > 0) {
                    baos.write(buf, 0, n);
                }
                return baos.toString(StandardCharsets.UTF_8.name());
            }
        } finally {
            conn.disconnect();
        }
    }

    private static String httpDownloadWithSha256(String urlStr, File outFile) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(20000);
        conn.setUseCaches(false);
        conn.setRequestProperty("User-Agent", "GhostiMobileOta/1.0");
        try {
            if (conn.getResponseCode() != 200) {
                throw new IOException("HTTP " + conn.getResponseCode());
            }
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream fos = new FileOutputStream(outFile)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    md.update(buf, 0, n);
                    fos.write(buf, 0, n);
                }
            }
            byte[] digest = md.digest();
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b));
            }
            return sb.toString();
        } finally {
            conn.disconnect();
        }
    }

    private static void pruneOldBundles(File rootDir, String keepName) {
        File[] children = rootDir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (!child.getName().equals(keepName)) {
                deleteRecursively(child);
            }
        }
    }

    private static void clearAllOtaBundles(Context ctx) {
        deleteRecursively(getOtaRootDir(ctx));
    }

    private static void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) {
                    deleteRecursively(c);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
