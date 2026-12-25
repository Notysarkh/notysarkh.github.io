import Capacitor
import Network
import UIKit

/// Mode clair ou sombre choisi dans l'appli : appliqué aussi au clavier, aux menus et aux fenêtres d'iOS
/// (src/services/appearance.ts). L'écran de démarrage, lui, suit toujours l'iPhone : iOS ne permet pas de le changer.
@objc(SplashThemePlugin)
class SplashThemePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SplashThemePlugin"
    let jsName = "SplashTheme"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]

    /// mode : « clair », « sombre » ou « auto » (comme l'iPhone).
    @objc func set(_ call: CAPPluginCall) {
        let style: UIUserInterfaceStyle
        switch call.getString("mode") {
        case "clair": style = .light
        case "sombre": style = .dark
        default: style = .unspecified
        }
        DispatchQueue.main.async {
            self.bridge?.viewController?.view.window?.overrideUserInterfaceStyle = style
            call.resolve()
        }
    }
}

/// Impression (étiquettes, plan de rangement, listes) : window.print() ne fait rien dans une appli iOS.
@objc(PagePrintPlugin)
class PagePrintPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PagePrintPlugin"
    let jsName = "PagePrint"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)
    ]

    @objc func print(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else {
                call.reject("missing", "missing")
                return
            }
            let info = UIPrintInfo.printInfo()
            info.jobName = call.getString("title") ?? "Mediamwa"
            info.outputType = .general
            let controller = UIPrintInteractionController.shared
            controller.printInfo = info
            controller.printFormatter = webView.viewPrintFormatter()
            let done: UIPrintInteractionController.CompletionHandler = { _, _, error in
                if let error { call.reject(error.localizedDescription, "io", error) } else { call.resolve() }
            }
            if UIDevice.current.userInterfaceIdiom == .pad {
                // iPad : la fenêtre d'impression s'ouvre en bulle, il faut dire où.
                let center = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
                controller.present(from: center, in: webView, animated: true, completionHandler: done)
            } else {
                controller.present(animated: true, completionHandler: done)
            }
        }
    }
}

/// Réseau aux données comptées (4G/5G, partage de connexion, mode données réduites) : les pochettes d'avance attendent
/// le Wi-Fi (src/services/coverCache.ts). Une page iOS ne sait pas le dire, contrairement à Android.
@objc(NetworkKindPlugin)
class NetworkKindPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NetworkKindPlugin"
    let jsName = "NetworkKind"
    let pluginMethods: [CAPPluginMethod] = []

    private let monitor = NWPathMonitor()

    override func load() {
        monitor.pathUpdateHandler = { [weak self] path in
            self?.notifyListeners("change", data: ["metered": path.isExpensive || path.isConstrained], retainUntilConsumed: true)
        }
        monitor.start(queue: DispatchQueue(label: "mediamwa.reseau"))
    }

    deinit {
        monitor.cancel()
    }
}
