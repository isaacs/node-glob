import { strict as assert } from 'node:assert'
import { join, parse, relative, resolve, sep } from 'node:path'
import { describe, test, testdir } from 'ubqtest'
import {
  glob,
  globIterate,
  globIterateSync,
  globSync,
} from '../src/index.js'

const cwd = join(
  testdir({
    a: {
      b: {
        c: {
          d: {
            f: '',
          },
        },
      },
    },
  }),
  'a',
  'b',
  'c',
)

const root = parse(cwd).root
const levels = relative(cwd, root).split(sep).filter(Boolean).length
const up = Array.from({ length: levels }, () => '..').join(sep)
const upSlash = Array.from({ length: levels }, () => '..').join('/')

describe('relative results for the filesystem root', () => {
  test('relative pattern matching root itself returns a relative path', async () => {
    const expected = levels ? up : '.'
    assert.deepEqual(globSync(upSlash, { cwd }), [expected])
    assert.deepEqual(await glob(upSlash, { cwd }), [expected])
    assert.deepEqual([...globIterateSync(upSlash, { cwd })], [expected])
    const iterated: string[] = []
    for await (const r of globIterate(upSlash, { cwd }))
      iterated.push(String(r))
    assert.deepEqual(iterated, [expected])
  })

  test('root matches with dotRelative resolve back to root', () => {
    const res = globSync(upSlash, { cwd, dotRelative: true })
    assert.deepEqual(res, [levels ? up : '.'])
    const [first] = res
    assert.ok(first)
    assert.equal(resolve(cwd, first), root)
    const posixRes = globSync(upSlash, { cwd, posix: true })
    assert.deepEqual(posixRes, [levels ? upSlash : '.'])
    const [posixFirst] = posixRes
    assert.ok(posixFirst)
    assert.equal(resolve(cwd, posixFirst), root)
  })

  test('relative pattern matching root children returns relative strings', () => {
    const names = globSync('*', { cwd: root, dot: true })
      .map(String)
      .sort()
    const pattern = `${upSlash}/*`
    const optsList = [
      { dot: true },
      { dot: true, dotRelative: true },
      { dot: true, posix: true },
    ]
    for (const opts of optsList) {
      const res = globSync(pattern, { cwd, ...opts }).map(String).sort()
      const prefix = opts.posix ? `${upSlash}/` : levels ? `${up}${sep}` : ''
      const expected = names.map(n => prefix + n).sort()
      assert.ok(res.length > 0)
      for (const r of res) {
        assert.equal(resolve(cwd, r) === root, false)
      }
      assert.deepEqual(res, expected)
    }
    // Ancestors other than root exercise the slow-path fallback when
    // their relative() path ends in '..'.
    const parentRes = globSync('../*', { cwd }).map(String)
    assert.ok(parentRes.length > 0)
  })

  test('relative results when cwd itself is the filesystem root', () => {
    const res = globSync('*', { cwd: root, dot: true }).map(String).sort()
    assert.deepEqual(res, globSync('*', { cwd: root, dot: true }).sort())
    assert.deepEqual(globSync('..', { cwd: root }), ['.'])
    assert.deepEqual(globSync('.', { cwd: root, dotRelative: true }), [
      '.',
    ])
  })
})
