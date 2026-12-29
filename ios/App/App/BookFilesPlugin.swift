import Capacitor
import Foundation

/// Finds the EPUB and PDF files for the reader's library. An iPhone app can only see its own
/// files, so these are the books in its Documents folder, which the Files app shows under
/// On My iPhone › Book Reader (and Finder, when the phone is connected to a Mac). The page reads
/// a file it opens through Capacitor's local file route, so this only lists them.
@objc(BookFilesPlugin)
public class BookFilesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BookFilesPlugin"
    public let jsName = "BookFiles"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "access", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise)
    ]

    private static let maxFiles = 5000

    @objc func access(_ call: CAPPluginCall) {
        call.resolve(["granted": true, "settings": false])
    }

    @objc func requestAccess(_ call: CAPPluginCall) {
        access(call)
    }

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .userInitiated).async {
            let manager = FileManager.default
            guard let documents = manager.urls(for: .documentDirectory, in: .userDomainMask).first else {
                call.resolve(["files": [], "roots": []])
                return
            }
            let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
            var files: [[String: Any]] = []
            let walker = manager.enumerator(at: documents, includingPropertiesForKeys: keys,
                                            options: [.skipsHiddenFiles, .skipsPackageDescendants])
            while let url = walker?.nextObject() as? URL, files.count < BookFilesPlugin.maxFiles {
                let ext = url.pathExtension.lowercased()
                guard ext == "epub" || ext == "pdf",
                      let values = try? url.resourceValues(forKeys: Set(keys)),
                      values.isRegularFile == true else { continue }
                files.append([
                    "path": url.path,
                    "name": url.lastPathComponent,
                    "size": values.fileSize ?? 0,
                    "modified": (values.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000
                ])
            }
            call.resolve(["files": files, "roots": [["path": documents.path, "label": "Book Reader"]]])
        }
    }
}

/// The app's web view, with the plugin above added to it.
class ReaderViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(BookFilesPlugin())
    }
}
