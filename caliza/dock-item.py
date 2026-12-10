#!/usr/bin/env python3
"""Add a desktop entry when the recipient selects Add to dock."""
import ast
import hashlib
from pathlib import Path
import subprocess
import sys

p = Path(sys.argv[1]).absolute()
if p.suffix != '.desktop' or not p.is_file():
    raise SystemExit('Expected an installed desktop entry')
uri = p.as_uri()
folder = Path.home()/'.config/plank/dock1/launchers'
if any(a.is_symlink() for a in (folder,*folder.parents)):
    raise SystemExit('Symbolic link refused')
folder.mkdir(parents=True,exist_ok=True)
for existing in folder.glob('*.dockitem'):
    if existing.is_file() and ('Launcher='+uri) in existing.read_text().splitlines():
        raise SystemExit(0)
name = hashlib.sha256(uri.encode()).hexdigest()[:16]+'.dockitem'
target = folder/name
with target.open('x') as f:
    f.write('[PlankDockItemPreferences]\nLauncher='+uri+'\n')
target.chmod(0o600)
schema='net.launchpad.plank.dock.settings:/net/launchpad/plank/docks/dock1/'
value=subprocess.check_output(['gsettings','get',schema,'dock-items'],text=True).strip()
items=ast.literal_eval(value.removeprefix('@as '))
if name not in items:
    subprocess.run(['gsettings','set',schema,'dock-items',repr(items+[name])],check=True)
