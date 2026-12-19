#!/bin/bash
set -e
cd "$(dirname "$0")"
export JAVA_HOME="$PWD/tools/jdk17"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$PWD/tools/sdk/build-tools/34.0.0"
AJAR="$PWD/tools/sdk/platforms/android-34/android.jar"
rm -rf build && mkdir -p build/classes build/dex
"$JAVA_HOME/bin/javac" -encoding UTF-8 -source 8 -target 8 -cp "$AJAR" -d build/classes $(find app/src -name '*.java')
"$BT/d8" --release --lib "$AJAR" --output build/dex $(find build/classes -name '*.class')
"$BT/aapt2" link -o build/unsigned.apk -I "$AJAR" --manifest app/AndroidManifest.xml \
  --min-sdk-version 26 --target-sdk-version 34 --version-code 17 --version-name 2.6
cd build/dex && zip -q ../unsigned.apk classes.dex && cd ../..
"$BT/zipalign" -f 4 build/unsigned.apk build/aligned.apk
if [ ! -f debug.keystore ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore debug.keystore -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US"
fi
mkdir -p ../your_files/ai-client-bookkeeping-android
"$BT/apksigner" sign --ks debug.keystore --ks-pass pass:android --key-pass pass:android \
  --out ../your_files/ai-client-bookkeeping-android/ai-bookkeeping.apk build/aligned.apk
"$BT/apksigner" verify --verbose ../your_files/ai-client-bookkeeping-android/ai-bookkeeping.apk
"$BT/aapt2" dump badging ../your_files/ai-client-bookkeeping-android/ai-bookkeeping.apk | head -5
ls -lh ../your_files/ai-client-bookkeeping-android/ai-bookkeeping.apk
