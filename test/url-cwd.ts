import { assert, test } from 'ubqtest'
import { pathToFileURL } from 'url'
import { Glob, globSync } from '../dist/esm/index.js'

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

test('can match files with a frozen file URL cwd option', () => {
  const fileURL = new URL('../', import.meta.url)
  for (const cwd of [fileURL, fileURL.href]) {
    const opts = Object.freeze({ cwd })
    assert.deepEqual(globSync('package.json', opts), ['package.json'])
  }
})

test('does not mutate a caller-provided file URL cwd option', () => {
  const cwd = new URL('../', import.meta.url)
  const opts = { cwd }
  assert.deepEqual(globSync('package.json', opts), ['package.json'])
  assert.equal(opts.cwd, cwd)
})
