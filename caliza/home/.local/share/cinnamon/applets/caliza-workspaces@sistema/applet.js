// SPDX-License-Identifier: GPL-2.0-or-later
// Caliza Estudio F3a: workspace numbers on the top panel. Original implementation;
// occupancy model adapted from Cinnamon 6.6.9 workspace-switcher@cinnamon.org
// (applet.js:57-61,413,511-514; GPL-2.0-or-later). See SOURCES.md at the repository root.
const {St, Clutter, GLib} = imports.gi;
const Applet = imports.ui.applet;
const Main = imports.ui.main;
const {connectClick} = require('./touch');

// Mouse wheel switching is optional and off by default (the owner preference, Caliza).
const SCROLL_ENABLED = false;
const UUID = 'caliza-workspaces@sistema';

class CalizaWorkspaces extends Applet.Applet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this.signals = [];          // [GObject, handlerId] owned by this instance (global and per workspace)
        this.clockSignals = [];
        this.workspaceSignals = []; // rebuilt when the number/order of workspaces changes
        this.windowSignals = new Map(); // Meta.Window -> [handlerId]
        this.sources = new Set();   // GLib sources
        this.buttons = [];
        this.ink = null;
        this.dead = false;
        this.scale = 1;             // fit(): 1 = natural size; <1 when the bar would not fit
        this.fitSource = 0;
        this.actor.add_style_class_name('caliza-ws-applet');
        this.box = new St.BoxLayout({style_class: 'caliza-wsb', reactive: false, y_align: Clutter.ActorAlign.CENTER});
        this.actor.add_child(this.box);
        this.actor.set_accessible_name('Workspaces');

        const wm = global.workspace_manager;
        this.watch(wm, 'notify::n-workspaces', () => this.rebuild());
        this.watch(wm, 'workspaces-reordered', () => this.rebuild());
        this.watch(wm, 'active-workspace-changed', () => this.updateActive());
        this.watch(Main.wmSettings, 'changed::workspace-names', () => this.updateNames());
        this.watch(this.actor, 'style-changed', () => this.updateInk());
        this.watch(global.settings, 'changed::enabled-applets', () => this.queueRefresh());
        if (SCROLL_ENABLED)
            this.watch(this.actor, 'scroll-event', (actor, event) => this.onScroll(event));
        this.rebuild();
    }

    watch(object, name, callback, bag = this.signals) {
        bag.push([object, object.connect(name, callback)]);
    }

    disconnectAll(bag) {
        for (const [object, id] of bag.splice(0)) {
            try { object.disconnect(id); } catch (e) { global.logError(UUID + ': ' + e); }
        }
    }

    // Occupied = a window that would appear in a window list; minimized windows count,
    // sticky (all workspaces), skip-taskbar, desktop and dock windows do not.
    isOccupant(win) {
        return Main.isInteresting(win) && !win.is_skip_taskbar() && !win.is_on_all_workspaces();
    }

    trackWindow(win) {
        if (this.windowSignals.has(win)) return;
        const ids = [
            win.connect('notify::skip-taskbar', () => this.queueRefresh()),
            win.connect('notify::on-all-workspaces', () => this.queueRefresh()),
            win.connect('unmanaged', () => { this.untrackWindow(win); this.queueRefresh(); }),
        ];
        this.windowSignals.set(win, ids);
    }

    untrackWindow(win) {
        const ids = this.windowSignals.get(win);
        if (!ids) return;
        for (const id of ids) {
            try { win.disconnect(id); } catch (e) { global.logError(UUID + ': ' + e); }
        }
        this.windowSignals.delete(win);
    }

    rebuild() {
        if (this.dead) return;
        this.disconnectAll(this.workspaceSignals);
        for (const button of this.buttons) button.destroy();
        this.buttons = [];
        const wm = global.workspace_manager;
        for (let i = 0; i < wm.n_workspaces; i++) {
            const ws = wm.get_workspace_by_index(i);
            this.watch(ws, 'window-added', (w, win) => { this.trackWindow(win); this.queueRefresh(); }, this.workspaceSignals);
            this.watch(ws, 'window-removed', () => this.queueRefresh(), this.workspaceSignals);
            for (const win of ws.list_windows()) this.trackWindow(win);

            const button = new St.Button({style_class: 'caliza-wsb-pill', reactive: true,
                can_focus: true, track_hover: true, x_fill: true, y_fill: false, y_align: St.Align.MIDDLE});
            const cell = new St.BoxLayout({style_class: 'caliza-wsb-cell', vertical: true});
            const label = new St.Label({text: String(i + 1), style_class: 'caliza-wsb-digit',
                x_align: Clutter.ActorAlign.CENTER});
            const dot = new St.Widget({style_class: 'caliza-wsb-dot', x_align: Clutter.ActorAlign.CENTER});
            cell.add_child(label);
            cell.add_child(dot);
            button.set_child(cell);
            // St.Button signals die with the button; no external connection is kept.
            connectClick(button, () => this.activate(i));
            this.box.add_child(button);
            this.buttons.push(button);
        }
        this.updateNames();
        this.refresh();
        this.updateInk();
    }

    queueRefresh() {
        if (this.dead || this.sources.size) return;
        let id = 0;
        id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.sources.delete(id);
            this.refresh();
            return GLib.SOURCE_REMOVE;
        });
        this.sources.add(id);
    }

    occupancy() {
        const wm = global.workspace_manager;
        const result = [];
        for (let i = 0; i < wm.n_workspaces; i++)
            result.push(wm.get_workspace_by_index(i).list_windows().some(w => this.isOccupant(w)));
        return result;
    }

    refresh() {
        if (this.dead) return;
        const occupied = this.occupancy();
        this.buttons.forEach((button, i) => {
            if (occupied[i]) button.add_style_class_name('caliza-wsb-ocupado');
            else button.remove_style_class_name('caliza-wsb-ocupado');
        });
        this.updateActive();
        this.bindClock();
    }

    updateActive() {
        if (this.dead) return;
        const active = global.workspace_manager.get_active_workspace_index();
        this.buttons.forEach((button, i) => {
            if (i === active) button.add_style_class_name('caliza-wsb-activo');
            else button.remove_style_class_name('caliza-wsb-activo');
        });
    }

    updateNames() {
        if (this.dead) return;
        this.buttons.forEach((button, i) => button.set_accessible_name(Main.getWorkspaceName(i)));
    }

    // Light ink on dark/transparent panels, reference dark ink on light panels.
    updateInk() {
        if (this.dead || !this.actor.get_stage()) return;
        const parent = this.actor.get_parent() || this.actor;
        const c = parent.get_theme_node().get_foreground_color();
        const ink = (0.2126 * c.red + 0.7152 * c.green + 0.0722 * c.blue) / 255 > 0.5 ? 'clara' : 'oscura';
        if (ink === this.ink) return;
        if (this.ink) this.box.remove_style_class_name('caliza-tinta-' + this.ink);
        this.box.add_style_class_name('caliza-tinta-' + ink);
        this.ink = ink;
    }

    activate(index) {
        const ws = global.workspace_manager.get_workspace_by_index(index);
        if (ws && index !== global.workspace_manager.get_active_workspace_index())
            ws.activate(global.get_current_time());
    }

    onScroll(event) {
        const direction = event.get_scroll_direction();
        const step = direction === Clutter.ScrollDirection.UP ? -1 : direction === Clutter.ScrollDirection.DOWN ? 1 : 0;
        if (!step) return Clutter.EVENT_PROPAGATE;
        const wm = global.workspace_manager;
        const next = wm.get_active_workspace_index() + step;
        if (next >= 0 && next < wm.n_workspaces) this.activate(next);
        return Clutter.EVENT_STOP;
    }

    // Caliza: the native calendar formats the label itself (English LC_TIME, R0 format
    // «%a %b %-d · %H:%M»). This applet only adds the Caliza clock style class.
    bindClock() {
        const calendar = imports.ui.appletManager.get_object_for_uuid('calendar@cinnamon.org', 'calendar@cinnamon.org');
        if (calendar === this.calendar) return;
        if (this.calendar) this.calendar.actor.remove_style_class_name('caliza-clock');
        this.calendar = calendar;
        if (calendar) calendar.actor.add_style_class_name('caliza-clock');
    }

    on_applet_added_to_panel() {
        this.updateInk();
        this.bindClock();
        this.watchPanel();
    }

    // The three panel zones are packed side by side; when their natural widths add up to more than
    // the bar (portrait tablet, small screens) Cinnamon squeezes the left zone and the number pills
    // lose their shape. The selector and the clock are the only parts that can shrink, so they take
    // the whole difference: one scale factor from the real widths (no fixed pixels), measured at
    // natural size and re-applied whenever the bar or any zone changes width.
    watchPanel() {
        const zone = this.actor.get_parent();
        this.panel = Main.panelManager.panels.filter(p => p && p._leftBox === zone)[0] || null;
        if (!this.panel) return;
        for (const actor of [this.panel.actor, this.panel._leftBox, this.panel._centerBox, this.panel._rightBox])
            this.watch(actor, 'notify::width', () => this.queueFit());
        this.queueFit();
    }

    queueFit() {
        if (this.dead || this.fitSource) return;
        this.fitSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.sources.delete(this.fitSource);
            this.fitSource = 0;
            this.fit();
            return GLib.SOURCE_REMOVE;
        });
        this.sources.add(this.fitSource);
    }

    clockParts() {
        const actor = this.calendar && this.calendar.actor;
        const label = this.calendar && this.calendar._applet_label;
        return actor && label ? {actor, label} : null;
    }

    fit() {
        if (this.dead || !this.panel || !this.actor.get_stage()) return;
        this.bindClock();   // the native calendar can load after this applet
        const clock = this.clockParts();
        const widthOf = a => a.get_preferred_width(-1)[1];
        const zones = [this.panel._leftBox, this.panel._centerBox, this.panel._rightBox];
        const room = this.panel.actor.width;
        const apply = scale => {
            this.box.set_style(scale < 1 ? 'font-size: %sem;'.format(scale) : null);
            if (!clock) return;
            clock.label.set_style(scale < 1 ? 'font-size: %spx;'.format((base.font * scale).toFixed(2)) : null);
            const pad = (base.pad * scale).toFixed(2);
            clock.actor.set_style(scale < 1 ? 'padding-left: %spx; padding-right: %spx;'.format(pad, pad) : null);
        };
        this.box.set_style(null);
        if (clock) { clock.actor.set_style(null); clock.label.set_style(null); }
        const base = !clock ? null : {font: clock.label.get_theme_node().get_length('font-size'),
            pad: clock.actor.get_theme_node().get_padding(St.Side.LEFT)};
        let scale = 1;
        // Estimate from the natural widths, then correct on what really results (borders and
        // minimum sizes do not shrink in proportion): a few passes converge.
        for (let pass = 0; pass < 4; pass++) {
            const total = zones.reduce((sum, z) => sum + widthOf(z), 0);
            const shrinkable = widthOf(this.actor) + (clock ? widthOf(clock.actor) : 0);
            const next = Math.max(0.5, Math.min(1, scale * (room - (total - shrinkable)) / shrinkable));
            if (total <= room && pass > 0 || Math.abs(next - scale) < 0.005) break;
            scale = next;
            apply(scale);
        }
        this.scale = scale;
    }

    // Lab/diagnostics: own resources only, no global object is published.
    stats() {
        let windowHandlers = 0;
        for (const ids of this.windowSignals.values()) windowHandlers += ids.length;
        return {alive: !this.dead, buttons: this.buttons.length, active: this.dead ? -1 :
            global.workspace_manager.get_active_workspace_index(), occupied: this.dead ? [] : this.occupancy(),
            signals: this.signals.length + this.workspaceSignals.length + this.clockSignals.length + windowHandlers,
            sources: this.sources.size, ink: this.ink, scroll: SCROLL_ENABLED,
            boxChildren: this.box ? this.box.get_n_children() : 0};
    }

    connections() {
        const all = this.signals.concat(this.workspaceSignals, this.clockSignals);
        for (const [win, ids] of this.windowSignals) for (const id of ids) all.push([win, id]);
        return all;
    }

    on_applet_removed_from_panel() {
        this.dead = true;
        for (const id of this.sources) GLib.source_remove(id);
        this.sources.clear();
        this.disconnectAll(this.workspaceSignals);
        this.disconnectAll(this.clockSignals);
        const clock = this.clockParts();
        if (clock) { clock.actor.set_style(null); clock.label.set_style(null); }
        if (this.calendar) this.calendar.actor.remove_style_class_name('caliza-clock');
        this.calendar = null;
        this.disconnectAll(this.signals);
        for (const win of Array.from(this.windowSignals.keys())) this.untrackWindow(win);
        this.buttons = [];
        if (this.box) { this.box.destroy(); this.box = null; }
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new CalizaWorkspaces(metadata, orientation, panelHeight, instanceId);
}
