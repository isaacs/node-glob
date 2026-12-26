import { symlinkSync } from 'fs'
import { assert, describe, test, testdir } from 'ubqtest'
import { PathScurry } from 'path-scurry'
import { glob, globSync, Ignore } from '../src/index.js'

const skip = process.platform === 'win32' && 'skip on windows'

const cwd = testdir({
  realdir: { file: 'x' },
  realfile: 'x',
})
if (!skip) {
  symlinkSync('realdir', `${cwd}/dirlink`)
  symlinkSync('realfile', `${cwd}/filelink`)
  symlinkSync('this-does-not-exist', `${cwd}/brokenlink`)
}

const sort = (a: string[]) => a.sort((x, y) => x.localeCompare(y, 'en'))
const all = ['brokenlink', 'dirlink', 'filelink', 'realdir', 'realfile']

// An ignore pattern with a trailing slash (or `/.`) matches only
// directories, the same as a glob pattern with a trailing slash.
// A symbolic link counts only if it points at a directory.
describe('ignore patterns with a trailing slash', { skip }, () => {
  const cases: [string, string[]][] = [
    ['*/', ['brokenlink', 'filelink', 'realfile']],
    ['*/.', ['brokenlink', 'filelink', 'realfile']],
    ['realdir/', ['brokenlink', 'dirlink', 'filelink', 'realfile']],
    ['realdir/.', ['brokenlink', 'dirlink', 'filelink', 'realfile']],
    ['dirlink/', ['brokenlink', 'filelink', 'realdir', 'realfile']],
    ['realfile/', all],
    ['realfile/.', all],
    ['filelink/', all],
    ['brokenlink/', all],
    // a trailing globstar matches the directory itself, not a file
    ['realdir/**', ['brokenlink', 'dirlink', 'filelink', 'realfile']],
    ['realfile/**', all],
    // without the trailing slash, all of them still match
    ['realfile', ['brokenlink', 'dirlink', 'filelink', 'realdir']],
  ]
  // a literal pattern finds the path before its type is known
  const literal: [string, string, string[]][] = [
    ['realfile', 'realfile/', ['realfile']],
    ['filelink', 'filelink/', ['filelink']],
    ['brokenlink', 'brokenlink/', ['brokenlink']],
    ['realdir', 'realdir/', []],
    ['dirlink', 'dirlink/', []],
  ]
  for (const [pattern, ignore, expect] of literal) {
    test(`${pattern} ignore: ${ignore}`, async () => {
      const opts = { cwd, ignore }
      assert.deepEqual(sort(await glob(pattern, opts)), sort([...expect]))
      assert.deepEqual(sort(globSync(pattern, opts)), sort([...expect]))
    })
  }
  test('Ignore#ignored with a resolved link', () => {
    const scurry = new PathScurry(cwd)
    const ign = new Ignore(['dirlink/', 'filelink/'], {}, scurry.cwd)
    const dirlink = scurry.cwd.resolve('dirlink')
    dirlink.lstatSync()
    dirlink.realpathSync()?.lstatSync()
    assert.equal(ign.ignored(dirlink), true)
    const filelink = scurry.cwd.resolve('filelink')
    filelink.lstatSync()
    filelink.realpathSync()?.lstatSync()
    assert.equal(ign.ignored(filelink), false)
  })
  for (const [ignore, expect] of cases) {
    test(`ignore: ${ignore}`, async () => {
      const opts = { cwd, ignore }
      assert.deepEqual(sort(await glob('*', opts)), sort([...expect]))
      assert.deepEqual(sort(globSync('*', opts)), sort([...expect]))
    })
  }
})
