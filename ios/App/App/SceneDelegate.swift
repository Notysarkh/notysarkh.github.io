import Capacitor
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        // iPad : une fenêtre qu'on rétrécit garde au moins la taille d'un téléphone.
        windowScene.sizeRestrictions?.minimumSize = CGSize(width: 360, height: 560)

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = MainViewController()
        window?.makeKeyAndVisible()

        // Appli ouverte par un fichier (« Partager > Mediamwa ») : gardé avant que la page ne le demande.
        keepFile(connectionOptions.urlContexts)
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)

        // Appli ouverte par un raccourci de l'icône : transmis une fois la page affichée (les modules sont alors prêts).
        if let item = connectionOptions.shortcutItem {
            var token: NSObjectProtocol?
            token = NotificationCenter.default.addObserver(forName: .capacitorViewDidAppear, object: nil, queue: .main) { [weak self] _ in
                if let token { NotificationCenter.default.removeObserver(token) }
                self?.follow(item)
            }
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        keepFile(URLContexts)
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    /// iPad en fenêtres (iPadOS 26 et plus) : les boutons fermer, réduire et agrandir ont leur place au-dessus de l'appli,
    /// au lieu de couvrir le coin de la page (elle ne sait pas où ils sont).
    @available(iOS 26.0, *)
    func preferredWindowingControlStyle(for windowScene: UIWindowScene) -> UIWindowScene.WindowingControlStyle {
        .minimal
    }

    /// Raccourci touché (appui long sur l'icône) quand l'appli est déjà ouverte.
    func windowScene(
        _ windowScene: UIWindowScene,
        performActionFor shortcutItem: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        follow(shortcutItem)
        completionHandler(true)
    }

    private func keepFile(_ contexts: Set<UIOpenURLContext>) {
        for context in contexts where context.url.isFileURL {
            IncomingFilePlugin.keep(context.url)
        }
    }

    /// Le type du raccourci (Info.plist) est l'adresse que la page suit : io.github.notysarkh.mediamwa://scan…
    /// (src/services/native.ts, startShortcuts), exactement comme sur Android.
    private func follow(_ item: UIApplicationShortcutItem) {
        guard let url = URL(string: item.type) else { return }
        NotificationCenter.default.post(name: .capacitorOpenURL, object: ["url": url, "options": [String: Any]()] as [String: Any])
    }
}
