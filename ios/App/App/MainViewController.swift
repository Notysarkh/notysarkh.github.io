import Capacitor
import UIKit

/// La page de l'appli iPhone : la même que sur Android et sur le site, avec les modules maison en plus.
class MainViewController: CAPBridgeViewController {

    override func capacitorDidLoad() {
        // Lecture du texte d'une photo sur l'iPhone, sans clé ni internet (Vision d'Apple ; ML Kit sur Android).
        bridge?.registerPluginInstance(PhoneOcrPlugin())
        // Sauvegarde automatique dans un fichier choisi une fois (iCloud Drive…).
        bridge?.registerPluginInstance(BackupFilePlugin())
        // Fichiers reçus par « Partager > Mediamwa » (foyer, collection d'un proche, sauvegarde).
        bridge?.registerPluginInstance(IncomingFilePlugin())
        // Recherches longues : l'écran reste allumé, et iOS laisse quelques secondes pour finir en quittant l'appli.
        bridge?.registerPluginInstance(BackgroundWorkPlugin())
        // Mode clair ou sombre choisi dans l'appli, et impression (absente d'une page iOS).
        bridge?.registerPluginInstance(SplashThemePlugin())
        bridge?.registerPluginInstance(PagePrintPlugin())
        // Wi-Fi ou données comptées : les pochettes ne se téléchargent d’avance qu’en Wi-Fi.
        bridge?.registerPluginInstance(NetworkKindPlugin())

        // Fond de l'appli avant le premier affichage (pas d'éclair blanc) : la même couleur que l'écran de démarrage.
        let background = UIColor(named: "Background")
        view.backgroundColor = background
        webView?.isOpaque = false
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
    }
}
