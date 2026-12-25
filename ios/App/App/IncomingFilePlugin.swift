import Capacitor

/// Fichier reçu par « Partager > Mediamwa » (WhatsApp, Mail, Fichiers…) : gardé dans le cache de l'appli, puis repris
/// par la page avec take(). Un seul à la fois (le dernier reçu). Même contrat que sur Android (IncomingFilePlugin.java).
@objc(IncomingFilePlugin)
class IncomingFilePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "IncomingFilePlugin"
    let jsName = "IncomingFile"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise)
    ]

    private static weak var current: IncomingFilePlugin?
    private static var pending: (url: URL, name: String)?
    /// Garde-fou : une sauvegarde Mediamwa fait au plus quelques dizaines de Mo.
    private static let maxBytes = 200 * 1024 * 1024

    override func load() {
        Self.current = self
    }

    /// Recopie le fichier prêté par iOS, puis prévient la page si elle est déjà ouverte. Toujours sur le fil principal.
    static func keep(_ url: URL) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
        guard size <= maxBytes, let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
        let copy = caches.appendingPathComponent("fichier-recu")
        try? FileManager.default.removeItem(at: copy)
        do {
            try FileManager.default.copyItem(at: url, to: copy)
        } catch {
            CAPLog.print("Fichier reçu illisible : \(error.localizedDescription)")
            return
        }
        // iOS dépose une copie dans Documents/Inbox et ne l'efface jamais lui-même.
        if url.path.contains("/Documents/Inbox/") { try? FileManager.default.removeItem(at: url) }
        pending = (copy, url.lastPathComponent)
        current?.notifyListeners("received", data: [:], retainUntilConsumed: true)
    }

    /// Rend le chemin du fichier reçu (une seule fois), ou rien.
    @objc func take(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let file = Self.pending else {
                call.resolve()
                return
            }
            Self.pending = nil
            call.resolve(["path": file.url.path, "name": file.name])
        }
    }
}
