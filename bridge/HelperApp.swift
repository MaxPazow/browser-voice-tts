import AppKit
import Foundation

private struct HelperError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

@main
struct BrowserVoiceHelper {
    @MainActor
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)

        do {
            let status = try manage("open")
            if #available(macOS 14.0, *) {
                app.activate()
            } else {
                app.activate(ignoringOtherApps: true)
            }
            let choice = show(status, buttons: ["Restart", "Copy Pairing Code", "Done"])
            if choice == .alertFirstButtonReturn {
                let updated = try manage("restart")
                _ = show(updated, buttons: ["Done"])
            } else if choice == .alertSecondButtonReturn {
                let code = try manage("copy-code")
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(code, forType: .string)
            }
        } catch {
            if #available(macOS 14.0, *) {
                app.activate()
            } else {
                app.activate(ignoringOtherApps: true)
            }
            _ = show(error.localizedDescription, buttons: ["Done"], style: .warning)
        }
    }

    private static func manage(_ command: String) throws -> String {
        let project = Bundle.main.bundleURL.deletingLastPathComponent()
        let manager = project.appendingPathComponent("bridge/manage.mjs")
        let task = Process()
        let output = Pipe()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        task.arguments = ["node", manager.path, command]
        var environment = ProcessInfo.processInfo.environment
        environment["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        task.environment = environment
        task.standardOutput = output
        task.standardError = output
        try task.run()

        let data = output.fileHandleForReading.readDataToEndOfFile()
        task.waitUntilExit()
        let message = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        guard task.terminationStatus == 0 else {
            throw HelperError(message: message.isEmpty ? "Could not start the helper." : message)
        }
        return message
    }

    @MainActor
    private static func show(
        _ message: String,
        buttons: [String],
        style: NSAlert.Style = .informational
    ) -> NSApplication.ModalResponse {
        let alert = NSAlert()
        alert.messageText = "Browser Voice Helper"
        alert.informativeText = message
        alert.alertStyle = style
        for title in buttons {
            alert.addButton(withTitle: title)
        }
        return alert.runModal()
    }
}
