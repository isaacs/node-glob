#!/bin/bash
export CDPATH=
set -e

. patterns.sh

bash make-benchmark-fixture.sh
wd=$PWD

NODE=${NODE:-$(which node)}
echo $NODE
echo "node $("$NODE" -v)" >&2

# NODE_NEXT is another node program, to run fs.glob in a second
# version of node. All of the other cases run in NODE. The "types"
# cases have the withFileTypes option.
if [ -n "$NODE_NEXT" ]; then
  echo "fs.glob also in node $("$NODE_NEXT" -v)" >&2
fi

# BUN is a bun program, to run fs.glob in bun
if [ -n "$BUN" ]; then
  echo "fs.glob also in bun $("$BUN" -v)" >&2
fi

major () {
  "$1" -p 'process.versions.node.split(".")[0]'
}

mkdir -p "$wd/bench-working-dir/fixture"
cd "$wd/bench-working-dir"
cat > "$wd/bench-working-dir/package.json" <<PJ
{
  "dependencies": {
    "fast-glob": "3",
    "glob7": "npm:glob@7",
    "glob8": "npm:glob@8",
    "globby": "16",
    "tinyglobby": "0.2"
  }
}
PJ

if ! [ -d "$wd/bench-working-dir/node_modules/glob7" ] || \
    ! [ -d "$wd/bench-working-dir/node_modules/glob8" ] || \
    ! [ -d "$wd/bench-working-dir/node_modules/globby" ] || \
    ! [ -d "$wd/bench-working-dir/node_modules/tinyglobby" ]; then
  (cd "$wd/bench-working-dir" &>/dev/null; npm i --silent)
fi

tt () {
  time "$@"
}

t () {
  rm -f stderr stdout
  tt "$@" 2>stderr >stdout || (cat stderr >&2 ; exit 1 )
  echo $(cat stderr | grep real | awk -F $'\t' '{ print $2 }' || true)' '\
    $(cat stdout)
  # rm -f stderr stdout
}

# warm up the fs cache so we don't get a spurious slow first result
bash -c 'for i in **; do :; done'

cd "$wd/bench-working-dir/fixture"

for p in "${patterns[@]}"; do
  echo
  echo "--- pattern: '$p' ---"

  # if [[ "`bash --version`" =~ version\ 4 ]] || [[ "`bash --version`" =~ version\ 5 ]]; then
  #   echo -n $'bash                        \t'
  #   t bash -c 'shopt -s globstar; echo '"$p"' | wc -w'
  # fi

  # if type zsh &>/dev/null; then
  #   echo -n $'zsh                         \t'
  #   t zsh -c 'echo '"$p"' | wc -w'
  # fi

  # echo -n $'glob v7 sync             \t'
  # t "$NODE" -e '
  #   var glob=require(process.argv[1])
  #   console.log(glob.sync(process.argv[2]).length)
  # ' "$wd/bench-working-dir/node_modules/glob7" "$p"

  # echo -n $'glob v7 async            \t'
  # t "$NODE" -e '
  #   var glob=require(process.argv[1])
  #   glob(process.argv[2], (er, files) => {
  #     console.log(files.length)
  #   })' "$wd/bench-working-dir/node_modules/glob7" "$p"

  echo '~~ sync ~~'

  echo -n $'fast-glob sync           \t'
  cat > "$wd"/bench-working-dir/fast-glob-sync.cjs <<CJS
    const fg = require('fast-glob')
    console.log(fg.sync([process.argv[2]]).length)
CJS
  t "$NODE" "$wd/bench-working-dir/fast-glob-sync.cjs" "$p"

  echo -n $'globby sync              \t'
  cat > "$wd"/bench-working-dir/globby-sync.mjs <<MJS
    import { globbySync } from "globby"
    console.log(globbySync([process.argv[2]]).length)
MJS
  t "$NODE" "$wd/bench-working-dir/globby-sync.mjs" "$p"

  echo -n $'tinyglobby sync          \t'
  cat > "$wd"/bench-working-dir/tinyglobby-sync.mjs <<MJS
    import { globSync } from "tinyglobby"
    const o = { expandDirectories: false }
    console.log(globSync([process.argv[2]], o).length)
