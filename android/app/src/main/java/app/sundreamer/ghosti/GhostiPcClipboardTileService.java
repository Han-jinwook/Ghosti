package app.sundreamer.ghosti;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import android.widget.Toast;

/**
 * [Ghosti 3귀신] Android 공식 상단 빠른 설정 타일([PC에서 가져오기])
 * - PC에서는 평소대로 Ctrl+C만 해두고, 스마트폰에서는 카톡·메모장을 나가지 않고(앱 오픈 0%)
 *   상단바를 살짝 내려 [PC에서 가져오기] 타일을 1탭하면 0.3초 만에 PC 최신 복사본을 폰 클립보드에 담아줍니다.
 */
public class GhostiPcClipboardTileService extends TileService {

    @Override
    public void onStartListening() {
        super.onStartListening();
        updateTileState(Tile.STATE_INACTIVE, "PC에서 가져오기");
    }

    @Override
    public void onClick() {
        super.onClick();
        updateTileState(Tile.STATE_ACTIVE, "가져오는 중…");
        final Handler mainHandler = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            final String latestText = GhostiNativeClipboardSync.fetchLatestPcClipTextSync(getApplicationContext());
            mainHandler.post(() -> {
                updateTileState(Tile.STATE_INACTIVE, "PC에서 가져오기");
                if (latestText == null || latestText.trim().isEmpty()) {
                    Toast.makeText(
                        getApplicationContext(),
                        "가져올 PC 복사 기록이 없습니다. PC에서 Ctrl+C 후 다시 눌러 주세요.",
                        Toast.LENGTH_SHORT
                    ).show();
                    return;
                }
                Intent copyIntent = new Intent(getApplicationContext(), GhostiNotificationCopyActivity.class);
                copyIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
                copyIntent.putExtra(GhostiNotificationCopyActivity.EXTRA_CLIP_TEXT, latestText);
                copyIntent.putExtra(GhostiNotificationCopyActivity.EXTRA_NOTIFICATION_ID, -1);
                try {
                    if (Build.VERSION.SDK_INT >= 34) {
                        PendingIntent pi = PendingIntent.getActivity(
                            getApplicationContext(),
                            9201,
                            copyIntent,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                        );
                        startActivityAndCollapse(pi);
                    } else {
                        startActivityAndCollapse(copyIntent);
                    }
                } catch (Throwable ignored) {
                    try {
                        startActivity(copyIntent);
                    } catch (Throwable ignored2) {
                    }
                }
            });
        }, "ghosti-qs-tile-pull").start();
    }

    private void updateTileState(int state, String label) {
        try {
            Tile tile = getQsTile();
            if (tile != null) {
                tile.setState(state);
                tile.setLabel(label);
                tile.updateTile();
            }
        } catch (Throwable ignored) {
        }
    }
}
