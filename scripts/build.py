#!/usr/bin/env python3
"""Build reproducible browser extension archives using only the Python stdlib."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FIREFOX_SETTINGS = {
    "gecko": {
        "id": "throughline@kashrtx.github.io",
        "strict_min_version": "128.0",
        "data_collection_permissions": {"required": ["none"]},
    },
    "gecko_android": {"strict_min_version": "128.0"},
}


def version_of(manifest):
    version = manifest.get("version", "")
    # Both browsers use at most four integers, each between 0 and 65535.
    if not re.fullmatch(r"(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){0,3}", version):
        raise ValueError("manifest.version must contain one to four unpadded integers")
    if any(int(part) > 65535 for part in version.split(".")) or not any(int(p) for p in version.split(".")):
        raise ValueError("manifest.version components must be 0–65535 and not all zero")
    return version


def validate_manifest(manifest, files):
    version_of(manifest)
    if manifest.get("manifest_version") != 3:
        raise ValueError("Throughline packages require manifest_version 3")
    description = manifest.get("description")
    if not isinstance(description, str) or not description.strip() or len(description) > 132:
        raise ValueError("manifest.description must be nonempty text of at most 132 characters")
    references = list(manifest.get("icons", {}).values())
    action = manifest.get("action", {})
    if action.get("default_popup"):
        references.append(action["default_popup"])
    references.extend(action.get("default_icon", {}).values() if isinstance(action.get("default_icon"), dict) else [])
    for script in manifest.get("content_scripts", []):
        references.extend(script.get("js", []))
        references.extend(script.get("css", []))
    background = manifest.get("background", {})
    if background.get("service_worker"):
        references.append(background["service_worker"])
    references.extend(background.get("scripts", []))
    for name in references:
        path = PurePosixPath(name)
        if path.is_absolute() or ".." in path.parts or name not in files:
            raise ValueError(f"missing or unsafe manifest asset: {name}")


def source_files(root):
    # Explicit allowlist: never ship .git, tests, workflows, logs or credentials.
    files = {}
    for name in ("LICENSE", "README.md", "manifest.json", "content", "popup", "icons"):
        path = root / name
        if not path.exists():
            raise ValueError(f"missing extension source: {name}")
        if path.is_symlink():
            raise ValueError(f"symlinks cannot be packaged: {path}")
        paths = [path] if path.is_file() else sorted(path.rglob("*"))
        for item in paths:
            if item.is_symlink():
                raise ValueError(f"symlinks cannot be packaged: {item}")
            if item.is_file():
                files[item.relative_to(root).as_posix()] = item.read_bytes()
    return files


def build(root=ROOT, output=None, expected_tag=None):
    root = Path(root)
    output = Path(output) if output else root / "dist"
    files = source_files(root)
    source = json.loads(files["manifest.json"])
    version = version_of(source)
    if expected_tag is not None and expected_tag != f"v{version}":
        raise ValueError(f"release tag must be v{version}, got {expected_tag!r}")
    validate_manifest(source, files)
    output.mkdir(parents=True, exist_ok=True)
    archives = []
    for browser in ("chrome", "firefox"):
        manifest = json.loads(json.dumps(source))
        manifest.pop("browser_specific_settings", None)
        if browser == "firefox":
            manifest["browser_specific_settings"] = FIREFOX_SETTINGS
            if manifest.get("background", {}).get("service_worker"):
                manifest["background"]["scripts"] = [manifest["background"].pop("service_worker")]
        validate_manifest(manifest, files)
        payload = dict(files)
        payload["manifest.json"] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
        archive = output / f"throughline-{version}-{browser}.zip"
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as bundle:
            for name, content in sorted(payload.items()):
                entry = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
                entry.compress_type = zipfile.ZIP_DEFLATED
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                bundle.writestr(entry, content, compresslevel=9)
        archives.append(archive)
    sums = "".join(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n" for path in archives)
    (output / "SHA256SUMS").write_text(sums, encoding="utf-8")
    return archives


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    parser.add_argument("--expected-tag", help="Require the exact v<manifest.version> tag")
    args = parser.parse_args()
    try:
        for archive in build(output=args.output, expected_tag=args.expected_tag):
            print(archive)
    except (ValueError, OSError, json.JSONDecodeError) as exc:
        parser.exit(1, f"Build failed: {exc}\n")


if __name__ == "__main__":
    main()