MJS
  t "$NODE" "$wd/bench-working-dir/tinyglobby-sync.mjs" "$p"

  cat > "$wd"/bench-working-dir/node-fs-glob-sync.js <<CJS
    const { globSync } = require('fs')
    console.log(globSync([process.argv[2]]).length)
CJS
  cat > "$wd"/bench-working-dir/node-fs-glob-sync-types.js <<CJS
    const { globSync } = require('fs')
    const o = { withFileTypes: true }
    console.log(globSync([process.argv[2]], o).length)
CJS
  for n in "$NODE" $NODE_NEXT; do
    if "$n" -e "require('fs').globSync || process.exit(1)"; then
      printf '%-25s\t' "fs.globSync (v$(major "$n"))"
      t "$n" "$wd/bench-working-dir/node-fs-glob-sync.js" "$p"
      printf '%-25s\t' "fs.globSync (v$(major "$n")) types"
      t "$n" "$wd/bench-working-dir/node-fs-glob-sync-types.js" "$p"
    fi
  done
  if [ -n "$BUN" ]; then
    echo -n $'fs.globSync (bun)        \t'
    t "$BUN" "$wd/bench-working-dir/node-fs-glob-sync.js" "$p"
    echo -n $'fs.globSync (bun) types  \t'
    t "$BUN" "$wd/bench-working-dir/node-fs-glob-sync-types.js" "$p"
  fi

#  echo -n $'current globSync cjs    \t'
#  cat > "$wd/bench-working-dir/sync.cjs" <<CJS
#  const {globSync} = require("$wd/dist/cjs/index-cjs.js")
#  console.log(globSync(process.argv[2]).length)
#CJS
#  t "$NODE" "$wd/bench-working-dir/sync.cjs" "$p"
#
#  echo -n $'current glob async cjs   \t'
#  cat > "$wd/bench-working-dir/async.cjs" <<CJS
#  const glob = require("$wd/dist/cjs/index-cjs.js")
#  glob(process.argv[2]).then(files => console.log(files.length))
#CJS
#  t "$NODE" "$wd/bench-working-dir/async.cjs" "$p"

#   echo -n $'glob v8 sync             \t'
#   cat > "$wd/bench-working-dir/glob-8-sync.cjs" <<CJS
#     var glob=require('glob8')
#     console.log(glob.sync(process.argv[2]).length)
# CJS
#   t "$NODE" "$wd/bench-working-dir/glob-8-sync.cjs" "$p"

  echo -n $'current globSync mjs    \t'
  cat > "$wd/bench-working-dir/sync.mjs" <<MJS
  import {globSync} from '$wd/dist/esm/index.min.js'
  console.log(globSync(process.argv[2]).length)
MJS
  t "$NODE" "$wd/bench-working-dir/sync.mjs" "$p"

  echo -n $'current globSync types   \t'
  cat > "$wd/bench-working-dir/sync-types.mjs" <<MJS
  import {globSync} from '$wd/dist/esm/index.min.js'
  const o = { withFileTypes: true }
  console.log(globSync(process.argv[2], o).length)
MJS
  t "$NODE" "$wd/bench-working-dir/sync-types.mjs" "$p"

  echo -n $'current glob iterateSync \t'
  cat > "$wd/bench-working-dir/iterate-sync.mjs" <<MJS
  import {globIterateSync} from '$wd/dist/esm/index.min.js'
  let c = 0
  for (const _ of globIterateSync(process.argv[2])) c++
  console.log(c)
MJS
  t "$NODE" "$wd/bench-working-dir/iterate-sync.mjs" "$p"

  echo '~~ async ~~'

  echo -n $'fast-glob async          \t'
  cat > "$wd"/bench-working-dir/fast-glob-async.cjs <<CJS
    const fg = require('fast-glob')
    fg([process.argv[2]]).then(r => console.log(r.length))
