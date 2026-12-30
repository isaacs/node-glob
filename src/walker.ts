/**
 * Single-use utility class to provide functionality to the
 * {@link glob!Glob | Glob} methods.
 *
 * @module
 */
import type { Form } from 'minimatch'
import { escape } from 'minimatch'
import type { DirEntries, Path } from 'path-scurry'
import { ITERATE_BUFFER } from 'path-scurry'
import type { IgnoreLike } from './ignore.js'
import { Ignore } from './ignore.js'

// XXX can we somehow make it so that it NEVER processes a given path more than
// once, enough that the match set tracking is no longer needed?  that'd speed
// things up a lot.  Or maybe bring back nounique, and skip it in that case?

// a single minimatch set entry with 1 or more parts
import type { Pattern } from './pattern.js'
import { HasWalkedCache, MatchRecord, Processor } from './processor.js'

const { ABSOLUTE, IF_DIR } = MatchRecord

export interface GlobWalkerOpts {
  absolute?: boolean
  allowWindowsEscape?: boolean
  braceExpandMax?: number
  cwd?: string | URL
  dot?: boolean
  dotRelative?: boolean
  follow?: boolean
  ignore?: string | string[] | IgnoreLike | ReadonlyArray<string>
  mark?: boolean
  matchBase?: boolean
  // Note: maxDepth here means "maximum actual Path.depth()",
  // not "maximum depth beyond cwd"
  maxDepth?: number
  nobrace?: boolean
  nocase?: boolean
  nodir?: boolean
  noext?: boolean
  noglobstar?: boolean
  normalize?: boolean | Form
  platform?: NodeJS.Platform
  posix?: boolean
  realpath?: boolean
  root?: string
  stat?: boolean
  signal?: AbortSignal
  windowsPathsNoEscape?: boolean
  withFileTypes?: boolean
  includeChildMatches?: boolean
}

export type GWOFileTypesTrue = GlobWalkerOpts & {
  withFileTypes: true
}
export type GWOFileTypesFalse = GlobWalkerOpts & {
  withFileTypes: false
}
export type GWOFileTypesUnset = GlobWalkerOpts & {
  withFileTypes?: undefined
}

export type Result<O extends GlobWalkerOpts> = O extends GWOFileTypesTrue
  ? Path
  : O extends GWOFileTypesFalse
    ? string
    : O extends GWOFileTypesUnset
      ? string
      : Path | string

export type Matches<O extends GlobWalkerOpts> = O extends GWOFileTypesTrue
  ? Path[]
  : O extends GWOFileTypesFalse
    ? string[]
    : O extends GWOFileTypesUnset
      ? string[]
      : (Path | string)[]

const makeIgnore = (
  ignore: string | string[] | IgnoreLike | ReadonlyArray<string>,
  opts: GlobWalkerOpts,
  cwd: Path,
): IgnoreLike =>
  typeof ignore === 'string'
    ? new Ignore([ignore], opts, cwd)
    : Array.isArray(ignore)
      ? new Ignore(ignore, opts, cwd)
      : (ignore as IgnoreLike)

// True if a walk of the patterns does not have to keep the paths that
// it has seen, because it adds each Path no more than one time.
//
// In such a walk, each step only reads the directory that it starts
// at, so each directory is read one time. That is true when each
// portion is `**` or has magic. A string portion can start a step at a
// directory that another step also reads. But the patterns can all
// start with the same string portions, because then the first step
// takes all of them to the same directory.
//
// All matches are then entries of a directory that was read, except
// that a pattern that ends in `**` also matches the directory that a
// step starts at. The walk does not add that match if the directory
// was a match when its parent was read.
const matchEachPathOnce = (patterns: Pattern[]): boolean => {
  let prefix: string | undefined
  for (const pattern of patterns) {
    let p: Pattern | null = pattern
    let pre = ''
    for (; p?.isString(); p = p.rest()) pre += `${p.globString()}\n`
    if (!p || (prefix !== undefined && pre !== prefix)) return false
    prefix = pre
    for (; p; p = p.rest()) {
      if (p.isString()) return false
    }
  }
  return true
}

