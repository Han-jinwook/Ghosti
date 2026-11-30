package app.sundreamer.ghosti;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Bundle;
import android.widget.Toast;

/**
 * [Ghosti 3귀신] Android 상단 빠른 설정 타일([PC로 보내기]) 전용 0ms 투명 포커스 액티비티
 * - Android 10+(API 29+) 보안 정책상 백그라운드 TileService에서 getPrimaryClip()은 null을 반환하므로,
 *   화면 전환 애니메이션 없이 1프레임 투명 포커스(onWindowFocusChanged)를 얻는 즉시 폰 클립보드를 읽어
 *   PC Ctrl+V로 E2EE 직송한 뒤 앱 화면을 전혀 열지 않고 종료합니다.
 */
public class GhostiClipboardReadBridgeActivity extends Activity {
    private boolean sentDone = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        overridePendingTransition(0, 0);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && !sentDone) {
            sentDone = true;
            readAndPushToPcNow();
            finishQuietly();
        }
    }

    private void readAndPushToPcNow() {
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null || !cm.hasPrimaryClip()) {
                Toast.makeText(getApplicationContext(), "보낼 복사 내용이 비어 있습니다. 먼저 글자를 복사해 주세요.", Toast.LENGTH_SHORT).show();
                return;
            }
            ClipData clip = cm.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) {
                Toast.makeText(getApplicationContext(), "보낼 복사 내용이 비어 있습니다.", Toast.LENGTH_SHORT).show();
                return;
            }
            CharSequence cs = clip.getItemAt(0).coerceToText(getApplicationContext());
            String text = cs != null ? cs.toString().trim() : "";
            if (text.isEmpty()) {
                Toast.makeText(getApplicationContext(), "보낼 글자가 비어 있습니다.", Toast.LENGTH_SHORT).show();
                return;
            }
            GhostiSharedClipboardStore.pushLocalCapturedClip(
                getApplicationContext(),
                text,
                GhostiSharedClipboardStore.defaultDeviceLabel() + " (상단바 전송)"
            );
            Toast.makeText(getApplicationContext(), "💻 PC로 바로 보냈습니다! 바로 붙여넣기 하세요.", Toast.LENGTH_SHORT).show();
        } catch (Throwable ignored) {
            Toast.makeText(getApplicationContext(), "클립보드를 읽지 못했습니다. 다시 시도해 주세요.", Toast.LENGTH_SHORT).show();
        }
    }

    private void finishQuietly() {
        finish();
        overridePendingTransition(0, 0);
    }
}
