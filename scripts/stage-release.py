"""Stage only a verified same-repository draft for the version in apps/desktop/package.json.
No credentials are stored or printed, no tag overwrite, no publication, no destructive cleanup.
"""
import ast
import base64
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

import yaml  # available on hosted Ubuntu; missing parser is a hard failure.

REPO = "nvndy27/ghost-bot"
ROOT = Path.cwd()
VERSION = json.loads((ROOT / "apps/desktop/package.json").read_text(encoding="utf-8"))["version"]
TAG = "v" + VERSION
BASE = "b401552d8cebc1877bf0a98915d890e370ae41eb"
WIN = f"GhostBot-Windows-{VERSION}-x64-Setup.exe"
RPM = f"ghost-bot-v02-dev-{VERSION}-1.x86_64.rpm"
IMAGE = f"GhostBot-v02-development-{VERSION}-x86_64.AppImage"
ASSETS = [WIN, WIN + ".blockmap", "latest.yml", RPM, IMAGE, "latest-linux.yml"]


def require(condition, error):
    if not condition:
        raise RuntimeError(error)


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True).strip()


def api(path):
    return json.loads(gh("api", "repos/" + REPO + "/" + path))


def pages(path):
    return json.loads(gh("api", "repos/" + REPO + "/" + path, "--paginate", "--slurp"))


def digest(path, algorithm="sha256"):
    h = hashlib.new(algorithm)
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h


def entries(folder, expected):
    found = {p.name for p in folder.iterdir()}
    require(found == set(expected), f"Unexpected files in {folder.name}: {sorted(found)}")
    for p in folder.iterdir():
        require(p.is_file() and not p.is_symlink() and p.stat().st_size > 0, f"Unsafe/empty artifact member {p.name}")


