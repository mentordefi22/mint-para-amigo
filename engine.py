#!/usr/bin/env python3
"""Selective Mint setup. Standard library only; backups stay on the recipient PC."""
import argparse
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from datetime import date

BASE = Path(__file__).resolve().parent
HOME = Path.home()
STATE = Path(os.environ.get('XDG_STATE_HOME', HOME / '.local/state')) / 'mint-friend'
CONFIG = Path(os.environ.get('XDG_CONFIG_HOME', HOME / '.config'))
STEPS = ('apps', 'terminal', 'numlock', 'cursor', 'battery', 'desktop', 'caliza', 'caliza-login', 'firefox', 'firewall', 'apps-flatpak')
DEFAULT = tuple(s for s in STEPS[:-1] if s != 'caliza-login')
SETTINGS = {
    'terminal': [('com.gexperts.Tilix.Keybindings', 'terminal-paste', "'<Primary>v'"),
                 ('org.cinnamon.desktop.default-applications.terminal', 'exec', "'tilix'"),
                 ('org.cinnamon.desktop.default-applications.terminal', 'exec-arg', "'--'")],
    'numlock': [('org.cinnamon.desktop.peripherals.keyboard', 'remember-numlock-state', 'true'),
                ('org.cinnamon.settings-daemon.peripherals.keyboard', 'remember-numlock-state', 'true'),
                ('org.cinnamon.desktop.peripherals.keyboard', 'numlock-state', 'true'),
                ('org.cinnamon.settings-daemon.peripherals.keyboard', 'numlock-state', "'on'")],
    'cursor': [('org.cinnamon.desktop.interface', 'cursor-theme', "'DMZ-Black'"),
               ('org.cinnamon.desktop.interface', 'cursor-size', '24'),
               ('org.gnome.desktop.interface', 'cursor-theme', "'DMZ-Black'"),
               ('org.gnome.desktop.interface', 'cursor-size', '24')],
    'desktop': [('org.cinnamon', 'desktop-effects', 'false'),
                ('org.cinnamon', 'startup-animation', 'false'),
                ('org.cinnamon', 'enable-animations', 'false'),
                ('org.cinnamon.desktop.interface', 'enable-animations', 'false'),
                ('org.gnome.desktop.interface', 'enable-animations', 'false'),
                ('org.cinnamon.desktop.screensaver', 'lock-enabled', 'true'),
                ('org.cinnamon.desktop.privacy', 'remember-recent-files', 'false')],
}
PATHS = {
    'com.gexperts.Tilix.Keybindings': '/com/gexperts/Tilix/keybindings/',
    'org.cinnamon': '/org/cinnamon/',
    'org.cinnamon.desktop.default-applications.terminal': '/org/cinnamon/desktop/applications/terminal/',
}


def run(args, **kw):
    return subprocess.run([str(x) for x in args], text=True, check=True, **kw)


def output(args):
    return run(args, capture_output=True).stdout.strip()


def fail(message):
    raise RuntimeError(message)


def path_for(schema, key):
    return PATHS.get(schema, '/' + schema.replace('.', '/') + '/') + key


def available(schema, key):
    p = subprocess.run(['gsettings', 'list-keys', schema], capture_output=True, text=True)
    return p.returncode == 0 and key in p.stdout.splitlines()


def settings(step):
    result = []
    for row in SETTINGS.get(step, []):
        if available(*row[:2]):
            result.append(row)
        elif step == 'desktop' and row[1] in ('enable-animations', 'startup-animation'):
            continue
        else:
            fail('Required setting unavailable: ' + ' '.join(row[:2]))
    return result


def journal(step):
    p = STATE / (step + '.json')
    return json.loads(p.read_text()) if p.exists() else {'settings': {}, 'files': {}}


def save(step, data):
    STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    p = STATE / (step + '.json')
    temp = p.with_suffix('.tmp')
    temp.write_text(json.dumps(data, indent=2) + '\n')
    temp.chmod(0o600)
    temp.replace(p)


def safe_path(p):
    for parent in (p, *p.parents):
        if parent.is_symlink():
            fail('Symbolic link refused: ' + str(p))


def file_snapshot(p):
    safe_path(p)
    return {'data': p.read_text(), 'mode': p.stat().st_mode & 0o777} if p.exists() else None


def file_write(p, node):
    safe_path(p)
    if node is None:
        p.unlink(missing_ok=True)
    else:
        p.parent.mkdir(parents=True, exist_ok=True)
        temp = p.with_name(p.name + '.mint-friend-tmp')
        with temp.open('x') as f:
            f.write(node['data'])
        temp.chmod(node['mode'])
        temp.replace(p)


