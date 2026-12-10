#!/usr/bin/env python3
"""Caliza desktop transaction. Local backups, per-file ownership and conflict-aware undo."""
import base64
import configparser
import io
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time

BASE = Path(__file__).resolve().parent
HOME = Path.home()
STATE = Path(os.environ.get('XDG_STATE_HOME', HOME / '.local/state')) / 'mint-friend'
RECEIPT = STATE / 'caliza.json'
CONFIG = Path(os.environ.get('XDG_CONFIG_HOME', HOME / '.config'))


def run(*args):
    return subprocess.check_output(list(map(str, args)), text=True).strip()


def save(data):
    STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    p = RECEIPT.with_suffix('.tmp')
    p.write_text(json.dumps(data, indent=2) + '\n')
    p.chmod(0o600)
    p.replace(RECEIPT)


def safe(p):
    if any(a.is_symlink() for a in (p, *p.parents)):
        raise RuntimeError('Symbolic link refused: ' + str(p))


def snapshot(p):
    safe(p)
    return {'data': base64.b64encode(p.read_bytes()).decode(), 'mode': p.stat().st_mode & 0o777} if p.exists() else None


def equivalent(p, actual, expected):
    if actual == expected:
        return True
    if p.name != 'dock.theme' or actual is None or expected is None or actual['mode'] != expected['mode']:
        return False
    def values(node):
        parser = configparser.ConfigParser()
        parser.read_string(base64.b64decode(node['data']).decode())
        result = {}
        for section in parser.sections():
            for key, value in parser[section].items():
                try:
                    value = float(value)
                except ValueError:
                    pass
                result[section, key] = value
        return result
    return values(actual) == values(expected)


def write(p, node):
    safe(p)
    if node is None:
        p.unlink(missing_ok=True)
    else:
        p.parent.mkdir(parents=True, exist_ok=True)
        temp = p.with_name(p.name + '.caliza-tmp')
        with temp.open('xb') as f:
            f.write(base64.b64decode(node['data']))
        temp.chmod(node['mode'])
        temp.replace(p)


def put(data, path, raw, mode=0o644):
    old = snapshot(path)
    new = {'data': base64.b64encode(raw).decode(), 'mode': mode}
    key = str(path)
    if key in data['files'] and not any(equivalent(path, old, node) for node in (data['files'][key]['after'], data['files'][key]['before'])):
        raise RuntimeError('Caliza file conflict: ' + key)
    data['files'].setdefault(key, {'before': old})['after'] = new
    save(data)
    if old != new:
        write(path, new)


def setting(data, schema, key, value, path=None):
    path = path or '/' + schema.replace('.', '/') + '/' + key
    old = run('dconf', 'read', path)
    row = data['settings'].get(path)
    if row and old not in (row['before'], row['after'], value):
        raise RuntimeError('Caliza setting conflict: ' + path)
    data['settings'].setdefault(path, {'before': old})['after'] = value
    save(data)
    if old != value:
        run('gsettings', 'set', schema, key, value)


def mode(data, selected):
    dark = selected == 'dark' or (selected == 'auto' and not 7 <= time.localtime().tm_hour < 19)
    data['mode'] = selected
    data['resolved'] = 'dark' if dark else 'light'
    setting(data, 'net.launchpad.plank.dock.settings:/net/launchpad/plank/docks/dock1/', 'theme', repr('Caliza-Dark' if dark else 'Caliza-Light'), '/net/launchpad/plank/docks/dock1/theme')
    for schema in ('org.cinnamon.desktop.interface', 'org.gnome.desktop.interface'):
        setting(data, schema, 'gtk-theme', repr('Caliza-Modo-Oscuro-v1' if dark else 'Caliza-Modo-Claro-v1'))
    setting(data, 'org.gnome.desktop.interface', 'color-scheme', repr('prefer-dark' if dark else 'prefer-light'))
    setting(data, 'org.x.apps.portal', 'color-scheme', repr('prefer-dark' if dark else 'prefer-light'))
    setting(data, 'org.cinnamon.theme', 'name', repr('Caliza-Shell-Dark' if dark else 'Caliza-Shell-Light'), '/org/cinnamon/theme/name')
    setting(data, 'org.gnome.desktop.background', 'picture-uri', repr((HOME / '.local/share/backgrounds/caliza' / ('night.png' if dark else 'day.png')).as_uri()))
    setting(data, 'org.cinnamon.desktop.background', 'picture-uri', repr((HOME / '.local/share/backgrounds/caliza' / ('night.png' if dark else 'day.png')).as_uri()))
    save(data)


