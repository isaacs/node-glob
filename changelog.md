# changeglob

## 15

- Use path-scurry 4, which has no `minipass` or `lru-cache`
  dependency. `Path` objects from `withFileTypes` follow the
  path-scurry 4 changes.
- Require node `20` or `>=22`.
- Remove `globStream()`, `globStreamSync()`, `Glob#stream()`,
  `Glob#streamSync()`, their aliases, the `MatchStream` type, and
  the `minipass` dependency. Use `glob()`, `globIterate()`, or
  `globIterateSync()` instead, or `Readable.from(globIterate())`
  to get a stream.
- `globIterate()` and `Glob#iterate()` return an
  `AsyncIterableIterator` instead of an `AsyncGenerator`.
  `globIterateSync()` and `Glob#iterateSync()` return an
  `IterableIterator` instead of a `Generator`. The walk starts on
  the first call to `next()`. After the `signal` aborts, `next()`
  fails with the abort reason.
- Much faster walks. In the benchmarks in the readme, the total
  time is about 33% less for `globSync()` and about 37% less for
  `glob()` than in version 14.
- `glob()` no longer waits for a Promise for each match that
  needs no file system call, so it is faster.
- A walk adds no `abort` listener to the `signal`, so a signal
  that many walks share does not keep the walks and their results
  in memory.
- Fix: a `Glob` object gives the same results each time that it
  walks. A `**` kept the fact that it had followed a symbolic
  link, so a second walk, or another branch of a sync walk, did
  not follow a link that it had to follow.
- Fix: two patterns that come to the same `**` portion at the
  same directory, such as `**/x` and `*/**/x`, each follow
  symbolic links by their own rule.
- `Pattern` objects have no state that a walk changes.
  `Pattern#markFollowGlobstar()` is removed.
- Fix: an `ignore` pattern of `.` or `./` ignores the cwd. It
  threw a `TypeError`.
- A custom `ignore` object that throws makes `glob()` reject, in
  place of an uncaught exception.
- `GlobUtil` and `GlobStream` are removed. `GlobWalker` does all
  of the walks.
- A walk reads directories with `Path#readdirLazySync()` and
  `Path#readdirLazyCB()` from path-scurry 4.1. It makes a `Path`
  object for a directory entry only if it walks the entry, or if
  the result needs the object. String results need it with
  `stat`, `realpath`, or an `ignore` object, and for patterns
  that can match the same path two times.
- Walks with `ignore` patterns are faster, by 12% to 20% in walks
  of 222k entries with string results. Add `Ignore#ignoredPath()`,
  which tests the relative and full path strings of a path.
- A walk step that only reads its directory makes no `Processor`.
  This is the case for most steps of patterns like `**/*.js`.
  Async walks of such patterns take about 6% less time.
- `MatchRecord` has `paths` and `flags` arrays in place of the
  `store` Map, and `SubWalks` has `targets` and `patterns` arrays.
  `SubWalks` has an `addEntry()` method. `SubWalks#get()`,
  `entries()`, and `keys()`, and `Processor#subwalkTargets()` are
  removed.
- `Processor#filterEntries()` takes the patterns and a path-scurry
  `DirEntries` object, and returns an `EntryResults` object. The
  `testGlobstar()`, `testMatcher()`, and `testString()` methods are
  on `EntryResults`, and take the number of the entry.
- `GlobWalker#seen` stays empty when the walk can not add the same
  path two times, such as for `**`, `**/*.js`, or
  `src/**/*.{js,ts}`.
- The `HasWalkedCache` constructor takes the patterns of the walk,
  or the cache of the step before, and the `Processor` constructor
  requires a `HasWalkedCache`. It only stores the patterns that
  can be looked up.
- Fix: a pattern that ends in `/**` does not match the path before
  the `**` unless that path is a directory, or a symbolic link to
  one. `file/**` matches nothing, the same as `file/`, and the
  same as Bash. Before, it matched a file, a link to a file, or a
  broken link if the path had no magic, and `*/**` matched links
  to files and broken links, but not files.
- With `nodir`, a pattern that ends in `/**` does not match a
  symbolic link to a directory before the `**`, the same as a
  pattern that ends in `/`. `link/**` still matches the files
  under the link.

## 14

- Use minimatch 11. Each portion of a pattern with magic is now
  matched with a `Matcher` from `@isaacs/nonrecursive-glob-match`
  in place of a `RegExp`, so patterns can no longer cause ReDoS.
  Matching follows the minimatch 11 changes, which are closer to
  Bash in some edge cases.
- `Pattern#pattern()` returns a `Matcher` for a portion with
  magic. The `MMPattern` type is now minimatch's
  `ParseReturnFiltered`, and the new `MMMatcher` type is the
  `Matcher` part of it.
