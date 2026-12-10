#!/usr/bin/env python3
"""Own one dock process and restart it while this desktop session exists."""
import fcntl
import json
import os
from pathlib import Path
import signal
import shutil
import subprocess
import time

state = Path(os.environ.get('XDG_STATE_HOME', Path.home()/'.local/state')) / 'mint-friend'
state.mkdir(parents=True, exist_ok=True)
manager = subprocess.run(['busctl','--user','--acquired','--list','--no-pager','--no-legend'],capture_output=True,text=True)
if manager.returncode == 0 and 'org.freedesktop.systemd1 ' in manager.stdout:
    variables = [key for key in ('DISPLAY','XAUTHORITY','DBUS_SESSION_BUS_ADDRESS') if key in os.environ]
    subprocess.run(['systemctl','--user','import-environment',*variables],check=True)
lock = (state/'dock.lock').open('a')
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    raise SystemExit(0)
(state/'dock.pid').write_text(str(os.getpid()))
(state/'dock.pid').chmod(0o600)
child = None
alive = True

def stop(signum, frame):
    global alive
    alive = False
    if child and child.poll() is None:
        child.terminate()

signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGINT, stop)
while alive:
    if subprocess.run(['xset', 'q'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        break
    child = subprocess.Popen([shutil.which('plank')])
    while alive and child.poll() is None:
        try:
            child.wait(timeout=60)
        except subprocess.TimeoutExpired:
            data = json.loads((state/'caliza.json').read_text())
            desired = 'light' if 7 <= time.localtime().tm_hour < 19 else 'dark'
            if data.get('mode') == 'auto' and data.get('resolved') != desired:
                subprocess.run(['/usr/bin/python3', str(Path(__file__).parent/'runtime.py'), 'mode', 'auto'], check=True)
    if child.poll() is None:
        child.terminate(); child.wait()
    if alive:
        time.sleep(2)

if (state/'dock.pid').exists() and (state/'dock.pid').read_text() == str(os.getpid()):
    (state/'dock.pid').unlink()