def check():
    if not RECEIPT.is_file():
        return False
    data = json.loads(RECEIPT.read_text())
    if not data.get('complete'):
        return False
    failures = ['file: '+p for p, r in data['files'].items() if not equivalent(Path(p), snapshot(Path(p)), r['after'])]
    failures += ['setting: '+p+' expected '+r['after']+' actual '+run('dconf','read',p) for p,r in data['settings'].items() if run('dconf','read',p)!=r['after']]
    for item in failures:
        print('Caliza mismatch '+item, file=sys.stderr)
    if not dock_alive():
        failures.append('dock supervisor is not running')
    return not failures


def dock_alive():
    pidfile = STATE / 'dock.pid'
    try:
        pid = int(pidfile.read_text())
        return str(HOME / '.local/lib/caliza-friend/dock.py').encode() in Path(f'/proc/{pid}/cmdline').read_bytes()
    except (FileNotFoundError, ValueError, ProcessLookupError):
        return False


def dimensions():
    text = run('xrandr', '--current')
    m = re.search(r'current (\d+) x (\d+)', text)
    if not m:
        raise RuntimeError('Cannot read the local display size')
    return tuple(map(int, m.groups()))


def native_menu():
    source = Path('/usr/share/cinnamon/applets/menu@cinnamon.org')
    code = (source/'applet.js').read_text()
    marker = 'case "add_to_panel":'
    item = '_ ("Add to panel"), "add_to_panel"'.replace('_ (','_(')
    if code.count(marker) != 1 or code.count(item) != 1:
        raise RuntimeError('Unrecognized Cinnamon menu version; review its Add to dock adapter before applying')
    action = 'case "add_to_dock":\n                Util.spawn(["/usr/bin/python3", GLib.get_home_dir()+"/.local/lib/caliza-friend/dock-item.py", this._appButton.app.get_app_info().get_filename()]);\n                break;\n            '
    code = code.replace(marker, action+marker).replace(item, '"Add to dock", "add_to_dock"')
    code = code.replace('menu@cinnamon.org', 'caliza-menu@sistema')
    schema = json.loads((source/'settings-schema.json').read_text())
    for key,value in [('menu-custom',True),('menu-label',''),('menu-icon-size',24),('menu-icon',str(HOME/'.local/share/caliza/iconos/caliza-olivo-symbolic.svg'))]:
        schema[key]['default'] = value
    return code,schema


