// give it a pattern, and it'll be able to tell you if
// a given path should be ignored.
// Ignoring a path ignores its children if the pattern ends in /**
// Ignores are always parsed in dot:true mode

import type { MinimatchOptions } from 'minimatch'
import { escape, Minimatch } from 'minimatch'
import type { Path } from 'path-scurry'
import { bare, ownOptions } from './options.js'
import { Pattern } from './pattern.js'
import type { GlobWalkerOpts } from './walker.js'

export interface IgnoreLike {
  ignored?: (p: Path) => boolean
  childrenIgnored?: (p: Path) => boolean
  add?: (ignore: string) => void
  /**
   * True if whether a pattern matches a path depends on the path
   * being a directory, because it ends in a slash, `/.` or `/**`.
   * The walk resolves symbolic links before testing them against
   * such a pattern, so that a link counts only if it points at a
   * directory.
   */
  hasDirOnly?: boolean
}

const defaultPlatform: NodeJS.Platform =
  typeof process === 'object' &&
  process &&
  typeof process.platform === 'string'
    ? process.platform
    : 'linux'

/**
 * Class used to process ignored patterns
 */
export class Ignore implements IgnoreLike {
  relative: Minimatch[]
  relativeChildren: Minimatch[]
  absolute: Minimatch[]
  absoluteChildren: Minimatch[]
  platform: NodeJS.Platform
  mmopts: MinimatchOptions
  /**
   * The escaped glob for the directory that a pattern starting with
   * `/` is rooted at, with no trailing `/`.
   */
  slashRoot: string
  hasDirOnly = false

  /**
   * Patterns that start with `/` (but not drive letters or UNC paths
   * on Windows) start at the `root` option if it is set, or else at
   * the root of `cwd`, the same as non-ignored patterns. If `cwd` is
   * not provided, they start at `/`.
   */
  constructor(ignored: string[], opts: GlobWalkerOpts, cwd?: Path) {
    const {
      nobrace,
      nocase,
      noext,
      noglobstar,
      normalize,
      platform = defaultPlatform,
      root,
      windowsPathsNoEscape: wpne,
      allowWindowsEscape,
      braceExpandMax = 10_000,
    } = ownOptions(opts)
    this.relative = []
    this.absolute = []
    this.relativeChildren = []
    this.absoluteChildren = []
    this.platform = platform
    const windowsPathsNoEscape = !!wpne || allowWindowsEscape === false
    this.mmopts = bare({
      braceExpandMax,
      dot: true,
      nobrace,
      nocase,
      noext,
      noglobstar,
      normalize,
      optimizationLevel: 2,
      platform,
      nocomment: true,
      nonegate: true,
      windowsPathsNoEscape,
    })
    const fullRoot = cwd?.resolve(root ?? '/').fullpath() ?? '/'
    // `\` is a path separator on Windows only. On other platforms it
    // is a normal character in a file name.
    const slashRoot =
      platform === 'win32' ? fullRoot.replace(/\\/g, '/') : fullRoot
    // Escape with `\`, because the `[]` form that
    // `windowsPathsNoEscape` uses cannot write a literal `\`.
    this.slashRoot = escape(
      slashRoot.replace(/\/$/, ''),
      bare({ magicalBraces: true }),
    )
    for (const ign of ignored) this.add(ign)
  }

