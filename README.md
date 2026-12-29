# Karobar Manager

Sales, payments received, customer credit (udhaar), stock, purchases, expenses and profit.
The computer and Android apps share data kept in your own private GitHub repository.

## Download
All versions: [Releases](https://github.com/Izhar-9715184/karobar-manager/releases)
- **Windows software:** [KarobarManagerSetup.exe](https://github.com/Izhar-9715184/karobar-manager/releases/latest/download/KarobarManagerSetup.exe) (updates itself) or [KarobarManagerPortable.exe](https://github.com/Izhar-9715184/karobar-manager/releases/latest/download/KarobarManagerPortable.exe) (no install)
- **Android:** [KarobarManager.apk](https://github.com/Izhar-9715184/karobar-manager/releases/latest/download/KarobarManager.apk)

Both work offline and upload entries when the internet returns.

## Setup (Roman Urdu)
Data us bande ke **apne GitHub account** ki **private** repo mein rehta hai jo app istemal kare ga.

1. github.com par **New repository**: naam `karobar-data`, **Private**, *Add README* on. Is ko kabhi Public na karein.
2. [Naya fine-grained token](https://github.com/settings/personal-access-tokens/new) banayen:
   - Expiration: *No expiration* (ya lambi muddat)
   - Repository access: **Only select repositories** > `karobar-data`
   - Permissions > Repository permissions > **Contents: Read and write**
3. **Generate token** dabayen aur token copy kar lein (dobara nazar nahi aata).
4. Computer par app kholein: repository `username/karobar-data`, token paste karein, **Connect**.
5. Phone: computer par Settings > *Copy / share code*, wo code phone app mein paste karein.

### Offline
- Internet na ho to bhi entry hoti hai. Upar likha aata hai kitni entries upload hona baqi hain.
- Offline bill ka number `new` dikhta hai; asli number upload par milta hai.
- Internet aane par app **khuli ho** to khud upload hota hai. Dono jagah data tab same hota hai jab dono upload/refresh ho chuke hon.
- Jab tak entries baqi hon, app uninstall na karein aur browser ka data clear na karein, warna wo entries mit jayen gi.
- Aik hi record dono devices par offline badlein to baad mein upload hone wali tabdeeli rehti hai.

**Token password jaisa hai.** Kisi ko na dein. Phone gum ho jaye to GitHub > Settings > Developer settings se token delete karein.

Windows "protected your PC" dikhaye to *More info > Run anyway* (installer signed nahi hai).

## Updating
| Change | Folder | Reinstall? |
|---|---|---|
| Screens and features | `docs/` | Windows: the installed program updates itself. Phone: install the new APK (the app shows a notice). |
| Android app itself | `android/` | New APK, signed with the same private key. |

**Never commit** `signing.keystore`, its password, a GitHub token, or any business data.

### Publishing a new version
1. If the Android app changed, build the APK and copy it to `docs/download/`.
2. Raise `version` in `desktop/package.json` and `docs/version.json` (raise `apk` too only for a new APK).
3. Describe the change in `RELEASE_NOTES.md` and push to `main`. GitHub creates the release.

## Developers
`build-apk.sh` builds the APK (`KS_PASS` and `signing.keystore` required).
The Windows program is in `desktop/`; GitHub Actions builds and tests it for each new version (also raise `version` in `desktop/package.json`). `python3 test/e2e.py` runs the tests.