def apply():
    for name in ('plank', 'cinnamon-screensaver', 'xrandr', 'gsettings', 'dconf'):
        if not shutil.which(name):
            raise RuntimeError('Install the Caliza dependency after approval: ' + name)
    for p in ('/usr/share/themes/Mint-Y-Blue/gtk-3.0/gtk.css', '/usr/share/themes/Mint-Y-Dark-Blue/cinnamon/cinnamon.css'):
        if not Path(p).exists():
            raise RuntimeError('Required Mint theme unavailable: ' + p)
    data = json.loads(RECEIPT.read_text()) if RECEIPT.exists() else {'files': {}, 'settings': {}, 'complete': False}
    menu_code, menu_schema = native_menu()
    put(data, HOME / '.local/share/caliza/iconos/caliza-olivo-symbolic.svg', (BASE / 'caliza/home/.local/share/caliza/iconos/caliza-olivo-oscuro.svg').read_bytes())
    w, h = dimensions()
    for p in sorted((BASE / 'caliza/home').rglob('*')):
        if p.is_file():
            rel = p.relative_to(BASE / 'caliza/home')
            raw = p.read_bytes()
            try:
                raw = raw.decode().replace('@HOME@', str(HOME)).encode()
            except UnicodeDecodeError:
                pass
            put(data, HOME / rel, raw)
    for label, bg, fg, base in [('Light','#F4EEE6','#293943','Mint-Y-Blue'),('Dark','#253139','#F3EDE3','Mint-Y-Dark-Blue')]:
        css = '@import url("/usr/share/themes/'+base+'/cinnamon/cinnamon.css");\n'
        css += '#panel { background-color: '+bg+'; color: '+fg+'; font-family: Inter; height: 36px; border: none; } .panel-button, .applet-label, .applet-icon { color: '+fg+'; } .popup-menu-content { background: '+bg+'; color: '+fg+'; border-radius: 18px; }\n'
        if label == 'Dark':
            bar = '#panel.panel-top.panel-top '
            css += bar+'.applet-box.applet-box.caliza-clock.caliza-clock .applet-label.applet-label, '+bar+'.applet-box.applet-box.caliza-clock.caliza-clock:hover .applet-label.applet-label, '+bar+'.applet-box.applet-box.caliza-clock.caliza-clock:checked .applet-label.applet-label { color: '+fg+'; }\n'
            css += bar+'.applet-box.applet-box.caliza-clock.caliza-clock:hover, '+bar+'.applet-box.applet-box.caliza-clock.caliza-clock:checked { background-color: rgba(37, 49, 57, 0.45); }\n'
            css += bar+'.caliza-wsb.caliza-wsb .caliza-wsb-digit.caliza-wsb-digit { color: #bcc8cc; }\n'
            css += bar+'.caliza-wsb.caliza-wsb .caliza-wsb-ocupado.caliza-wsb-ocupado .caliza-wsb-digit.caliza-wsb-digit, '+bar+'.caliza-wsb.caliza-wsb .caliza-wsb-pill.caliza-wsb-pill:hover .caliza-wsb-digit.caliza-wsb-digit { color: '+fg+'; }\n'
            css += bar+'.caliza-wsb.caliza-wsb .caliza-wsb-activo.caliza-wsb-activo .caliza-wsb-digit.caliza-wsb-digit { color: #ffffff; }\n'
        put(data, HOME / ('.themes/Caliza-Shell-'+label+'/cinnamon/cinnamon.css'), css.encode())
    for label, fill in [('Light','244;;238;;230'),('Dark','37;;49;;57')]:
        raw = (BASE/'caliza/home/.local/share/plank/themes/Caliza/dock.theme').read_text()
        raw = re.sub(r'(?m)^(FillStartColor\s*=\s*).*$', lambda m:m[1]+fill+';;168', raw)
        raw = re.sub(r'(?m)^(FillEndColor\s*=\s*).*$', lambda m:m[1]+fill+';;162', raw)
        put(data, HOME / ('.local/share/plank/themes/Caliza-'+label+'/dock.theme'), raw.encode())
    menu = HOME / '.local/share/cinnamon/applets/caliza-menu@sistema'
    put(data, menu/'applet.js', menu_code.encode())
    for dependency in Path('/usr/share/cinnamon/applets/menu@cinnamon.org').glob('*.js'):
        if dependency.name != 'applet.js':
            put(data, menu/dependency.name, dependency.read_bytes())
    put(data, menu/'settings-schema.json', json.dumps(menu_schema).encode())
    put(data, menu/'metadata.json', json.dumps({'uuid':'caliza-menu@sistema','name':'Caliza Menu','description':'Applications and Add to dock','max-instances':1}).encode())
    runtime = HOME / '.local/lib/caliza-friend/runtime.py'
    put(data, runtime, Path(__file__).read_bytes(), 0o755)
    for name in ('dock.py', 'dock-item.py'):
        src = BASE / 'caliza' / name
        put(data, HOME / '.local/lib/caliza-friend' / name, src.read_bytes(), 0o755)
    applet = HOME / '.local/share/cinnamon/applets/caliza-appearance@sistema'
    put(data, applet / 'applet.js', (BASE / 'caliza/applet.js').read_bytes())
    put(data, applet / 'metadata.json', json.dumps({'uuid': applet.name, 'name': 'Caliza Appearance', 'description': 'Auto, Light and Dark', 'max-instances': 1}).encode())
    xlet = HOME / '.local/share/cinnamon/desklets/caliza-board@sistema'
    if not (CONFIG / 'caliza/widgets.json').exists():
        cfg = {'screen': {'k': max(.6,min(1.5,w/1920,h/1080)), 'x': 0, 'y': 0, 'w':w,'h':h}, 'city': '', 'lat': None, 'lon': None, 'cards': {'70': {'kind': 'system', 'size': [4, 2]}, '71': {'kind': 'weather', 'size': [2, 2]}, '72': {'kind': 'calendar', 'size': [3, 3]}, '73': {'kind': 'daylight', 'size': [3, 3]}}}
        put(data, CONFIG / 'caliza/widgets.json', (json.dumps(cfg, indent=2)+'\n').encode(), 0o600)
    k = max(.6,min(1.5,w/1920,h/1080))
    rows = [f'caliza-board@sistema:{i}:{round((32+col*94)*k)}:{round((64+row*94)*k)}' for i,col,row in [(70,0,0),(71,4,0),(72,0,2),(73,3,2)]]
    settings = [
        ('org.cinnamon', 'enabled-desklets', repr(rows)),
        ('org.cinnamon', 'next-desklet-id', str(max(74,int(run('gsettings','get','org.cinnamon','next-desklet-id'))))),
        ('org.cinnamon', 'next-applet-id', str(max(69,int(run('gsettings','get','org.cinnamon','next-applet-id'))))),
        ('org.cinnamon', 'panels-enabled', "['1:0:top']"),
        ('org.cinnamon', 'panels-height', "['1:36']"),
        ('org.cinnamon', 'enabled-applets', repr(['panel1:left:0:caliza-menu@sistema:60', 'panel1:left:1:caliza-workspaces@sistema:61', 'panel1:right:0:systray@cinnamon.org:62', 'panel1:right:1:xapp-status@cinnamon.org:63', 'panel1:right:2:network@cinnamon.org:64', 'panel1:right:3:sound@cinnamon.org:65', 'panel1:right:4:power@cinnamon.org:66', 'panel1:right:5:caliza-appearance@sistema:67', 'panel1:right:6:calendar@cinnamon.org:68'])),
        ('org.cinnamon', 'desktop-effects', 'false'),
        ('org.cinnamon', 'startup-animation', 'false'),
        ('org.cinnamon.desktop.interface', 'enable-animations', 'false'),
        ('org.cinnamon.desktop.interface', 'icon-theme', "'Caliza'"),
        ('org.cinnamon.desktop.interface', 'font-name', "'Inter 10'"),
        ('org.cinnamon.desktop.interface', 'cursor-theme', "'DMZ-Black'"),
        ('org.cinnamon.desktop.interface', 'cursor-size', '24'),
        ('org.cinnamon.desktop.wm.preferences', 'theme', "'Caliza-Y'"),
        ('org.cinnamon.desktop.screensaver', 'lock-enabled', 'true'),
        ('org.cinnamon.desktop.screensaver', 'floating-widgets', 'false'),
        ('org.cinnamon.desktop.screensaver', 'font-time', "'Inter Light 88'"),
        ('org.cinnamon.desktop.screensaver', 'font-date', "'Inter Medium 18'"),
        ('org.cinnamon.desktop.screensaver', 'use-custom-format', 'true'),
        ('org.cinnamon.desktop.screensaver', 'time-format', "'%H:%M'"),
        ('org.cinnamon.desktop.screensaver', 'date-format', "'%A, %B %e'"),
    ]
    for row in settings:
        setting(data, *row)
    for schema in ('org.cinnamon.desktop.interface', 'org.gnome.desktop.interface'):
        setting(data, schema, 'enable-animations', 'false')
    css = HOME / '.themes/Caliza-Y/gtk-3.0/caliza-lock/pantalla.css'
    dx = round((w + 530) / 4) if 530 > w/3 else round(w/3)
    dy = round(h/2 - min(246,h/3)/2 + 40 - 33 - 62*h/1080)
    put(data, css, (f'.csstage .clock > box {{ margin-left: {dx}px; margin-right: -{dx}px; margin-top: -{dy}px; margin-bottom: {dy}px; }}\n.csstage .unlockbox {{ margin-top: {2*round(h*.29)}px; }}\n').encode())
    from PIL import Image, ImageFilter
    import io
    image = Image.open(HOME / '.local/share/backgrounds/caliza/night.png').convert('RGB').filter(ImageFilter.GaussianBlur(16))
    buf = io.BytesIO(); image.save(buf, format='JPEG')
    put(data, css.parent / 'fondo.jpg', buf.getvalue())
    command = f'/usr/bin/python3 {HOME}/.local/lib/caliza-friend/dock.py'
    put(data, CONFIG / 'autostart/caliza-dock.desktop', ('[Desktop Entry]\nType=Application\nName=Caliza Dock\nExec='+command+'\nX-GNOME-Autostart-enabled=true\n').encode())
    unit = '[Unit]\nDescription=Caliza dock\n[Service]\nExecStart='+command+'\nRestart=always\nRestartSec=2\n[Install]\nWantedBy=default.target\n'
    put(data, CONFIG / 'systemd/user/caliza-friend-dock.service', unit.encode())
    run('fc-cache', '-f', HOME / '.local/share/fonts/caliza')
    mode(data, data.get('mode', 'light'))
    data['complete'] = True
    save(data)
    start_dock(data)
    if not check():
        raise RuntimeError('Caliza verification failed')


