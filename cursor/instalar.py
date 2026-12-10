#!/usr/bin/python3
"""Owned cursor aliases and key-level config patch. No apps, services or dconf changes.
Requires explicit HOME. Review with manager before targeting the real HOME.
"""
import argparse, hashlib, json, os, re
from pathlib import Path
ALIASES={'default':'left_ptr','text':'xterm','pointer':'hand2','ew-resize':'sb_h_double_arrow','col-resize':'sb_h_double_arrow','ns-resize':'sb_v_double_arrow','row-resize':'sb_v_double_arrow','nwse-resize':'bd_double_arrow','nesw-resize':'fd_double_arrow','n-resize':'top_side','s-resize':'bottom_side','w-resize':'left_side','e-resize':'right_side','nw-resize':'top_left_corner','ne-resize':'top_right_corner','sw-resize':'bottom_left_corner','se-resize':'bottom_right_corner','alias':'dnd-link','not-allowed':'crossed_circle','no-drop':'dnd-none','wait':'watch','progress':'left_ptr_watch','grab':'hand1','all-scroll':'fleur'}
THEME='DMZ-Black'; SYSTEM=Path('/usr/share/icons')/THEME/'cursors'
def sha(b):return hashlib.sha256(b).hexdigest()
def settings(text,keys):
    lines=(text+('\n' if text and not text.endswith('\n') else '')).splitlines(keepends=True);section=False;seen=set();out=[]
    for line in lines:
        if line.strip().startswith('['):
            if section:
                out.extend(f'{k}={v}\n' for k,v in keys.items() if k not in seen)
            section=line.strip()=='[Settings]'
        m=re.match(r'\s*([^#;=]+?)\s*=.*',line)
        if section and m and m[1] in keys:
            if m[1] not in seen:out.append(f'{m[1]}={keys[m[1]]}\n');seen.add(m[1])
        else:out.append(line)
    if not any(l.strip()=='[Settings]' for l in lines):out.append('\n[Settings]\n');section=True
    if section:out.extend(f'{k}={v}\n' for k,v in keys.items() if k not in seen)
    return ''.join(out)
def snapshot(p):
    if p.is_symlink():return {'link':os.readlink(p),'data':None,'mode':0o600}
    if p.exists():return {'data':p.read_text(),'mode':p.stat().st_mode&0o777}
    return {'data':None,'mode':0o600}
def write_node(p,node):
    p.parent.mkdir(parents=True,exist_ok=True)
    if 'link' in node:
        if p.exists() or p.is_symlink():p.unlink()
        p.symlink_to(node['link']);return
    data=node['data'];mode=node['mode']
    if data is None:p.unlink(missing_ok=True);return
    tmp=p.with_name(p.name+'.cursor-tmp')
    fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_EXCL,mode)
    try:
        with os.fdopen(fd,'w') as f:f.write(data)
        os.chmod(tmp,mode);os.replace(tmp,p)
    finally:
        if tmp.exists():tmp.unlink()
