import UIKit
import UserNotifications
import Capacitor
#if canImport(AppIntents)
import AppIntents
#endif

/// Capacitor 공식 NotificationRouter.localNotificationHandler와 직접 결합하여
/// 앱이 전면(Foreground)이나 백그라운드 어느 상태에 있든 GHOSTI_PC_CLIP 로컬 알림 배너·사운드·[📋 복사] 액션을 100% 보장
@objc(GhostiLocalClipNotificationHandler)
public final class GhostiLocalClipNotificationHandler: NSObject, NotificationHandlerProtocol {
    public static let shared = GhostiLocalClipNotificationHandler()

    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        if #available(iOS 14.0, *) {
            return [.banner, .list, .sound]
        } else {
            return [.alert, .sound]
        }
    }

    private static func resolveClipTextFromUserInfo(_ userInfo: [AnyHashable: Any]) -> String? {
        if let direct = userInfo["ghosti_clip_text"] as? String, !direct.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return direct.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if let cB64 = userInfo["cipherB64"] as? String,
           let ivB64 = userInfo["ivB64"] as? String,
           !cB64.isEmpty, !ivB64.isEmpty,
           let decrypted = GhostKeySharedClipboardStore.decryptClipText(cipherB64: cB64, ivB64: ivB64),
           !decrypted.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return decrypted.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return nil
    }

    public func didReceive(response: UNNotificationResponse) {
        let userInfo = response.notification.request.content.userInfo
        let isPcClip = response.notification.request.content.categoryIdentifier == AppDelegate.pcClipCategoryIdentifier
            || (userInfo["type"] as? String) == "GHOSTI_PC_CLIP"
            || userInfo["ghosti_clip_text"] != nil
        guard isPcClip else { return }

        let actId = response.actionIdentifier
        guard actId == AppDelegate.pcClipCopyActionIdentifier || actId == UNNotificationDefaultActionIdentifier else {
            return
        }
        let pushId = (userInfo["pushId"] as? String ?? userInfo["ghosti_push_id"] as? String ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if !pushId.isEmpty {
            _ = GhostKeySharedClipboardStore.markPushIdSeen(pushId)
        }
        if let clipText = Self.resolveClipTextFromUserInfo(userInfo) {
            DispatchQueue.main.async {
                UIPasteboard.general.string = clipText
                UserDefaults.standard.set(clipText, forKey: "ghosti_pending_push_copy_text")
                if actId == UNNotificationDefaultActionIdentifier {
                    AppDelegate.showFloatingCopiedToast()
                }
            }
            return
        }
        // 대용량(>2.8KB) 또는 키 동기화 지연 시 markPushIdSeen에 막히지 않고 해당 pushId를 강제 복호화 복사
        GhostKeySharedClipboardStore.fetchClipTextForPushId(pushId) { plain, _ in
            guard let clean = plain?.trimmingCharacters(in: .whitespacesAndNewlines), !clean.isEmpty else { return }
            DispatchQueue.main.async {
                UIPasteboard.general.string = clean
                UserDefaults.standard.set(clean, forKey: "ghosti_pending_push_copy_text")
                if actId == UNNotificationDefaultActionIdentifier {
                    AppDelegate.showFloatingCopiedToast()
                }
            }
        }
    }
}

/// Capacitor NotificationRouter가 교체되기 전·후 어떤 시점에도 GHOSTI_PC_CLIP 알림을 보호하는 메인 스레드 위임 프록시
final class GhostiPcClipNotificationProxy: NSObject, UNUserNotificationCenterDelegate {
    static let shared = GhostiPcClipNotificationProxy()
    weak var fallbackDelegate: UNUserNotificationCenterDelegate?
    private var categoryRegistered = false

    func installOnMain() {
        let work = {
            let center = UNUserNotificationCenter.current()
            if let cur = center.delegate, !(cur is GhostiPcClipNotificationProxy) {
                self.fallbackDelegate = cur
            }
            if !(center.delegate is GhostiPcClipNotificationProxy) {
                center.delegate = self
            }
            self.registerPcClipCategorySyncIfNeeded()
        }
        if Thread.isMainThread {
            work()
        } else {
            DispatchQueue.main.async(execute: work)
        }
    }

