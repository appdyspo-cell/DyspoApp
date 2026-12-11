#!/usr/bin/env node
// iOS : affiche le logo Dyspo dans l'en-tête de la feuille de partage quand on partage du texte
// (événement, invitation d'amis), à la place de l'icône de texte générique.
// Le plugin @capacitor/share ne le permet pas : on adapte son code dans node_modules.
// Exécuté automatiquement via "postinstall" dans package.json.

const fs = require('fs');
const path = require('path');

const file = path.join(
  __dirname, '..', 'node_modules', '@capacitor', 'share',
  'ios', 'Sources', 'SharePlugin', 'SharePlugin.swift'
);
const MARKER = 'DyspoShareText';
const OLD = 'items.append(text)';
const NEW = 'items.append(DyspoShareText(text: text, title: call.getString("title")))';
const IMPORT = 'import Capacitor\n';

const SWIFT = `
// Ajouté par scripts/fix-share-icon.js : texte partagé avec l'icône de l'app en aperçu
private class DyspoShareText: NSObject, UIActivityItemSource {
    private let text: String
    private let title: String?

    init(text: String, title: String?) {
        self.text = text
        self.title = title
    }

    func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any {
        return text
    }

    func activityViewController(_ controller: UIActivityViewController, itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
        return text
    }

    func activityViewController(_ controller: UIActivityViewController, subjectForActivityType activityType: UIActivity.ActivityType?) -> String {
        return title ?? ""
    }

    func activityViewControllerLinkMetadata(_ controller: UIActivityViewController) -> LPLinkMetadata? {
        let metadata = LPLinkMetadata()
        metadata.title = title ?? text
        let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        let range = NSRange(text.startIndex..., in: text)
        metadata.originalURL = detector?.firstMatch(in: text, options: [], range: range)?.url
        if let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any],
           let primary = icons["CFBundlePrimaryIcon"] as? [String: Any],
           let name = (primary["CFBundleIconFiles"] as? [String])?.last,
           let icon = UIImage(named: name) {
            metadata.iconProvider = NSItemProvider(object: icon)
        }
        return metadata
    }
}
`;

if (fs.existsSync(file)) {
  const content = fs.readFileSync(file, 'utf8');
  if (!content.includes(MARKER)) {
    if (content.includes(OLD) && content.includes(IMPORT)) {
      fs.writeFileSync(
        file,
        content.replace(IMPORT, `${IMPORT}import LinkPresentation\n`).replace(OLD, NEW) + SWIFT,
        'utf8'
      );
      console.log('fix-share-icon: patched SharePlugin.swift');
    } else {
      console.warn('fix-share-icon: SharePlugin.swift a changé, icône de partage non appliquée');
    }
  }
}
