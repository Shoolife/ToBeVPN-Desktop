#!/bin/bash
# The macOS .dmg: ToBeVPN, a link to Applications to drag it to (a caption
# and an arrow on the window's background) and "Удалить ToBeVPN"
# (scripts/macos-uninstaller.applescript), which removes the root network
# helper the app installs with the administrator password, the app and its
# data. Tauri's own .dmg cannot hold an extra item, so it is built here.
# Usage: scripts/macos-dmg.sh <ToBeVPN.app> <output.dmg>
set -euo pipefail
APP="$1"
OUT="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

cp -R "$APP" "$STAGE/ToBeVPN.app"
ln -s /Applications "$STAGE/Applications"
# osacompile looks the app up by its id (com.tobevpn.desktop): Launch
# Services must know the bundle, which it does only once it has been opened
# on this Mac. An Apple Silicon build made on an Intel runner is never
# opened, so the bundle is registered here first.
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
"$LSREGISTER" -f "$STAGE/ToBeVPN.app" || true
osacompile -o "$STAGE/Удалить ToBeVPN.app" "$HERE/macos-uninstaller.applescript"
# The app's icon on the uninstaller, so it is recognisable in the window.
cp "$APP/Contents/Resources/icon.icns" "$STAGE/Удалить ToBeVPN.app/Contents/Resources/applet.icns"
# Ad hoc signature: an unsigned applet does not start on Apple Silicon.
codesign --force --sign - "$STAGE/Удалить ToBeVPN.app"

rm -f "$OUT"
if command -v create-dmg >/dev/null; then
  # The window as the big apps have it: the caption and an arrow on the
  # background (scripts/dmg/make-background.py), ToBeVPN on the left and
  # Applications on the right to drop it on, the uninstaller below. Keep the
  # places in step with the background script.
  rm -f "$STAGE/Applications"
  # The background at 1x and 2x in one file, for Retina screens.
  BG="$(mktemp -d)/background.tiff"
  tiffutil -cathidpicheck "$HERE/dmg/background.png" "$HERE/dmg/background@2x.png" -out "$BG" >/dev/null
  create-dmg \
    --volname ToBeVPN \
    --background "$BG" \
    --window-pos 200 120 \
    --window-size 660 440 \
    --icon-size 100 \
    --text-size 13 \
    --icon "ToBeVPN.app" 165 205 \
    --hide-extension "ToBeVPN.app" \
    --app-drop-link 495 205 \
    --icon "Удалить ToBeVPN.app" 330 360 \
    --hide-extension "Удалить ToBeVPN.app" \
    --no-internet-enable \
    "$OUT" "$STAGE" >/dev/null
else
  # No create-dmg (a Mac without Homebrew's): the plain window.
  hdiutil create -volname ToBeVPN -srcfolder "$STAGE" -ov -format UDZO "$OUT" >/dev/null
fi
echo "$OUT"
