#!/usr/bin/python3
"""Apply current Cinnamon cursor to X resources/root; no pointer motion."""
import ctypes as C, subprocess, os, sys, time
if not os.environ.get('DISPLAY'):raise SystemExit('Explicit DISPLAY required')
def setting(key):
 return subprocess.check_output(['gsettings','get','org.cinnamon.desktop.interface',key],text=True).strip().strip("'")
import argparse
ap=argparse.ArgumentParser();ap.add_argument('--theme');ap.add_argument('--size',type=int);ap.add_argument('--wait-plank',action='store_true');ap.add_argument('--wait-desktop',action='store_true');args=ap.parse_args()
theme=args.theme or setting('cursor-theme');size=args.size or int(setting('cursor-size'))
import re
if not re.fullmatch(r'[A-Za-z0-9_. -]+',theme) or size<1 or size>256:raise SystemExit('Invalid current cursor settings')
subprocess.run(['xrdb','-merge'],input=f'Xcursor.theme: {theme}\nXcursor.size: {size}\n',text=True,check=True)
x=C.CDLL('libX11.so.6');xc=C.CDLL('libXcursor.so.1');xf=C.CDLL('libXfixes.so.3')
x.XOpenDisplay.restype=C.c_void_p;d=x.XOpenDisplay(None)
if not d:raise SystemExit('Cannot open X display')
x.XDefaultRootWindow.argtypes=[C.c_void_p];x.XDefaultRootWindow.restype=C.c_ulong
xc.XcursorSetTheme.argtypes=[C.c_void_p,C.c_char_p];xc.XcursorSetDefaultSize.argtypes=[C.c_void_p,C.c_int]
xc.XcursorLibraryLoadCursor.argtypes=[C.c_void_p,C.c_char_p];xc.XcursorLibraryLoadCursor.restype=C.c_ulong
x.XDefineCursor.argtypes=[C.c_void_p,C.c_ulong,C.c_ulong];x.XFreeCursor.argtypes=[C.c_void_p,C.c_ulong];x.XSync.argtypes=[C.c_void_p,C.c_int];x.XCloseDisplay.argtypes=[C.c_void_p]
xf.XFixesChangeCursorByName.argtypes=[C.c_void_p,C.c_ulong,C.c_char_p]
xc.XcursorSetTheme(d,theme.encode());xc.XcursorSetDefaultSize(d,size)
xc.XcursorLibraryLoadImage.argtypes=[C.c_char_p,C.c_char_p,C.c_int];xc.XcursorLibraryLoadImage.restype=C.c_void_p
xc.XcursorImageLoadCursor.argtypes=[C.c_void_p,C.c_void_p];xc.XcursorImageLoadCursor.restype=C.c_ulong
xc.XcursorImageDestroy.argtypes=[C.c_void_p]
im=xc.XcursorLibraryLoadImage(b'left_ptr',theme.encode(),size)
if not im:raise SystemExit('Cannot load approved cursor image')
cur=xc.XcursorImageLoadCursor(d,im);xc.XcursorImageDestroy(im)
if not cur:raise SystemExit('Cannot load approved cursor')
x.XDefineCursor(d,x.XDefaultRootWindow(d),cur)
# Enumerate classes only; wmctrl -lx would also read personal window titles.
from Xlib import display as xd, Xatom
connection=xd.Display(os.environ['DISPLAY']);root=connection.screen().root
for attempt in range(100 if args.wait_desktop else 30 if args.wait_plank else 1):
    prop=root.get_full_property(connection.intern_atom('_NET_CLIENT_LIST'),Xatom.WINDOW)
    windows=[connection.create_resource_object('window',int(w)) for w in prop.value] if prop else root.query_tree().children
    classes=[]
    for window in windows:
        try:classes.append((window.id,tuple(v.lower() for v in (window.get_wm_class() or ()))))
        except Exception:continue  # A client can disappear during enumeration.
    if (not args.wait_plank or any('plank' in cls for _,cls in classes)) and (not args.wait_desktop or any('nemo-desktop' in cls for _,cls in classes)):break
    time.sleep(.1)
for wid,cls in classes:
    if cls in [('nemo-desktop','nemo-desktop'),('nemo','nemo'),('plank','plank')]:
        x.XDefineCursor(d,wid,cur)
connection.close()
xf.XFixesQueryVersion.argtypes=[C.c_void_p,C.POINTER(C.c_int),C.POINTER(C.c_int)]
major=C.c_int(5);minor=C.c_int(0);xf.XFixesQueryVersion(d,C.byref(major),C.byref(minor))
# Only replace named arrows. Never reinterpret text/drag/resize or blank cursors.
for name in (b'left_ptr',b'default',b'arrow'):
    xf.XFixesChangeCursorByName(d,cur,name)
# Windows retain their cursor reference; free our resource ID, no resident client.
x.XFreeCursor(d,cur);x.XSync(d,0);x.XCloseDisplay(d)
print(f'X root/Nemo/desktop/dock + named arrows: {theme} {size}; unnamed app cursors unchanged')