  add(ign: string) {
    // this is a little weird, but it gives us a clean set of optimized
    // minimatch matchers, without getting tripped up if one of them
    // ends in /** inside a brace section, and it's only inefficient at
    // the start of the walk, not along it.
    // It'd be nice if the Pattern class just had a .test() method, but
    // handling globstars is a bit of a pita, and that code already lives
    // in minimatch anyway.
    // Another way would be if maybe Minimatch could take its set/globParts
    // as an option, and then we could at least just use Pattern to test
    // for absolute-ness.
    // Yet another way, Minimatch could take an array of glob strings, and
    // a cwd option, and do the right thing.
    const mm = new Minimatch(ign, this.mmopts)
    for (let i = 0; i < mm.set.length; i++) {
      const parsed = mm.set[i]
      const globParts = mm.globParts[i]
      // ubq: not measured: minimatch gives a globParts row for each set row
      if (!parsed || !globParts) {
        throw new Error('invalid pattern object')
      }
      // strip off leading ./ portions
      // https://github.com/isaacs/node-glob/issues/570
      // A pattern of only `.` or `./` is the cwd, so that one stays.
      while (
        parsed[0] === '.' &&
        globParts[0] === '.' &&
        parsed.length > 1 &&
        parsed[1] !== ''
      ) {
        parsed.shift()
        globParts.shift()
      }
      const p = new Pattern(parsed, globParts, 0, this.platform)
      const glob =
        p.root() === '/'
          ? `${this.slashRoot}/${p.rest()?.globString() ?? ''}`
          : p.globString()
      // With `windowsPathsNoEscape`, the first parse changed each `\`
      // path separator to `/`. A `\` in this glob is always an escape.
      // The first parse expanded the braces, so a `{` that is left
      // was escaped in the pattern, as in `x\{a,b\}`, and is a
      // literal character. Expand no braces in this parse, or the
      // pattern matches `xa` and `xb` in place of `x{a,b}`.
      const m = new Minimatch(
        glob,
        bare(this.mmopts, { windowsPathsNoEscape: false, nobrace: true }),
      )
      const children = globParts[globParts.length - 1] === '**'
      const last = globParts[globParts.length - 1]
      if (last === '' || last === '.' || last === '**') {
        this.hasDirOnly = true
      }
      const absolute = p.isAbsolute()
      if (absolute) this.absolute.push(m)
      else this.relative.push(m)
      if (children) {
        if (absolute) this.absoluteChildren.push(m)
        else this.relativeChildren.push(m)
      }
    }
  }

  ignored(p: Path): boolean {
    return this.ignoredPath(
      this.relative.length ? p.relative() : '',
      this.absolute.length ? p.fullpath() : '',
      // A link counts as a directory only once its resolved target
      // is known to be one (same isDir as the walk's ignoredPath()
      // calls); unresolved links are resolved before the final
      // ignore test via hasDirOnly. Other unknown Paths are tested
      // as directories, as ignoredPath() documents.
      p.isDirectory()
        ? true
        : p.isSymbolicLink()
          ? !!p.realpathCached()?.isDirectory()
          : p.isUnknown()
            ? undefined
            : false,
    )
  }

  /**
   * The same as {@link Ignore.ignored}, for a path that has no Path
   * object.
   *
   * @param relative The string that `Path#relative()` gives for the
   * path. Only used if there are relative patterns.
   * @param fullpath The string that `Path#fullpath()` gives for the
   * path. Only used if there are absolute patterns.
   * @param isDir True if the path is a directory, or a symbolic
   * link that points at one, and false if it is known to be
   * neither. A pattern that ends in a slash or `/.` only matches
   * a directory, and a pattern that ends in `/**` matches the
   * directory itself only if it is one. Leave it undefined if
   * the type of the path is not known, and it is tested as if it
   * were a directory.
   */
  ignoredPath(
    relative: string,
    fullpath: string,
    isDir?: boolean,
  ): boolean {
    if (this.relative.length) {
      relative ||= '.'
      for (const m of this.relative) {
        if (
          m.match(relative) ||
          (isDir !== false &&
            (m.match(`${relative}/`) || m.match(`${relative}/.`)))
        ) {
          return true
        }
      }
    }
    if (this.absolute.length) {
      for (const m of this.absolute) {
        if (
          m.match(fullpath) ||
          (isDir !== false &&
            (m.match(`${fullpath}/`) || m.match(`${fullpath}/.`)))
        ) {
          return true
        }
      }
    }
    return false
  }

  childrenIgnored(p: Path): boolean {
    if (this.relativeChildren.length) {
      const relative = `${p.relative() || '.'}/`
      for (const m of this.relativeChildren) {
        if (m.match(relative)) return true
      }
    }
    if (this.absoluteChildren.length) {
      const fullpath = `${p.fullpath()}/`
      for (const m of this.absoluteChildren) {
        if (m.match(fullpath)) return true
      }
    }
    return false
  }
}
