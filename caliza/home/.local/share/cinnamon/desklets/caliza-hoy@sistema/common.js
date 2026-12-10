// Adaptado del common.js del kit: tarjeta, hover y temporizadores liberados.
// Caliza conserva el arrastre nativo; sin desaturación ni cambios por foco.
// Caliza: textos en inglés, Inter más fina, colores en theme.js y Shift + arrastrar = cuadrícula.
const Desklet = imports.ui.desklet;
const DND = imports.ui.dnd;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const Cinnamon = imports.gi.Cinnamon;
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const Cairo = imports.cairo;
const Util = imports.misc.util;
const ByteArray = imports.byteArray;
const M = require('./model');
const T = require('./theme');
const P = {...T.PALETTE}, F = T.FONTS;
function read(path) { return ByteArray.toString(GLib.file_get_contents(path)[1]); }
function seconds() { return GLib.get_monotonic_time() / 1000000; }
// Acepta '#RRGGBB' o 'rgba(r, g, b, a)' para que todos los colores salgan de theme.js.
function color(cr, value) {
    let m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
    if (m) cr.setSourceRGBA(m[1] / 255, m[2] / 255, m[3] / 255, Number(m[4]));
    else cr.setSourceRGBA(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255, 1);
}
function roundedRect(cr, x, y, w, h, r) {
    cr.newSubPath();
    cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, 3 * Math.PI / 2); cr.closePath();
}
// Como la referencia («6,4 / 16 GB», «412 / 512 GB»): un decimal solo por debajo de 10.
const fmt = n => (n / 1e9).toLocaleString('en-US', { maximumFractionDigits: n / 1e9 < 10 ? 1 : 0 });
class CalizaDesklet extends Desklet.Desklet {
    constructor(metadata, id, kind) {
        super(metadata, id);
        this.kind = kind; this._signals = []; this._timers = [];
        this.s = (1920 / 1672) * global.ui_scale;
        this.height = { sistema: 204, hoy: 166, foco: 100, tareas: 166 }[kind];
        this.card = new St.Widget({ style_class: 'caliza-widget-card', reactive: true, track_hover: true,
            width: 276 * this.s, height: Math.round(this.height * this.s), layout_manager: new Clutter.FixedLayout() });
        this._cardStyle();
        this.area = new St.DrawingArea({ width: 276 * this.s, height: Math.round(this.height * this.s) });
        this.card.add_child(this.area); this.setContent(this.card);
        this._connect(this.area, 'repaint', area => this._draw(area));
        // Snap in the native positioning hook, before paint (no asynchronous drag monitor).
        // Only this instance is wrapped; Cinnamon and other desklets stay untouched.
        const drag = this._draggable;
        this._nativePosition = drag._setDragActorPosition;
        drag._setDragActorPosition = () => {
            if (this._shift(null)) {
                const g = T.GRID, k = global.ui_scale;
                drag._dragActor.set_position(M.snap(drag._dragX + drag._dragOffsetX, g.x*k, g.step*k),
                    M.snap(drag._dragY + drag._dragOffsetY, g.rows[this.kind]*k, g.step*k));
            } else this._nativePosition.call(drag);
        };
        this._monitor = { dragDrop: e => this._snapOnDrop(e) };
        DND.addDragMonitor(this._monitor);
        if (kind === 'tareas') this._tasksUI();
        if (kind === 'sistema') { this.history = []; this._every(2, () => this._system()); }
        if (kind === 'hoy') {
            this.calendar = ['org.gnome.Calendar.desktop', 'gnome-calendar.desktop', 'org.xfce.orage.desktop', 'orage.desktop', 'evolution.desktop']
                .map(name => Gio.DesktopAppInfo.new(name)).find(app => app !== null);
            // Caliza: el título se dibuja igual que en System/Focus; el botón es una zona transparente encima.
            if (this.calendar) {
                this.title = new St.Button({ style_class: 'caliza-widget-title', width: 60 * this.s, height: 31 * this.s });
                this.title.set_position(10 * this.s, 8 * this.s);
                this._connect(this.title, 'clicked', () => this.calendar.launch([], null));
                this._connect(this.title, 'notify::hover', () => this.area.queue_repaint());
                this.card.add_child(this.title);
            }
            this._every(15, () => this._agenda());
        }
        if (kind === 'foco') {
            this.pomodoro = new M.Pomodoro();
            this._startButton();
            // Clic derecho en cualquier parte de Focus reinicia; no abre el menú nativo.
            this._connect(this.actor, 'captured-event', (actor, event) => {
                if (event.type() === Clutter.EventType.BUTTON_PRESS && event.get_button() === 3) {
                    this.pomodoro.reset(); this._focus(); this._updateFocusTimer(); return Clutter.EVENT_STOP;
                }
                if (event.type() === Clutter.EventType.BUTTON_RELEASE && event.get_button() === 3) return Clutter.EVENT_STOP;
                return Clutter.EVENT_PROPAGATE;
            });
            this._focus(); // No wakeups while idle or paused.
        }
        this.modeSettings=new Gio.Settings({schema_id:'org.x.apps.portal'});
        this._connect(this.modeSettings,'changed::color-scheme',()=>this._mode());
        this._mode();
    }
    _mode() {
        Object.assign(P,T.PALETTES[this.modeSettings.get_string('color-scheme')==='prefer-dark'?'dark':'light']);
        if(this.paintButton)this.paintButton();
        if(this.add)this.add.set_style(`color: ${P.buttonText}; background-color: ${P.sea}; border-radius: 8px;`);
        this._cardStyle(); this.area.queue_repaint();
        if(this.entry){this.entry.set_style(`color: ${P.text}; background-color: ${P.cardHover}; border: 1px solid ${P.rule}; border-radius: 8px; font-size: ${13*this.s}px; padding: 4px;`);this._renderTasks();}
        if(this.label)this.label.set_style(`font-family: Inter; font-weight: 500; font-size: ${15*this.s}px; color: ${P.buttonText}; padding-left: ${7*this.s}px;`);
        if(this.icon)this.icon.queue_repaint();
    }
    _cardStyle() {
        const hover = this.card.hover, foco = this.kind === 'foco';
        const bg = foco ? (hover ? P.cardFocusHover : P.cardFocus) : (hover ? P.cardHover : P.card);
        this.card.set_style(`border-radius: ${20 * this.s}px; background-color: ${bg}; color: ${P.text};` +
            ` border: 1px solid ${hover ? P.borderHover : P.border}; box-shadow: 0 3px 12px ${P.shadow};`);
    }
    _snapped(actor) {
        const k = global.ui_scale, g = T.GRID;
        return [M.snap(actor.x, g.x * k, g.step * k), M.snap(actor.y, g.rows[this.kind] * k, g.step * k)];
    }
    _shift(event) {
        let mods = global.get_pointer()[2];
        if (event) mods |= event.get_state();
        return (mods & Clutter.ModifierType.SHIFT_MASK) !== 0;
    }
    _snapWhileDragging(e) {
        // Vista previa: con Shift pulsado la tarjeta salta de 8 en 8 durante el arrastre.
        if (e.dragActor === this.actor && this._shift(null)) this.actor.set_position(...this._snapped(this.actor));
        return DND.DragMotionResult.CONTINUE;
    }
    _snapOnDrop(e) {
        // Antes de acceptDrop de Cinnamon, que guarda actor.x/y en enabled-desklets.
        if (e.dropActor === this.actor && this._shift(e.clutterEvent)) this.actor.set_position(...this._snapped(this.actor));
        return DND.DragDropResult.CONTINUE;
    }
    _connect(actor, signal, fn) { this._signals.push([actor, actor.connect(signal, fn)]); }
    _every(interval, fn) {
        fn(); this._timers.push(GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, interval, () => {
            fn(); return GLib.SOURCE_CONTINUE;
        }));
    }
    _tasksUI() {
        const s = this.s;
        this.tasksFile = Gio.File.new_for_path(GLib.get_home_dir() + '/.config/caliza/tasks.json');
        this.tasks = []; this.tasksEtag = null; this.tasksReady = false;
        this.entry = new St.Entry({ hint_text: 'Add a task…', can_focus: true, width: 203*s, height: 30*s });
        this.entry.set_position(16*s, 42*s);
        this.entry.set_style(`color: ${P.text}; background-color: ${P.cardHover}; border: 1px solid ${P.rule}; border-radius: 8px; font-size: ${13*s}px; padding: 4px;`);
        this.card.add_child(this.entry);
        // An editable desklet needs stage keyboard focus, but never a modal grab.
        this._connect(this.entry.clutter_text, 'key-focus-in', () => {
            if (this._entryInputMode === undefined) this._entryInputMode = global.stage_input_mode;
            if (global.stage_input_mode === Cinnamon.StageInputMode.NORMAL)
                global.stage_input_mode = Cinnamon.StageInputMode.FOCUSED;
        });
        this._connect(this.entry.clutter_text, 'key-focus-out', () => this._releaseEntryFocus());
        this.add = new St.Button({ label: '+', can_focus: true, width: 30*s, height: 30*s });
        this.add.set_position(228*s,42*s); this.add.set_style(`color: ${P.buttonText}; background-color: ${P.sea}; border-radius: 8px;`);this.card.add_child(this.add);
        const add = () => {
            const title = this.entry.get_text().trim().slice(0,240);
            if (!title || !this.tasksReady) return;
            if (this._saveTasks([...this.tasks,{title,done:false}])) this.entry.set_text('');
        };
        this._connect(this.add,'clicked',add);this._connect(this.entry.clutter_text,'activate',add);
        const scroll = new St.ScrollView({ width: 244*s, height: 75*s });scroll.set_position(16*s,80*s);
        scroll.set_policy(imports.gi.Gtk.PolicyType.NEVER, imports.gi.Gtk.PolicyType.AUTOMATIC);
        this.rows = new St.BoxLayout({ vertical: true });scroll.add_actor(this.rows);this.card.add_child(scroll);
        try {
            if (this.tasksFile.query_exists(null)) {
                const [ok,bytes,etag] = this.tasksFile.load_contents(null);
                this.tasks = JSON.parse(ByteArray.toString(bytes));this.tasksEtag = etag;
                if (!Array.isArray(this.tasks) || this.tasks.some(t=>!t || typeof t.title !== 'string' || typeof t.done !== 'boolean')) throw Error('Invalid tasks');
            }
            this.tasksReady = true; this._renderTasks();
        } catch(e) {this.entry.set_hint_text('Could not read tasks');this.entry.reactive=false;global.logError(e);}
    }
    _releaseEntryFocus() {
        if (this._entryInputMode !== undefined) {
            if (global.stage_input_mode === Cinnamon.StageInputMode.FOCUSED)
                global.stage_input_mode = this._entryInputMode;
            this._entryInputMode = undefined;
        }
    }
    _saveTasks(next) {
        try {
            const [ok,etag] = this.tasksFile.replace_contents(JSON.stringify(next,null,2)+'\n',this.tasksEtag,false,Gio.FileCreateFlags.PRIVATE,null);
            this.tasksEtag = etag;this.tasks=next;this._renderTasks();return true;
        } catch(e) {this.entry.set_hint_text('Could not save — reload widget');global.logError(e);return false;}
    }
    _renderTasks() {
        this.rows.destroy_all_children();
        this.tasks.forEach((task,i)=>{
            const row = new St.BoxLayout({ style: `spacing: 6px; padding: 3px 0; color: ${P.text}; font-size: ${13*this.s}px;` });
            const check = new St.Button({label:task.done?'☑':'☐',can_focus:true,width:25*this.s});
            const label = new St.Label({text:task.title,x_expand:true,y_align:Clutter.ActorAlign.CENTER});
            label.set_style(`color: ${task.done?P.muted:P.text};`);
            const del = new St.Button({label:'×',can_focus:true,width:25*this.s});
            check.connect('clicked',()=>this._saveTasks(this.tasks.map((t,j)=>j===i?{title:t.title,done:!t.done}:t)));
            del.connect('clicked',()=>this._saveTasks(this.tasks.filter((t,j)=>j!==i)));
            row.add_child(check);row.add_child(label);row.add_child(del);this.rows.add_child(row);
        });
    }
    _startButton() {
        const s = this.s;
        const b = new St.Button({ style_class: 'caliza-widget-start', can_focus: true, width: 105 * s, height: 41 * s });
        b.set_position(152 * s, 39 * s);
        const box = new St.BoxLayout({ x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER });
        this.icon = new St.DrawingArea({ width: 12 * s, height: 14 * s, y_align: Clutter.ActorAlign.CENTER });
        this._connect(this.icon, 'repaint', area => this._drawIcon(area));
        this.label = new St.Label({ text: 'Start', y_align: Clutter.ActorAlign.CENTER, x_expand: true });
        this.label.set_style(`font-family: Inter; font-weight: 500; font-size: ${15 * s}px; color: ${P.buttonText}; padding-left: ${7 * s}px;`);
        box.add_child(this.icon); box.add_child(this.label); b.set_child(box);
        const paint = () => {
            const top = b.pressed ? P.buttonActive : b.hover ? P.buttonHoverTop : P.buttonTop;
            const bottom = b.pressed ? P.buttonActive : b.hover ? P.buttonHoverBottom : P.buttonBottom;
            b.set_style(`border-radius: ${20 * s}px; padding: 0; background-color: ${P.button}; background-gradient-direction: vertical;` +
                ` background-gradient-start: ${top}; background-gradient-end: ${bottom}; border: 1px solid ${P.buttonBorder};`);
        };
        this.paintButton=paint; paint();
        this._connect(b, 'notify::hover', paint); this._connect(b, 'notify::pressed', paint);
        this._connect(b, 'clicked', () => { this.pomodoro.toggle(seconds()); this._focus(); this._updateFocusTimer(); });
        this.card.add_child(b); this.button = b;
    }
    _drawIcon(area) {
        const cr = area.get_context(), [w, h] = area.get_surface_size();
        try {
            color(cr, P.buttonText);
            if (this.pomodoro && this.pomodoro.running) {
                const bw = w * 0.28; roundedRect(cr, w * 0.1, h * 0.08, bw, h * 0.84, bw / 3); roundedRect(cr, w * 0.62, h * 0.08, bw, h * 0.84, bw / 3);
            } else {
                // Triángulo «play» como en la referencia (≈12×14 px, puntas suavizadas).
                cr.setLineJoin(Cairo.LineJoin.ROUND); cr.setLineWidth(1.4);
                cr.moveTo(w * 0.12, h * 0.06); cr.lineTo(w * 0.94, h * 0.5); cr.lineTo(w * 0.12, h * 0.94); cr.closePath();
                cr.fillPreserve(); cr.stroke();
            }
            cr.fill();
        } finally { cr.$dispose(); }
    }
    _system() {
        try {
            let now = seconds(), cpu = M.cpuSample(read('/proc/stat'));
            this.cpu = M.cpuPercent(this.previousCpu, cpu); this.previousCpu = cpu;
            this.history.push(this.cpu); if (this.history.length > 32) this.history.shift();
            this.mem = M.memory(read('/proc/meminfo'));
            // Gio implementa esta consulta local con statvfs; no procesos por tick.
            if (!this.disk || now - this._diskTime >= 30) {
                const fs = Gio.File.new_for_path('/').query_filesystem_info('filesystem::size,filesystem::free', null);
                this.disk = { total: fs.get_attribute_uint64('filesystem::size'), used: fs.get_attribute_uint64('filesystem::size') - fs.get_attribute_uint64('filesystem::free') };
                this._diskTime = now;
            }
            const net = M.network(read('/proc/net/dev'), name => !GLib.file_test('/sys/devices/virtual/net/' + name, GLib.FileTest.IS_DIR));
            this.net = M.rates(this.previousNet, net, now - (this.previousTime || now)); this.previousNet = net; this.previousTime = now;
            this.error = false;
        } catch (e) { this.error = true; }
        this.area.queue_repaint();
    }
    _agenda() {
        try { this.agenda = M.agenda(JSON.parse(read(GLib.get_home_dir() + '/.config/caliza/agenda.json')), new Date()); this.error = false;
            const tasksPath = GLib.get_home_dir() + '/.config/caliza/tasks.json';
            if (GLib.file_test(tasksPath, GLib.FileTest.EXISTS)) this.agenda.tasks = JSON.parse(read(tasksPath)).filter(t => !t.done).length; }
        catch (e) { this.agenda = { events: [], tasks: 0 }; this.error = true; }
        this.area.queue_repaint();
    }
    _updateFocusTimer() {
        if(this.focusTimer){GLib.source_remove(this.focusTimer);this.focusTimer=0;}
        if(this.pomodoro.running)this.focusTimer=GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,1,()=>{
            this._focus();
            if(!this.pomodoro.running){this.focusTimer=0;return GLib.SOURCE_REMOVE;}
            return GLib.SOURCE_CONTINUE;
        });
    }
    _focus() {
        if (this.pomodoro.tick(seconds())) Util.spawn(['notify-send', '--app-name=Caliza Focus', 'Focus complete', 'Your 25 minutes are up. Time for a break.']);
        const state = `${this.pomodoro.running}:${this.pomodoro.remaining}`;
        if (this._focusState === state) return;
        this._focusState = state;
        const label = this.pomodoro.running ? 'Pause' : this.pomodoro.remaining < 1500 && this.pomodoro.remaining > 0 ? 'Resume' : 'Start';
        if (this.label.text !== label) this.label.set_text(label);
        this.icon.queue_repaint(); this.area.queue_repaint();
    }
    _text(cr, value, x, y, size = 13, font = F.text, hex = P.text, right = false, maxWidth = 240) {
        cr.selectFontFace(font, Cairo.FontSlant.NORMAL, Cairo.FontWeight.NORMAL);
        cr.setFontSize(size); color(cr, hex);
        let text = String(value).replace(/[\r\n\t]/g, ' ');
        if (cr.textExtents(text).width > maxWidth) {
            while (text.length && cr.textExtents(text + '…').width > maxWidth) text = text.slice(0, -1);
            text += '…';
        }
        cr.moveTo(right ? x - cr.textExtents(text).xAdvance : x, y); cr.showText(text);
    }
    _arrow(cr, x, baseline, upward) {
        // Inter (texto «toy» de Cairo, sin fallback) no trae ↓↑: flechas finas dibujadas.
        const top = baseline - 10, bottom = baseline, tip = upward ? top : bottom, tail = upward ? bottom : top, d = upward ? 3.5 : -3.5;
        color(cr, P.text); cr.setLineWidth(1.1); cr.setLineCap(Cairo.LineCap.ROUND); cr.setLineJoin(Cairo.LineJoin.ROUND);
        cr.moveTo(x, tail); cr.lineTo(x, tip); cr.moveTo(x - 3.5, tip + d); cr.lineTo(x, tip); cr.lineTo(x + 3.5, tip + d); cr.stroke();
    }
    _bar(cr, y, ratio, hex) {
        roundedRect(cr, 69, y, 105, 8, 4); color(cr, P.track); cr.fill();
        const w = 105 * Math.max(0, Math.min(1, ratio));
        if (w > 0) { roundedRect(cr, 69, y, Math.max(8, w), 8, 4); color(cr, hex); cr.fill(); }
    }
    _graph(cr) {
        // Línea fina con relleno suave, en la franja de la referencia (≈18 u. de alto, base 72).
        if (this.history.length < 2) return;
        const pt = i => [69 + i * 135 / 31, 72 - Math.min(100, this.history[i]) / 100 * 18];
        cr.moveTo(...pt(0)); for (let i = 1; i < this.history.length; i++) cr.lineTo(...pt(i));
        cr.lineTo(pt(this.history.length - 1)[0], 72); cr.lineTo(69, 72); cr.closePath();
        color(cr, P.graphFill); cr.fill();
        cr.moveTo(...pt(0)); for (let i = 1; i < this.history.length; i++) cr.lineTo(...pt(i));
        color(cr, P.graph); cr.setLineWidth(1.2); cr.setLineJoin(Cairo.LineJoin.ROUND); cr.stroke();
    }
    _draw(area) {
        const cr = area.get_context(); cr.scale(this.s, this.s);
        try {
            this._text(cr, { sistema: 'System', hoy: 'Today', foco: 'Focus', tareas: 'To-do' }[this.kind], 18, 31, 16, F.title, this.title && this.title.hover ? P.sea : P.title);
            if (this.kind === 'sistema') {
                this._text(cr, 'CPU', 18, 71); this._text(cr, this.error ? '—' : `${Math.round(this.cpu)} %`, 257, 71, 13, F.text, P.text, true);
                this._graph(cr);
                this._text(cr, 'RAM', 18, 108); this._text(cr, 'Disk', 18, 145); this._text(cr, 'Network', 18, 181);
                if (this.mem && this.disk && this.net && !this.error) {
                    this._bar(cr, 101, this.mem.used / this.mem.total, P.sea); this._bar(cr, 138, this.disk.used / this.disk.total, P.olive);
                    this._text(cr, `${fmt(this.mem.used)} / ${fmt(this.mem.total)} GB`, 257, 108, 12.5, F.text, P.text, true);
                    this._text(cr, `${fmt(this.disk.used)} / ${fmt(this.disk.total)} GB`, 257, 145, 12.5, F.text, P.text, true);
                    this._text(cr, `${fmt(this.net.rx * 1000)} MB/s`, 110, 181, 13);
                    const up = `${fmt(this.net.tx * 1000)} MB/s`; this._text(cr, up, 257, 181, 13, F.text, P.text, true);
                    this._arrow(cr, 98, 181, false); this._arrow(cr, 257 - cr.textExtents(up).xAdvance - 12, 181, true);
                } else this._text(cr, 'Data unavailable', 110, 181, 12, F.text, P.muted);
            } else if (this.kind === 'hoy') {
                this.agenda.events.forEach((e, i) => {
                    const y = 65 + i * 30;
                    color(cr, /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : P.sea); cr.arc(24, y - 4, 5.5, 0, Math.PI * 2); cr.fill();
                    this._text(cr, e.time, 42, y, 13, F.text, P.muted); this._text(cr, e.title, 94, y, 13, F.strong, P.eventTitle, false, 162);
                });
                if (!this.agenda.events.length) this._text(cr, this.error ? 'Check agenda.json' : 'No events today', 18, 68, 13, F.text, P.muted);
                color(cr, P.rule); cr.setLineWidth(1); cr.moveTo(18, 114); cr.lineTo(257, 114); cr.stroke();
                color(cr, P.ring); cr.setLineWidth(2.2); cr.arc(29, 137, 7.5, 0, Math.PI * 2); cr.stroke();
                const n = this.agenda.tasks;
                this._text(cr, this.error ? 'Tasks unavailable' : `${n} pending task${n === 1 ? '' : 's'}`, 54, 142, 13, F.text, P.muted);
            } else if (this.kind === 'foco') this._text(cr, this.pomodoro.text(), 19, 75, 34, F.timer, P.title);
        } finally { cr.$dispose(); }
    }
    on_desklet_removed() {
        if(this.focusTimer)GLib.source_remove(this.focusTimer);this.focusTimer=0;
        this._releaseEntryFocus();
        this._draggable._setDragActorPosition = this._nativePosition;
        DND.removeDragMonitor(this._monitor);
        for (let id of this._timers) GLib.source_remove(id);
        for (let [actor, id] of this._signals) actor.disconnect(id);
        this._timers = []; this._signals = [];
    }
}
module.exports = { CalizaDesklet };
