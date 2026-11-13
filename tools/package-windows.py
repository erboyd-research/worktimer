from pathlib import Path
import shutil,json,zipfile,argparse,sys
parser=argparse.ArgumentParser(description='Build a self-contained Windows Worktimer ZIP without Google credentials.')
parser.add_argument('--python-runtime',type=Path,default=Path(sys.base_prefix),help='Windows Python runtime folder containing python.exe, DLLs and Lib')
parser.add_argument('--output-dir',type=Path,default=Path(__file__).resolve().parents[1]/'dist')
args=parser.parse_args()
if sys.platform != 'win32':
    raise SystemExit('Build on Windows with Windows Electron and Python runtimes.')
src=Path(__file__).resolve().parents[1]
base=args.output_dir.resolve()
runtime=args.python_runtime.resolve()
for required in (runtime/'python.exe',runtime/'DLLs',runtime/'Lib',src/'node_modules'/'electron'/'dist'/'electron.exe'):
    if not required.exists():
        raise SystemExit('Missing build prerequisite: '+str(required))
base.mkdir(parents=True,exist_ok=True)
bundle=base/'Worktimer-Windows'
appdir=bundle/'Worktimer'
if bundle.exists() or (base/'Worktimer-Windows.zip').exists():
    raise RuntimeError('Build output already exists. Choose a new --output-dir.')
shutil.copytree(src/'node_modules'/'electron'/'dist',appdir,ignore=shutil.ignore_patterns('debug.log','default_app.asar'))
(appdir/'electron.exe').rename(appdir/'Worktimer.exe')
code=appdir/'resources'/'app'
code.mkdir()
for name in ('main.js','preload.js','package.json'):
    shutil.copy2(src/name,code/name)
for name in ('src','renderer'):
    shutil.copytree(src/name,code/name)
assets=code/'study'
assets.mkdir()
for name in ('app.py','calendar_import.py','sync_timer.py','app.js','index.html','style.css'):
    shutil.copy2(src/'study'/name,assets/name)
# The packaged app stores mutable Study files beside the user's timer records.
main=(code/'main.js').read_text(encoding='utf-8')
needle='// Focus the existing timer'
bootstrap="""// Set up the self-contained Windows distribution.
const packagedStudy = path.join(app.getPath('userData'), 'study');
fs.mkdirSync(packagedStudy, { recursive: true });
for (const name of ['app.py', 'calendar_import.py', 'sync_timer.py', 'app.js', 'index.html', 'style.css']) {
  fs.copyFileSync(path.join(__dirname, 'study', name), path.join(packagedStudy, name));
}
process.env.WORKTIMER_LEDGER_DIR = packagedStudy;
process.env.WORKTIMER_PYTHON = path.join(process.resourcesPath, 'python', 'python.exe');
if (process.env.WORKTIMER_TEST_PORT) {
  process.env.WORKTIMER_LEDGER_URL = 'http://127.0.0.1:' + process.env.WORKTIMER_TEST_PORT + '/';
}

"""
assert needle in main
(code/'main.js').write_text(main.replace(needle,bootstrap+needle,1),encoding='utf-8')
pyapp=assets/'app.py'
pyapp.write_text(pyapp.read_text(encoding='utf-8').replace('PORT = 8765','PORT = int(__import__("os").environ.get("WORKTIMER_TEST_PORT", "8765"))'),encoding='utf-8')
pydir=appdir/'resources'/'python'
pydir.mkdir()
for p in runtime.iterdir():
    if p.is_file() and (p.suffix in ('.exe','.dll','.txt')):
        shutil.copy2(p,pydir/p.name)
for name in ('DLLs','Lib'):
    shutil.copytree(runtime/name,pydir/name,ignore=shutil.ignore_patterns('site-packages','__pycache__','test','tests','idlelib','tkinter','ensurepip'))
install=(src/'packaging'/'Install.ps1').read_text(encoding='utf-8')
(bundle/'Install.ps1').write_text(install,encoding='utf-8')
(bundle/'Install.cmd').write_text('@echo off\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install.ps1"\nif errorlevel 1 pause\n',encoding='ascii')
(bundle/'Read me first.txt').write_text(r"""WORKTIMER - WINDOWS

1. Right-click the ZIP and select Extract All.
2. Open the extracted folder and double-click Install.cmd.
3. Worktimer opens. Use its desktop shortcut next time.

No Google account, Node.js or Python installation is needed.
Calendar connection is optional and is not configured in this build.
Your records start empty and stay on this computer.
Use the gear button to set focus names and daily goals.

This private build is unsigned. Windows may show an unknown-publisher warning.
Ask Rafael if you are unsure about any warning.
Closing Worktimer saves its timer records.

Data location: %APPDATA%\worktimer
Installation: %LOCALAPPDATA%\Programs\Worktimer
""",encoding='utf-8')
manifest=[p.relative_to(bundle).as_posix() for p in bundle.rglob('*') if p.is_file()]
assert not any(any(x in p.lower() for x in ('oauth.json','ledger-location','tracker.sqlite','calendar_seed','workspace-settings.json','.encrypted')) for p in manifest)
archive=base/'Worktimer-Windows.zip'
with zipfile.ZipFile(archive,'x',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for item in sorted(bundle.rglob('*')):
        if item.is_file():
            z.write(item,Path('Worktimer-Windows')/item.relative_to(bundle))
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
print('Created:',archive)
print('Size MB:',round(archive.stat().st_size/1024**2,1))
