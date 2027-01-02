#!/bin/bash
# Gera robo-saques.apk sem Gradle. Uso:
#   ROBO_TOKEN=... KEYSTORE=~/.robo/keystore.jks KS_PASS=... ./build.sh
# ROBO_TOKEN é o mesmo secret da edge function robo-saque: vai só dentro do APK, não commitar.
set -euo pipefail
cd "$(dirname "$0")"
SDK=${ANDROID_HOME:-$HOME/android-sdk}
BT=$SDK/build-tools/34.0.0
JAR=$SDK/platforms/android-34/android.jar
: "${ROBO_TOKEN:?}" "${KEYSTORE:?}" "${KS_PASS:?}"
URL=${ROBO_URL:-https://pscpcxleyysspvwkevpe.supabase.co/functions/v1/robo-saque}
OUT=build
rm -rf $OUT && mkdir -p $OUT/gen/online/realsports/robo $OUT/classes $OUT/res
cat > $OUT/gen/online/realsports/robo/Config.java <<J
package online.realsports.robo;
final class Config {
  static final String URL = "$URL";
  static final String TOKEN = "$ROBO_TOKEN";
}
J
$BT/aapt2 compile --dir res -o $OUT/res/res.zip
$BT/aapt2 link -o $OUT/base.apk -I $JAR --manifest AndroidManifest.xml --java $OUT/gen $OUT/res/res.zip
javac --release 11 -nowarn -cp $JAR -d $OUT/classes $(find src $OUT/gen -name "*.java")
$BT/d8 --min-api 24 --lib $JAR --output $OUT $(find $OUT/classes -name '*.class')
(cd $OUT && zip -q base.apk classes.dex)
$BT/zipalign -f 4 $OUT/base.apk $OUT/aligned.apk
$BT/apksigner sign --ks "$KEYSTORE" --ks-pass env:KS_PASS --out robo-saques.apk $OUT/aligned.apk
rm -rf $OUT
echo "ok: $(pwd)/robo-saques.apk"