CJS
  t "$NODE" "$wd/bench-working-dir/fast-glob-async.cjs" "$p"

  echo -n $'globby async             \t'
  cat > "$wd"/bench-working-dir/globby-async.mjs <<MJS
    import { globby } from "globby"
    globby([process.argv[2]]).then((files) => {
      console.log(files.length)
    })
MJS
  t "$NODE" "$wd/bench-working-dir/globby-async.mjs" "$p"

  echo -n $'tinyglobby async         \t'
  cat > "$wd"/bench-working-dir/tinyglobby-async.mjs <<MJS
    import { glob } from "tinyglobby"
    const o = { expandDirectories: false }
    glob([process.argv[2]], o).then(r => console.log(r.length))
MJS
  t "$NODE" "$wd/bench-working-dir/tinyglobby-async.mjs" "$p"

  cat > "$wd"/bench-working-dir/node-fs-glob.js <<CJS
    const { glob } = require('fs')
    glob(process.argv[2], (er, results) => {
      console.log(er ? 0 : results.length)
    })
CJS
  cat > "$wd"/bench-working-dir/node-fs-glob-types.js <<CJS
    const { glob } = require('fs')
    glob(process.argv[2], { withFileTypes: true }, (er, results) => {
      console.log(er ? 0 : results.length)
    })
CJS
  for n in "$NODE" $NODE_NEXT; do
    if "$n" -e "require('fs').glob || process.exit(1)"; then
      printf '%-25s\t' "fs.glob (v$(major "$n"))"
      t "$n" "$wd/bench-working-dir/node-fs-glob.js" "$p"
      printf '%-25s\t' "fs.glob (v$(major "$n")) types"
      t "$n" "$wd/bench-working-dir/node-fs-glob-types.js" "$p"
    fi
  done
  if [ -n "$BUN" ]; then
    echo -n $'fs.glob (bun)            \t'
    t "$BUN" "$wd/bench-working-dir/node-fs-glob.js" "$p"
    echo -n $'fs.glob (bun) types      \t'
    t "$BUN" "$wd/bench-working-dir/node-fs-glob-types.js" "$p"
  fi

#   echo -n $'glob v8 async            \t'
#   cat > "$wd/bench-working-dir/glob-8-async.cjs" <<CJS
#     var glob=require('glob8')
#     glob(process.argv[2], (er, results) =>
#       console.log(results.length)
#     )
# CJS
#   t "$NODE" "$wd/bench-working-dir/glob-8-async.cjs" "$p"

  echo -n $'current glob async mjs   \t'
  cat > "$wd/bench-working-dir/async.mjs" <<MJS
  import { glob } from '$wd/dist/esm/index.min.js'
  glob(process.argv[2]).then(files => console.log(files.length))
MJS
  t "$NODE" "$wd/bench-working-dir/async.mjs" "$p"

  echo -n $'current glob async types \t'
  cat > "$wd/bench-working-dir/async-types.mjs" <<MJS
  import { glob } from '$wd/dist/esm/index.min.js'
  const o = { withFileTypes: true }
  glob(process.argv[2], o).then(files => console.log(files.length))
MJS
  t "$NODE" "$wd/bench-working-dir/async-types.mjs" "$p"

  echo -n $'current glob iterate     \t'
  cat > "$wd/bench-working-dir/iterate.mjs" <<MJS
  import {globIterate} from '$wd/dist/esm/index.min.js'
  let c = 0
  for await (const _ of globIterate(process.argv[2])) c++
  console.log(c)
MJS
  t "$NODE" "$wd/bench-working-dir/iterate.mjs" "$p"

  # echo -n $'current glob sync cjs -e \t'
  # t "$NODE" -e '
  # console.log(require(process.argv[1]).sync(process.argv[2]).length)
  # ' "$wd/dist/cjs/index-cjs.js" "$p"

  # echo -n $'current glob async cjs -e\t'
  # t "$NODE" -e '
  # require(process.argv[1])(process.argv[2]).then((files) => console.log(files.length))
  # ' "$wd/dist/cjs/index-cjs.js" "$p"

done
