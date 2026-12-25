import Capacitor
import UIKit
import UniformTypeIdentifiers

/// Sauvegarde automatique : un fichier choisi UNE fois dans Fichiers (iCloud Drive, Sur mon iPhone, Drive…), puis réécrit
/// par l'appli sans redemander. iOS donne pour ça un « signet » du fichier, gardé dans les réglages de l'appli.
/// Même contrat que sur Android (BackupFilePlugin.java, src/services/autoBackup.ts).
@objc(BackupFilePlugin)
class BackupFilePlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    let identifier = "BackupFilePlugin"
    let jsName = "BackupFile"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forget", returnType: CAPPluginReturnPromise)
    ]

    private var picking: CAPPluginCall?
    private let queue = DispatchQueue(label: "mediamwa.sauvegarde")

    /// Ouvre « Enregistrer dans » ; rend le signet du fichier, son nom et l'endroit choisi. Rien si l'utilisateur annule.
    @objc func pick(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? "mediamwa-sauvegarde.json"
        let draft = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            // Fichier vide pour l'instant : l'appli écrit la vraie sauvegarde aussitôt après le choix.
            try Data("{}".utf8).write(to: draft)
        } catch {
            call.reject(error.localizedDescription, "io", error)
            return
        }
        DispatchQueue.main.async {
            self.picking?.resolve()
            self.picking = call
            let picker = UIDocumentPickerViewController(forExporting: [draft], asCopy: true)
            picker.delegate = self
            self.bridge?.viewController?.present(picker, animated: true)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = picking else { return }
        picking = nil
        guard let url = urls.first else {
            call.resolve()
            return
        }
        let device = UIDevice.current.userInterfaceIdiom == .pad ? "ipad" : "iphone"
        // Hors du fil principal : Fichiers ou iCloud peuvent mettre du temps à répondre, et l'écran se figerait.
        queue.async {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                let bookmark = try url.bookmarkData()
                call.resolve(["uri": bookmark.base64EncodedString(), "name": url.lastPathComponent, "provider": Self.provider(of: url, device: device)])
            } catch {
                call.reject(error.localizedDescription, "io", error)
            }
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        picking?.resolve()
        picking = nil
    }

    /// Réécrit tout le fichier. Erreur « missing » s'il a été supprimé, « permission » si iOS ne permet plus d'y écrire.
    @objc func write(_ call: CAPPluginCall) {
        guard let uri = call.getString("uri"), let bookmark = Data(base64Encoded: uri), let text = call.getString("text") else {
            call.reject("missing", "missing")
            return
        }
        queue.async {
            var stale = false
            // Un fichier supprimé dans l'appli Fichiers part à la corbeille, et le signet l'y suit : c'est « plus de fichier ».
            guard let url = try? URL(resolvingBookmarkData: bookmark, bookmarkDataIsStale: &stale), !url.path.contains("/.Trash/") else {
                call.reject("missing", "missing")
                return
            }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let bytes = Data(text.utf8)
            var coordination: NSError?
            var failure: Error?
            // Écriture coordonnée : iCloud Drive n'envoie jamais un fichier à moitié écrit.
            NSFileCoordinator().coordinate(writingItemAt: url, options: .forReplacing, error: &coordination) { target in
                do {
                    try bytes.write(to: target, options: .atomic)
                } catch {
                    // Certains services refusent le remplacement d'un bloc : on réécrit alors le fichier sur place.
                    do { try bytes.write(to: target) } catch { failure = error }
                }
            }
            if let error = coordination ?? failure {
                call.reject(error.localizedDescription, Self.code(of: error), error)
                return
            }
            var result: JSObject = ["bytes": bytes.count]
            // Signet périmé (fichier déplacé ou renommé) : un nouveau, que la page garde à la place.
            if stale, let fresh = try? url.bookmarkData() { result["uri"] = fresh.base64EncodedString() }
            call.resolve(result)
        }
    }

    /// Rien à rendre à iOS : le signet disparaît avec le réglage.
    @objc func forget(_ call: CAPPluginCall) {
        call.resolve()
    }

    private static func code(of error: Error) -> String {
        switch (error as NSError).code {
        case NSFileNoSuchFileError, NSFileReadNoSuchFileError: return "missing"
        case NSFileWriteNoPermissionError, NSFileReadNoPermissionError: return "permission"
        default: return "io"
        }
    }

    private static func provider(of url: URL, device: String) -> String {
        if FileManager.default.isUbiquitousItem(at: url) || url.path.contains("/Mobile Documents/") { return "icloud" }
        return url.path.contains("/File Provider Storage/") ? device : ""
    }
}
