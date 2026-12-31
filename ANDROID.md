# Sufra KDS Android app

The Android app is the same approved KDS screens as the web version, packaged
inside an Android shell. These files only add the Android part:

- `capacitor.config.json` app name and ID (Sufra KDS, com.sufra.kds)
- `android/` the Android project: full screen when open, can be set as the
  screen's Home app so it starts by itself after a power cycle, and the native
  helper that printing will use
- `.github/workflows/build-android.yml` the cloud build

No screen code (`src/`) is changed by these files.

## One-time setup: signing key

The app is signed with a private key so every update installs over the
previous version. The key is never stored in this repository.

1. Keep `sufra-kds-release.jks` and `SIGNING-KEY-DETAILS.txt` somewhere safe.
   Losing the key means updates can't install over the app any more.
2. Make the key's text form, in PowerShell, in the folder holding the key:
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\sufra-kds-release.jks")) | Set-Clipboard`
3. In GitHub: Settings, Secrets and variables, Actions, New repository secret.
   Create the four secrets listed in `SIGNING-KEY-DETAILS.txt`. For
   `ANDROID_KEYSTORE_BASE64`, paste what step 2 copied.

## Getting the app

Every push to `main` builds it. Open Actions, then "Build Android app",
then the latest run, and download the artifact. It contains `app-release.apk`.

## Status

Not yet built or run on a device. The Java was compile-checked only.

## Screen updates without a new APK

From update 32, the app updates its screens by itself. A new APK is only needed when
the Android part changes (files under `android/`).

- Every build of the screens includes `update/manifest.json`: each file with its
  SHA-256, when it was built, and the server it talks to. The live site
  (sufra-kds-live.onrender.com) publishes it with every deploy.
- The app checks that list a minute after starting and then every 30 minutes. It only
  takes a build made for the same server and newer than the one running. Every file
  is checked against its SHA-256; anything wrong and nothing is kept.
- A downloaded build is used the next time the app starts, never while staff are
  using the screens. The app keeps its address (https://localhost), so pairing and
  everything saved on the screen stays.
- If a new build doesn't start (the screens don't confirm within 45 seconds, or by the
  next start), the app goes back to the build before it and never tries that one again.
- Installing any APK starts again from the screens inside that APK.
- Without internet the app opens with the last build that worked.

Code: `android/.../LiveUpdateCore.java` (download, checks, switch, undo),
`KdsUpdatePlugin.java` (registered in `MainActivity`), `src/live/screenUpdates.ts`,
and the `updateManifest` step in `vite.config.ts`. Uses Capacitor's own
`serverBasePath`. Printing code (`KdsNativePlugin`, `RawSocketPrint`) is unchanged.