- Rename `Pattern#isRegExp()` to `isMatcher()`, and
  `Processor#testRegExp()` to `testMatcher()`.
- Remove the `debug` option, which minimatch no longer has.
- Add the `normalize` option, to normalize unicode in the pattern
  and in the file names that it is matched against.
- `GlobWalker#walk()` and `walkSync()` return arrays in place of
  sets, and `MatchRecord#entries()` is removed.
- `ignore` patterns that start with `/` now start at the same
  place as other patterns that start with `/`: the `root` option
  if set, or else the root of the `cwd`, such as `C:\` on
  Windows.
- `ignore` patterns follow the `windowsPathsNoEscape` option,
  the same as other patterns.
- On Windows, patterns that start with a long UNC root like
  `//?/UNC/host/share/` walk that share, the same as
  `//host/share/`.
- Faster `ignore` patterns (about 1.2 to 3 times faster), and
  less work for each entry in a walk (about 10% faster sync, and
  15% to 30% faster async, for large trees).
- Allow `const string[]` or `readonly string[]` as `ignore`
  option or `pattern` argument.
- When the `signal` aborts an async walk, the walk stops. Before,
  it rejected, but continued to read directories.

## 13

- Move the CLI program out to a separate package, `glob-bin`.
  Install that if you'd like to continue using glob from the
  command line.

## 12

- Remove the unsafe `--shell` option. The `--shell` option is now
  ONLY supported on known shells where the behavior can be
  implemented safely.

## 11.1

