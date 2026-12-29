#!/usr/bin/env python3
import json
import os
import shutil
import stat
import sys
import zipfile
from pathlib import Path, PurePosixPath

MAX_FILES = 15000
MAX_UNCOMPRESSED = 500 * 1024 * 1024
MAX_FILE_SIZE = 100 * 1024 * 1024

def fail(message):
    raise SystemExit(message)

def safe_extract(archive, destination):
    infos = archive.infolist()
    if not infos or len(infos) > MAX_FILES:
        fail("ZIP file count is empty or exceeds the 15,000-file limit.")
    total = 0
    seen_paths = set()
    for info in infos:
        raw = info.filename.replace("\\", "/")
        rel = PurePosixPath(raw)
        normalized = rel.as_posix().rstrip("/")
        if rel.is_absolute() or any(part in ("", ".", "..") for part in rel.parts):
            fail("ZIP contains an unsafe path: " + info.filename[:180])
        if any(part.lower() in (".git", "node_modules") for part in rel.parts):
            fail("ZIP must contain pack files only; repository metadata and node_modules are not accepted.")
        if normalized in seen_paths:
            fail("ZIP contains duplicate paths: " + info.filename[:180])
        seen_paths.add(normalized)
        mode = (info.external_attr >> 16) & 0xFFFF
        if stat.S_ISLNK(mode):
            fail("ZIP symbolic links are not accepted.")
        if info.flag_bits & 0x1:
            fail("Encrypted ZIP entries are not accepted.")
        if not info.is_dir():
            if info.file_size > MAX_FILE_SIZE:
                fail("A ZIP entry exceeds the 100 MB file limit.")
            total += info.file_size
            if total > MAX_UNCOMPRESSED:
                fail("Expanded ZIP exceeds the 500 MB safety limit.")
    for info in infos:
        target = destination.joinpath(*PurePosixPath(info.filename.replace("\\", "/")).parts)
        resolved = target.resolve()
        if destination.resolve() not in resolved.parents and resolved != destination.resolve():
            fail("ZIP extraction path escaped the staging directory.")
        if info.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info, "r") as src, target.open("wb") as dst:
                shutil.copyfileobj(src, dst)

def manifest_dirs(root):
    found = []
    for path in root.rglob("manifest.json"):
        if any(part.startswith(".") for part in path.relative_to(root).parts):
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8-sig"))
            if isinstance(data, dict) and isinstance(data.get("header"), dict) and isinstance(data.get("modules"), list):
                found.append((path.parent, data))
        except Exception:
            fail("Invalid or unreadable manifest: " + str(path.relative_to(root)))
    return found

def module_types(manifest):
    return {str(item.get("type", "")).lower() for item in manifest.get("modules", []) if isinstance(item, dict)}

def version_tuple(value):
    if not isinstance(value, list) or len(value) != 3 or any(not isinstance(x, int) or x < 0 for x in value):
        return None
    return tuple(value)