    func registerPcClipCategorySyncIfNeeded() {
        guard !categoryRegistered else { return }
        categoryRegistered = true
        let center = UNUserNotificationCenter.current()
        let copyAction = UNNotificationAction(
            identifier: AppDelegate.pcClipCopyActionIdentifier,
            title: "📋 복사",
            options: []
        )
        let clipCatV2 = UNNotificationCategory(
            identifier: AppDelegate.pcClipCategoryIdentifier,
            actions: [copyAction],
            intentIdentifiers: [],
            options: [.customDismissAction]
        )
        let clipCatLegacy = UNNotificationCategory(
            identifier: "GHOSTI_PC_CLIP",
            actions: [copyAction],
            intentIdentifiers: [],
            options: [.customDismissAction]
        )
        center.setNotificationCategories([clipCatV2, clipCatLegacy])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        if notification.request.content.categoryIdentifier == AppDelegate.pcClipCategoryIdentifier
            || notification.request.content.userInfo["ghosti_clip_text"] != nil {
            if #available(iOS 14.0, *) {
                completionHandler([.banner, .list, .sound])
            } else {
                completionHandler([.alert, .sound])
            }
            return
        }
        if let fb = fallbackDelegate,
           fb.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:))) {
            fb.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
            return
        }
        if #available(iOS 14.0, *) {
            completionHandler([.banner, .list, .sound])
        } else {
            completionHandler([.alert, .sound])
        }
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let userInfo = response.notification.request.content.userInfo
        let isPcClip = response.notification.request.content.categoryIdentifier == AppDelegate.pcClipCategoryIdentifier
            || (userInfo["type"] as? String) == "GHOSTI_PC_CLIP"
            || userInfo["ghosti_clip_text"] != nil
        if isPcClip {
            let actId = response.actionIdentifier
            if actId == AppDelegate.pcClipCopyActionIdentifier || actId == UNNotificationDefaultActionIdentifier {
                let pushId = (userInfo["pushId"] as? String ?? userInfo["ghosti_push_id"] as? String ?? "")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if !pushId.isEmpty {
                    _ = GhostKeySharedClipboardStore.markPushIdSeen(pushId)
                }
                var resolvedText = (userInfo["ghosti_clip_text"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if resolvedText.isEmpty,
                   let cB64 = userInfo["cipherB64"] as? String,
                   let ivB64 = userInfo["ivB64"] as? String,
                   let dec = GhostKeySharedClipboardStore.decryptClipText(cipherB64: cB64, ivB64: ivB64) {
                    resolvedText = dec.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                if !resolvedText.isEmpty {
                    DispatchQueue.main.async {
                        UIPasteboard.general.string = resolvedText
                        UserDefaults.standard.set(resolvedText, forKey: "ghosti_pending_push_copy_text")
                        if actId == UNNotificationDefaultActionIdentifier {
                            AppDelegate.showFloatingCopiedToast()
                        }
                        completionHandler()
                    }
                    return
                }
                GhostKeySharedClipboardStore.fetchClipTextForPushId(pushId) { plain, _ in
                    let clean = (plain ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    DispatchQueue.main.async {
                        if !clean.isEmpty {
                            UIPasteboard.general.string = clean
                            UserDefaults.standard.set(clean, forKey: "ghosti_pending_push_copy_text")
                            if actId == UNNotificationDefaultActionIdentifier {
                                AppDelegate.showFloatingCopiedToast()
                            }
                        }
                        completionHandler()
                    }
                }
                return
            }
            completionHandler()
            return
        }
        if let fb = fallbackDelegate,
           fb.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:didReceive:withCompletionHandler:))) {
            fb.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
            return
        }
        completionHandler()
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    static let pcClipCategoryIdentifier = "GHOSTI_PC_CLIP_SILENT_V2"
    static let pcClipCopyActionIdentifier = "COPY_PC_CLIP"

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        GhostiPcClipNotificationProxy.shared.installOnMain()
        return true
    }

    static func ensureNotificationPermissionIfNeeded() {
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            if settings.authorizationStatus == .notDetermined {
                center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in
                    GhostiPcClipNotificationProxy.shared.installOnMain()
                }
            } else {
                GhostiPcClipNotificationProxy.shared.installOnMain()
            }
        }
    }

    static func scheduleLocalPcClipNotification(pushId: String, plainText: String, senderName: String) {
        let trimmed = plainText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if !pushId.isEmpty && !GhostKeySharedClipboardStore.markPushIdSeen(pushId) {
            return
        }

        DispatchQueue.main.async {
            GhostiPcClipNotificationProxy.shared.installOnMain()
            let content = UNMutableNotificationContent()
            let cleanSender = senderName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "내 PC" : senderName
            content.title = "📋 \(cleanSender)에서 보낸 클립보드"
            content.subtitle = "아래로 당겨 [📋 복사]"
            let preview = trimmed.replacingOccurrences(of: "\n", with: " ")
            content.body = preview.count > 96 ? String(preview.prefix(96)) + "…" : preview
            content.sound = .default
            content.categoryIdentifier = AppDelegate.pcClipCategoryIdentifier
            content.userInfo = [
                "type": "GHOSTI_PC_CLIP",
                "ghosti_clip_text": trimmed,
                "ghosti_push_id": pushId,
                "pushId": pushId
            ]

            let identifier = pushId.isEmpty ? "ghosti_pc_clip_\(Int(Date().timeIntervalSince1970 * 1000))" : pushId
            let req = UNNotificationRequest(identifier: identifier, content: content, trigger: nil)
            UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
        }
    }

    static func showFloatingCopiedToast() {
        guard let scene = UIApplication.shared.connectedScenes.first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene,
              let keyWin = scene.windows.first(where: { $0.isKeyWindow }) ?? scene.windows.first else {
            return
        }
        let pill = UILabel()
        pill.translatesAutoresizingMaskIntoConstraints = false
        pill.text = "  ✅ 클립보드에 복사되었습니다! 바로 붙여넣으세요  "
        pill.font = UIFont.systemFont(ofSize: 13.5, weight: .semibold)
        pill.textColor = .white
        pill.backgroundColor = UIColor(red: 13.0 / 255.0, green: 148.0 / 255.0, blue: 136.0 / 255.0, alpha: 0.96)
        pill.textAlignment = .center
        pill.layer.cornerRadius = 18
        pill.layer.masksToBounds = true
        keyWin.addSubview(pill)
        NSLayoutConstraint.activate([
            pill.centerXAnchor.constraint(equalTo: keyWin.centerXAnchor),
            pill.topAnchor.constraint(equalTo: keyWin.safeAreaLayoutGuide.topAnchor, constant: 12),
            pill.heightAnchor.constraint(equalToConstant: 36)
        ])
        UIView.animate(withDuration: 0.25, delay: 1.8, options: .curveEaseOut, animations: {
            pill.alpha = 0
        }, completion: { _ in
            pill.removeFromSuperview()
        })
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
    ) {
        if let pushId = userInfo["pushId"] as? String, !pushId.isEmpty {
            _ = GhostKeySharedClipboardStore.markPushIdSeen(pushId)
        }
        completionHandler(.newData)
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

#if canImport(AppIntents)
/// [Ghosti 3귀신] Apple 공식 AppIntent (단축어 · 제어센터 · 뒷면 2번 탭 · 동작 버튼 지원)
/// - iOS 16+ 보안 샌드박스 정책상 백그라운드(openAppWhenRun=false)에서는 UIPasteboard.general 읽기/쓰기가
///   OS에 의해 무음 차단되므로, openAppWhenRun=true로 포그라운드 권한을 즉시 확보해 PC最新 복사본을
///   아이폰 클립보드에 100% 반영하고 상단 토스트까지 함께 띄웁니다.
@available(iOS 16.0, *)
struct PullPcClipboardIntent: AppIntent {
    static var title: LocalizedStringResource = "PC에서 가져오기"
    static var description = IntentDescription("연결된 내 PC에서 방금 복사(Ctrl+C)한 최신 글자를 가져와 아이폰 클립보드에 복사합니다.")
    static var openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let latestText: String? = await withCheckedContinuation { continuation in
            GhostKeySharedClipboardStore.fetchLatestPcClipText { plain in
                continuation.resume(returning: plain)
            }
        }
        guard let clean = latestText?.trimmingCharacters(in: .whitespacesAndNewlines), !clean.isEmpty else {
            return .result(
                value: "",
                dialog: IntentDialog("가져올 PC 복사 기록이 없습니다. PC에서 Ctrl+C 후 다시 시도해 주세요.")
            )
        }
        await MainActor.run {
            UIPasteboard.general.string = clean
            UserDefaults.standard.set(clean, forKey: "ghosti_pending_push_copy_text")
            AppDelegate.showFloatingCopiedToast()
        }
        let preview = clean.replacingOccurrences(of: "\n", with: " ")
        let shortPreview = preview.count > 36 ? String(preview.prefix(36)) + "…" : preview
        return .result(
            value: clean,
            dialog: IntentDialog("복사 완료: \(shortPreview)")
        )
    }
}