type Waiting<T> = {
  resolve: (r: IteratorResult<T, undefined>) => void
  reject: (er: unknown) => void
}

const DONE: IteratorReturnResult<undefined> = {
  value: undefined,
  done: true,
}

/**
 * Walks the file system for the matches of a set of patterns.
 *
 * Use each object for one call to one of {@link GlobWalker.walk},
 * {@link GlobWalker.walkSync}, {@link GlobWalker.iterate}, or
 * {@link GlobWalker.iterateSync}.
 */
export class GlobWalker<O extends GlobWalkerOpts = GlobWalkerOpts> {
  path: Path
  patterns: Pattern[]
  opts: O
  /**
   * The paths that are in the results, if the patterns can match the
   * same path more than one time. It stays empty if they can not.
   */
  seen: Set<Path> = new Set<Path>()
  // each Path is only added once, so the results do not need to be
  // deduped
  matches: Result<O>[] = []
  // false if the patterns can not match the same path two times
  #dedupe: boolean
  // true if the walk can make the result for a directory entry from
  // its name and type, with no Path object
  #strings: boolean
  #ignore?: IgnoreLike
  // The ignore object, if the walk can test a directory entry with
  // Ignore#ignoredPath(), with no Path object.
  #ignoreStrings?: Ignore
  // Matches whose children are excluded because includeChildMatches
  // is false, but that no ignore pattern can name: with
  // windowsPathsNoEscape, a `\` in a pattern is a path separator, so
  // a pattern can not have a literal `\` in a path portion.
  #noChildren?: Set<Path>
  #sep: '\\' | '/'
  signal?: AbortSignal
  maxDepth: number
  includeChildMatches: boolean

  // the directory of the last relative match, and the string to put
  // before the name of an entry in it, if that gives its relative path
  #relParent?: Path
  #relPrefix?: string
  // the directory of the last absolute match of a directory entry, and
  // the string to put before the name of an entry in it
  #absParent?: Path
  #absPrefix = ''

  // an iterator gives matches[#taken] next
  #taken = 0
  // The walk steps that have not started. Step i is #targets[i],
  // #patterns[i], and #processors[i]. #matched[i] is true if the walk
  // does not dedupe, and the target was a match when its parent was
  // read.
  #targets: Path[] = []
  #patterns: Pattern[][] = []
  #processors: Processor[] = []
  #matched: boolean[] = []
  // #reads[i] is true if step i only reads its target, see
  // #onlyReads(). Then #processors[i] is the Processor of the step
  // that found the target.
  #reads: boolean[] = []
  // the async walk does not start a step while it holds this many
  // matches that the iterator has not given yet
  #limit = Infinity
  // count of async readdir and match calls in flight
  #pending = 0
  // async match checks in flight. With includeChildMatches false,
  // a match adds the ignore pattern that excludes its children when
  // it is emitted, so no step, directory read, or entries run until
  // the checks in flight have finished. They wait in #deferred.
  #pendingMatches = 0
  #deferred: (() => void)[] = []
  #pumping = false
  #ended = false
  #failure?: { er: unknown }
  #onEnd?: () => void
  // next() calls that wait for a match
  #waiting: Waiting<Result<O>>[] = []

