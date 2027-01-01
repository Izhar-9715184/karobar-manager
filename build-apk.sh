#!/bin/sh
# Builds KarobarManager.apk on Ubuntu (packages: aapt apksigner zipalign dalvik-exchange android-sdk-platform-23, a JDK).
set -e
cd "$(dirname "$0")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf build && mkdir -p build/classes build/assets
cp docs/index.html docs/fonts.css docs/style.css docs/data.js docs/app.js docs/version.json build/assets/
aapt package -f -M android/AndroidManifest.xml -S android/res -A build/assets -I $JAR \
  --min-sdk-version 24 --target-sdk-version 34 --version-code 11 --version-name 3.4.0 -F build/unsigned.apk
javac --release 8 -cp $JAR -d build/classes android/src/com/karobar/manager/*.java
dalvik-exchange --dex --output=build/classes.dex build/classes
(cd build && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/unsigned.apk build/aligned.apk
[ -f signing.keystore ] || keytool -genkeypair -keystore signing.keystore -storepass "$KS_PASS" -keypass "$KS_PASS" \
  -alias karobar -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Karobar Manager"
apksigner sign --ks signing.keystore --ks-pass env:KS_PASS --out KarobarManager.apk build/aligned.apk
apksigner verify --print-certs KarobarManager.apk | head -2
