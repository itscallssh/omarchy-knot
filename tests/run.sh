#!/bin/bash
# Runs Knot's tests: the rules and level maker under node, and the manifest
# through Omarchy's validator when it is on PATH.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
node "$here/tests/model.test.js"
if command -v omarchy-plugin-validate >/dev/null; then omarchy-plugin-validate "$here" && echo "ok - manifest validates"; fi
