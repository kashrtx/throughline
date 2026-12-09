# Browser packages and GitHub releases

Both browsers are built from the same source tree. There is no separate Firefox
source branch to maintain. The Firefox package adds the existing extension ID
`throughline@kashrtx.github.io`, minimum Firefox version 128, Android support,
and its Mozilla data declaration. Chrome uses a service worker and Firefox uses
an event page for the browser-wide attachment lock.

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
   git tag v4.3.0
   git push origin v4.3.0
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

## Enable browser-managed updates

Use the Chrome Web Store and Mozilla Add-ons listings for automatic updates.
Create or claim each listing in its publisher dashboard once, then configure the
matching repository variables and secrets under **Settings → Secrets and
variables → Actions**. Enable each channel independently.

| Store | Repository variables | Repository secrets |
| --- | --- | --- |
| Chrome Web Store | `PUBLISH_CHROME=true`, `CWS_PUBLISHER_ID`, `CWS_ITEM_ID` | `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN` |
| Mozilla Add-ons | `PUBLISH_FIREFOX=true` | `AMO_JWT_ISSUER`, `AMO_JWT_SECRET` |

The Chrome OAuth grant needs the Web Store scope and access to the existing
item. Mozilla's listed add-on must use `throughline@kashrtx.github.io` so Firefox
recognizes its updates. The workflow submits the tested packages for review
after making the GitHub release. Approved changes are delivered by the stores.
[Chrome publishing setup](https://developer.chrome.com/docs/webstore/using-api) ·
[Mozilla API credentials](https://addons.mozilla.org/developers/addon/api/key/)

A failed store job can be rerun from Actions. An existing GitHub release with
all expected assets is reused. Check the publisher dashboard before retrying
an upload that may have been accepted.

For a local install, extract the Chrome ZIP and use **Load unpacked** at
`chrome://extensions`. The Firefox ZIP can be loaded temporarily through
`about:debugging`. Firefox requires a Mozilla-signed XPI for a normal install.
ZIP installations are updated manually.
