import { assert, test, testdir } from 'ubqtest'
import { Glob } from '../src/index.js'

const cwd = testdir({ dir: { 'cafe\u0301.txt': '', 'other.txt': '' } })

test('a reused Glob keeps posix paths', async () => {
  const first = new Glob('dir/*', { cwd, posix: true })
  await first.walk()
  const next = new Glob('dir/other.txt', first)
  assert.equal(next.scurry, first.scurry)
  assert.deepEqual(next.walkSync(), ['dir/other.txt'])
})

test('a reused Glob normalizes patterns and ignores', async () => {
  const first = new Glob('dir/*', {
    cwd,
    normalize: 'NFD',
    ignore: 'dir/café*',
    posix: true,
  })
  assert.deepEqual(await new Glob('dir/*', first).walk(), [
    'dir/other.txt',
  ])
  const g = new Glob('dir/*', { cwd, normalize: 'NFD', posix: true })
  assert.deepEqual(new Glob('dir/café*', g).walkSync(), [
    'dir/cafe\u0301.txt',
  ])
})

test('a reused Glob keeps the configured brace expansion limit', () => {
  const first = new Glob('*', { cwd, braceExpandMax: 3 })
  const next = new Glob('dir/{a,b,c,d}', first)
  assert.equal(next.patterns.length, 3)
})