  constructor(patterns: Pattern[], path: Path, opts: O) {
    this.patterns = patterns
    this.path = path
    this.opts = opts
    this.#sep = !opts.posix && opts.platform === 'win32' ? '\\' : '/'
    this.includeChildMatches = opts.includeChildMatches !== false
    if (opts.ignore || !this.includeChildMatches) {
      this.#ignore = makeIgnore(opts.ignore ?? [], opts, path)
      if (
        !this.includeChildMatches &&
        typeof this.#ignore.add !== 'function'
      ) {
        const m = 'cannot ignore child matches, ignore lacks add() method.'
        throw new Error(m)
      }
    }
    // ignore, always set with maxDepth, but it's optional on the
    // GlobOptions type
    this.maxDepth = opts.maxDepth ?? Infinity
    this.signal = opts.signal
    this.#dedupe = !!opts.realpath || !matchEachPathOnce(patterns)
    // The walk makes the strings for ignoredPath() in the same way as
    // the results. With the posix option, those are only the same as
    // Path#relative() and Path#fullpath() if the separator is `/`.
    // A walk that does not include child matches adds ignore patterns
    // from Path objects.
    if (
      this.includeChildMatches &&
      this.#ignore instanceof Ignore &&
      this.#ignore !== opts.ignore &&
      (!opts.posix || path.sep === '/')
    ) {
      this.#ignoreStrings = this.#ignore
    }
    this.#strings = !(
      this.#dedupe ||
      (this.#ignore && !this.#ignoreStrings) ||
      opts.withFileTypes ||
      opts.stat
    )
  }