[GHSA-5j98-mcp5-4vw2](https://github.com/isaacs/node-glob/security/advisories/GHSA-5j98-mcp5-4vw2)

- Add the `--shell` option for the command line, with a warning
  that this is unsafe. (It will be removed in v12.)
- Add the `--cmd-arg`/`-g` as a way to _safely_ add positional
  arguments to the command provided to the CLI tool.
- Detect commands with space or quote characters on known shells,
  and pass positional arguments to them safely, avoiding
  `shell:true` execution.

## 11.0

- Drop support for node before v20

## 10.4

- Add `includeChildMatches: false` option
- Export the `Ignore` class

## 10.3

- Add `--default -p` flag to provide a default pattern
- exclude symbolic links to directories when `follow` and `nodir`
  are both set

## 10.2

- Add glob cli

## 10.1

- Return `'.'` instead of the empty string `''` when the current
  working directory is returned as a match.
- Add `posix: true` option to return `/` delimited paths, even on
  Windows.

## 10.0.0

- No default exports, only named exports

## 9.3.3

- Upgraded minimatch to v8, adding support for any degree of
  nested extglob patterns.

## 9.3

- Add aliases for methods. `glob.sync`, `glob.stream`,
  `glob.stream.sync`, etc.

## 9.2

- Support using a custom fs object, which is passed to PathScurry
- add maxDepth option
- add stat option
- add custom Ignore support

## 9.1

- Bring back the `root` option, albeit with slightly different
  semantics than in v8 and before.
- Support `{ absolute:false }` option to explicitly always return
  relative paths. An unset `absolute` setting will still return
  absolute or relative paths based on whether the pattern is
  absolute.
- Add `magicalBraces` option to treat brace expansion as "magic"
  in the `hasMagic` function.
- Add `dotRelative` option
- Add `escape()` and `unescape()` methods

## 9.0

This is a full rewrite, with significant API and algorithm
changes.

### High-Level Feature and API Surface Changes

- Only support node 16 and higher.
- Promise API instead of callbacks.
- Exported function names have changed, as have the methods on
  the Glob class. See API documentation for details.
- Accept pattern as string or array of strings.
- Hybrid module distribution.
- Full TypeScript support.
- Exported `Glob` class is no longer an event emitter.
- Exported `Glob` class has `walk()`, `walkSync()`, `stream()`,
  `streamSync()`, `iterate()`, `iterateSync()` methods, and is
  both an async and sync Generator.
- First class support for UNC paths and drive letters on Windows.
  Note that _glob patterns_ must still use `/` as a path
  separator, unless the `windowsPathsNoEscape` option is set, in
  which case glob patterns cannot be escaped with `\`.
- Paths are returned in the canonical formatting for the platform
  in question.
- The `hasMagic` method will return false for patterns that only
  contain brace expansion, but no other "magic" glob characters.
- Patterns ending in `/` will still be restricted to matching
  directories, but will not have a `/` appended in the results.
  In general, results will be in their default relative or
  absolute forms, without any extraneous `/` and `.` characters,
  unlike shell matches. (The `mark` option may still be used to
  _always_ mark directory matches with a trailing `/` or `\`.)
- An options argument is required for the `Glob` class
  constructor. `{}` may be provided to accept all default
  options.

### Options Changes

- Removed `root` option and mounting behavior.
- Removed `stat` option. It's slow and pointless. (Could bring
  back easily if there's demand, but items are already statted in
  cases where it's relevant, such as `nodir:true` or
  `mark:true`.)
- Simplified `cwd` behavior so it is far less magical, and relies
  less on platform-specific absolute path representations.
- `cwd` can be a File URL or a string path.
- More efficient handling for absolute patterns. (That is,
  patterns that start with `/` on any platform, or start with a
  drive letter or UNC path on Windows.)
- Removed `silent` and `strict` options. Any readdir errors are
  simply treated as "the directory could not be read", and it is
  treated as a normal file entry instead, like shells do.
- Removed `fs` option. This module only operates on the real
  filesystem. (Could bring back if there's demand for it, but
  it'd be an update to PathScurry, not Glob.)
- `nonull:true` is no longer supported.
- `withFileTypes:true` option added, to get `Path` objects.
  These are a bit like a Dirent, but can do a lot more. See
  <http://npm.im/path-scurry>
- `nounique:true` is no longer supported. Result sets are always
  unique.
- `nosort:true` is no longer supported. Result sets are never
  sorted.
- When the `nocase` option is used, the assumption is that it
  reflects the case sensitivity of the _filesystem itself_.
  Using case-insensitive matching on a case-sensitive filesystem,
  or vice versa, may thus result in more or fewer matches than
  expected. In general, it should only be used when the
  filesystem is known to differ from the platform default.
- `realpath:true` no longer implies `absolute:true`. The
  relative path to the realpath will be emitted when `absolute`
  is not set.
- `realpath:true` will cause invalid symbolic links to be
  omitted, rather than matching the link itself.

### Performance and Algorithm Changes

- Massive performance improvements.
- Removed nearly all stat calls, in favor of using
  `withFileTypes:true` with `fs.readdir()`.
- Replaced most of the caching with a
  [PathScurry](http://npm.im/path-scurry) based implementation.
- More correct handling of `**` vs `./**`, following Bash
  semantics, where a `**` is followed one time only if it is not
  the first item in the pattern.

## 8.1

- Add `windowsPathsNoEscape` option

## 8.0

- Only support node v12 and higher
- `\` is now **only** used as an escape character, and never as a
  path separator in glob patterns, so that Windows users have a
  way to match against filenames containing literal glob pattern
  characters.
- Glob pattern paths **must** use forward-slashes as path
  separators, since `\` is an escape character to match literal
  glob pattern characters.
- (8.0.2) `cwd` and `root` will always be automatically coerced
  to use `/` as path separators on Windows, as they cannot
  contain glob patterns anyway, and are often supplied by
  `path.resolve()` and other methods that will use `\` path
  separators by default.

## 7.2

- Add fs option to allow passing virtual filesystem

## 7.1

- Ignore stat errors that are not `ENOENT` to work around Windows issues.
- Support using root and absolute options together
- Bring back lumpy space princess
- force 'en' locale in string sorting

## 7.0

- Raise error if `options.cwd` is specified, and not a directory

## 6.0

- Remove comment and negation pattern support
- Ignore patterns are always in `dot:true` mode

## 5.0

- Deprecate comment and negation patterns
- Fix regression in `mark` and `nodir` options from making all cache
  keys absolute path.
- Abort if `fs.readdir` returns an error that's unexpected
- Don't emit `match` events for ignored items
- Treat ENOTSUP like ENOTDIR in readdir

## 4.5

- Add `options.follow` to always follow directory symlinks in globstar
- Add `options.realpath` to call `fs.realpath` on all results
- Always cache based on absolute path

## 4.4

- Add `options.ignore`
- Fix handling of broken symlinks

## 4.3

- Bump minimatch to 2.x
- Pass all tests on Windows

## 4.2

- Add `glob.hasMagic` function
- Add `options.nodir` flag

## 4.1

- Refactor sync and async implementations for performance
- Throw if callback provided to sync glob function
- Treat symbolic links in globstar results the same as Bash 4.3

## 4.0

- Use `^` for dependency versions (bumped major because this breaks
  older npm versions)
- Ensure callbacks are only ever called once
- switch to ISC license

## 3.x

- Rewrite in JavaScript
- Add support for setting root, cwd, and windows support
- Cache many fs calls
- Add globstar support
- emit match events

## 2.x

- Use `glob.h` and `fnmatch.h` from NetBSD

## 1.x

- `glob.h` static binding.