@available(iOS 16.0, *)
struct SendToPcClipboardIntent: AppIntent {
    static var title: LocalizedStringResource = "PC로 보내기"
    static var description = IntentDescription("아이폰에 복사해 둔 최신 글자를 연결된 내 PC(Ctrl+V)로 바로 보냅니다.")
    static var openAppWhenRun: Bool = true

    @Parameter(
        title: "보낼 글자 (비워두면 현재 복사된 글자 자동 전송)",
        description: "단축어에서 클립보드나 입력 텍스트를 연결하거나, 비워두면 현재 아이폰 클립보드를 자동으로 읽어 전송합니다."
    )
    var inputText: String?

    static var parameterSummary: some ParameterSummary {
        Summary("PC로 보내기 (\(\.$inputText))")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let paramClean = (inputText ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let clipText: String
        if !paramClean.isEmpty {
            clipText = paramClean
        } else {
            clipText = await MainActor.run {
                (UIPasteboard.general.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        guard !clipText.isEmpty else {
            return .result(
                value: "",
                dialog: IntentDialog("보낼 복사 내용이 비어 있습니다. 먼저 글자를 복사해 주세요.")
            )
        }
        let nowIso = GhostKeySharedClipboardStore.formatIsoUtcNow()
        let entry = GhostKeyClipEntry(
            clipHash: GhostKeySharedClipboardStore.sha256Hex(clipText),
            text: clipText,
            senderName: "내 아이폰 (단축어 전송)",
            createdAt: nowIso,
            createdAtMs: Date().timeIntervalSince1970 * 1000.0
        )
        let ok: Bool = await withCheckedContinuation { continuation in
            GhostKeySharedClipboardStore.pushEntryAsync(entry) { success in
                continuation.resume(returning: success)
            }
        }
        if ok {
            let preview = clipText.replacingOccurrences(of: "\n", with: " ")
            let shortPreview = preview.count > 36 ? String(preview.prefix(36)) + "…" : preview
            return .result(
                value: clipText,
                dialog: IntentDialog("PC로 전송 완료: \(shortPreview)")
            )
        }
        return .result(
            value: "",
            dialog: IntentDialog("전송에 실패했습니다. 귀신같이 앱 로그인 상태를 확인해 주세요.")
        )
    }
}

@available(iOS 16.0, *)
struct GhostiAppShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: PullPcClipboardIntent(),
            phrases: [
                "\(.applicationName) PC에서 가져오기",
                "\(.applicationName) PC 복사 가져오기",
                "\(.applicationName) 피씨에서 가져오기",
                "PC에서 가져오기 \(.applicationName)"
            ],
            shortTitle: "PC에서 가져오기",
            systemImageName: "doc.on.clipboard"
        )
        AppShortcut(
            intent: SendToPcClipboardIntent(),
            phrases: [
                "\(.applicationName) PC로 보내기",
                "\(.applicationName) 피씨로 보내기",
                "PC로 보내기 \(.applicationName)"
            ],
            shortTitle: "PC로 보내기",
            systemImageName: "paperplane"
        )
    }
}
#endif