def start_dock(data):
    item_key = '/net/launchpad/plank/docks/dock1/dock-items'
    initial_items = run('dconf','read',item_key)
    launchers = CONFIG / 'plank/dock1/launchers'
    initial_files = {str(p) for p in launchers.glob('*')}
    manager = subprocess.run(['busctl', '--user', '--acquired', '--list', '--no-pager', '--no-legend'], capture_output=True, text=True)
    if manager.returncode == 0 and 'org.freedesktop.systemd1 ' in manager.stdout:
        run('systemctl', '--user', 'import-environment', 'DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS')
        run('systemctl', '--user', 'daemon-reload')
        run('systemctl', '--user', 'enable', '--now', 'caliza-friend-dock.service')
        data['dock_service'] = True
    else:
        log = (STATE / 'caliza-dock.log').open('a')
        process = subprocess.Popen(['/usr/bin/python3', str(HOME / '.local/lib/caliza-friend/dock.py')], stdout=log, stderr=log)
        data['dock_pid'] = process.pid
    if not initial_items and not initial_files:
        for attempt in range(50):
            current_items = run('dconf','read',item_key)
            if current_items:
                break
            time.sleep(.1)
        if current_items:
            data['settings'][item_key] = {'before':initial_items,'after':current_items}
        for p in launchers.glob('*'):
            if p.is_file() and str(p) not in initial_files:
                data['files'][str(p)] = {'before':None,'after':snapshot(p)}
    save(data)


