#!/bin/bash
# Real Expo build. Runs inside XcodeGen postGenCommand on the macOS runner.
set -eo pipefail
XC=$(ls -d /Applications/Xcode_*.app | sort -V | tail -1)
export DEVELOPER_DIR="$XC/Contents/Developer"
echo "== using $XC"; xcodebuild -version; node -v
START=$(date +%s)
npm ci --no-audit --no-fund >/dev/null 2>&1 || npm install --no-audit --no-fund >/dev/null
node -e "const j=require('./app.json');j.expo.updates={...(j.expo.updates||{}),enabled:false};require('fs').writeFileSync('app.json',JSON.stringify(j,null,2))"
CI=1 npx expo prebuild -p ios --clean 2>&1 | tail -30
echo "== prebuild done $(( $(date +%s)-START ))s"
cd ios
ls
xcodebuild -workspace MangaIndex.xcworkspace -scheme MangaIndex -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath ../build \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build 2>&1 \
  | grep -E "error:|warning: .*deprecated.*NO|BUILD (SUCCEEDED|FAILED)|\*\*" | tail -60
cd ..
APP=build/Build/Products/Release-iphoneos/MangaIndex.app
test -d "$APP"
echo "== built $(( $(date +%s)-START ))s"
test -f "$APP/main.jsbundle" && echo "HAS_JSBUNDLE $(stat -f%z "$APP/main.jsbundle")"
/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$APP/Info.plist"
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$APP/Info.plist"
grep -c "155-94-142-67.sslip.io" "$APP/main.jsbundle" || true
du -sh "$APP"
