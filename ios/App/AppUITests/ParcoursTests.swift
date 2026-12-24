import XCTest

/// Parcours joués dans le simulateur, sur la vraie appli : reprise de la sauvegarde retrouvée sur l'iPhone, choix du
/// fichier de sauvegarde auto dans Fichiers, impression. Le script ios/essais/simulateur.sh dépose avant une collection fictive.
final class ParcoursTests: XCTestCase {

    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        app.launchArguments = ["-AppleLanguages", "(fr)", "-AppleLocale", "fr_FR"]
        app.launch()
    }

    private func tap(_ label: String, timeout: TimeInterval = 20, file: StaticString = #filePath, line: UInt = #line) {
        let found = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: timeout), "« \(label) » introuvable", file: file, line: line)
        found.tap()
    }

    private func see(_ text: String, timeout: TimeInterval = 20, file: StaticString = #filePath, line: UInt = #line) {
        let found = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: timeout), "« \(text) » introuvable", file: file, line: line)
    }

    private func shot(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func test1RepriseDeLaSauvegarde() {
        see("Sauvegarde trouvée")
        shot("1-bienvenue")
        tap("Reprendre ma collection")
        see("Ta collection arrive")
        tap("Valider et importer")
        see("C’est bon")
        tap("Voir ma collection")
        see("Musique")
        shot("2-accueil")
    }

    func test2SauvegardeAutoDansFichiers() {
        app.open(URL(string: "io.github.notysarkh.mediamwa://scan")!)
        tap("Réglages")
        tap("Sauvegarde et export")
        tap("Choisir l’emplacement")
        // La fenêtre « Fichiers » d'iOS : « Enregistrer » (ou « Save » selon la langue du simulateur).
        let save = app.buttons.matching(NSPredicate(format: "label IN {'Enregistrer', 'Save', 'Déplacer', 'Move'}")).firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 20), "Fenêtre Fichiers absente")
        shot("3-fichiers")
        save.tap()
        see("mediamwa-sauvegarde")
        shot("4-sauvegarde-auto")
    }
}
