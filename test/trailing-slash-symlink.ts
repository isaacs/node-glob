import { symlinkSync } from 'fs'
import { relative } from 'path'
import { assert, describe, test, testdir } from 'ubqtest'
import { glob } from '../src/index.js'

const skip = process.platform === 'win32' && 'skip on windows'

const dir = relative(
  process.cwd(),
  testdir({
    realdir: { file: 'x' },
    realfile: 'x',
  }),
)
if (!skip) {
  symlinkSync('realdir', `${dir}/dirlink`)
  symlinkSync('realfile', `${dir}/filelink`)
  symlinkSync('this-does-not-exist', `${dir}/brokenlink`)
}

const sort = (a: string[]) => a.sort((x, y) => x.localeCompare(y, 'en'))

// A trailing slash (or `/.`) matches only directories, as in bash.
// A symbolic link counts only if it points at a directory: a link to
// a file, or a broken link, is not a directory.
describe('trailing slash and symlinks', { skip }, () => {
  const cases: [string, string[]][] = [
    [`${dir}/*/`, [`${dir}/dirlink`, `${dir}/realdir`]],
    [`${dir}/*/.`, [`${dir}/dirlink`, `${dir}/realdir`]],
    [`${dir}/dirlink/`, [`${dir}/dirlink`]],
    [`${dir}/filelink/`, []],
    [`${dir}/brokenlink/`, []],
    [`${dir}/realfile/`, []],
    [`${dir}/realdir/`, [`${dir}/realdir`]],
    // without the trailing slash, all of them still match
    [
      `${dir}/*`,
      [
        `${dir}/brokenlink`,
        `${dir}/dirlink`,
        `${dir}/filelink`,
        `${dir}/realdir`,
        `${dir}/realfile`,
      ],
    ],
  ]
  for (const [pattern, expect] of cases) {
    test(pattern, async () => {
      assert.deepEqual(sort(await glob(pattern)), sort([...expect]))
      assert.deepEqual(sort(glob.globSync(pattern)), sort([...expect]))
    })
  }

  // A leading globstar does not walk into a symlinked directory,
  // but `**/` still matches the link itself, as `*/` and
  // `./**/` do. Links to a file, and broken links, do not match.
  for (const pattern of ['**/', '**/.']) {
    test(`${pattern} with cwd`, async () => {
      const expect = ['.', 'dirlink', 'realdir']
      assert.deepEqual(
        sort(await glob(pattern, { cwd: dir })),
        sort([...expect]),
      )
      assert.deepEqual(
        sort(glob.globSync(pattern, { cwd: dir })),
        sort([...expect]),
      )
    })
  }
})

// `mark` adds a slash to directory matches. A symbolic link to a
// directory is a directory match (it matches `*/`), so it gets the
// slash too; links to a file, and broken links, do not.
describe('mark and symlinks', { skip }, () => {
  const cases: [string, string[]][] = [
    [
      `${dir}/*`,
      [
        `${dir}/brokenlink`,
        `${dir}/dirlink/`,
        `${dir}/filelink`,
        `${dir}/realdir/`,
        `${dir}/realfile`,
      ],
    ],
    [`${dir}/*/`, [`${dir}/dirlink/`, `${dir}/realdir/`]],
    [`${dir}/dirlink`, [`${dir}/dirlink/`]],
    [`${dir}/filelink`, [`${dir}/filelink`]],
    [`${dir}/brokenlink`, [`${dir}/brokenlink`]],
  ]
  for (const [pattern, expect] of cases) {
    test(pattern, async () => {
      assert.deepEqual(
        sort(await glob(pattern, { mark: true })),
        sort([...expect]),
      )
      assert.deepEqual(
        sort(glob.globSync(pattern, { mark: true })),
        sort([...expect]),
      )
    })
  }
})
