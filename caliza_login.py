#!/usr/bin/env python3
"""Optional LightDM transaction, requiring a separately selected and approved setup step."""
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess

BASE = Path(__file__).resolve().parent
ROOT = Path('/')
STATE = Path('/var/lib/mint-friend/caliza-login.json')


def targets():
    result = {}
    for name in ('caliza-greeter', 'caliza-greeter.css'):
        result['/usr/share/caliza-friend-greeter/' + name] = ((BASE/'caliza/greeter'/name).read_bytes(), 0o755 if name == 'caliza-greeter' else 0o644)
    from PIL import Image, ImageFilter
    import io
    image = Image.open(BASE/'caliza/home/.local/share/backgrounds/caliza/night.png').convert('RGB').filter(ImageFilter.GaussianBlur(16))
    buf = io.BytesIO(); image.save(buf, format='JPEG')
    result['/usr/share/caliza-friend-greeter/fondo.jpg'] = (buf.getvalue(), 0o644)
    for p in (BASE/'caliza/home/.local/share/fonts/caliza').glob('*.ttf'):
        result['/usr/local/share/fonts/caliza-friend/'+p.name] = (p.read_bytes(), 0o644)
    result['/usr/share/xgreeters/caliza-friend.desktop'] = (b'[Desktop Entry]\nName=Caliza\nExec=/usr/share/caliza-friend-greeter/caliza-greeter\nType=Application\n', 0o644)
    result['/etc/lightdm/lightdm.conf.d/92-caliza-friend.conf'] = (b'[Seat:*]\ngreeter-session=caliza-friend\n', 0o644)
    return result


def path(name):
    p = ROOT / name.lstrip('/')
    if any(a.is_symlink() for a in (p, *p.parents)):
        raise RuntimeError('Symbolic link refused: '+name)
    return p


def snapshot(p):
    return {'data': base64.b64encode(p.read_bytes()).decode(), 'mode': p.stat().st_mode & 0o777} if p.exists() else None


def write(p, node):
    if node is None:
        p.unlink(missing_ok=True)
    else:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(p.name+'.caliza-tmp')
        with tmp.open('xb') as f:
            f.write(base64.b64decode(node['data']))
        tmp.chmod(node['mode']); tmp.replace(p)


def check():
    if ROOT == Path('/') and os.geteuid() != 0:
        p = subprocess.run(['sudo','-n','/usr/bin/python3','-B',str(BASE/'engine.py'),'check','--solo','caliza-login','--system'],capture_output=True,text=True)
        if p.returncode not in (0,1):
            raise RuntimeError('Login inspection requires sudo permission: '+p.stderr.strip())
        return p.returncode == 0
    if not STATE.is_file():
        return False
    data = json.loads(STATE.read_text())
    return data.get('complete', False) and all(snapshot(path(p)) == row['after'] for p,row in data['files'].items())


def apply():
    if ROOT == Path('/'):
        subprocess.run(['/usr/bin/python3', '-c', 'import gi; gi.require_version("LightDM", "1"); from gi.repository import LightDM'], check=True)
        if not Path('/usr/sbin/slick-greeter').is_file():
            raise RuntimeError('Caliza fallback requires slick-greeter')
        for root in ('/etc/lightdm/lightdm.conf', '/etc/lightdm/lightdm.conf.d'):
            ps = [Path(root)] if Path(root).is_file() else Path(root).glob('*.conf')
            for p in ps:
                if p.name != '92-caliza-friend.conf' and any(line.strip().startswith('greeter-session=') and (line.strip() != 'greeter-session=slick-greeter' or p.name == 'lightdm.conf' or p.name > '92-caliza-friend.conf') for line in p.read_text().splitlines()):
                    raise RuntimeError('Review an existing greeter-session directive before applying Caliza: '+str(p))
    wanted = targets()
    data = json.loads(STATE.read_text()) if STATE.exists() else {'files': {}, 'complete': False}
    STATE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    for name,(raw,mode) in wanted.items():
        p = path(name); before = snapshot(p)
        if name in data['files'] and before not in (data['files'][name]['before'], data['files'][name]['after']):
            raise RuntimeError('Login conflict: '+name)
        data['files'].setdefault(name, {'before': before})['after'] = {'data': base64.b64encode(raw).decode(), 'mode':mode}
        STATE.write_text(json.dumps(data)); STATE.chmod(0o600)
        write(p,data['files'][name]['after'])
    data['complete'] = True; STATE.write_text(json.dumps(data))
    if ROOT == Path('/'):
        subprocess.run(['fc-cache','-f','/usr/local/share/fonts/caliza-friend'],check=True)
    if not check():
        raise RuntimeError('Login verification failed')


def undo():
    if not STATE.exists():
        return
    data = json.loads(STATE.read_text())
    for name,row in data['files'].items():
        if snapshot(path(name)) not in (row['before'],row['after']):
            raise RuntimeError('Login undo conflict: '+name)
    for name,row in reversed(list(data['files'].items())):
        write(path(name),row['before'])
    STATE.unlink()
    if ROOT == Path('/'):
        subprocess.run(['fc-cache','-f'],check=True)
