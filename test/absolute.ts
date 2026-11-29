import { isAbsolute } from 'path'
import { assert, describe, test } from 'ubqtest'
import './00-setup.js'
import { fileURLToPath } from 'url'
import { Glob, globSync } from '../dist/esm/index.js'
import { bashResults } from './bash-results.js'

const pattern = 'a/b/**'
const __dirname = fileURLToPath(new URL('.', import.meta.url))
process.chdir(`${__dirname}/fixtures`)

const ok = (file: string) =>
  assert(isAbsolute(file), `must be absolute: ${file}`)

var marks = [true, false]
for (const mark of marks) {
  describe(`mark=${mark}`, () => {
    test('Emits absolute matches if option set', async () => {
      var g = new Glob(pattern, { absolute: true, posix: true })
      const results = await g.walk()

      assert.equal(
        results.length,
        bashResults[pattern]!.length,
        'must match all files',
      )
      for (const m of results) {
        assert(m.startsWith('/'), `starts with / ${m}`)
      }
    })

    test('returns absolute results synchronously', async () => {
      var g = new Glob(pattern, { absolute: true })
      const results = g.walkSync()

      assert.equal(
        results.length,
        bashResults[pattern]!.length,
        'must match all files',
      )
      for (const m of results) {
        ok(m)
      }
    })
  })
}

test('posix relative paths at the cwd, above it, and below it', () => {
  assert.deepEqual(
    globSync(['.', '..', 'a/b', '../fixtures/a/b/c'], {
      posix: true,
    }).sort(),
    ['.', '..', 'a/b', 'a/b/c'],
  )
})

test('entries of a root directory', () => {
  // the walk with file types gives Path objects for the same entries
  const paths = globSync('*', { cwd: '/', dot: true, withFileTypes: true })
  assert.equal(paths.length > 0, true)
  assert.deepEqual(
    globSync('*', { cwd: '/', dot: true, absolute: true, posix: true }),
    paths.map(p => p.fullpathPosix()),
  )
  assert.deepEqual(
    globSync('*', { cwd: '/', dot: true }),
    paths.map(p => p.relative()),
  )
})