def stop_dock(data):
    if data.get('dock_service'):
        run('systemctl', '--user', 'disable', '--now', 'caliza-friend-dock.service')
    pidfile = STATE / 'dock.pid'
    pid = int(pidfile.read_text()) if pidfile.exists() else data.get('dock_pid')
    if pid:
        try:
            if str(HOME / '.local/lib/caliza-friend/dock.py').encode() in Path(f'/proc/{pid}/cmdline').read_bytes():
                os.kill(pid, signal.SIGTERM)
                for attempt in range(50):
                    if not Path(f'/proc/{pid}/cmdline').exists() or not Path(f'/proc/{pid}/cmdline').read_bytes():
                        break
                    time.sleep(.1)
        except FileNotFoundError:
            pass


def undo():
    if not RECEIPT.exists():
        return
    data = json.loads(RECEIPT.read_text())
    for p, row in data['files'].items():
        if not any(equivalent(Path(p), snapshot(Path(p)), node) for node in (row['before'], row['after'])):
            raise RuntimeError('Caliza undo conflict: ' + p)
    for p, row in data['settings'].items():
        if run('dconf', 'read', p) not in (row['before'], row['after']):
            raise RuntimeError('Caliza undo conflict: ' + p)
    stop_dock(data)
    for p, row in reversed(list(data['settings'].items())):
        run('dconf', 'write', p, row['before']) if row['before'] else run('dconf', 'reset', p)
    for p, row in reversed(list(data['files'].items())):
        write(Path(p), row['before'])
    RECEIPT.unlink()


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == 'mode' and sys.argv[2] in ('light', 'dark', 'auto'):
        import fcntl
        with (STATE / 'lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            mode(json.loads(RECEIPT.read_text()), sys.argv[2])
    else:
        raise SystemExit('Use the setup entry points; appearance menu: Auto / Light / Dark')
