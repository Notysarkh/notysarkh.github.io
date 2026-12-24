import Capacitor
import UIKit

/// Recherches longues. iOS n'a pas d'équivalent du service permanent d'Android : appli réduite, la page est mise en pause
/// après quelques secondes et la recherche reprend au retour. On garde donc l'écran allumé tant qu'une recherche tourne,
/// et on demande à iOS le petit délai qu'il accorde (sauvegarde en quittant l'appli, fiche en cours).
/// Même contrat que sur Android (src/services/backgroundWork.ts).
@objc(BackgroundWorkPlugin)
class BackgroundWorkPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "BackgroundWorkPlugin"
    let jsName = "BackgroundWork"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "askNotifications", returnType: CAPPluginReturnPromise)
    ]

    private var task: UIBackgroundTaskIdentifier = .invalid
    private var observers: [NSObjectProtocol] = []

    override func load() {
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
                self?.askForTime()
            },
            center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
                self?.release()
            }
        ]
    }

    deinit {
        observers.forEach(NotificationCenter.default.removeObserver)
    }

    @objc func show(_ call: CAPPluginCall) {
        keepScreenOn(true, call)
    }

    @objc func hide(_ call: CAPPluginCall) {
        keepScreenOn(false, call)
    }

    /// Aucune notification sur iPhone : rien à demander.
    @objc func askNotifications(_ call: CAPPluginCall) {
        call.resolve()
    }

    private func keepScreenOn(_ on: Bool, _ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    private func askForTime() {
        release()
        task = UIApplication.shared.beginBackgroundTask(withName: "mediamwa.fin") { [weak self] in self?.release() }
        // La sauvegarde prend une ou deux secondes : inutile de garder l'appli éveillée plus longtemps (batterie).
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self, task] in
            if self?.task == task { self?.release() }
        }
    }

    private func release() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }
}
