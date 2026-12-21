#!/usr/bin/env bash
# Builds a clean public copy of the app (no history, no internal notes) and scans it. It never pushes.
# The durga repo's own history must stay private: its early commits carry a private email.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd); dest="$root/../durga-wt/app-public"
paths=(forge-app worker contracts shop workshop brand scripts/publish-app.sh scripts/publish-workshop.sh scripts/shots.mjs scripts/make-seed.mjs docs/submission docs/CLAIMS.md docs/screens)
[ -d "$dest/.git" ] || git init -q -b main "$dest"
git -C "$dest" config user.name "$(git -C "$root" config --local user.name)"
git -C "$dest" config user.email "$(git -C "$root" config --local user.email)"
case $(git -C "$dest" config user.email) in *@users.noreply.github.com) ;; *) echo "A private email would be published. Stopping."; exit 1;; esac
find "$dest" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
# Only committed files: nothing ignored (keys, logs, builds) can slip in.
git -C "$root" archive HEAD "${paths[@]}" | tar -x -C "$dest"
cp "$root/docs/submission/README.md" "$dest/README.md"
cp "$root/.gitignore" "$dest/.gitignore"
cat > "$dest/LICENSE" <<'L'
MIT License

Copyright (c) 2026 ifelse-codes

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
L
# Private details must not be published.
# The words are split so this script does not match itself.
if grep -rIil -e "kis""san" -e "su""man" -e "/Us""ers/" "$dest" --exclude-dir=.git; then echo "Private details found in the files above. Stopping."; exit 1; fi
cd "$dest"; git add -A
git diff --cached --quiet || git commit -qm "${1:-Durga for Jira}

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
if command -v gitleaks >/dev/null; then gitleaks git --no-banner --redact .; else docker run --rm -v "$dest:/repo:ro" ghcr.io/gitleaks/gitleaks:v8.28.0 git --no-banner --redact /repo; fi
test -z "$(git log --format='%ae%n%ce' | grep -v '@users.noreply.github.com$' || true)"
echo "Ready in $dest ($(git ls-files | wc -l | tr -d ' ') files). Not pushed."
