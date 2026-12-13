export function fileSearchCode(patterns: string[], scope = 'pc', exclude: string[] = []) {
  for (const values of [patterns, exclude])
    if (
      !Array.isArray(values) ||
      values.length > 24 ||
      values.some(
        (value) =>
          typeof value !== 'string' || !value.trim() || value.length > 256 || value.includes('\0'),
      )
    )
      throw Error('Search criteria must be bounded filename patterns.')
  if (!patterns.length) throw Error('Supply at least one filename pattern.')
  if (scope !== 'pc' && (!/^[a-z]:[\\/]/i.test(scope) || scope.includes('\0')))
    throw Error('Search scope must be an absolute local folder or pc.')
  return `# Read-only filesystem search with model-supplied criteria.
import os, time, json, fnmatch, ctypes
from collections import deque
scope = ${JSON.stringify(scope)}
patterns = ${JSON.stringify(patterns)}
excluded = ${JSON.stringify(exclude)}
started = time.monotonic()
deadline = started + 8.0
if scope == 'pc':
    api = ctypes.windll.kernel32
    api.GetDriveTypeW.argtypes = [ctypes.c_wchar_p]
    api.GetDriveTypeW.restype = ctypes.c_uint
    mask = api.GetLogicalDrives()
    roots = [chr(65+i) + ':/' for i in range(26) if mask & (1 << i) and api.GetDriveTypeW(chr(65+i) + ':/') in (2, 3)]
else:
    if not os.path.isdir(scope): raise FileNotFoundError('The search folder does not exist')
    roots = [scope]
pending = deque(roots)
visited, matches = set(), []
skipped = 0
limited = False
def matches_any(name, criteria):
    return any(fnmatch.fnmatchcase(name.lower(), pattern.lower()) for pattern in criteria)
while pending and len(matches) < 100:
    if time.monotonic() >= deadline:
        limited = True
        break
    folder = pending.popleft()
    key = os.path.normcase(os.path.abspath(folder))
    if key in visited: continue
    try:
        if getattr(os.lstat(folder), 'st_file_attributes', 0) & 0x400:
            skipped += 1
            continue
        visited.add(key)
        with os.scandir(folder) as entries:
            for entry in entries:
                if time.monotonic() >= deadline:
                    limited = True
                    break
                try:
                    if matches_any(entry.name, excluded) or entry.is_symlink() or getattr(entry.stat(follow_symlinks=False), 'st_file_attributes', 0) & 0x400:
                        skipped += 1
                        continue
                    directory = entry.is_dir(follow_symlinks=False)
                    if matches_any(entry.name, patterns):
                        matches.append({'path': entry.path, 'kind': 'directory' if directory else 'file'})
                    if directory: pending.append(entry.path)
                    if len(matches) >= 100: break
                except OSError: skipped += 1
    except OSError: skipped += 1
    if limited: break
result = {'scope': scope, 'patterns': patterns, 'excludedPatterns': excluded,
          'matches': matches, 'matchedEntries': len(matches), 'roots': roots,
          'foldersVisited': len(visited), 'skippedEntries': skipped,
          'partial': limited or bool(pending) or skipped > 0,
          'timeBudgetReached': limited, 'matchLimitReached': len(matches) >= 100,
          'omittedMatches': 0, 'elapsedSeconds': round(time.monotonic()-started, 2)}
while len(json.dumps(result, ensure_ascii=True, indent=2).encode('utf-8')) > 3500 and result['matches']:
    result['matches'].pop()
    result['omittedMatches'] += 1
    result['partial'] = True
print(json.dumps(result, ensure_ascii=True, indent=2))
`
}