def apply(home,undo=False,fail_after=None):
    home=home.resolve();receipt=home/'.local/state/caliza-cursor.json'
    for path in [receipt,*receipt.parents]:
        if path==home:break
        if path.is_symlink():raise RuntimeError('Symlink receipt ancestor')
    if undo:
        rows=json.loads(receipt.read_text())
        # Preflight every target before modifying any: never clobber concurrent edits.
        for rel,r in rows.items():
            target=home/rel
            if target.is_absolute() and (Path(rel).is_absolute() or '..' in Path(rel).parts):raise RuntimeError('Invalid receipt path')
            for parent in target.parents:
                if parent==home:break
                if parent.is_symlink():raise RuntimeError('Symlink ancestor')
            if snapshot(home/rel)!=r['after']:raise RuntimeError('Conflict: '+rel)
        for rel,r in reversed(list(rows.items())):write_node(home/rel,r['before'])
        receipt.unlink();return
    if receipt.exists():
        rows=json.loads(receipt.read_text())
        if all(snapshot(home/k)==r['after'] for k,r in rows.items()):return
        raise RuntimeError('Receipt conflict')
    plan={}
    def ancestors(rel):
        for part in (home/rel).relative_to(home).parents:
            if (home/part).is_symlink():raise RuntimeError('Symlink ancestor: '+str(part))
    def add_node(rel,node):
        ancestors(rel)
        before=snapshot(home/rel)
        if before!=node:plan[rel]={'before':before,'after':node}
    def add(rel,data):
        ancestors(rel)
        before=snapshot(home/rel)
        if 'link' in before:raise RuntimeError('Symlink config refused: '+rel)
        add_node(rel,{'data':data,'mode':before['mode']})
    for name,target in ALIASES.items():
        assert (SYSTEM/target).is_file(),target
        rel='.icons/DMZ-Black/cursors/'+name
        node={'link':str(SYSTEM/target),'data':None,'mode':0o600}
        current=snapshot(home/rel)
        if current['data'] is not None or ('link' in current and current!=node):
            raise RuntimeError('Alias conflict: '+rel)
        add_node(rel,node)
    for rel in ('.config/gtk-3.0/settings.ini','.config/gtk-4.0/settings.ini'):
        p=home/rel
        add(rel,settings(snapshot(p)['data'] or '',{'gtk-cursor-theme-name':THEME,'gtk-cursor-theme-size':'24'}))
    for rel,new,pattern in [('.gtkrc-2.0','gtk-cursor-theme-name="DMZ-Black"\ngtk-cursor-theme-size=24\n',r'^\s*gtk-cursor-theme-(?:name|size)\s*='),('.Xresources','Xcursor.theme: DMZ-Black\nXcursor.size: 24\n',r'^\s*Xcursor\.(?:theme|size)\s*:')]:
        old=snapshot(home/rel)['data'] or ''
        kept=''.join(l for l in old.splitlines(keepends=True) if not re.match(pattern,l))
        add(rel,kept+('' if not kept or kept.endswith('\n') else '\n')+new)
    rel='.xsessionrc'
    old=snapshot(home/rel)['data'] or ''
    marker='# Caliza cursor cursor\nexport XCURSOR_THEME=DMZ-Black\nexport XCURSOR_SIZE=24\n# Caliza cursor end\n'
    if '# Caliza cursor cursor' in old:raise RuntimeError('Existing unmanaged cursor block')
    add(rel,old+('' if not old or old.endswith('\n') else '\n')+marker)
    add('.config/environment.d/90-caliza-cursor.conf','XCURSOR_THEME=DMZ-Black\nXCURSOR_SIZE=24\n')
    for rel in ('.icons/default/index.theme','.local/share/icons/default/index.theme'):
        old=snapshot(home/rel)['data'] or ''
        # Only cursor inheritance: retain unrelated theme metadata.
        lines=(old+('\n' if old and not old.endswith('\n') else '')).splitlines(keepends=True); out=[]; section=False; found=False
        for line in lines:
            if line.strip().startswith('['):section=line.strip().lower()=='[icon theme]'
            if section and re.match(r'\s*Inherits\s*=',line):
                out.append('Inherits='+THEME+'\n');found=True
            else:out.append('[Icon Theme]\n' if section and line.strip().startswith('[') else line)
        if not found:out.extend(['\n[Icon Theme]\n','Inherits='+THEME+'\n'])
        add(rel,''.join(out))
    add('.local/lib/caliza-dock/cursor.py',Path(__file__).with_name('refresh.py').read_text())
    add('.config/autostart/caliza-cursor.desktop','[Desktop Entry]\nType=Application\nName=Caliza cursor\nExec=/usr/bin/python3 '+str(home/'.local/lib/caliza-dock/cursor.py')+' --wait-desktop\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n')
    done=[]
    try:
        for rel,r in plan.items():
            if snapshot(home/rel)!=r['before']:raise RuntimeError('Concurrent change: '+rel)
            write_node(home/rel,r['after']);done.append(rel)
            if fail_after==len(done):raise RuntimeError('injected failure')
        receipt.parent.mkdir(parents=True,exist_ok=True);write_node(receipt,{'data':json.dumps(plan,indent=2)+'\n','mode':0o600})
    except Exception:
        for rel in reversed(done):
            r=plan[rel]
            if snapshot(home/rel)!=r['after']:raise RuntimeError('Rollback conflict: '+rel)
            write_node(home/rel,r['before'])
        raise

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--home',type=Path,required=True);ap.add_argument('--undo',action='store_true');a=ap.parse_args()
    apply(a.home,a.undo)
    print('PASS cursor files only; no runtime/live refresh')
