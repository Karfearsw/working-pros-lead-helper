# Safari build runbook — Working Pros Lead Helper

No Mac required for Path B. Both paths assume this repo is public and on `main`.

Bundle identifier used everywhere below: `lab.karfear.working-pros-lead-helper`

## Path A — Cloud Mac (e.g. MacinCloud pay-as-you-go)

1. Rent a pay-as-you-go Mac, open Terminal.
2. Install **Xcode** from the Mac App Store (full app — the converter does not work with Command Line Tools alone). Then:
   ```bash
   sudo xcode-select -s /Applications/Xcode.app
   ```
3. Clone and convert:
   ```bash
   git clone https://github.com/Karfearsw/working-pros-lead-helper.git
   cd working-pros-lead-helper
   xcrun safari-web-extension-converter . \
     --project-location ./safari-xcode \
     --app-name "Working Pros Lead Helper" \
     --bundle-identifier lab.karfear.working-pros-lead-helper
   ```
   (Omit `--no-open` here — you want Xcode to open the project.)
4. In Xcode: select the app target → **Signing & Capabilities** → pick your Apple ID team → **Product → Run**.
5. Safari → **Settings → Extensions** → tick the checkbox for Working Pros Lead Helper.

**Signing reality check**
- Free Apple ID: local testing only. Unsigned extensions get disabled every time Safari restarts (re-enable via Develop → Allow Unsigned Extensions).
- Apple Developer Program ($99/yr): sign, archive, and submit to the Mac App Store — the only way friends get one-click installs.

## Path B — GitHub Actions (no Mac at all)

1. Push to `main`, or go to the repo's **Actions** tab → **Safari build** → **Run workflow**.
2. When the run finishes, download the **working-pros-safari-app** artifact from the run summary page.
3. The artifact is an **unsigned** `.app` (built with `CODE_SIGNING_ALLOWED=NO`). On a Mac: right-click → Open the containing app once, then enable the extension in Safari → Settings → Extensions with Develop → Allow Unsigned Extensions turned on.

For App Store distribution you still need Path A + the $99/yr Developer Program to sign and submit.

## If the converter complains

- Re-run the converter after every extension source change — it copies files, it does not symlink them. Either re-run it or manually copy updated files into `safari-xcode/Shared (Extension)/Resources/`.
- The CI workflow (`.github/workflows/safari-build.yml`) is **untested** — no macOS was available to verify it. If a run fails, paste the error back and the workflow gets fixed.