def json_file(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require_current_main(sha):
    require(api("git/ref/heads/main")["object"]["sha"] == sha, "main moved; refusing to stage stale release")


def require_no_release():
    refs = api("git/matching-refs/tags/" + TAG)
    require(not any(r["ref"] == "refs/tags/" + TAG for r in refs), "Tag already exists, stop")
    release_pages = pages("releases?per_page=100")
    require(not any(r["tag_name"] == TAG for page in release_pages for r in page), "Release or draft already exists, stop")


def successful_run(run_id, sha, workflow_id, expected_jobs):
    run = api("actions/runs/" + run_id)
    require(str(run["id"]) == run_id and run["head_sha"] == sha and run["head_branch"] == "main"
            and run["repository"]["full_name"] == REPO and run["head_repository"]["full_name"] == REPO
            and run["workflow_id"] == workflow_id and run["event"] == "workflow_dispatch"
            and run["status"] == "completed" and run["conclusion"] == "success", f"Run {run_id} not an exact successful workflow_dispatch")
    # A re-run can leave prior attempt artifacts. Require a fresh complete run.
    require(run["run_attempt"] == 1, f"Run {run_id} is a re-run; use a fresh exact dispatch")
    jobs = [job for page in pages(f"actions/runs/{run_id}/jobs?per_page=100") for job in page["jobs"]]
    actual = {job["name"]: job for job in jobs}
    require(len(actual) == len(jobs), f"Duplicate jobs in {run_id}")
    require({name for name, job in actual.items() if job["conclusion"] == "success"} == set(expected_jobs), f"Unexpected successful job set in {run_id}")
    for name, steps in expected_jobs.items():
        job = actual[name]
        require(job["head_sha"] == sha and job["status"] == "completed", f"Job {name} wrong SHA/state")
        results = {step["name"]: step["conclusion"] for step in job["steps"]}
        for step in steps:
            require(results.get(step) == "success", f"Required step {step} missing/failed in {run_id}")
    require(all(job["conclusion"] in ("success", "skipped") for job in jobs), f"Failed job in {run_id}")
    return run


def artifact(run, name, dest):
    matches = [a for page in pages(f"actions/runs/{run['id']}/artifacts?per_page=100")
               for a in page["artifacts"] if a["name"] == name]
    require(len(matches) == 1, f"Missing or duplicate exact artifact {name}")
    a = matches[0]
    require(not a["expired"] and a["workflow_run"]["id"] == run["id"]
            and a["workflow_run"]["head_sha"] == run["head_sha"]
            and a["created_at"] >= run["run_started_at"] and a["size_in_bytes"] > 0,
            f"Wrong artifact provenance {name}")
    dest.mkdir()
    subprocess.run(["gh", "run", "download", str(run["id"]), "--repo", REPO, "--name", name, "--dir", str(dest)], check=True)
    return dest


def png(path):
    with path.open("rb") as f:
        header = f.read(24)
    require(header[:8] == b"\x89PNG\r\n\x1a\n" and header[12:16] == b"IHDR", f"Invalid PNG {path.name}")
    return struct.unpack(">II", header[16:24])


def feature_photos():
    """The screenshots ci.yml requires, read from its own list so the two cannot drift apart."""
    text = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    rows = re.findall(r"^          expected = (\{.*\})$", text, re.M)
    require(len(rows) == 1, "Couldn't read the screenshot list in ci.yml")
    expected = ast.literal_eval(rows[0])
    require(list(expected)[:6] == ["A1", "A2", "A3", "A4", "A5", "A6"] and all(expected.values()), "Screenshot list lost a feature")
    return expected


def verify_feature_photos(folder, sha):
    expected = feature_photos()
    entries(folder, [f"{f}-manifest.json" for f in expected] + [name for names in expected.values() for name in names])
    for feature, names in expected.items():
        manifest = json_file(folder / f"{feature}-manifest.json")
        require(manifest["tested_sha"] == sha and manifest["feature_head"] == sha and manifest["feature"] == feature,
                "Manifest SHA/feature mismatch")
        images = {}
        for name in names:
            m = re.search(r"-(\d+)x(\d+)-(dark|light)\.png$", name)
            require(m is not None, f"Unexpected image name {name}")
            images[name] = (int(m[1]), int(m[2]), m[3])
        reported = {i["file"]: (i["width"], i["height"], i["theme"]) for i in manifest["images"]}
        require(reported == images and len(manifest["images"]) == len(images), "Wrong image list")
        for name, (width, height, _) in images.items():
            require(png(folder / name) == (width, height), f"PNG dimensions wrong: {name}")


def verify_upgrade(folder, sha, packaged_file, windows):
    entries(folder, ["upgrade-0257.json", "upgrade-launch-1.png", "upgrade-launch-2.png"])
    data = json_file(folder / "upgrade-0257.json")
    require(data["ok"] is True and data["testedSource"] == sha and data["appVersion"] == VERSION
            and data["baseline"] == BASE and data["baselineVersion"] == "0.2.57"
            and data["versions"] == list(range(1, 19))
            and data["oldMessagesPreserved"] == 3 and data["oldSessionsPreserved"] == 2
            and data["oldGroupTurnsPreserved"] == 1 and data["nativeMockLaunches"] == 2
            and data["settingsPreserved"] and data["localSearchBackfill"] and data["chromiumSandbox"]
            and data["assistantPersisted"] and data["newMockChatPersisted"]
            and data["newUserId"] and data["newAssistantId"] and data["newUserId"] != data["newAssistantId"],
            "Installed upgrade evidence failed")
    key = "installerSha256" if windows else "executableSha256"
    require(data[key] == digest(packaged_file).hexdigest(), "Installed upgrade package digest mismatch")
    for name in ("upgrade-launch-1.png", "upgrade-launch-2.png"):
        require(all(n > 0 for n in png(folder / name)), "Invalid upgrade screenshot")


def verify_ci_sums(folder, names):
    lines = (folder/"SHA256SUMS.release.txt").read_text(encoding="ascii").splitlines()
    require(len(lines) == len(names), "Wrong package checksum manifest length")
    found = {}
    for line in lines:
        m = re.fullmatch(r"([0-9a-f]{64})  ([A-Za-z0-9._-]+)", line)
        require(m is not None and m.group(2) not in found, "Invalid or duplicate CI checksum entry")
        found[m.group(2)] = m.group(1)
    require(set(found) == set(names), "Wrong CI package checksum names")
    for name in names:
        require(digest(folder/name).hexdigest() == found[name], f"CI package checksum mismatch: {name}")


def verify_feed(feed_path, payload):
    feed = yaml.safe_load(feed_path.read_text(encoding="utf-8"))
    h = base64.b64encode(digest(payload, "sha512").digest()).decode("ascii")
    require(isinstance(feed, dict) and str(feed.get("version")) == VERSION and feed.get("path") == payload.name
            and feed.get("sha512") == h, f"Release feed mismatch {feed_path.name}")
    require(isinstance(feed.get("files"), list) and len(feed["files"]) == 1, f"Unexpected file list {feed_path.name}")
    row = feed["files"][0]
    require(row.get("url") == payload.name and row.get("size") == payload.stat().st_size and row.get("sha512") == h,
            "Payload size/hash/path mismatch")


def main():
    features = "".join(feature_photos())
    sha = os.environ["RELEASE_SHA"]
    require(os.environ.get("CONFIRM_DRAFT") == f"STAGE {TAG} DRAFT", "Missing exact draft staging confirmation")
    require(os.environ.get("GITHUB_REPOSITORY") == REPO and os.environ.get("GITHUB_REF") == "refs/heads/main"
            and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and os.environ.get("GITHUB_ACTIONS") == "true" and re.fullmatch(r"[0-9a-f]{40}", sha)
            and os.environ.get("GITHUB_SHA") == sha
            and subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() == sha, "Refuse unexpected execution or checkout")
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", VERSION), "Wrong release version")
    require_current_main(sha)
    require_no_release()
    run_ids = [os.environ[key] for key in ["LINUX_RUN", "WINDOWS_RUN", "PACKAGES_RUN"]]
    require(len(set(run_ids)) == 3 and all(re.fullmatch(r"[1-9][0-9]*", i) for i in run_ids), "Require three distinct numeric workflow run IDs")
    workflow_id = api("actions/workflows/ci.yml")["id"]
    linux = successful_run(run_ids[0], sha, workflow_id, {"offline": ["Prepare isolated Linux test prerequisites", "Run pnpm install --frozen-lockfile", "Run pnpm lint", "Run pnpm typecheck", "Build desktop and worker fixtures", "Root offline tests", "Workspace offline tests", "Verify actual desktop fixture screenshot manifest", f"Publish desktop fixture screenshots ({features})"]})
    windows = successful_run(run_ids[1], sha, workflow_id, {"windows": ["Run pnpm install --frozen-lockfile", "Build unsigned per-user installer", "Verify the installer and the installed app", "Publish Windows installed upgrade proof (not a release asset)", "Keep tested installer as a workflow artifact (no release)"], "windows-daemon": ["Run pnpm install --frozen-lockfile", "Run node --test --test-timeout=120000 tests/windows-daemon.test.ts tests/handoff-daemon.test.ts tests/workspace-states.test.ts tests/agent-panes.test.ts"]})
    packages = successful_run(run_ids[2], sha, workflow_id, {"linux-packages": ["Run pnpm install --frozen-lockfile", "Run pnpm package:appimage", "Run pnpm package:rpm", "Install the RPM on Fedora and load its native libraries", "Verify packaged AppImage upgrades a synthetic 0.2.57 database", "Publish Linux installed upgrade proof (not a release asset)", "Hash exact packaged Linux artifacts"]})
    with tempfile.TemporaryDirectory(prefix="ghost-stage-release-") as tmp:
        stage = Path(tmp)
        photos = artifact(linux, f"ghost-bot-ui-{features}-{sha}", stage/"photos")
        wd = artifact(windows, "ghost-bot-windows-x64", stage/"windows")
        ld = artifact(packages, "ghost-bot-linux-x64", stage/"linux")
        wu = artifact(windows, f"upgrade-windows-{sha}", stage/"windows-upgrade")
        lu = artifact(packages, f"upgrade-linux-{sha}", stage/"linux-upgrade")
        verify_feature_photos(photos, sha)
        entries(wd, [WIN, WIN+".blockmap", "latest.yml", "SHA256SUMS.txt", "SHA256SUMS.release.txt"])
        entries(ld, [RPM, IMAGE, "latest-linux.yml", "SHA256SUMS.release.txt"])
        verify_ci_sums(wd, ASSETS[:3])
        verify_ci_sums(ld, ASSETS[3:])
        expected_installer_hash = digest(wd / WIN).hexdigest()
        require((wd/"SHA256SUMS.txt").read_text(encoding="ascii").strip().lower() ==
                f"{expected_installer_hash}  {WIN.lower()}", "Original Windows installer checksum mismatch")
        verify_upgrade(wu, sha, wd/WIN, True)
        verify_upgrade(lu, sha, ld/IMAGE, False)
        verify_feed(wd/"latest.yml", wd/WIN)
        verify_feed(ld/"latest-linux.yml", ld/RPM)
        out = stage/"assets"; out.mkdir()
        for name in ASSETS:
            shutil.copy2((wd if name in ASSETS[:3] else ld)/name, out/name)
        sums = {name: digest(out/name).hexdigest() for name in ASSETS}
        (out/"SHA256SUMS").write_text("".join(f"{sums[name]}  {name}\n" for name in ASSETS), encoding="ascii")
        subprocess.run(["sha256sum", "--check", "--strict", "SHA256SUMS"], cwd=out, check=True)
        expected = {name: (out/name).stat().st_size for name in ASSETS+["SHA256SUMS"]}
        sums["SHA256SUMS"] = digest(out/"SHA256SUMS").hexdigest()
        changelog = (ROOT/"CHANGELOG.md").read_text(encoding="utf-8")
        match = re.search(rf"^## {re.escape(VERSION)}\s*\n(.*?)(?=^## |\Z)", changelog, re.S|re.M)
        require(match is not None and bool(match.group(1).strip()), "Missing release-specific changelog")
        notes = stage/"notes.md"
        notes.write_text(match.group(1).strip()+f"\n\nExact source: `{sha}`. CI: Linux {run_ids[0]}, Windows {run_ids[1]}, packages {run_ids[2]}. Installed {VERSION} mock migration validated against a synthetic exact 0.2.57 database. Linux hosted native terminal scope remains platform-limited; Windows installed terminal smoke passed. Back up Ghost Bot data before updating.\n", encoding="utf-8")
        require_current_main(sha)
        require_no_release()
        url = gh("release", "create", TAG, "--repo", REPO, "--target", sha, "--draft", "--prerelease", "--latest=false", "--title", TAG, "--notes-file", str(notes), *[str(out/name) for name in ASSETS+["SHA256SUMS"]])
        # Do not publish or recover a partially populated draft automatically.
        releases = [r for page in pages("releases?per_page=100") for r in page if r["tag_name"] == TAG]
        require(len(releases) == 1, "Couldn't verify unique draft; stop")
        draft = api(f"releases/{releases[0]['id']}")
        require(draft["draft"] is True and draft["prerelease"] is True and draft["target_commitish"] == sha, "Draft state or target mismatch")
        refs=api("git/matching-refs/tags/" + TAG)
        exact=[r for r in refs if r["ref"] == "refs/tags/" + TAG]
        require(not exact or len(exact)==1 and exact[0]["object"]["type"]=="commit" and exact[0]["object"]["sha"]==sha, "Draft tag exists at wrong target")
        assets = {a["name"]: a for a in draft["assets"]}
        require(len(assets) == len(draft["assets"]) and set(assets) == set(expected), "Draft asset inventory mismatch")
        for name, size in expected.items():
            require(assets[name]["state"] == "uploaded" and assets[name]["size"] == size and assets[name].get("digest") == "sha256:"+sums[name], f"Draft asset digest/size mismatch: {name}")
        print(f"Verified draft only: {url} target {sha}")
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            summary.write(f"Draft only: {url}\n\nExact source `{sha}`, Linux/Windows/packages runs {', '.join(run_ids)}.\n\n")
            summary.write((out/"SHA256SUMS").read_text(encoding="ascii"))


if __name__ == "__main__":
    main()
