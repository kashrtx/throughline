import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

SPEC = importlib.util.spec_from_file_location("build_extension", Path(__file__).resolve().parents[1] / "scripts/build.py")
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)


class BuildTests(unittest.TestCase):
    def test_both_archives_are_complete_and_share_identical_runtime(self):
        with tempfile.TemporaryDirectory() as temp:
            chrome_path, firefox_path = builder.build(output=temp)
            with zipfile.ZipFile(chrome_path) as chrome, zipfile.ZipFile(firefox_path) as firefox:
                self.assertEqual(chrome.namelist(), firefox.namelist())
                for name in chrome.namelist():
                    self.assertTrue(name in {"LICENSE", "README.md", "manifest.json"} or name.startswith(("content/", "popup/", "icons/")))
                    if name != "manifest.json":
                        self.assertEqual(chrome.read(name), firefox.read(name))
                c = json.loads(chrome.read("manifest.json"))
                f = json.loads(firefox.read("manifest.json"))
                self.assertNotIn("browser_specific_settings", c)
                self.assertEqual(f.pop("browser_specific_settings"), builder.FIREFOX_SETTINGS)
                self.assertEqual(f["background"].pop("scripts"), [c["background"]["service_worker"]])
                f["background"]["service_worker"] = c["background"]["service_worker"]
                self.assertEqual(c, f)
                builder.validate_manifest(c, set(chrome.namelist()))
            sums = (Path(temp) / "SHA256SUMS").read_text()
            self.assertIn(chrome_path.name, sums)
            self.assertIn(firefox_path.name, sums)

    def test_build_is_reproducible(self):
        with tempfile.TemporaryDirectory() as first, tempfile.TemporaryDirectory() as second:
            a = builder.build(output=first)
            b = builder.build(output=second)
            self.assertEqual([p.read_bytes() for p in a], [p.read_bytes() for p in b])

    def test_tag_must_match_version(self):
        with tempfile.TemporaryDirectory() as temp:
            version = json.loads((builder.ROOT / "manifest.json").read_text())["version"]
            builder.build(output=temp, expected_tag="v" + version)
            for wrong in (version, "v0.0.0", "v1.2.3; echo unsafe", "refs/heads/main"):
                with self.assertRaises(ValueError):
                    builder.build(output=temp, expected_tag=wrong)

    def test_manifest_assets_must_exist_and_stay_inside_archive(self):
        manifest = {"version": "1.2.3", "manifest_version": 3, "description": "A local chat log.", "content_scripts": [{"js": ["content/missing.js"]}]}
        with self.assertRaises(ValueError):
            builder.validate_manifest(manifest, set())
        manifest["content_scripts"][0]["js"] = ["../secret"]
        with self.assertRaises(ValueError):
            builder.validate_manifest(manifest, {"../secret"})

    def test_description_respects_chrome_manifest_limit(self):
        manifest = {"version": "1.2.3", "manifest_version": 3, "description": "x" * 132}
        builder.validate_manifest(manifest, set())
        for description in ("x" * 133, "", "  ", None, 123):
            with self.subTest(description=description):
                manifest["description"] = description
                with self.assertRaisesRegex(ValueError, "manifest.description"):
                    builder.validate_manifest(manifest, set())

    def test_invalid_browser_versions_are_rejected(self):
        for value in ("", "1.2.3-beta", "01.2.3", "1.2.3.4.5", "1.65536", "0.0.0"):
            with self.assertRaises(ValueError):
                builder.version_of({"version": value})


if __name__ == "__main__":
    unittest.main()
