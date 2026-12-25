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

    /// Délais larges : les Mac prêtés par GitHub sont parfois très lents (25/12/2026 : presque 5 minutes pour lancer les tests).
    private func tap(_ label: String, timeout: TimeInterval = 90, file: StaticString = #filePath, line: UInt = #line) {
        let found = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
        let there = found.waitForExistence(timeout: timeout)
        if !there { shot("echec") }
        XCTAssertTrue(there, "« \(label) » introuvable", file: file, line: line)
        found.tap()
    }

    private func see(_ text: String, timeout: TimeInterval = 90, file: StaticString = #filePath, line: UInt = #line) {
        let found = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        let there = found.waitForExistence(timeout: timeout)
        if !there { shot("echec") }
        XCTAssertTrue(there, "« \(text) » introuvable", file: file, line: line)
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
        XCTAssertTrue(save.waitForExistence(timeout: 90), "Fenêtre Fichiers absente")
        shot("3-fichiers")
        save.tap()
        see("mediamwa-sauvegarde")
        shot("4-sauvegarde-auto")
    }
}

/// Essais sur iPad : tourner la tablette, puis réduire l'appli à une petite fenêtre. Lancés par « simulateur.sh ipad », sur
/// une copie de l'appli qui affiche ses mesures (ios/essais/pliant.ts) : taille de la page, marges, débordement.
final class IpadTests: XCTestCase {

    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = true
        XCUIDevice.shared.orientation = .portrait
        app.launchArguments = ["-AppleLanguages", "(fr)", "-AppleLocale", "fr_FR"]
        app.launch()
    }

    private func element(_ predicate: String, _ text: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label \(predicate) %@", text)).firstMatch
    }

    /// Ce que dit la page : « ecran=… | page=… | marges=… | deborde=… ».
    private func measures(_ name: String) -> [String: String] {
        let sign = element("BEGINSWITH", "MESURES")
        XCTAssertTrue(sign.waitForExistence(timeout: 60), "Pas de mesures (\(name))")
        sleep(2)
        let label = sign.label
        let note = XCTAttachment(string: "NOTE \(name) : \(label.components(separatedBy: " | visibles").first ?? label)\n")
        note.name = "note-\(name)"
        note.lifetime = .keepAlways
        add(note)
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
        var values: [String: String] = [:]
        for part in label.dropFirst("MESURES ".count).components(separatedBy: " | ") {
            let pair = part.split(separator: "=", maxSplits: 1).map(String.init)
            if pair.count == 2 { values[pair[0]] = pair[1] }
        }
        return values
    }

    private func tour(_ pose: String) {
        for tab in ["Accueil", "Collection", "Scanner", "Rangement", "Brocante"] {
            let link = app.webViews.links.matching(NSPredicate(format: "label BEGINSWITH %@", tab)).firstMatch
            // Le premier affichage peut être très long sur un Mac prêté par GitHub.
            XCTAssertTrue(link.waitForExistence(timeout: 90), "Onglet \(tab) introuvable (\(pose))")
            // Le dernier lien de ce nom : l'onglet, pas le bandeau du haut.
            app.webViews.links.matching(NSPredicate(format: "label BEGINSWITH %@", tab)).allElementsBoundByIndex.last?.tap()
            XCTAssertEqual(measures("\(pose)-\(tab)")["deborde"], "0", "\(tab) déborde (\(pose))")
        }
        element("==", "Retour").tap()
    }

    func test1DeboutEtCouche() {
        tour("debout")
        app.webViews.links.matching(NSPredicate(format: "label BEGINSWITH 'Collection'")).allElementsBoundByIndex.last?.tap()
        let before = measures("avant-de-tourner")
        XCUIDevice.shared.orientation = .landscapeLeft
        let after = measures("apres")
        XCTAssertNotEqual(before["page"], after["page"], "L'appli n'a pas tourné")
        XCTAssertEqual(before["session"], after["session"], "L'appli s'est relancée en tournant")
        XCTAssertEqual(before["ecran"], after["ecran"])
        tour("couche")
    }

    func test2PetiteFenetre() {
        let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
        settings.launch()
        let menu = settings.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'Multitasking'")).firstMatch
        for _ in 0..<6 where !menu.isHittable { settings.swipeUp() }
        if menu.exists { menu.tap() }
        let windowed = settings.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'Windowed Apps'")).firstMatch
        if windowed.waitForExistence(timeout: 10) { windowed.tap() }
        keep("reglages", settings)

        app.activate()
        let full = measures("fenetre-avant")
        // On tire le coin en bas à droite vers le milieu de l'écran.
        let screen = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let corner = screen.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 1)).withOffset(CGVector(dx: -12, dy: -12))
        corner.press(
            forDuration: 0.4, thenDragTo: screen.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7)), withVelocity: .slow,
            thenHoldForDuration: 0.5)
        let small = measures("fenetre-apres")
        XCTAssertNotEqual(full["page"], small["page"], "La fenêtre n'a pas changé de taille")
        XCTAssertEqual(full["session"], small["session"], "L'appli s'est relancée en changeant de taille")
        tour("fenetre")
    }

    private func keep(_ name: String, _ other: XCUIApplication) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
        let tree = XCTAttachment(string: other.debugDescription.split(separator: "\n").prefix(120).map { "NOTE \(name) \($0)" }.joined(separator: "\n"))
        tree.name = "arbre-\(name)"
        tree.lifetime = .keepAlways
        add(tree)
    }
}
