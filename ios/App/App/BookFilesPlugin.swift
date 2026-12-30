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
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "handed", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "handedRead", returnType: CAPPluginReturnPromise)
    ]

    private static let maxFiles = 5000

    override public func load() {
        HandedBooks.shared.onChange = { [weak self] in
            self?.bridge?.triggerWindowJSEvent(eventName: "readerHanded")
        }
    }

    /// The books opened from other apps since the last time: { files: [{ path, name }], failed }.
    @objc func handed(_ call: CAPPluginCall) {
        HandedBooks.shared.collect { files, failed in
            call.resolve(["files": files, "failed": failed])
        }
    }

    /// The page has read a copy, and keeps the book itself.
    @objc func handedRead(_ call: CAPPluginCall) {
        HandedBooks.shared.remove(path: call.getString("path") ?? "")
        call.resolve()
    }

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

/// Books opened from other apps ("Open in Book Reader"). The file may be readable only for now,
/// so it's copied right away, and the copy is removed once the page has read it.
final class HandedBooks {
    static let shared = HandedBooks()

    var onChange: (() -> Void)?
    private let queue = DispatchQueue(label: "handed-books")
    private var files: [[String: String]] = []
    private var failed = 0

    private var folder: URL? {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("handed", isDirectory: true)
    }

    func take(_ url: URL) {
        queue.async {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            if let copy = self.copy(of: url) {
                self.files.append(["path": copy.path, "name": url.lastPathComponent])
            } else {
                self.failed += 1
            }
            DispatchQueue.main.async { self.onChange?() }
        }
    }

    private func copy(of url: URL) -> URL? {
        guard let folder = folder else { return nil }
        let copy = folder.appendingPathComponent(UUID().uuidString).appendingPathExtension(url.pathExtension)
        var copied = false
        var problem: NSError?
        // A file in iCloud is downloaded first.
        NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &problem) { readable in
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                try FileManager.default.copyItem(at: readable, to: copy)
                copied = true
            } catch {
                print("Could not read the file:", error)
            }
        }
        return copied ? copy : nil
    }

    func collect(_ done: @escaping ([[String: String]], Int) -> Void) {
        queue.async {
            done(self.files, self.failed)
            self.files = []
            self.failed = 0
        }
    }

    func remove(path: String) {
        let copy = URL(fileURLWithPath: path).standardizedFileURL
        guard let folder = folder, copy.deletingLastPathComponent().path == folder.standardizedFileURL.path else { return }
        try? FileManager.default.removeItem(at: copy)
    }
}

/// The app's web view, with the plugin above added to it.
class ReaderViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(BookFilesPlugin())
    }
}