  #ignored(path: Path): boolean {
    return this.seen.has(path) || this.#isIgnored(path)
  }
  // An Ignore that the walk made is tested with Ignore#ignoredPath().
  // If the walk can make the relative path from the directory prefix,
  // it does, which is faster than Path#relative().
  #isIgnored(path: Path): boolean {
    if (this.#inNoChildren(path.parent)) return true
    const ignore = this.#ignore
    if (!(ignore instanceof Ignore) || ignore === this.opts.ignore) {
      return !!ignore?.ignored?.(path)
    }
    // a link that is not resolved yet counts as not a directory
    // here; matchCheck() and matchCheckSync() resolve it before the
    // final test if that decides the result, see #linkDecides()
    return this.#ownIgnored(
      ignore,
      path,
      path.isDirectory() || !!path.realpathCached()?.isDirectory(),
    )
  }
  #ownIgnored(ignore: Ignore, path: Path, isDir: boolean): boolean {
    return ignore.ignoredPath(
      !ignore.relative.length
        ? ''
        : this.#ignoreStrings
          ? this.#relative(path)
          : path.relative(),
      ignore.absolute.length ? path.fullpath() : '',
      isDir,
    )
  }
  // True if a link is ignored only if it points at a directory, so
  // the walk must resolve it. An ignore object that the walk did not
  // make is always given a resolved link, if it has hasDirOnly set.
  #linkDecides(path: Path): boolean {
    const ignore = this.#ignore
    if (!ignore?.hasDirOnly) return false
    if (!(ignore instanceof Ignore) || ignore === this.opts.ignore) {
      return true
    }
    return (
      !this.#ownIgnored(ignore, path, false) &&
      this.#ownIgnored(ignore, path, true)
    )
  }
  #childrenIgnored(path: Path): boolean {
    return (
      this.#inNoChildren(path) || !!this.#ignore?.childrenIgnored?.(path)
    )
  }
  // true if the path, or a directory above it, is in #noChildren
  #inNoChildren(path?: Path): boolean {
    const noChildren = this.#noChildren
    if (!noChildren) return false
    for (let p = path; p; p = p.parent) {
      if (noChildren.has(p)) return true
    }
    return false
  }

  // do the requisite realpath/stat checking, and return the path
  // to add or undefined to filter it out.
  async matchCheck(
    inPath: Path,
    ifDir: boolean,
  ): Promise<Path | undefined> {
    if (ifDir && this.opts.nodir) return undefined
    let rpc: Path | undefined
    let e: Path
    if (this.opts.realpath) {
      rpc = inPath.realpathCached() || (await inPath.realpath())
      if (!rpc || this.#stopped()) return undefined
      e = rpc
    } else {
      e = inPath
    }
    const needStat = e.isUnknown() || this.opts.stat
    const s = needStat ? await e.lstat() : e
    if (this.#stopped()) return undefined
    if (
      s?.isSymbolicLink() &&
      (ifDir ||
        this.opts.mark ||
        (this.opts.follow && this.opts.nodir) ||
        this.#linkDecides(s))
    ) {
      const target = await s.realpath()
      if (this.#stopped()) return undefined
      // ubq: not measured: target can be known already, by walk order
      if (target && (target.isUnknown() || this.opts.stat)) {
        await target.lstat()
      }
    }
    // With realpath, the ignore test also runs on the path as
    // given, not only on the resolved path. A literal pattern
    // reaches this point with the type of the given path still
    // unknown, but its realpath is known by now.
    if (this.opts.realpath && inPath !== s && this.#isIgnored(inPath)) {
      return undefined
    }
    return this.matchCheckTest(s, ifDir)
  }

  matchCheckTest(e: Path | undefined, ifDir: boolean): Path | undefined {
    return e &&
      (this.maxDepth === Infinity || e.depth() <= this.maxDepth) &&
      // canReaddir() is true for any symbolic link, as it might point
      // at a directory. A pattern that must match a directory (a
      // trailing slash) only matches a link that does point at one,
      // which matchCheck() and matchCheckSync() resolve before this.
      (!ifDir ||
        (e.canReaddir() &&
          (!e.isSymbolicLink() || !!e.realpathCached()?.isDirectory()))) &&
      (!this.opts.nodir || !e.isDirectory()) &&
      (!this.opts.nodir ||
        !this.opts.follow ||
        !e.isSymbolicLink() ||
        !e.realpathCached()?.isDirectory()) &&
      !this.#isIgnored(e)
      ? e
      : undefined
  }

  matchCheckSync(inPath: Path, ifDir: boolean): Path | undefined {
    if (ifDir && this.opts.nodir) return undefined
    let rpc: Path | undefined
    let e: Path
    if (this.opts.realpath) {
      rpc = inPath.realpathCached() || inPath.realpathSync()
      if (!rpc) return undefined
      e = rpc
    } else {
      e = inPath
    }
    const needStat = e.isUnknown() || this.opts.stat
    const s = needStat ? e.lstatSync() : e
    if (
      s?.isSymbolicLink() &&
      (ifDir ||
        this.opts.mark ||
        (this.opts.follow && this.opts.nodir) ||
        this.#linkDecides(s))
    ) {
      const target = s.realpathSync()
      if (target && (target?.isUnknown() || this.opts.stat)) {
        target.lstatSync()
      }
    }
    if (this.opts.realpath && inPath !== s && this.#isIgnored(inPath)) {
      return undefined
    }
    return this.matchCheckTest(s, ifDir)
  }

  matchFinish(e: Path, absolute: boolean) {
    if (this.#isIgnored(e)) return
    this.#matchEmit(e, absolute)
  }

  // add a match that is known to not be ignored, if it is not seen yet
  #matchEmit(e: Path, absolute: boolean) {
    if (this.#dedupe) {
      const { seen } = this
      const size = seen.size
      seen.add(e)
      if (seen.size === size) return
    }
    // we know we have an ignore if this is false, but TS doesn't
    if (!this.includeChildMatches && this.#ignore?.add) {
      // The path is a literal string, not a pattern.
      const { windowsPathsNoEscape, allowWindowsEscape } = this.opts
      const wpne = !!windowsPathsNoEscape || allowWindowsEscape === false
      const rel = e.relativePosix()
      if (wpne && rel.includes('\\')) {
        ;(this.#noChildren ??= new Set()).add(e)
      } else if (rel) {
        const ign = escape(rel, {
          windowsPathsNoEscape: wpne,
          magicalBraces: true,
        })
        this.#ignore.add(`${ign}/**`)
      } else {
        // The relative path of the cwd is empty, and `/**` is every
        // path below the root. A child of the cwd has a relative
        // path that does not start with `/` or `..`.
        this.#ignore.add('*')
        this.#ignore.add('*/**')
      }
    }
    const abs =
      this.opts.absolute === undefined ? absolute : this.opts.absolute
    const mark =
      this.opts.mark &&
      (e.isDirectory() || !!e.realpathCached()?.isDirectory())
        ? this.#sep
        : ''
    // ok, we have what we need!
    const matches = this.matches as (string | Path)[]
    if (this.opts.withFileTypes) {
      matches.push(e)
    } else if (abs) {
      const abs = this.opts.posix ? e.fullpathPosix() : e.fullpath()
      matches.push(abs + mark)
    } else {
      const rel = this.#relative(e)
      const pre =
        this.opts.dotRelative && !rel.startsWith(`..${this.#sep}`)
          ? `.${this.#sep}`
          : ''
      matches.push(!rel ? `.${mark}` : pre + rel + mark)
    }
  }

  // The same string as e.relative(), or e.relativePosix() with the
  // posix option. Matches come in groups from the same directory, so
  // this keeps the relative path of the last directory.
  #relative(e: Path): string {
    const p = e.parent
    const pre = p && this.#relativePrefix(p)
    return pre !== undefined
      ? pre + e.name
      : this.opts.posix
        ? e.relativePosix()
        : e.relative()
  }

  // The string to put before the name of an entry of p, to make the
  // relative path of the entry. This is undefined if that does not
  // give the relative path.
  #relativePrefix(p: Path): string | undefined {
    if (p !== this.#relParent) {
      const posix = this.opts.posix
      const pv = posix ? p.relativePosix() : p.relative()
      this.#relParent = p
      // path-scurry sets the relative path of the cwd and of each
      // directory above it, so those are not made from their parent.
      // Their parent is a root, or has a relative path of `..` parts.
      this.#relPrefix =
        !p.parent || pv.endsWith('..')
          ? undefined
          : pv
            ? pv + (posix ? '/' : p.sep)
            : ''
    }
    return this.#relPrefix
  }

  // Add the match of entry i, if the result is a string that the walk
  // can make with no Path object for the entry. Return false if the
  // match needs the Path object.
  #matchEntry(entries: DirEntries, i: number, absolute: boolean): boolean {
    const { opts } = this
    if (
      !this.#strings ||
      entries.cached(i) ||
      entries.isUnknown(i) ||
      (opts.mark && entries.isSymbolicLink(i)) ||
      (opts.follow && opts.nodir && entries.isSymbolicLink(i))
    ) {
      return false
    }
    const isDir = entries.isDirectory(i)
    if (isDir && opts.nodir) return true
    const mark = isDir && opts.mark ? this.#sep : ''
    const { dir } = entries
    const ignore = this.#ignoreStrings
    const abs = opts.absolute ?? absolute
    let full = ''
    if (abs || ignore?.absolute.length) {
      if (dir !== this.#absParent) {
        this.#absParent = dir
        this.#absPrefix = opts.posix
          ? dir.fullpathPosix() + (dir.parent ? '/' : '')
          : dir.fullpath() + (dir.parent ? dir.sep : '')
      }
      full = this.#absPrefix + entries.name(i)
    }
    let rel = ''
    if (!abs || ignore?.relative.length) {
      const pre = this.#relativePrefix(dir)
      if (pre === undefined) return false
      rel = pre + entries.name(i)
    }
    if (ignore?.ignoredPath(rel, full, isDir)) return true
    // what the link points at decides if it is ignored
    if (
      ignore?.hasDirOnly &&
      entries.isSymbolicLink(i) &&
      ignore.ignoredPath(rel, full, true)
    ) {
      return false
    }
    if (abs) {
      this.matches.push((full + mark) as Result<O>)
      return true
    }
    const dot =
      opts.dotRelative && !rel.startsWith(`..${this.#sep}`)
        ? `.${this.#sep}`
        : ''
    this.matches.push((dot + rel + mark) as Result<O>)
    return true
  }

  async match(e: Path, absolute: boolean, ifDir: boolean): Promise<void> {
    const p = await this.matchCheck(e, ifDir)
    if (p && !this.#stopped()) this.matchFinish(p, absolute)
  }

  matchSync(e: Path, absolute: boolean, ifDir: boolean): void {
    const p = this.matchCheckSync(e, ifDir)
    if (p) this.#matchEmit(p, absolute)
  }

  #push(
    target: Path,
    patterns: Pattern[],
    processor: Processor,
    matched: boolean,
    reads: boolean,
  ) {
    this.#targets.push(target)
    this.#patterns.push(patterns)
    this.#processors.push(processor)
    this.#matched.push(matched)
    this.#reads.push(reads)
  }

  // add the matches that the processor found, other than `skip`
  #matchAll(processor: Processor, sync: boolean, skip?: Path) {
    const { paths, flags } = processor.matches
    for (let i = 0; i < paths.length; i++) {
      const m = paths[i] as Path
      if (m === skip) continue
      const n = flags[i] as number
      this.#matchOne(m, !!(n & ABSOLUTE), !!(n & IF_DIR), sync)
    }
  }

  #matchOne(m: Path, absolute: boolean, ifDir: boolean, sync: boolean) {
    const { realpath, stat, follow, nodir } = this.opts
    if (
      sync ||
      !(
        realpath ||
        stat ||
        m.isUnknown() ||
        (ifDir && m.isSymbolicLink()) ||
        (this.opts.mark && m.isSymbolicLink()) ||
        (follow && nodir && m.isSymbolicLink()) ||
        (m.isSymbolicLink() && this.#linkDecides(m))
      )
    ) {
      // matchSync makes no async file system call. It tests that the
      // path it adds is not ignored, which is m without realpath.
      if (realpath && !m.isUnknown() && this.#ignored(m)) return
      this.matchSync(m, absolute, ifDir)
    } else {
      if (!m.isUnknown() && this.#ignored(m)) return
      this.#pending++
      if (!this.includeChildMatches) this.#pendingMatches++
      this.match(m, absolute, ifDir).then(this.#onMatch, this.#fail)
    }
  }

  // filter the entries of a directory, and add the steps to walk them
  #entries(
    entries: DirEntries,
    patterns: Pattern[],
    processor: Processor,
    sync: boolean,
  ) {
    const proc = processor.filterEntries(patterns, entries)
    const { matches, absolute, matched } = proc
    for (let k = 0; k < matches.length; k++) {
      const i = matches[k] as number
      const abs = absolute[k] as boolean
      if (!this.#matchEntry(entries, i, abs)) {
        this.#matchOne(entries.path(i), abs, false, sync)
      }
    }
    const { targets, patterns: subs } = proc.subwalks
    // Without dedupe, the step for a target that is a match does not
    // add it again.
    const track = !this.#dedupe
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i] as Path
      // a match can find out that the target is not a directory
      if (t.canReaddir()) {
        const p = subs[i] as Pattern[]
        const m = track && (matched[i] as boolean)
        const reads = this.#onlyReads(t, p, m, processor)
        this.#push(t, p, reads ? processor : processor.child(), m, reads)
      }
    }
  }

  // True if the step for a target with these patterns does nothing
  // but read the target, and test its entries against the same
  // patterns. Such a step needs no Processor of its own. That is the
  // case if each pattern starts with a portion that has magic, or
  // with a `**` that adds no match at the target, and the
  // HasWalkedCache does not store it.
  #onlyReads(
    t: Path,
    patterns: Pattern[],
    matched: boolean,
    processor: Processor,
  ): boolean {
    if (t.isSymbolicLink() && !this.opts.follow) return false
    const cache = processor.hasWalkedCache
    for (const p of patterns) {
      if (cache.stores(p)) return false
      if (p.isMatcher()) continue
      if (!p.isGlobstar()) return false
      const rest = p.rest()
      if (!rest) {
        // the step adds the target, unless it is a match already
        if (!matched) return false
        continue
      }
      const rp = rest.pattern()
      if (rp === '' || rp === '.' || rp === '..') return false
    }
    return true
  }

  // Run the next step, up to the point where it reads directories.
  // Return false when there are no more steps.
  #step(sync: boolean): boolean {
    const target = this.#targets.pop()
    if (!target) return false
    const patterns = this.#patterns.pop() as Pattern[]
    const processor = this.#processors.pop() as Processor
    const matched = this.#matched.pop()
    const reads = this.#reads.pop()
    if (this.#childrenIgnored(target)) return true
    if (reads) {
      this.#read(target, patterns, processor, sync)
      return true
    }
    processor.processPatterns(target, patterns, p =>
      this.#childrenIgnored(p),
    )
    this.#matchAll(processor, sync, matched ? target : undefined)
    const { targets, patterns: subs } = processor.subwalks
    for (let i = 0; i < targets.length; i++) {
      this.#read(targets[i] as Path, subs[i] as Pattern[], processor, sync)
    }
    return true
  }

  // read a directory, and filter its entries
  #read(
    t: Path,
    patterns: Pattern[],
    processor: Processor,
    sync: boolean,
  ) {
    if (!sync && this.#pendingMatches) {
      this.#deferred.push(() => this.#read(t, patterns, processor, sync))
      return
    }
    if (!this.#shouldRead(t)) return
    if (sync) {
      this.#entries(t.readdirLazySync(), patterns, processor, true)
    } else {
      this.#pending++
      t.readdirLazyCB(
        entries => this.#onReaddir(entries, patterns, processor),
        true,
      )
    }
  }

  // true if the walk must read the directory
  #shouldRead(t: Path): boolean {
    return (
      t.canReaddir() &&
      (this.maxDepth === Infinity || t.depth() < this.maxDepth)
    )
  }

  #start() {
    this.#push(
      this.path,
      this.patterns,
      new Processor(this.opts, new HasWalkedCache(this.patterns)),
      false,
      false,
    )
  }

  // run one step, return false when there are no more steps
  #stepSync(): boolean {
    if (this.signal?.aborted) throw this.signal.reason
    return this.#step(true)
  }

  #startSync() {
    if (this.path.isUnknown()) {
      this.path.lstatSync()
    }
    this.#start()
  }

  #startAsync() {
    if (this.signal?.aborted) return this.#fail(this.signal.reason)
    if (this.path.isUnknown()) {
      this.#pending++
      void this.path.lstat().then(() => {
        this.#pending--
        this.#start()
        this.#pump()
      })
    } else {
      this.#start()
      this.#pump()
    }
  }

  #take(): IteratorYieldResult<Result<O>> {
    const value = this.matches[this.#taken++] as Result<O>
    if (this.#taken === this.matches.length) {
      this.matches = []
      this.#taken = 0
    } else if (
      this.#taken >= ITERATE_BUFFER &&
      this.#taken * 2 >= this.matches.length
    ) {
      this.matches = this.matches.slice(this.#taken)
      this.#taken = 0
    }
    return { value, done: false }
  }

  #end() {
    this.#ended = true
    this.#targets = []
    this.#patterns = []
    this.#processors = []
    this.#matched = []
    this.#reads = []
    this.#deferred = []
    this.#onEnd?.()
    const failure = this.#failure
    for (const w of this.#waiting.splice(0)) {
      if (this.signal?.aborted) {
        w.reject(this.signal.reason)
      } else if (failure) {
        w.reject(failure.er)
        this.#failure = undefined
      } else {
        w.resolve(DONE)
      }
    }
  }

  #fail = (er: unknown) => {
    if (this.#ended) return
    this.#failure = { er }
    this.matches = []
    this.#taken = 0
    this.#end()
  }

  // The walk has ended or the signal has aborted, so an async call
  // that comes back must do no more work.
  #stopped() {
    return this.#ended || !!this.signal?.aborted
  }

  #onMatch = () => {
    this.#pending--
    if (this.#pendingMatches) this.#pendingMatches--
    this.#pump()
  }

  #onReaddir(
    entries: DirEntries,
    patterns: Pattern[],
    processor: Processor,
  ) {
    this.#pending--
    if (this.#ended) return
    if (this.signal?.aborted) return this.#fail(this.signal.reason)
    if (this.#pendingMatches) {
      // #pump() runs this when the match checks have finished, and
      // only while the walk has not ended or aborted
      this.#deferred.push(() =>
        this.#entriesChecked(entries, patterns, processor),
      )
      return
    }
    this.#entriesChecked(entries, patterns, processor)
    this.#pump()
  }

  #entriesChecked(
    entries: DirEntries,
    patterns: Pattern[],
    processor: Processor,
  ) {
    try {
      this.#entries(entries, patterns, processor, false)
    } catch (er) {
      return this.#fail(er)
    }
  }

  // Give matches to the next() calls that wait for them, and run steps
  // until the buffer is full. A cached readdirCB() calls back before it
  // returns, and that call to #pump() does nothing, because this loop
  // is still in progress.
  #pump() {
    if (this.#pumping || this.#ended) return
    this.#pumping = true
    try {
      while (!this.#ended) {
        if (this.signal?.aborted) {
          this.#fail(this.signal.reason)
          break
        }
        while (this.#waiting.length && this.#taken < this.matches.length) {
          this.#waiting.shift()?.resolve(this.#take())
        }
        if (this.matches.length - this.#taken >= this.#limit) break
        if (this.#pendingMatches) break
        const deferred = this.#deferred.shift()
        if (deferred) {
          deferred()
          continue
        }
        if (!this.#step(false)) break
      }
    } catch (er) {
      this.#fail(er)
    }
    this.#pumping = false
    if (!this.#ended && this.#pending === 0 && !this.#targets.length) {
      this.#end()
    }
  }

  /**
   * Walk the patterns, and return a Promise for all of the matches.
   */
  walk(): Promise<Result<O>[]> {
    return new Promise<Result<O>[]>((res, rej) => {
      this.#onEnd = () =>
        this.#failure ? rej(this.#failure.er) : res(this.matches)
      this.#startAsync()
    })
  }

  /**
   * Synchronous {@link GlobWalker.walk}
   */
  walkSync(): Result<O>[] {
    if (this.signal?.aborted) throw this.signal.reason
    this.#startSync()
    while (this.#stepSync());
    return this.matches
  }

  /**
   * Walk the patterns, and give each match when it is found.
   *
   * The walk starts on the first call to `next()`. It reads directories
   * ahead of the consumer, and waits when it holds `ITERATE_BUFFER`
   * (from path-scurry) matches that the consumer has not taken yet.
   *
   * After the signal aborts, `next()` rejects with the reason.
   */
  iterate(): AsyncIterableIterator<Result<O>> {
    this.#limit = ITERATE_BUFFER
    let started = false
    return {
      next: () => {
        if (!started) {
          started = true
          this.#startAsync()
        }
        if (this.signal?.aborted) {
          this.#fail(this.signal.reason)
          this.matches = []
          this.#taken = 0
          this.#failure = undefined
          return Promise.reject(this.signal.reason)
        }
        if (this.#taken < this.matches.length) {
          const result = this.#take()
          this.#pump()
          return Promise.resolve(result)
        }
        if (this.#failure) {
          const { er } = this.#failure
          this.#failure = undefined
          return Promise.reject(er)
        }
        if (this.#ended) return Promise.resolve(DONE)
        return new Promise((resolve, reject) => {
          this.#waiting.push({ resolve, reject })
          this.#pump()
        })
      },
      return: () => {
        this.matches = []
        this.#taken = 0
        this.#end()
        return Promise.resolve(DONE)
      },
      [Symbol.asyncIterator]() {
        return this
      },
    }
  }

  /**
   * Synchronous {@link GlobWalker.iterate}
   *
   * The walk starts on the first call to `next()`, and reads the file
   * system only when it has no more matches to give.
   *
   * After the signal aborts, `next()` throws the reason.
   */
  iterateSync(): IterableIterator<Result<O>> {
    let started = false
    return {
      next: () => {
        if (this.signal?.aborted) throw this.signal.reason
        if (!started) {
          started = true
          this.#startSync()
        }
        while (this.#taken === this.matches.length) {
          this.matches = []
          this.#taken = 0
          if (!this.#stepSync()) return DONE
        }
        return {
          value: this.matches[this.#taken++] as Result<O>,
          done: false,
        }
      },
      [Symbol.iterator]() {
        return this
      },
    }
  }
}
