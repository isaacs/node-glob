import { join } from 'path'
import { assert, test, testdir } from 'ubqtest'
import { pathToFileURL } from 'url'
import {
  Glob,
  glob,
  globIterate,
  globIterateSync,
  globSync,
} from '../src/index.js'

test('can use file url as cwd option', () => {
  const fileURL = pathToFileURL(process.cwd())
  const fileURLString = String(fileURL)
  const ps = new Glob('.', { cwd: process.cwd() })
  const pu = new Glob('.', { cwd: fileURL })
  const pus = new Glob('.', { cwd: fileURLString })
  assert.equal(ps.cwd, process.cwd())
  assert.equal(pu.cwd, process.cwd())
  assert.equal(pus.cwd, process.cwd())
})

for (const asString of [false, true]) {
  for (const frozen of [false, true]) {
    test(`reusable cwd options: asString=${asString}, frozen=${frozen}`, async () => {
      const fixture = testdir({ 'with space': { 'file.txt': '' } })
      const url = pathToFileURL(join(fixture, 'with space'))
      const cwd = asString ? String(url) : url
      const options = { cwd }
      if (frozen) Object.freeze(options)
      assert.deepEqual(globSync('*.txt', options), ['file.txt'])
      assert.equal(options.cwd, cwd)
      assert.deepEqual(await glob('*.txt', options), ['file.txt'])
      assert.deepEqual(
        [...globIterateSync('*.txt', options)],
        ['file.txt'],
      )
      const matches = []
      for await (const match of globIterate('*.txt', options)) {
        matches.push(match)
      }
      assert.deepEqual(matches, ['file.txt'])
      assert.deepEqual(new Glob('*.txt', options).walkSync(), ['file.txt'])
      assert.equal(options.cwd, cwd)
    })
  }
}

test('cwd can be inherited or non-enumerable', () => {
  const fixture = testdir({ 'file.txt': '' })
  for (const cwd of [fixture, pathToFileURL(fixture)]) {
    const inherited: { cwd: string | URL } = Object.create({ cwd })
    const hidden = Object.defineProperty({ cwd }, 'cwd', {
      enumerable: false,
      writable: false,
    })
    for (const options of [{ cwd }, inherited, hidden]) {
      Object.freeze(options)
      const g = new Glob('*.txt', options)
      assert.equal(g.cwd, fixture)
      assert.deepEqual(g.walkSync(), ['file.txt'])
      assert.equal(options.cwd, cwd)
    }
    assert.equal(Object.hasOwn(inherited, 'cwd'), false)
    assert.equal(Object.keys(hidden).length, 0)
  }
})