def validate_and_install(zip_path, source_root):
    stage = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / ("admin-suite-import-" + os.environ.get("GITHUB_RUN_ID", "local"))
    extracted = stage / "unzipped"
    normalized = stage / "normalized"
    if stage.exists():
        shutil.rmtree(stage)
    extracted.mkdir(parents=True)
    normalized.mkdir(parents=True)
    with zipfile.ZipFile(zip_path, "r") as archive:
        bad = archive.testzip()
        if bad:
            fail("ZIP checksum test failed at: " + bad)
        safe_extract(archive, extracted)

    manifests = manifest_dirs(extracted)
    bp_candidates = [(p, m) for p, m in manifests if "script" in module_types(m) or "data" in module_types(m)]
    rp_candidates = [(p, m) for p, m in manifests if "resources" in module_types(m)]
    if len(bp_candidates) != 1 or len(rp_candidates) != 1 or len(manifests) != 2:
        fail("ZIP must contain exactly one Behavior Pack manifest and one Resource Pack manifest.")
    bp_dir, bp = bp_candidates[0]
    rp_dir, rp = rp_candidates[0]

    bp_uuid = str(bp.get("header", {}).get("uuid", "")).strip()
    rp_uuid = str(rp.get("header", {}).get("uuid", "")).strip()
    import re
    uuid_pattern = r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
    if not re.match(uuid_pattern, bp_uuid, re.I) or not re.match(uuid_pattern, rp_uuid, re.I):
        fail("BP/RP manifest header UUIDs must be valid UUID values.")
    if bp_uuid.lower() == rp_uuid.lower():
        fail("BP/RP manifest header UUIDs must be different.")

    bp_deps = {str(dep.get("uuid", "")).lower() for dep in bp.get("dependencies", []) if isinstance(dep, dict) and dep.get("uuid")}
    rp_deps = {str(dep.get("uuid", "")).lower() for dep in rp.get("dependencies", []) if isinstance(dep, dict) and dep.get("uuid")}
    if rp_uuid.lower() not in bp_deps or bp_uuid.lower() not in rp_deps:
        fail("BP and RP dependencies do not reference each other's manifest UUID.")

    bp_version = version_tuple(bp.get("header", {}).get("version"))
    rp_version = version_tuple(rp.get("header", {}).get("version"))
    if not bp_version or not rp_version or bp_version != rp_version:
        fail("BP and RP header versions must be valid and identical.")

    script_modules = []
    for module in bp.get("modules", []):
        if not isinstance(module, dict):
            continue
        if version_tuple(module.get("version")) != bp_version:
            fail("Every Behavior Pack module version must match its header version.")
        entry = module.get("entry")
        if str(module.get("type", "")).lower() == "script":
            script_modules.append(module)
        if entry:
            relative = Path(str(entry))
            if relative.is_absolute() or ".." in relative.parts:
                fail("Behavior Pack module entry contains an unsafe path.")
            if not (bp_dir / relative).is_file():
                fail("Behavior Pack module entry is missing: " + str(entry))
    for module in rp.get("modules", []):
        if not isinstance(module, dict) or version_tuple(module.get("version")) != rp_version:
            fail("Every Resource Pack module version must match its header version.")
    if not script_modules:
        fail("Behavior Pack must contain a Script API module.")
    if not any(str(module.get("entry", "")).replace("\\", "/").endswith("scripts/.core.js") for module in script_modules):
        fail("Behavior Pack must include scripts/.core.js as its Script API entry point.")

    shutil.copytree(bp_dir, normalized / "AdminSuiteBP Pro")
    shutil.copytree(rp_dir, normalized / "AdminSuiteRP Pro")

    # Never carry local-development identity or a pre-existing token into the
    # private release source. The member builder injects a fresh signed token
    # per account after compatibility selection.
    embedded_license = normalized / "AdminSuiteBP Pro" / "scripts" / "license_embedded.js"
    embedded_license.parent.mkdir(parents=True, exist_ok=True)
    embedded_license.write_text(
        "// Empty in the pinned release source. The personal builder injects a signed token per member.\\n"
        "// Local testing gamertags are never committed into distributable source.\\n"
        'export const EMBEDDED_LICENSE_TOKEN = "";\\n'
        'export const LOCAL_TEST_GAMERTAG = "";\\n',
        encoding="utf-8",
    )

    for name in ("AdminSuiteBP Pro", "AdminSuiteRP Pro"):
        target = source_root / name
        if target.exists():
            shutil.rmtree(target)
        shutil.copytree(normalized / name, target)
    shutil.rmtree(stage, ignore_errors=True)

if __name__ == "__main__":
    if len(sys.argv) != 3:
        fail("Usage: import-source-archive.py <zip-file> <source-repository-root>")
    zip_path = Path(sys.argv[1]).resolve()
    source_root = Path(sys.argv[2]).resolve()
    if not zip_path.is_file() or zip_path.stat().st_size > 50 * 1024 * 1024:
        fail("ZIP is missing or exceeds the 50 MB upload limit.")
    validate_and_install(zip_path, source_root)
    print("Validated and installed exactly one BP/RP pair.")
