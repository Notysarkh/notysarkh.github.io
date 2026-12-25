import Capacitor
import ImageIO
import Vision

/// Lit le texte d'une photo sur l'iPhone, avec Vision (Apple) : gratuit, sans clé, hors ligne, rien n'est envoyé.
/// Rend chaque ligne lue avec son cadre en pixels, origine en haut à gauche, comme ML Kit sur Android
/// (src/services/phoneOcr.ts). La suite (tourner, masquer, trier les titres) est commune aux deux.
@objc(PhoneOcrPlugin)
class PhoneOcrPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PhoneOcrPlugin"
    let jsName = "PhoneOcr"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise)
    ]

    /// Sous ce seuil, Vision devine plus qu'il ne lit (texte à l'envers ou de travers) : la ligne sera relue dans le bon sens.
    private static let minConfidence: Float = 0.35

    @objc func read(_ call: CAPPluginCall) {
        guard let path = call.getString("path"), let url = URL(string: path) else {
            call.reject("missing", "missing")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                  let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
                call.reject("unreadable", "unreadable")
                return
            }
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.recognitionLanguages = ["fr-FR", "en-US", "de-DE", "es-ES", "it-IT"]
            // Pas de correction : un titre ou un code produit (SLES 01234) n'est pas un mot du dictionnaire.
            request.usesLanguageCorrection = false
            // Petits caractères d'une tranche (par défaut, Vision ignore ce qui fait moins de 1/32 de la hauteur).
            request.minimumTextHeight = 0.006
            #if targetEnvironment(simulator)
            // Le simulateur n'a pas la puce de calcul d'un iPhone : Vision doit se contenter du processeur.
            request.usesCPUOnly = true
            #endif
            do {
                try VNImageRequestHandler(cgImage: image, orientation: .up).perform([request])
            } catch {
                call.reject(error.localizedDescription, "vision", error)
                return
            }
            let width = Double(image.width)
            let height = Double(image.height)
            let lines: [JSObject] = (request.results ?? []).compactMap { seen in
                guard let best = seen.topCandidates(1).first, best.confidence >= Self.minConfidence else { return nil }
                let box = seen.boundingBox
                return [
                    "text": best.string,
                    "confidence": Double(best.confidence),
                    "boundingBox": [
                        "left": box.minX * width,
                        "top": (1 - box.maxY) * height,
                        "right": box.maxX * width,
                        "bottom": (1 - box.minY) * height
                    ] as JSObject
                ]
            }
            call.resolve(["lines": lines])
        }
    }
}