def put_file(step, p, text):
    data = journal(step)
    old = file_snapshot(p)
    new = {'data': text, 'mode': old['mode'] if old else 0o600}
    if old == new:
        return
    key = str(p)
    if key in data['files'] and old != data['files'][key]['after']:
        fail('File changed since setup; review before continuing: ' + key)
    data['files'].setdefault(key, {'before': old})['after'] = new
    save(step, data)
    file_write(p, new)


def apply_settings(step):
    for schema, key, value in settings(step):
        if output(['gsettings', 'get', schema, key]) == value:
            continue
        data = journal(step)
        path = path_for(schema, key)
        old = output(['dconf', 'read', path])
        if path in data['settings'] and old not in (data['settings'][path]['after'], data['settings'][path]['before']):
            fail('Setting changed since setup: ' + path)
        data['settings'].setdefault(path, {'before': old})['after'] = value
        save(step, data)
        run(['gsettings', 'set', schema, key, value])


def installed():
    rows = output(['dpkg-query', '-W', '-f=${binary:Package} ${db:Status-Status}\n'])
    return {r.split()[0].split(':')[0] for r in rows.splitlines() if r.endswith(' installed')}


def package_list(kind):
    return [s for s in (BASE / ('apps-' + kind + '.txt')).read_text().splitlines() if s and not s.startswith('#')]


