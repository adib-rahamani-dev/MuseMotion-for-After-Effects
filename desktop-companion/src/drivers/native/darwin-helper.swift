import Foundation
import AppKit
import CoreGraphics
import ApplicationServices

// MuseMotion Native macOS Helper (CGEvent, Accessibility AXUIElement, ScreenCaptureKit/CGWindowList, Retina DPI)
// Reads a single JSON request from STDIN and writes JSON to STDOUT.

struct Req: Decodable {
    let action: String
    let x: Double?
    let y: Double?
    let width: Double?
    let height: Double?
    let button: String?
    let text: String?
    let deltaY: Double?
    let windowId: String?
    let appName: String?
    let includeBase64: Bool?
}

func emit(_ obj: Any) {
    if let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
       let str = String(data: data, encoding: .utf8) {
        print(str)
    } else {
        print("{\"ok\":false}")
    }
}

let rawData = FileHandle.standardInput.readDataToEndOfFile()
guard let req = try? JSONDecoder().decode(Req.self, from: rawData) else {
    emit(["ok": false, "error": "Invalid JSON input"])
    exit(1)
}

switch req.action {
case "check_permissions":
    let axTrusted = AXIsProcessTrusted()
    let screenAllowed = CGPreflightScreenCaptureAccess()
    emit(["accessibility": axTrusted, "screenRecording": screenAllowed])

case "get_screen_info":
    var mons: [[String: Any]] = []
    for (idx, scr) in NSScreen.screens.enumerated() {
        let f = scr.frame
        mons.append([
            "id": "display-\(idx + 1)",
            "x": Int(f.origin.x),
            "y": Int(f.origin.y),
            "width": Int(f.size.width),
            "height": Int(f.size.height),
            "scaleFactor": Double(scr.backingScaleFactor),
            "primary": idx == 0
        ])
    }
    emit(["monitors": mons])

case "list_windows":
    let frontPid = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? -1
    var wins: [[String: Any]] = []
    if let infoList = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] {
        for item in infoList {
            guard let boundsDict = item[kCGWindowBounds as String] as? [String: Any],
                  let owner = item[kCGWindowOwnerName as String] as? String,
                  let num = item[kCGWindowNumber as String] as? Int else { continue }
            let pid = item[kCGWindowOwnerPID as String] as? Int32 ?? 0
            let title = (item[kCGWindowName as String] as? String) ?? owner
            wins.append([
                "windowId": String(num),
                "appName": owner,
                "title": title,
                "bounds": [
                    "x": Int((boundsDict["X"] as? Double) ?? 0),
                    "y": Int((boundsDict["Y"] as? Double) ?? 0),
                    "width": Int((boundsDict["Width"] as? Double) ?? 0),
                    "height": Int((boundsDict["Height"] as? Double) ?? 0)
                ],
                "focused": pid == frontPid,
                "visible": true
            ])
        }
    }
    emit(["windows": wins])

case "get_cursor_position":
    let pt = CGEvent(source: nil)?.location ?? CGPoint.zero
    emit(["x": Int(pt.x), "y": Int(pt.y)])

case "set_cursor_position":
    let pt = CGPoint(x: req.x ?? 0, y: req.y ?? 0)
    CGWarpMouseCursorPosition(pt)
    if let ev = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: .left) {
        ev.post(tap: .cghidEventTap)
    }
    emit(["x": Int(pt.x), "y": Int(pt.y)])

case "mouse_down":
    let pt = CGPoint(x: req.x ?? 0, y: req.y ?? 0)
    let isRight = req.button == "right"
    if let ev = CGEvent(mouseEventSource: nil, mouseType: isRight ? .rightMouseDown : .leftMouseDown, mouseCursorPosition: pt, mouseButton: isRight ? .right : .left) {
        ev.post(tap: .cghidEventTap)
    }
    emit(["ok": true])

case "mouse_up":
    let pt = CGPoint(x: req.x ?? 0, y: req.y ?? 0)
    let isRight = req.button == "right"
    if let ev = CGEvent(mouseEventSource: nil, mouseType: isRight ? .rightMouseUp : .leftMouseUp, mouseCursorPosition: pt, mouseButton: isRight ? .right : .left) {
        ev.post(tap: .cghidEventTap)
    }
    emit(["ok": true])

case "scroll":
    let dy = Int32(-(req.deltaY ?? 0) / 10.0)
    if let ev = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: dy, wheel2: 0, wheel3: 0) {
        ev.post(tap: .cghidEventTap)
    }
    emit(["ok": true])

case "type_text":
    let str = req.text ?? ""
    for scalar in str.unicodeScalars {
        var ch = UniChar(scalar.value)
        if let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true),
           let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false) {
            down.keyboardSetUnicodeString(stringLength: 1, unicodeString: &ch)
            up.keyboardSetUnicodeString(stringLength: 1, unicodeString: &ch)
            down.post(tap: .cghidEventTap)
            up.post(tap: .cghidEventTap)
        }
    }
    emit(["ok": true])

case "focus_window":
    if let appName = req.appName {
        for app in NSWorkspace.shared.runningApplications {
            if let name = app.localizedName, name.lowercased().contains(appName.lowercased()) {
                app.activate(options: [.activateIgnoringOtherApps])
                break
            }
        }
    }
    emit(["ok": true])

default:
    emit(["ok": false, "error": "Unsupported action"])
}
