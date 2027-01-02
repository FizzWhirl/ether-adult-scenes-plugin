#!/bin/bash
# notice-clips.sh: draws the short videos StashFlow's player is given where there is nothing to play (`src/playback/notice.ts`), and
# writes them to `src/playback/notice-clips.generated.ts`. Run it after a change to their words. Needs macOS (Swift) and ffmpeg.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/draw.swift" <<'SWIFT'
import AppKit
let a = CommandLine.arguments
let (w, h) = (1280, 720)
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor(white: 0.07, alpha: 1).setFill(); NSRect(x: 0, y: 0, width: w, height: h).fill()
let p = NSMutableParagraphStyle(); p.alignment = .center
func draw(_ s: String, _ size: CGFloat, _ y: CGFloat, _ c: CGFloat, _ font: String) {
  (s as NSString).draw(in: NSRect(x: 60, y: y, width: CGFloat(w - 120), height: size * 1.4), withAttributes: [.font: NSFont(name: font, size: size)!, .foregroundColor: NSColor(white: c, alpha: 1), .paragraphStyle: p])
}
draw(a[2], 54, 365, 0.95, "HelveticaNeue-Medium"); draw(a[3], 34, 290, 0.65, "HelveticaNeue")
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: a[1]))
SWIFT
OUT="$ROOT/src/playback/notice-clips.generated.ts"
# Longer than any Scene: at a video's end StashFlow goes on to the next Scene by itself, which would be searched for in turn, and it
# may start where the Viewer left the Scene. A picture each 10 seconds keeps it small.
clip() {
  swift "$TMP/draw.swift" "$TMP/$1.png" "$2" "$3"
  ffmpeg -v error -y -loop 1 -framerate 1/10 -i "$TMP/$1.png" -t 14400 -c:v libx264 -preset veryslow -tune stillimage -profile:v main \
    -pix_fmt yuv420p -crf 32 -g 9999 -keyint_min 9999 -sc_threshold 0 -bf 0 -movflags +faststart -map_metadata -1 -fflags +bitexact "$TMP/$1.mp4"
  printf '  /** "%s. %s." */\n  %s: "%s",\n' "$2" "$3" "$1" "$(base64 < "$TMP/$1.mp4" | tr -d '\n')" >> "$OUT"
}
printf '// Made by `scripts/notice-clips.sh`: MP4s of 4 hours, as base64.\n\nexport const NOTICE_CLIPS = {\n' > "$OUT"
clip none "No working copy of this scene was found" "Try again later"
clip failed "Your indexers could not be searched" "Try again in a few minutes"
printf '} as const;\n' >> "$OUT"