def caliza_module(step):
    name = 'caliza_login' if step == 'caliza-login' else 'caliza'
    spec = importlib.util.spec_from_file_location(name, BASE / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def cursor_module():
    spec = importlib.util.spec_from_file_location('cursor_setup', BASE / 'cursor' / 'instalar.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def batteries():
    return list((CONFIG / 'cinnamon/spices/power@cinnamon.org').glob('*.json'))


def battery_plan(p):
    data = json.loads(p.read_text())
    if not isinstance(data.get('labelinfo'), dict) or 'value' not in data['labelinfo']:
        fail('Unknown battery applet format: ' + p.name)
    data['labelinfo']['value'] = 'percentage'
    return json.dumps(data, indent=4) + '\n'


def system_call(action, step):
    return run(['sudo', sys.executable, '-B', BASE / 'engine.py', action, '--solo', step, '--system']).returncode


def check(step, system=False):
    if step in ('caliza', 'caliza-login'):
        return caliza_module(step).check()
    if step in SETTINGS and any(output(['gsettings', 'get', s, k]) != v for s, k, v in settings(step)):
        return False
    if step == 'apps':
        return set(package_list('apt')) <= installed()
    if step == 'apps-flatpak':
        if not shutil.which('flatpak'):
            return False
        return set(package_list('flatpak')) <= set(output(['flatpak', 'list', '--user', '--app', '--columns=application']).splitlines())
    if step == 'numlock':
        p = CONFIG / 'autostart/mint-friend-numlock.desktop'
        return (p.exists() and p.read_text() == numlock_entry()
                and bool(re.search(r'Num Lock:\s+on', output(['xset', 'q']))))
    if step == 'cursor':
        mod = cursor_module()
        receipt = HOME / '.local/state/caliza-cursor.json'
        if not receipt.exists():
            return False
        data = json.loads(receipt.read_text())
        return all(mod.snapshot(HOME / key) == row['after'] for key, row in data.items())
    if step == 'battery':
        if not batteries():
            return not any(Path('/sys/class/power_supply').glob('BAT*'))
        return all(json.loads(p.read_text())['labelinfo']['value'] == 'percentage' for p in batteries())
    if step == 'firefox':
        p = Path('/etc/firefox/policies/policies.json')
        desired = json.loads((BASE / 'firefox.json').read_text())['policies']
        return p.exists() and all(json.loads(p.read_text()).get('policies', {}).get(k) == v for k, v in desired.items())
    if step == 'firewall':
        if not shutil.which('ufw'):
            return False
        if not system:
            p = subprocess.run(['sudo', '-n', 'ufw', 'status', 'verbose'], capture_output=True, text=True, env={**os.environ, 'LC_ALL': 'C'})
            text = p.stdout
        else:
            text = output(['ufw', 'status', 'verbose'])
        return 'Status: active' in text and 'deny (incoming)' in text and 'allow (outgoing)' in text
    return True


def numlock_entry():
    return ('[Desktop Entry]\nType=Application\nName=NumLock on\n'
            'Exec=numlockx on\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n')


def apply(step, system):
    if step in ('caliza', 'caliza-login'):
        if step == 'caliza-login' and not system:
            system_call('apply', step)
            return
        if check(step, system):
            print('OK ' + step + ' (unchanged)')
            return
        caliza_module(step).apply()
        print('OK ' + step)
        return
    if check(step, system):
        print('OK ' + step + ' (unchanged)')
        return
    if step in ('firefox', 'firewall') and not system:
        system_call('apply', step)
        return
    if step in ('apps', 'apps-flatpak'):
        kind = 'apt' if step == 'apps' else 'flatpak'
        before = installed() if kind == 'apt' else set(output(['flatpak', 'list', '--user', '--app', '--columns=application']).splitlines())
        missing = sorted(set(package_list(kind)) - before)
        data = journal(step)
        data.setdefault('packages', [])
        data['packages'] = sorted(set(data['packages']) | set(missing))
        save(step, data)
        if kind == 'apt':
            run(['sudo', 'apt-get', 'update'])
            run(['sudo', 'apt-get', 'install', '--no-remove', '-y', *missing])
        else:

            remotes = output(['flatpak', 'remotes', '--user', '--columns=name']).splitlines()
            if 'flathub' not in remotes:
                fail('Add the official Flathub user remote after approval; see AGENTS.md')
            sources = [line.split() for line in output(['flatpak', 'remotes', '--user', '--columns=name,url']).splitlines()]
            if not any(row == ['flathub', 'https://dl.flathub.org/repo/'] for row in sources):
                fail('Unexpected Flathub URL; review the user remote before installing')
            run(['flatpak', 'install', '--user', '--noninteractive', '-y', 'flathub', *missing])
    elif step == 'firefox':
        p = Path('/etc/firefox/policies/policies.json')
        data = json.loads(p.read_text()) if p.exists() else {}
        desired = json.loads((BASE / 'firefox.json').read_text())['policies']
        conflicts = [k for k, v in desired.items() if k in data.get('policies', {}) and data['policies'][k] != v]
        if conflicts:
            fail('Existing Firefox policy conflict: ' + ', '.join(conflicts))
        data.setdefault('policies', {}).update(desired)
        put_file(step, p, json.dumps(data, indent=2) + '\n')
    elif step == 'firewall':
        if os.environ.get('SSH_CONNECTION'):
            fail('Run locally: firewall setup refuses an SSH session')

        data = journal(step)
        data.setdefault('active_before', 'Status: active' in output(['ufw', 'status']))
        for p in [Path('/etc/default/ufw'), *Path('/etc/ufw').rglob('*')]:
            if p.is_file():
                data['files'].setdefault(str(p), {'before': file_snapshot(p), 'after': None})
        save(step, data)
        try:
            run(['ufw', 'default', 'deny', 'incoming'])
            run(['ufw', 'default', 'allow', 'outgoing'])
            run(['ufw', '--force', 'enable'])
        finally:
            for p in Path('/etc/ufw').rglob('*'):
                if p.is_file():
                    data['files'].setdefault(str(p), {'before': None, 'after': None})
            for name in data['files']:
                data['files'][name]['after'] = file_snapshot(Path(name))
            save(step, data)
    else:
        if step == 'cursor':
            cursor_module().apply(HOME)
        if step == 'battery':
            if not batteries():
                fail('Battery present but no power applet: add Power Manager to the panel, then retry')
            for p in batteries():
                put_file(step, p, battery_plan(p))
        if step == 'numlock':
            if not shutil.which('numlockx'):
                fail('Install numlockx with the apps step first')
            data = journal(step)
            data.setdefault('led_before', bool(re.search(r'Num Lock:\s+on', output(['xset', 'q']))))
            save(step, data)
            put_file(step, CONFIG / 'autostart/mint-friend-numlock.desktop', numlock_entry())
        apply_settings(step)
        if step == 'numlock':
            run(['numlockx', 'on'])
        if step == 'cursor':
            run([sys.executable, '-B', BASE / 'cursor/refresh.py'])
    if not check(step, system):
        fail('Verification failed: ' + step)
    print('OK ' + step)


def undo(step, system, remove_apps):
    if step in ('caliza', 'caliza-login'):
        if step == 'caliza-login' and not system:
            system_call('undo', step)
            return
        caliza_module(step).undo()
        print('OK undo ' + step)
        return
    if step in ('firefox', 'firewall') and not system:
        system_call('undo', step)
        return
    data = journal(step)

    for key, row in data['settings'].items():
        if output(['dconf', 'read', key]) not in (row['after'], row['before']):
            fail('Undo conflict: ' + key)
    for name, row in data['files'].items():
        if file_snapshot(Path(name)) not in (row['after'], row['before']):
            fail('Undo conflict: ' + name)
    if step in ('apps', 'apps-flatpak') and data.get('packages'):
        if not remove_apps:
            print('Kept added apps; use --quitar-apps to remove them. No dependency cleanup is performed.')
            return
        if step == 'apps':
            run(['sudo', 'apt-get', 'remove', *data['packages']])
        else:
            run(['flatpak', 'uninstall', '--user', *data['packages']])
    if step == 'cursor' and (HOME / '.local/state/caliza-cursor.json').exists():
        cursor_module().apply(HOME, undo=True)
    for name, row in reversed(list(data['files'].items())):
        file_write(Path(name), row['before'])
    for key, row in reversed(list(data['settings'].items())):
        run(['dconf', 'write', key, row['before']] if row['before'] else ['dconf', 'reset', key])
    if step == 'firewall' and 'active_before' in data:
        run(['ufw', 'reload'] if data['active_before'] else ['ufw', 'disable'])
    if step == 'numlock' and 'led_before' in data:
        run(['numlockx', 'on' if data['led_before'] else 'off'])
    (STATE / (step + '.json')).unlink(missing_ok=True)
    if step == 'cursor':
        run([sys.executable, '-B', BASE / 'cursor/refresh.py'])
    print('OK undo ' + step)


def mint_info():
    data = {}
    for line in Path('/etc/os-release').read_text().splitlines():
        if '=' in line:
            key, value = line.split('=', 1)
            data[key] = value.strip('"')
    return data


def main():
    global STATE
    ap = argparse.ArgumentParser(description='Inspect, apply or undo selected Linux Mint settings')
    ap.add_argument('action', choices=('check', 'apply', 'undo'))
    ap.add_argument('--solo', choices=STEPS)
    ap.add_argument('--confirmar', action='store_true', help='Use only after the owner approved the plan and created a snapshot')
    ap.add_argument('--quitar-apps', action='store_true')
    ap.add_argument('--system', action='store_true', help=argparse.SUPPRESS)
    args = ap.parse_args()
    os.environ['LC_ALL'] = 'C'
    info = mint_info()
    print('Mint: ' + info.get('VERSION_ID', 'unknown') + '; Ubuntu base: ' + info.get('UBUNTU_CODENAME', 'unknown'))
    print('Session: ' + os.environ.get('XDG_CURRENT_DESKTOP', 'unknown') + ' / ' + os.environ.get('XDG_SESSION_TYPE', 'unknown'))
    if args.system:
        if os.geteuid() != 0 or args.solo not in ('firefox', 'firewall', 'caliza-login'):
            fail('Invalid privileged invocation')
        STATE = Path('/var/lib/mint-friend')
    elif os.geteuid() == 0 and args.action != 'check':
        fail('Run as the desktop user, without sudo')
    if args.action == 'apply':
        if not args.system and not args.confirmar:
            fail('Create a Timeshift snapshot, approve the plan, then pass --confirmar')
        major = int(info.get('VERSION_ID', '0').split('.')[0])
        supported = {21: date(2027, 4, 30), 22: date(2029, 4, 30)}
        bases = {21: 'jammy', 22: 'noble'}
        if (info.get('ID') != 'linuxmint' or major not in supported
                or date.today() > supported[major] or info.get('UBUNTU_CODENAME') != bases[major]):
            fail('Unsupported or unknown Mint release: read UPGRADE.md; no changes made')
        if not args.system and (os.environ.get('XDG_SESSION_TYPE') != 'x11' or 'cinnamon' not in os.environ.get('XDG_CURRENT_DESKTOP', '').lower()):
            fail('Use a local Cinnamon X11 session; no changes made')
    selected = (args.solo,) if args.solo else (STEPS if args.action == 'check' else DEFAULT)
    if args.action == 'check':
        missing = False
        for step in selected:
            try:
                ok = check(step, args.system)
                print(('OK ' if ok else 'FALTA ') + step)
                missing |= not ok
            except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError, KeyError, TypeError) as e:
                print('FALTA ' + step + ': ' + str(e))
                missing = True
        return int(missing)
    safe_path(STATE)
    STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (STATE / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for step in (reversed(selected) if args.action == 'undo' else selected):
            if args.action == 'apply':
                apply(step, args.system)
            else:
                undo(step, args.system, args.quitar_apps)
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError, KeyError, TypeError) as error:
        print('Error: ' + str(error), file=sys.stderr)
        sys.exit(2)
