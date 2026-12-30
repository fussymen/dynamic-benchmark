"""Build one read-only observation, then publish only validated totals on an isolated ref."""
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import automatic as feed

OWNER = "fussymen/dynamic-benchmark"
REMOTE = "https://github.com/" + OWNER + ".git"
REF = "refs/heads/public-intake-v1"
FILES = ("latest.json", "previous.json")


def git(folder, *args, data=None):
    return subprocess.run(["git", *args], input=data, stdout=subprocess.PIPE, cwd=folder,
                          check=True, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}).stdout


def read_head(folder, remote):
    git(folder, "init", "--bare", "--quiet")
    try:
        git(folder, "ls-remote", "--exit-code", "--heads", remote, REF)
    except subprocess.CalledProcessError as exc:
        if exc.returncode == 2:  # successful query, no matching branch yet
            return "new", None
        raise
    git(folder, "fetch", "--quiet", "--no-tags", "--depth=1", remote, REF)
    head = git(folder, "rev-parse", "FETCH_HEAD").decode().strip()
    tree = git(folder, "ls-tree", head).decode().splitlines()
    feed.require(len(tree) == 2 and all(line.startswith("100644 blob ") for line in tree))
    feed.require(tuple(line.split("\t")[-1] for line in tree) == FILES)
    for name in FILES:
        feed.require(int(git(folder, "cat-file", "-s", head + ":" + name)) <= feed.MAX_BYTES)
    current = git(folder, "show", head + ":latest.json")
    feed.decode(current, int(time.time()))
    return head, current


def publish(folder, remote, parent, raw):
    now = int(time.time())
    fresh = feed.decode(raw, now)
    head, current = read_head(folder, remote)
    feed.require(head == parent)
    if current == raw:
        return False
    backup = current or raw
    if current:
        old = feed.decode(current, now)
        feed.require(fresh["asOf"] >= old["asOf"] and fresh["slots"][-1]["batch"] >= old["slots"][-1]["batch"])
        if fresh["conflicts"] or not feed.latest(old):
            # Never offer a superseded, contested batch as a backup.
            backup = raw
    entries = []
    for name, content in zip(FILES, (raw, backup)):
        blob = git(folder, "hash-object", "-w", "--stdin", data=content).strip()
        entries.append(b"100644 blob " + blob + b"\t" + name.encode() + b"\n")
    tree = git(folder, "mktree", data=b"".join(entries)).decode().strip()
    parents = [] if parent == "new" else ["-p", parent]
    commit = git(folder, "-c", "user.name=github-actions[bot]", "-c",
                 "user.email=41898282+github-actions[bot]@users.noreply.github.com",
                 "commit-tree", tree, *parents, "-m", "Update public GDELT counts").decode().strip()
    # No force, no tag, no source branch. A concurrent writer makes the push fail.
    auth = ["-c", "credential.helper=", "-c", "credential.https://github.com.helper=!gh auth git-credential"]
    git(folder, *auth, "push", "--quiet", remote, commit + ":" + REF)
    return True


def main(action):
    with tempfile.TemporaryDirectory() as folder:
        if action == "collect":
            head, old = read_head(folder, REMOTE)
            raw = feed.collect(old)
            if raw is None:
                print("No material change or source backoff. No push.")
                return
            data = feed.decode(raw, int(time.time()))
            pairs = [s["batch"] for s in data["slots"] if feed.complete(s)]
            print("GDELT status", data["status"], "complete batches", *pairs,
                  "conflicts", len(data["conflicts"]))
            # The canonical allowlist excludes CR/LF in values and arbitrary strings.
            with Path(os.environ["GITHUB_OUTPUT"]).open("ab") as target:
                target.write(b"base=" + head.encode() + b"\nwindow=" + raw)
        elif action == "publish":
            feed.require(os.environ.get("GITHUB_ACTIONS") == "true" and
                         os.environ.get("GITHUB_REPOSITORY") == OWNER and
                         os.environ.get("GITHUB_EVENT_NAME") in ("schedule", "workflow_dispatch") and
                         os.environ.get("GITHUB_REF") == "refs/heads/main")
            raw = os.environ["WINDOW"].encode("ascii") + b"\n"
            publish(folder, REMOTE, os.environ["BASE"], raw)
        else:
            raise ValueError("expected collect or publish")


if __name__ == "__main__":
    main(sys.argv[1])
