#!/usr/bin/env bash
# Copies only the workshop files to the public repo. Refuses to push unless the secret scan is clean.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd); dest="$root/../durga-wt/workshop-public"
[ -d "$dest/.git" ] || git init -q -b main "$dest"
git -C "$dest" config user.name "$(git -C "$root" config --local user.name)"
git -C "$dest" config user.email "$(git -C "$root" config --local user.email)"
case $(git -C "$dest" config user.email) in *@users.noreply.github.com) ;; *) echo "A private email would be published. Stopping."; exit 1;; esac
find "$dest" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R "$root/workshop/public/." "$dest/"
mkdir -p "$dest/workshop" "$dest/worker/src"
cp "$root"/workshop/*.mjs "$root"/workshop/*.sh "$dest/workshop/"
cp "$root"/worker/src/{jobs,bytes,films}.ts "$dest/worker/src/"
printf '{ "name": "durga-workshop", "private": true, "type": "module", "license": "MIT" }\n' > "$dest/package.json"
cd "$dest"; git add -A
git diff --cached --quiet || git commit -qm "${1:-Update workshop}

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
if command -v gitleaks >/dev/null; then gitleaks git --no-banner --redact .; else docker run --rm -v "$dest:/repo:ro" ghcr.io/gitleaks/gitleaks:v8.28.0 git --no-banner --redact /repo; fi
test -z "$(git log --format='%ae%n%ce' | grep -v '@users.noreply.github.com$' || true)"
git ls-files
