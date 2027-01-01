import { assert, test } from 'ubqtest'
import { fileURLToPath } from 'url'
import { glob } from '../src/index.js'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))

test('non-string pattern is evil magic', async () => {
  const patterns = [0, null, 12, { x: 1 }, undefined, /x/, NaN]
  patterns.forEach(function (p) {
    assert.throws(function () {
      // @ts-expect-error
      glob.hasMagic(p)
    }, Error)
  })
})

test('detect magic in glob patterns', async () => {
  assert(!glob.hasMagic(['']), "no magic in ''")
  assert(!glob.hasMagic('a/b/c/'), 'no magic a/b/c/')
  assert(glob.hasMagic('a/b/**/'), 'magic in a/b/**/')
  assert(glob.hasMagic('a/b/?/'), 'magic in a/b/?/')
  assert(glob.hasMagic('a/b/+(x|y)'), 'magic in a/b/+(x|y)')
  assert(
    !glob.hasMagic('a/b/+(x|y)', { noext: true }),
    'no magic in a/b/+(x|y) noext',
  )
  assert(!glob.hasMagic('{a,b}'), 'no magic in {a,b}')
  assert(
    glob.hasMagic('{a,b}', { magicalBraces: true }),
    'magical braces are magic in {a,b}',
  )
  assert(
    !glob.hasMagic('{a,b}', { nobrace: true }),
    'no magic in {a,b} nobrace:true',
  )
  assert(
    !glob.hasMagic('{a,b}', { nobrace: true, magicalBraces: true }),
    'magical braces not magic in {a,b} nobrace:true',
  )
})

test('uses the same comment and negation rules as glob', () => {
  assert(glob.hasMagic('#*.js'), 'a leading # is part of the pattern')
  assert(glob.hasMagic('!(foo)'), 'a leading negative extglob is magic')
  assert(!glob.hasMagic('#notes.js'), 'a literal # is not magic')
  assert(!glob.hasMagic('!notes.js'), 'a literal ! is not magic')
  assert(
    !glob.hasMagic('!(foo)', { noext: true }),
    'noext disables the extglob',
  )
})

test('literal names use the same case rules as the walk', () => {
  for (const platform of ['darwin', 'win32', 'linux'] as const) {
    const opts = { platform, nocase: true }
    const g = new glob.Glob('README.md', opts)
    const magic = platform === 'linux'
    assert.equal(g.patterns[0]?.isMatcher(), magic)
    assert.equal(glob.hasMagic('README.md', opts), magic)
    assert.equal(glob.hasMagic('README.md', g), magic)
    assert.equal(
      glob.hasMagic('README.md', { platform, scurry: g.scurry }),
      magic,
    )
    assert(glob.hasMagic('*.md', opts))
  }
})
