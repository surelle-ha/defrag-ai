export const PROJECT_MARKERS: Record<string, string[]> = {
  rust: ['Cargo.toml'],
  python: ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'],
  node: ['package.json'],
  go: ['go.mod'],
  dotnet: ['*.csproj', '*.fsproj', '*.sln'],
}
// A reusable read-only Python skill. The model selects scope/type; results always
// come from the filesystem, never from generated guesses about project paths.
export function projectScanCode(projectType: string, scope = 'pc') {
  const markers =
    projectType === 'any'
      ? [...new Set(Object.values(PROJECT_MARKERS).flat())]
      : PROJECT_MARKERS[projectType]
  if (!markers) throw new Error('Choose rust, python, node, go, dotnet, or any project type.')
  if (scope !== 'pc' && (!/^[a-z]:[\\/]/i.test(scope) || scope.includes('\0')))
    throw new Error('Project discovery needs an absolute local folder or pc scope.')
  return `# Read-only project discovery. No file contents are opened or modified.
import os, time, json, fnmatch, ctypes
scope = ${JSON.stringify(scope)}
if scope != 'pc' and not os.path.isdir(scope):
    raise FileNotFoundError('The requested project folder does not exist')
project_type = ${JSON.stringify(projectType)}
markers = ${JSON.stringify(markers)}
excluded = {'.git', 'target', 'node_modules', '.venv', 'venv', '__pycache__', '$recycle.bin', 'system volume information', 'windows'}
started = time.monotonic()
deadline = started + 8.0
roots = []
if scope == 'pc':
    api = ctypes.windll.kernel32
    api.GetDriveTypeW.argtypes = [ctypes.c_wchar_p]
    api.GetDriveTypeW.restype = ctypes.c_uint
    mask = api.GetLogicalDrives()
    roots = [chr(65+i) + ':/' for i in range(26) if mask & (1 << i) and api.GetDriveTypeW(chr(65+i) + ':/') in (2, 3)]
else:
    roots = [scope]
priority = []
if scope == 'pc':
    for drive in roots:
        for name in ('Workspace', 'Projects', 'dev', 'repos', 'src', 'code'):
            candidate = os.path.join(drive, name)
            if os.path.isdir(candidate): priority.append(candidate)
    home = os.path.expanduser('~')
    for name in ('source/repos', 'Projects', 'Desktop', 'Documents', 'Downloads'):
        candidate = os.path.join(home, name)
        if os.path.isdir(candidate): priority.append(candidate)
visited, found = set(), set()
matches, searched, completed = [], [], []
skipped = 0
timed_out = False
match_limit = False
def onerror(error):
    global skipped
    skipped += 1
for base in priority + roots:
    if time.monotonic() >= deadline or match_limit:
        timed_out = time.monotonic() >= deadline
        break
    try:
        if os.lstat(base).st_file_attributes & 0x400:
            skipped += 1
            continue
    except OSError:
        skipped += 1
        continue
    searched.append(base)
    finished = True
    for folder, dirs, files in os.walk(base, topdown=True, onerror=onerror, followlinks=False):
        if time.monotonic() >= deadline or match_limit:
            timed_out = time.monotonic() >= deadline
            finished = False
            break
        key = os.path.normcase(os.path.abspath(folder))
        if key in visited:
            dirs[:] = []
            continue
        visited.add(key)
        allowed = []
        for name in dirs:
            if time.monotonic() >= deadline:
                timed_out = True
                finished = False
                break
            child = os.path.join(folder, name)
            try:
                reparse = bool(getattr(os.lstat(child), 'st_file_attributes', 0) & 0x400)
                if name.lower() in excluded or reparse:
                    skipped += 1
                else: allowed.append(name)
            except OSError: skipped += 1
        dirs[:] = allowed
        if timed_out: break
        for filename in files:
            if any(fnmatch.fnmatchcase(filename.lower(), pattern.lower()) for pattern in markers):
                marker = os.path.join(folder, filename)
                if marker not in found:
                    found.add(marker)
                    matches.append({'project': folder, 'marker': marker})
                if len(matches) >= 100:
                    match_limit = True
                    break
    if finished: completed.append(base)
result = {'projectType': project_type, 'markers': markers, 'matches': matches,
          'matchedProjects': len(matches), 'searchedRoots': searched, 'completedRoots': completed,
          'foldersVisited': len(visited), 'skippedFolders': skipped,
          'excludedDirectoryNames': sorted(excluded), 'seconds': round(time.monotonic()-started, 2),
          'partial': timed_out or match_limit or skipped > 0 or len(completed) < len(priority + roots),
          'timeBudgetReached': timed_out, 'matchLimitReached': match_limit, 'matchesOmittedFromDisplay': 0}
while len(json.dumps(result, ensure_ascii=True, indent=2).encode('utf-8')) > 3500 and result['matches']:
    result['matches'].pop()
    result['matchesOmittedFromDisplay'] += 1
print(json.dumps(result, ensure_ascii=True, indent=2))
`
}
