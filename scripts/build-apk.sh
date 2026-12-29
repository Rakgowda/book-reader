#!/usr/bin/env bash
# Builds the Android app, signed with the app's permanent key, so that it installs over the last
# version and keeps the books in it. The key is in the repository's ANDROID_SIGNING_KEY secret,
# as "password:keystore", the keystore being a PKCS12 file in base64. Without the secret (in a
# fork, say) the APK gets a temporary key, and Android won't install it over another build.
set -euo pipefail
cd "$(dirname "$0")/.."

# The permanent key's certificate. It's public: it's in every APK the key has signed.
CERTIFICATE="${ANDROID_CERTIFICATE:-efc2e76fdba4a505c9c133fc84d262509da9c99e27bf2d6487c859fa1ed8ed78}"
APK=android/app/build/outputs/apk/debug/app-debug.apk

key="$(printf '%s' "${ANDROID_SIGNING_KEY:-}" | tr -d '[:space:]')"
unset ANDROID_SIGNING_KEY
name=android-apk
if [ -n "$key" ]; then
  folder="$(mktemp -d)"
  trap 'rm -rf "$folder"' EXIT
  if [[ "$key" != *:* ]] || ! (umask 077 && printf '%s' "${key#*:}" | base64 -d > "$folder/key.p12") 2> /dev/null; then
    echo "::error::The ANDROID_SIGNING_KEY secret isn't whole. Paste all of the file into it again."
    exit 1
  fi
  export SIGNING_KEY_FILE="$folder/key.p12" SIGNING_KEY_PASSWORD="${key%%:*}"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$SIGNING_KEY_PASSWORD"; fi
else
  echo "::warning::There's no ANDROID_SIGNING_KEY secret, so this APK has a temporary key and can't be installed over another build."
  name=android-apk-temporary-key
fi

# No daemon, which would outlive this script with the password in its environment
(cd android && ./gradlew --no-daemon assembleDebug)

if [ -n "$key" ]; then
  apksigner="$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)"
  signed="$("$apksigner" verify --print-certs "$APK" | sed -n 's/.*certificate SHA-256 digest: //p' | head -1)"
  if [ "$signed" != "$CERTIFICATE" ]; then
    echo "::error::The APK is signed with another key: its certificate is $signed, not $CERTIFICATE"
    exit 1
  fi
  echo "Signed with the permanent key, $signed"
fi
if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "name=$name" >> "$GITHUB_OUTPUT"; fi
