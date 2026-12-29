# Karobar Manager

Sales, payments received, customer credit (udhaar), stock, purchases, expenses and profit.
The computer and Android apps share one Supabase database.

## Download
- **Windows:** [KarobarManagerSetup.exe](https://github.com/Izhar-9715184/karobar-manager/raw/main/docs/download/KarobarManagerSetup.exe)
- **Android:** [KarobarManager.apk](https://github.com/Izhar-9715184/karobar-manager/raw/main/docs/download/KarobarManager.apk)
- **Browser:** https://izhar-9715184.github.io/karobar-manager/

Internet is required.

## Setup (Roman Urdu)
1. **GitHub Pages (aik dafa):** repo > Settings > Pages > Source: *Deploy from a branch* > Branch `main`, folder `/docs` > Save.
2. **Supabase:** free project banayen. SQL Editor mein [database/setup.sql](database/setup.sql) paste kar ke Run karein (sirf aik dafa).
3. Authentication > Sign In / Providers > Email > **Confirm email** OFF.
4. Software kholen, Project URL aur **publishable / anon** key dalein (**secret key kabhi nahi**), phir *Create account*. Pehla account **owner** banta hai.
5. Phone: software mein Settings > *Connect another phone or computer* ka code app mein paste karein aur sign in karein.

Windows "protected your PC" dikhaye to *More info > Run anyway* (installer signed nahi hai).

## Updating
| Change | Folder | Reinstall? |
|---|---|---|
| Screens and features | `docs/` | No. Appears on both after a few minutes; reopen the app. |
| Database | `database/` | Run only the new update SQL, never `setup.sql` again. |
| Android app itself | `android/` | New APK, signed with the same private key. |

**Never commit** `signing.keystore`, its password, or a Supabase secret key.

## Developers
`build-apk.sh` builds the APK (`KS_PASS` and `signing.keystore` required).
`makensis installer/karobar.nsi` builds the Windows installer. `test/run.sh` runs the tests.
