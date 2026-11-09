# Browser packages and GitHub releases

Both browsers are built from the same source tree. There is no separate Firefox
source branch to maintain. The Firefox package adds the existing extension ID
`throughline@kashrtx.github.io`, minimum Firefox version 128, Android support,
and the declaration that the extension collects no data. Chrome receives the
base manifest without Firefox-specific settings.

## Local validation and packages

With Node.js 22 and Python 3 installed:

```sh
npm ci
npx playwright install --with-deps chromium firefox
npm run check
npm test
python3 -m unittest discover -s tests -p 'test_*.py' -v
python3 scripts/build.py
```

The build writes `dist/throughline-<version>-chrome.zip`,
`dist/throughline-<version>-firefox.zip`, and `dist/SHA256SUMS`. The manifest sits
at the root of each ZIP. Only the extension runtime, icons, README and license
are included. Git history, development dependencies, tests and workflows are
excluded. Identical source bytes produce identical ZIP bytes within the same
Python/zlib toolchain; timestamps and file permissions are fixed.

## Release a version

1. Update `manifest.json`'s version and the release notes in `README.md`. Keep
   `package.json` and its lockfile version aligned with the manifest.
2. Merge the tested changes to `main`.
3. Create and push an exact version tag, for example:

   ```sh
   git tag v4.2.4
   git push origin v4.2.4
   ```

The **Release Chrome and Firefox** workflow checks out that tag, runs the syntax,
Chromium/Firefox browser and packaging tests, checks the tag against the manifest
version, and publishes a GitHub release containing both ZIPs and their SHA-256
checksums. A failed check prevents publication. The release job alone receives
`contents: write`; no personal token or store credentials are required.

The workflow can also be started manually from Actions with an **existing tag**.
The tag must match the checked-out manifest version. Manual runs use the tag's
source, never the current tip of a branch. An existing release is not overwritten;
use a new version/tag for changed source.

Pull requests and pushes to `main` run **Validate extensions**, with both ZIPs
available as the `extension-packages` workflow artifact for review.

## Install and publish

The Chrome ZIP can be extracted and loaded with **Load unpacked** at
`chrome://extensions`, or submitted to the Chrome Web Store. The Firefox ZIP can
be loaded temporarily from `about:debugging` for testing or submitted to Mozilla
Add-ons for signing. Normal Firefox installations require a Mozilla-signed XPI;
the release ZIP is an unsigned submission/development package. This workflow
creates GitHub releases; browser store submission and signing are separate.
