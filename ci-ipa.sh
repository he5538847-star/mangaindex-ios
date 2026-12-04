#!/bin/bash
# Real Expo build. Runs inside XcodeGen postGenCommand on the macOS runner.
set -o pipefail
XC=$(ls -d /Applications/Xcode_*.app | sort -V | tail -1)
export DEVELOPER_DIR="$XC/Contents/Developer"
echo "== using $XC"; xcodebuild -version; node -v
START=$(date +%s)
set -e
npm ci --no-audit --no-fund >/dev/null 2>&1 || npm install --no-audit --no-fund >/dev/null
python3 ci/patch-jsi.py
node -e "const j=require('./app.json');j.expo.updates={...(j.expo.updates||{}),enabled:false};require('fs').writeFileSync('app.json',JSON.stringify(j,null,2))"
CI=1 npx expo prebuild -p ios --clean 2>&1 | tail -30
set +e
echo "== prebuild done $(( $(date +%s)-START ))s"
cd ios
ls /Applications | grep -i xcode
build() { # $1 xcode app, $2.. extra settings
  export DEVELOPER_DIR="$1/Contents/Developer"; shift
  echo "== try $DEVELOPER_DIR $*"
  xcodebuild -workspace MangaIndex.xcworkspace -scheme MangaIndex -configuration Release -sdk iphoneos \
    -destination 'generic/platform=iOS' -derivedDataPath ../build \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" "$@" build > ../xb.log 2>&1
  local rc=$?; grep -E "error:|BUILD (SUCCEEDED|FAILED)" ../xb.log | sort -u | head -40; return $rc
}
OK=0
for X in $(ls -d /Applications/Xcode_26.3.0.app); do
  build "$X" && { OK=1; break; }
done
if [ $OK = 0 ]; then
  X=$(ls -d /Applications/Xcode_*.app | sort -V | tail -1)
  build "$X" SWIFT_STRICT_CONCURRENCY=minimal SWIFT_VERSION=5 && OK=1
fi
[ $OK = 1 ] || exit 1
cd ..
APP=build/Build/Products/Release-iphoneos/MangaIndex.app
test -d "$APP"
echo "== built $(( $(date +%s)-START ))s"
test -f "$APP/main.jsbundle" && echo "HAS_JSBUNDLE $(stat -f%z "$APP/main.jsbundle")"
/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$APP/Info.plist"
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$APP/Info.plist"
grep -c "155-94-142-67.sslip.io" "$APP/main.jsbundle" || true
du -sh "$APP"
