import { resolve } from 'path'
import { assert, test } from 'ubqtest'
import './00-setup.js'
import { fileURLToPath } from 'url'
import { glob, globSync } from '../src/index.js'

// The walk does not keep the paths that it has seen when the patterns
// can not match the same path two times, so test that many kinds of
// patterns give each path one time, in a tree that has a symlink cycle.
const __dirname = fileURLToPath(new URL('.', import.meta.url))
const cwd = resolve(__dirname, 'fixtures')

const parts = ['**', '*', 'a', 'b', '[abc]', 'symlink']
const patterns: string[] = []
for (const a of parts) {
  patterns.push(a)
  for (const b of parts) {
    patterns.push(`${a}/${b}`)
    for (const c of parts) {
      patterns.push(`${a}/${b}/${c}`, `a/${a}/${b}/${c}`)
    }
  }
}

const optionSets = [{}, { follow: true }, { dot: true, nodir: true }]

const dupes = (results: string[]) =>
  results.filter((r, i) => results.indexOf(r) !== i)

// With follow, the walk goes around the symlink cycle until a file
// system call fails. The sync and async walks make different calls,
// and the calls do not all fail at the same depth on all systems, so
// only compare the paths that are well short of that depth.
const maxParts = 30
const shallow = (results: string[]) =>
  results.filter(r => r.split(/[\\/]/).length <= maxParts).sort()

// each test does about 2,400 walks, which takes more than the default
// time limit on a slow machine
const timeout = 30_000

for (const options of optionSets) {
  const name = `no duplicate results ${JSON.stringify(options)}`
  test(name, { timeout }, async () => {
    const opt = { cwd, ...options }
    for (const [i, p] of patterns.entries()) {
      const sync = globSync(p, opt)
      assert.deepEqual(dupes(sync), [], `sync ${p}`)
      const async = await glob(p, opt)
      assert.deepEqual(dupes(async), [], `async ${p}`)
      assert.deepEqual(shallow(async), shallow(sync), `same results ${p}`)
      // more than one pattern, with the same prefix and with others
      const next = patterns[(i * 7 + 1) % patterns.length] as string
      for (const set of [
        [p, next],
        [`a/${p}`, `a/${next}`],
        [`a/${p}`, `a/b/${next}`],
      ]) {
        assert.deepEqual(dupes(globSync(set, opt)), [], set.join(' '))
      }
    }
  })
}
