package app.sundreamer.ghosti;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/**
 * [Ghosti 3귀신] Android 공식 상단 빠른 설정 타일([PC로 보내기])
 * - 카톡·브라우저·메모장에서 평소대로 글자를 [복사]해 둔 뒤, 앱을 나가지 않고 상단바를 내려
 *   [PC로 보내기] 타일을 1탭하면 0.15초 투명 포커스 브릿지로 폰 클립보드를 PC Ctrl+V로 직송합니다.
 */
public class GhostiSendToPcTileService extends TileService {

    @Override
    public void onStartListening() {
        super.onStartListening();
        updateTileState(Tile.STATE_INACTIVE, "PC로 보내기");
    }

    @Override
    public void onClick() {
        super.onClick();
        Intent readIntent = new Intent(getApplicationContext(), GhostiClipboardReadBridgeActivity.class);
        readIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                PendingIntent pi = PendingIntent.getActivity(
                    getApplicationContext(),
                    9202,
                    readIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                startActivityAndCollapse(pi);
            } else {
                startActivityAndCollapse(readIntent);
            }
        } catch (Throwable ignored) {
            try {
                startActivity(readIntent);
            } catch (Throwable ignored2) {
            }
        }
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
