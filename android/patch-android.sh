#!/usr/bin/env bash
# Run after `tauri android init`: adds storage permissions, the permission prompt, and the PDFium library.
set -euo pipefail
GEN=src-tauri/gen/android/app
MANIFEST=$GEN/src/main/AndroidManifest.xml

python3 - "$MANIFEST" <<'PY'
import sys,re
p=sys.argv[1]; s=open(p).read()
perms=''.join(f'    <uses-permission android:name="android.permission.{n}" />\n' for n in
  ["READ_EXTERNAL_STORAGE","WRITE_EXTERNAL_STORAGE","MANAGE_EXTERNAL_STORAGE"])
if "MANAGE_EXTERNAL_STORAGE" not in s:
    s=s.replace("<application", perms+"    <application",1)
if "requestLegacyExternalStorage" not in s:
    s=s.replace("<application",'<application android:requestLegacyExternalStorage="true"',1)
open(p,"w").write(s)
PY

cat >> $GEN/build.gradle.kts <<'KTS'

android {
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}
KTS

ACT=$(find $GEN/src/main/java -name MainActivity.kt | head -1)
PKG=$(grep -m1 '^package ' "$ACT" | awk '{print $2}')
sed "s/__PKG__/$PKG/" android/MainActivity.kt.tpl > "$ACT"

# same app icon as Windows (replaces the default Tauri logo)
cp -r src-tauri/icons/android/. $GEN/src/main/res/

mkdir -p $GEN/src/main/jniLibs/arm64-v8a
curl -fsSL -o pdfium-android.tgz "https://github.com/bblanchon/pdfium-binaries/releases/download/chromium/8165/pdfium-android-arm64.tgz"
mkdir -p pdfium-android && tar -xzf pdfium-android.tgz -C pdfium-android
cp pdfium-android/lib/libpdfium.so $GEN/src/main/jniLibs/arm64-v8a/libpdfium.so
echo "Android project patched."
