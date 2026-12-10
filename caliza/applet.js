const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const {GLib} = imports.gi;
class Appearance extends Applet.TextApplet {
    constructor(metadata, orientation, height, id) {
        super(orientation, height, id);
        this.set_applet_label('Appearance');
        this.set_applet_tooltip('Caliza appearance');
        this.manager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.manager.addMenu(this.menu);
        for (const [label, value] of [['Auto', 'auto'], ['Light', 'light'], ['Dark', 'dark']]) {
            let item = new PopupMenu.PopupMenuItem(label);
            item.connect('activate', () => GLib.spawn_async(null, ['/usr/bin/python3', GLib.get_home_dir()+'/.local/lib/caliza-friend/runtime.py', 'mode', value], null, GLib.SpawnFlags.SEARCH_PATH, null));
            this.menu.addMenuItem(item);
        }
    }
    on_applet_clicked() { this.menu.toggle(); }
}
function main(metadata, orientation, height, id) { return new Appearance(metadata, orientation, height, id); }
