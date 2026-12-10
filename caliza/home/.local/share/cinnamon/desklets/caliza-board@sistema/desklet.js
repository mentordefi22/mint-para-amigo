// Caliza widgets (11-11, the owner): weather, System, calendar, Daylight (and an optional clock) as
// separate desklets that share one glass and one accent. Each instance reads its kind and size
// (in grid cells) from ~/.config/caliza/widgets.json → cards[instance_id]. Shift while dragging
// shows the grid (94 px pitch from 32,64) and drops onto it so gaps stay equal; right-click → Size.
const Desklet = imports.ui.desklet;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const Cogl = imports.gi.Cogl;
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const Cairo = imports.cairo;
const PopupMenu = imports.ui.popupMenu;
const Cinnamon = imports.gi.Cinnamon;
const ByteArray = imports.byteArray;
const M = require('./model');
const B = require('./board');

// the owner 12-11 (VM speed): St re-blurred the translucent card's box-shadow on every frame that touched
// the card (~280 ms of CPU per frame with llvmpipe, 4 fps while a window moved over the widgets).
// The same shadow is now computed once per size and colour and shown as a texture under the card:
// St's blur_pixels (gaussian, sigma = blur / 2, 5·sigma taps, 8-bit sums truncated) on the card's
// rounded shape at the background's alpha (St blurs the translucent background: measured in the lab,
// same alpha profile), drawn like st_shadow_get_box (offset, box grown by `blur`). Runs of equal columns,
// rows and values are computed once: JS in Cinnamon is slow (~200 ns per step).
function cardShadowMask(w, h, r, blur, alpha) {
    const m = new Uint8Array(w * h).fill(Math.round(255 * alpha)), rc = Math.min(Math.ceil(r), w >> 1, h >> 1), S = 4;
    for (let y = 0; y < rc; y++) for (let x = 0; x < rc; x++) {
        let a = 0;
        for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
            const dx = r - (x + (i + 0.5) / S), dy = r - (y + (j + 0.5) / S);
            if (dx <= 0 || dy <= 0 || dx * dx + dy * dy <= r * r) a++;
        }
        const v = Math.round(255 * alpha * a / (S * S));
        m[y * w + x] = m[y * w + w - 1 - x] = m[(h - 1 - y) * w + x] = m[(h - 1 - y) * w + w - 1 - x] = v;
    }
    const sigma = blur / 2, n = Math.floor(5 * sigma), half = n >> 1, k = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) { k[i] = Math.exp(-(i - half) * (i - half) / (2 * sigma * sigma)); sum += k[i]; }
    for (let i = 0; i < n; i++) k[i] /= sum;
    const W = w + 2 * half, H = h + 2 * half, out = new Uint8Array(W * H);
    // One line (get(i), length len) blurred into put(o, value) for o in [0, len + 2 * half).
    const src = new Uint8Array(Math.max(w, h, W)), res = new Uint8Array(Math.max(W, H));
    const blurLine = len => {
        const mid = len >> 1, v = src[mid];
        let lo = mid, hi = mid, flat = -1;
        while (lo > 0 && src[lo - 1] === v) lo--;
        while (hi < len - 1 && src[hi + 1] === v) hi++;
        for (let o = 0; o < len + 2 * half; o++) {
            const p = o - half, i0 = Math.max(half - p, 0), i1 = Math.min(len + half - p, n), s0 = p + i0 - half;
            if (i0 === 0 && i1 === n && s0 >= lo && s0 + n - 1 <= hi && flat >= 0) { res[o] = flat; continue; }
            let acc = 0;
            for (let i = i0; i < i1; i++) acc = Math.floor(acc + src[p + i - half] * k[i]);
            res[o] = acc;
            if (i0 === 0 && i1 === n && s0 >= lo && s0 + n - 1 <= hi) flat = acc;
        }
    };
    let prev = -1; // vertical pass, column by column (equal columns blurred once)
    for (let x = 0; x < w; x++) {
        let same = prev >= 0;
        for (let y = 0; same && y < h; y++) same = m[y * w + x] === m[y * w + prev];
        if (!same) { for (let y = 0; y < h; y++) src[y] = m[y * w + x]; blurLine(h); prev = x; }
        for (let y = 0; y < H; y++) out[y * W + x + half] = res[y];
    }
    // Horizontal pass. St reads the whole intermediate row, so the line is the full row shifted by
    // `half`: same sums as blurLine over the w middle values.
    const last = new Uint8Array(W); let lastOk = false;
    for (let y = 0; y < H; y++) {
        const row = out.subarray(y * W, y * W + W);
        let same = lastOk;
        for (let x = 0; same && x < w; x++) same = row[x + half] === src[x];
        if (!same) { for (let x = 0; x < w; x++) src[x] = row[x + half]; blurLine(w); last.set(res.subarray(0, W)); lastOk = true; }
        row.set(last);
    }
    return [out, W, H];
}
function cardShadowImage([m, W, H], color) {
    const [r, g, b, a] = color.match(/[\d.]+/g).map(Number), lut = new Uint32Array(256);
    for (let v = 0; v < 256; v++) {
        const f = v / 255 * a; // premultiplied, as St's pipeline (constant colour × texture alpha)
        lut[v] = (Math.round(r * f) | Math.round(g * f) << 8 | Math.round(b * f) << 16 | Math.round(255 * f) << 24) >>> 0;
    }
    const px = new Uint32Array(W * H);
    for (let i = 0; i < W * H; i++) px[i] = lut[m[i]];
    const img = new Clutter.Image();
    img.set_data(new Uint8Array(px.buffer), Cogl.PixelFormat.RGBA_8888_PRE, W, H, W * 4);
    return img;
}

// Theme values (rendered by caliza-theme from temas/<theme>/theme.json). `let`: a theme switch re-reads
// them from this file in place (calizaReload), so no ReloadXlet is needed.
let PALETTES = {
    light: { card: 'rgba(248, 244, 237, 0.86)', border: 'rgba(255, 255, 255, 0.75)', shadow: 'rgba(38, 52, 61, 0.12)',
        text: '#26343D', muted: '#6A767D', accent: '#2C6E94', onAccent: '#FFFFFF',
        track: 'rgba(38, 52, 61, 0.10)', rule: 'rgba(38, 52, 61, 0.14)', cloud: '#8C989F', cutout: '#F8F4ED',
        sun: '#F0A23A', glow: '#FFC56B', dusk: '#E0603A', moon: '#7C8A93' },
    dark: { card: 'rgba(26, 36, 45, 0.87)', border: 'rgba(200, 215, 225, 0.14)', shadow: 'rgba(0, 0, 0, 0.28)',
        text: '#F2ECE2', muted: '#A7B3BA', accent: '#8BBBD5', onAccent: '#1A242D',
        track: 'rgba(242, 236, 226, 0.12)', rule: 'rgba(242, 236, 226, 0.16)', cloud: '#BCC6CC', cutout: '#1A242D',
        sun: '#F2A940', glow: '#FFC56B', dusk: '#E8704A', moon: '#EDE6D8' },
};
let F = { light: 'Inter Light', text: 'Inter', medium: 'Inter Medium', semi: 'Inter SemiBold' };
let CARD_RADIUS = 26;
// Re-read the three theme values above from the rendered file (caliza-theme set).
function reloadTheme(path) {
    try {
        const src = ByteArray.toString(GLib.file_get_contents(path + '/desklet.js')[1]);
        const take = name => new Function('return ' + src.match(new RegExp('\\nlet ' + name + ' = ([\\s\\S]*?);\\n'))[1])();
        PALETTES = take('PALETTES'); F = take('F'); CARD_RADIUS = take('CARD_RADIUS');
    } catch (e) { global.logError('caliza-board theme reload: ' + e); }
}
// Grid in 1920×1080 pixels before ui_scale: 76 px cells, 18 px gaps.
const CELL = 76, GAP = 18, PITCH = CELL + GAP, ORIGIN = [32, 64];
const span = n => n * CELL + (n - 1) * GAP;
// the owner 11-11 (5): any size cell by cell between the smallest that still reads and a sane maximum;
// SIZES are only the shortcuts listed in right-click → Size.
const RANGE = { weather: [[2, 2], [4, 3]], clock: [[2, 2], [3, 3]], system: [[3, 2], [8, 3]],
    calendar: [[3, 3], [6, 5]], daylight: [[3, 2], [8, 4]] };
const SIZES = { weather: [[2, 2], [3, 2]], clock: [[2, 2], [3, 3]], system: [[3, 2], [4, 2], [5, 2], [6, 2]],
    calendar: [[3, 3], [4, 3], [3, 4]], daylight: [[3, 2], [3, 3], [4, 2], [4, 3], [5, 2], [6, 2]] };
const fits = (kind, s) => Array.isArray(s) && s.length === 2 && s.every(Number.isInteger) &&
    s[0] >= RANGE[kind][0][0] && s[0] <= RANGE[kind][1][0] && s[1] >= RANGE[kind][0][1] && s[1] <= RANGE[kind][1][1];
const DEFAULT_SIZE = { weather: [2, 2], clock: [2, 2], system: [4, 2], calendar: [3, 3], daylight: [3, 3] };
const TITLES = { weather: 'Weather', clock: 'Clock', system: 'System', calendar: 'Calendar', daylight: 'Daylight' };
const DEFAULT_PLACE = { city: '', lat: null, lon: null };
const CONFIG = () => GLib.get_home_dir() + '/.config/caliza/widgets.json';

function read(path) { return ByteArray.toString(GLib.file_get_contents(path)[1]); }
function color(cr, value, alpha = 1) {
    const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
    if (m) cr.setSourceRGBA(m[1] / 255, m[2] / 255, m[3] / 255, Number(m[4]) * alpha);
    else cr.setSourceRGBA(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255, alpha);
}
// '#RRGGBB' → [r, g, b] in 0..1, and a hex blend a→b (t 0..1) for the sun's colour by height.
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => '#' + rgbOf(a).map((v, i) => Math.round(255 * (v + (rgbOf(b)[i] - v) * t)).toString(16).padStart(2, '0')).join('');
const gb = n => (n / 1e9).toLocaleString('en-US', { maximumFractionDigits: n / 1e9 < 10 ? 1 : 0 });
// Network in bytes/s: both values share one unit (KB/s below 1 MB/s, else MB/s).
function rateText(rx, tx) {
    const mb = Math.max(rx, tx) >= 1e6, f = n => mb ? (n / 1e6).toFixed(1) : String(Math.round(n / 1e3));
    return [f(rx), f(tx), mb ? 'MB/s' : 'KB/s'];
}

function readConfig() { try { return JSON.parse(read(CONFIG())); } catch (e) { return {}; } }
function writeConfig(c) {
    GLib.mkdir_with_parents(GLib.get_home_dir() + '/.config/caliza', 0o700);
    GLib.file_set_contents(CONFIG(), JSON.stringify(c, null, 1));
}

// the owner 11-11 (2): Shift while dragging shows the grid and the cell where the widget will land;
// dropping with Shift puts it there exactly (cell pitch = widget + gap, so neighbours keep the
// same 18 px gap). Without Shift it moves freely. Patches the desklet container once
// (originals kept in C._calizaOrig) so the position is set before Cinnamon saves it.
const UUID = 'caliza-board@sistema';
let grid = null; // {area, source, target:[x,y,w,h]}
const shiftHeld = () => !!(global.get_pointer()[2] & Clutter.ModifierType.SHIFT_MASK);
function snapXY(source, actor) {
    const k = source.k, mon = imports.ui.main.layoutManager.primaryMonitor;
    const axis = (v, o, size, room) => {
        const max = Math.max(0, Math.floor((room / k - o - size) / PITCH));
        const i = Math.min(max, Math.max(0, Math.round((v / k - o) / PITCH)));
        return Math.round((o + i * PITCH) * k);
    };
    return [mon.x + axis(actor.get_x() - mon.x, ORIGIN[0], source.W, mon.width),
        mon.y + axis(actor.get_y() - mon.y, ORIGIN[1], source.H, mon.height)];
}
function gridShow(source, actor, exact) {
    const Main = imports.ui.main, mon = Main.layoutManager.primaryMonitor;
    if (!grid) {
        const area = new St.DrawingArea({ reactive: false, x: mon.x, y: mon.y, width: mon.width, height: mon.height });
        grid = { area, source: null, target: null };
        area.connect('repaint', a => {
            const cr = a.get_context(), k = grid.source ? grid.source.k : 1, P = grid.source ? grid.source.P : PALETTES.light;
            const rr = (x, y, w, h, r) => { cr.newSubPath(); cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0); cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
                cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI); cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI); cr.closePath(); };
            for (let x = ORIGIN[0]; (x + CELL) * k <= mon.width; x += PITCH)
                for (let y = ORIGIN[1]; (y + CELL) * k <= mon.height; y += PITCH) rr(x * k, y * k, CELL * k, CELL * k, 14 * k);
            cr.setSourceRGBA(1, 1, 1, 0.10); cr.fillPreserve(); cr.setSourceRGBA(1, 1, 1, 0.38); cr.setLineWidth(1.2 * k); cr.stroke();
            if (grid.target) {
                const [x, y, w, h] = grid.target;
                rr(x - mon.x, y - mon.y, w, h, 22 * k);
                color(cr, P.accent, 0.20); cr.fillPreserve(); color(cr, P.accent, 0.95); cr.setLineWidth(2.5 * k); cr.stroke();
            }
            cr.$dispose();
        });
        // Under the widgets (behind them, above the wallpaper) so the grid never hides them.
        const box = Main.deskletContainer.actor, parent = box.get_parent() || Main.uiGroup;
        if (box.get_parent()) parent.insert_child_below(area, box); else parent.add_child(area);
    }
    const [x, y] = exact ? [actor.get_x(), actor.get_y()] : snapXY(source, actor), t = [x, y, source.W * source.k, source.H * source.k];
    if (!grid.target || grid.source !== source || t.some((v, i) => v !== grid.target[i])) {
        grid.source = source; grid.target = t; grid.area.queue_repaint();
    }
    grid.area.show();
    // Safety (the owner 11-11): the grid never outlives the drag, even if Cinnamon misses the drop.
    if (!grid.watch) grid.watch = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        if (!grid) return GLib.SOURCE_REMOVE;
        if (!(global.get_pointer()[2] & Clutter.ModifierType.BUTTON1_MASK)) { grid.watch = 0; gridHide(); return GLib.SOURCE_REMOVE; }
        return GLib.SOURCE_CONTINUE;
    });
}
function gridHide() { if (grid) { if (grid.watch) GLib.source_remove(grid.watch); grid.area.destroy(); grid = null; } }
function installGridDrag() {
    const C = imports.ui.main.deskletContainer, DND = imports.ui.dnd;
    if (!C._calizaOrig) C._calizaOrig = { over: C.handleDragOver, drop: C.acceptDrop, cancel: C.cancelDrag };
    const O = C._calizaOrig, mine = s => s && s._uuid === UUID;
    C.handleDragOver = function (source, actor, x, y, time) {
        const r = O.over.call(this, source, actor, x, y, time);
        if (!mine(source)) return r;
        if (!shiftHeld()) { gridHide(); return r; }
        if (this._dragPlaceholder) this._dragPlaceholder.hide();
        gridShow(source, actor);
        return DND.DragMotionResult.MOVE_DROP;
    };
    C.acceptDrop = function (source, actor, x, y, time) {
        if (mine(source) && shiftHeld()) { const [sx, sy] = snapXY(source, actor); actor.set_position(sx, sy); }
        gridHide();
        return O.drop.call(this, source, actor, x, y, time);
    };
    C.cancelDrag = function (source, actor) { gridHide(); return O.cancel.call(this, source, actor); };
}

const SCREEN_PREFS = () => GLib.get_home_dir() + '/.config/caliza-usuario/pantalla.json';
const live = new Set();
let screenWatch = null, screenTimer = 0;
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function screenFit() {
    let o = {};
    try { o = JSON.parse(read(SCREEN_PREFS())) || {}; } catch (e) { o = {}; }
    const s = global.ui_scale, mon = imports.ui.main.layoutManager.primaryMonitor;
    if (o.auto === false || o.widgets === false || !mon) return s;
    if (typeof o.widgets === 'number') return s * clampTo(o.widgets, 0.5, 2);
    return s * clampTo(Math.min(mon.width / s / 1920, mon.height / s / 1080), 0.6, 1.5);
}
function screenSchedule() {
    if (screenTimer) GLib.source_remove(screenTimer);
    screenTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => { screenTimer = 0; screenApply(); return GLib.SOURCE_REMOVE; });
}
function screenWatchStart() {
    if (screenWatch) return;
    const L = imports.ui.main.layoutManager, T = St.ThemeContext.get_for_stage(global.stage);
    screenWatch = [[L, L.connect('monitors-changed', screenSchedule)], [T, T.connect('notify::scale-factor', screenSchedule)]];
}
function screenWatchStop() {
    if (screenTimer) { GLib.source_remove(screenTimer); screenTimer = 0; }
    if (screenWatch) for (const [o, id] of screenWatch) o.disconnect(id);
    screenWatch = null;
}
function screenApply() {
    const DM = imports.ui.deskletManager, mon = imports.ui.main.layoutManager.primaryMonitor;
    if (!mon || !live.size) return;
    const k = screenFit(), c = readConfig(), was = c.screen || { k: 1, x: 0, y: 0 }, r = k / (was.k || 1);
    const byId = new Map([...live].map(d => [String(d.instance_id), d])), moved = new Map();
    for (const d of live) if (d.k !== k) { d.k = k; d._resize(); }
    const list = global.settings.get_strv('enabled-desklets').map(line => {
        const e = line.split(':');
        if (e.length !== 4 || e[0] !== UUID) return line;
        const d = byId.get(e[1]), card = (c.cards || {})[e[1]] || {};
        const size = d ? d.size : fits(card.kind, card.size) ? card.size : [4, 2];
        const w = span(size[0]) * k, h = span(size[1]) * k;
        const x = Math.round(clampTo(mon.x + (+e[2] - was.x) * r, mon.x, mon.x + Math.max(0, mon.width - w)));
        const y = Math.round(clampTo(mon.y + (+e[3] - was.y) * r, mon.y, mon.y + Math.max(0, mon.height - h)));
        if (x === Math.round(+e[2]) && y === Math.round(+e[3])) return line;
        if (d) d.actor.set_position(x, y);
        moved.set(e[1], [x, y]);
        return [e[0], e[1], x, y].join(':');
    });
    if (moved.size) {
        global.settings.disconnect(DM.deskletChangeKey);
        global.settings.set_strv('enabled-desklets', list);
        DM.deskletChangeKey = global.settings.connect('changed::enabled-desklets', DM._onEnabledDeskletsChanged);
        for (const def of DM.definitions || [])
            if (def.uuid === UUID && moved.has(String(def.desklet_id))) [def.x, def.y] = moved.get(String(def.desklet_id)).map(String);
    }
    const now = { k, x: mon.x, y: mon.y, w: mon.width, h: mon.height };
    if (JSON.stringify(now) !== JSON.stringify(c.screen)) { c.screen = now; writeConfig(c); }
}

class CalizaWidget extends Desklet.Desklet {
    constructor(metadata, id) {
        super(metadata, id);
        this._signals = []; this._timers = []; this.P = PALETTES.light;
        this.k = screenFit();
        live.add(this); screenWatchStart(); screenSchedule();
        const card = (readConfig().cards || {})[String(id)] || {};
        this.kind = SIZES[card.kind] ? card.kind : 'system';
        this.size = fits(this.kind, card.size) ? card.size : DEFAULT_SIZE[this.kind];
        this.card = new St.Widget({ layout_manager: new Clutter.FixedLayout() });
        this.area = new St.DrawingArea();
        this._connect(this.area, 'repaint', a => this._paint(a));
        this.card.add_child(this.area);
        this.shadow = new Clutter.Actor(); // the card's shadow texture, under the card
        this.box = new St.Widget({ layout_manager: new Clutter.FixedLayout() });
        this.box.add_child(this.shadow); this.box.add_child(this.card);
        this.setContent(this.box);
        this._resize();
        this._sizeMenu();
        this._resizeHandles();
        installGridDrag();
        this._connect(this._draggable, 'drag-end', () => gridHide());
        this._connect(this._draggable, 'drag-cancelled', () => gridHide());
        this.place = this._place();
        this.cores = GLib.get_num_processors();
        this.modeSettings = new Gio.Settings({ schema_id: 'org.x.apps.portal' });
        this._connect(this.modeSettings, 'changed::color-scheme', () => this._mode());
        this._mode();
        const repaint = () => this.area.queue_repaint();
        if (this.kind === 'clock') this._every(1, repaint);
        if (this.kind === 'system') this._every(2, () => this._sample());
        if (this.kind === 'calendar' || this.kind === 'daylight') this._every(60, repaint);
        if (this.kind === 'weather') { this._loadWeatherCache(); this._every(1800, () => this._fetchWeather()); }
    }
    get W() { return span(this.size[0]); }
    get H() { return span(this.size[1]); }
    _resize() {
        const k = this.k;
        this.card.set_size(this.W * k, this.H * k); this.area.set_size(this.W * k, this.H * k);
        this.box.set_size(this.W * k, this.H * k);
        this._shadowUpdate();
        this.area.queue_repaint();
        this._placeHandles();
    }
    // the owner 11-11: resize by dragging the right edge, the bottom edge or the corner. The size follows
    // the pointer in whole cells (only the layouts this kind has), the grid shows behind it, and the
    // result is saved like right-click → Size. Weather and clock have one size: no handles.
    _resizeHandles() {
        this._handles = [];
        const [lo, hi] = RANGE[this.kind];
        if (lo[0] === hi[0] && lo[1] === hi[1]) return;
        const edge = 12, corner = 28;
        const make = (axis, cursor, w, h) => {
            const a = new St.DrawingArea({ reactive: true, track_hover: true, width: w, height: h });
            a._axis = axis; a._w = w; a._h = h;
            if (axis === 'both') this._connect(a, 'repaint', d => this._paintGrip(d));
            this._connect(a, 'enter-event', () => { global.set_cursor(cursor); return Clutter.EVENT_PROPAGATE; });
            this._connect(a, 'leave-event', () => { if (!this._resizing) global.unset_cursor(); return Clutter.EVENT_PROPAGATE; });
            this._connect(a, 'button-press-event', (actor, event) => this._resizeStart(actor, event));
            this.card.add_child(a);
            this._handles.push(a);
            return a;
        };
        const k = this.k;
        make('x', Cinnamon.Cursor.RESIZE_RIGHT, edge * k, 10);
        make('y', Cinnamon.Cursor.RESIZE_BOTTOM, 10, edge * k);
        this._grip = make('both', Cinnamon.Cursor.RESIZE_BOTTOM_RIGHT, corner * k, corner * k);
        this._grip.opacity = 0;
        this.actor.track_hover = true;
        this._connect(this.actor, 'notify::hover', () => this._showGrip());
        this._placeHandles();
    }
    _showGrip() {
        if (!this._grip) return;
        this._grip.remove_all_transitions();
        this._grip.ease({ opacity: this.actor.hover || this._resizing ? 255 : 0, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
    }
    _placeHandles() {
        if (!this._handles || !this._handles.length) return;
        const k = this.k, w = this.W * k, h = this.H * k, edge = 12 * k, corner = 28 * k;
        for (const a of this._handles) {
            if (a._axis === 'x') { a.set_position(w - edge, 26 * k); a.set_size(edge, Math.max(1, h - 26 * k - corner)); }
            if (a._axis === 'y') { a.set_position(26 * k, h - edge); a.set_size(Math.max(1, w - 26 * k - corner), edge); }
            if (a._axis === 'both') { a.set_position(w - corner, h - corner); a.set_size(corner, corner); }
        }
    }
    _paintGrip(d) {
        const cr = d.get_context(), [w, h] = d.get_surface_size(), k = this.k;
        // Two short arcs following the card's 26 px corner, like a soft handle.
        cr.setLineCap(Cairo.LineCap.ROUND); cr.setLineWidth(2 * k);
        for (const r of [9, 15]) {
            cr.newSubPath(); cr.arc(w - 26 * k, h - 26 * k, (r + 8) * k, 0.12 * Math.PI, 0.38 * Math.PI);
        }
        color(cr, this.P.accent, 0.9); cr.stroke();
        cr.$dispose();
    }
    // the owner 11-11 (2): the first version grabbed the pointer device and waited for a release event;
    // on the real VM pointer the release never arrived and the grab stuck (grid on screen, clicks dead).
    // Now nothing is grabbed: a 40 ms poll reads the pointer and the button state, and the resize ends
    // as soon as button 1 is no longer held (or after 30 s at most). No full-screen grid while resizing.
    _resizeStart(actor, event) {
        if (event.get_button() !== 1 || this._resizeTimer) return Clutter.EVENT_STOP;
        const [x0, y0] = event.get_coords(), axis = actor._axis;
        const from = { w: this.W, h: this.H, size: this.size.slice() };
        const t0 = GLib.get_monotonic_time();
        this._resizing = true; this._showGrip();
        const parent = this.actor.get_parent(); if (parent) parent.set_child_above_sibling(this.actor, null); // grows over neighbours, not under
        const [lo, hi] = RANGE[this.kind], k = this.k;
        const finish = () => {
            if (this._resizeTimer) { GLib.source_remove(this._resizeTimer); this._resizeTimer = 0; }
            this._resizing = false; global.unset_cursor(); this._showGrip();
            if (this.size[0] !== from.size[0] || this.size[1] !== from.size[1]) this._setSize(this.size);
        };
        this._finishResize = finish;
        this._resizeTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, () => {
            if (this._removed) { this._resizeTimer = 0; return GLib.SOURCE_REMOVE; }
            const [x, y, mods] = global.get_pointer();
            if (!(mods & Clutter.ModifierType.BUTTON1_MASK) || GLib.get_monotonic_time() - t0 > 30e6) {
                this._resizeTimer = 0; finish(); return GLib.SOURCE_REMOVE;
            }
            const w = axis === 'y' ? from.w : from.w + (x - x0) / k;
            const h = axis === 'x' ? from.h : from.h + (y - y0) / k;
            // Each axis snaps on its own to the nearest whole cell: an edge never touches the other axis.
            const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
            const best = [clamp(Math.round((w + GAP) / PITCH), lo[0], hi[0]), clamp(Math.round((h + GAP) / PITCH), lo[1], hi[1])];
            if (best[0] !== this.size[0] || best[1] !== this.size[1]) { this.size = best; this._resize(); }
            return GLib.SOURCE_CONTINUE;
        });
        return Clutter.EVENT_STOP;
    }
    _sizeMenu() {
        const options = SIZES[this.kind];
        if (options.length < 2) return;
        const sub = new PopupMenu.PopupSubMenuMenuItem('Size');
        this._sizeItems = options.map(([c, r]) => {
            const item = new PopupMenu.PopupMenuItem(`${c} × ${r}`);
            item.connect('activate', () => this._setSize([c, r]));
            sub.menu.addMenuItem(item);
            return [item, c, r];
        });
        this._menu.addMenuItem(sub);
        this._markSize();
    }
    _markSize() {
        for (const [item, c, r] of this._sizeItems || [])
            item.setOrnament(c === this.size[0] && r === this.size[1] ? PopupMenu.OrnamentType.DOT : PopupMenu.OrnamentType.NONE);
    }
    _setSize(size) {
        this.size = size; this._resize(); this._markSize();
        const c = readConfig(); c.cards = c.cards || {};
        c.cards[String(this.instance_id)] = { kind: this.kind, size };
        writeConfig(c);
    }
    _place() {
        const c = readConfig();
        if (typeof c.city === 'string' && Number.isFinite(c.lat) && Number.isFinite(c.lon)) return c;
        return DEFAULT_PLACE;
    }
    // Called by caliza-calendar's Main.calizaReloadTheme() after caliza-theme rendered new values.
    calizaReload() { reloadTheme(this.metadata.path); this._mode(); }
    _mode() {
        this.P = PALETTES[this.modeSettings.get_string('color-scheme') === 'prefer-dark' ? 'dark' : 'light'];
        const P = this.P, k = this.k;
        this._shadowUpdate();
        this.area.queue_repaint();
    }
    // Card style; the shadow only while its texture is not ready (St draws it then, same look).
    _cardStyle(withShadow) {
        const P = this.P, k = this.k;
        this.card.set_style(`border-radius: ${CARD_RADIUS * k}px; background-color: ${P.card}; border: 1px solid ${P.border};` +
            (withShadow ? ` box-shadow: 0 4px 16px ${P.shadow};` : ''));
    }
    _shadowUpdate() {
        const s = this._shadowFor(false);
        if (s) return this._shadowShow(s);
        this.shadow.hide(); this._cardStyle(true);
        if (!this._shadowIdle) this._shadowIdle = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._shadowIdle = 0;
            if (!this._removed) this._shadowShow(this._shadowFor(true));
            return GLib.SOURCE_REMOVE;
        });
    }
    // CSS `0 4px 16px` in St: lengths × the theme scale factor, radius too.
    _shadowFor(make) {
        const s = St.ThemeContext.get_for_stage(global.stage).scale_factor, k = this.k;
        const w = Math.round(this.W * k), h = Math.round(this.H * k), r = CARD_RADIUS * k * s, blur = 16 * s;
        const size = `${w}x${h} r${r} b${blur}`, alpha = +this.P.card.match(/[\d.]+/g)[3], key = `${alpha} ${this.P.shadow}`;
        if (!this._shadowCache || this._shadowCache.size !== size) this._shadowCache = { size, images: {} }; // light + dark
        const c = this._shadowCache;
        if (!c.images[key]) {
            if (!make) return null;
            c.images[key] = cardShadowImage(cardShadowMask(w, h, r, blur, alpha), this.P.shadow);
        }
        return { image: c.images[key], x: -blur, y: 4 * s - blur, w: w + 2 * blur, h: h + 2 * blur };
    }
    _shadowShow(s) {
        this.shadow.set_content(s.image);
        this.shadow.set_position(s.x, s.y); this.shadow.set_size(s.w, s.h);
        this.shadow.show(); this._cardStyle(false);
    }
    _connect(obj, signal, fn) { this._signals.push([obj, obj.connect(signal, fn)]); }
    _every(seconds, fn) {
        fn(); this._timers.push(GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => { fn(); return GLib.SOURCE_CONTINUE; }));
    }
    // ---------- data ----------
    _sample() {
        try {
            const now = GLib.get_monotonic_time() / 1e6, cpu = M.cpuSample(read('/proc/stat'));
            this.cpu = M.cpuPercent(this.prevCpu, cpu); this.prevCpu = cpu;
            this.mem = M.memory(read('/proc/meminfo'));
            if (!this.disk || now - this.diskTime >= 30) {
                const fs = Gio.File.new_for_path('/').query_filesystem_info('filesystem::size,filesystem::free', null);
                const size = fs.get_attribute_uint64('filesystem::size');
                this.disk = { total: size, used: size - fs.get_attribute_uint64('filesystem::free') }; this.diskTime = now;
            }
            const net = M.network(read('/proc/net/dev'), n => !GLib.file_test('/sys/devices/virtual/net/' + n, GLib.FileTest.IS_DIR));
            this.net = M.rates(this.prevNet, net, now - (this.prevTime || now)); this.prevNet = net; this.prevTime = now;
            this.sysError = false;
        } catch (e) { this.sysError = true; }
        this.area.queue_repaint();
    }
    _cachePath() { return GLib.get_home_dir() + '/.cache/caliza/weather.json'; }
    _loadWeatherCache() {
        try {
            const c = JSON.parse(read(this._cachePath()));
            if (c.city === this.place.city) { this.weather = c.data; this.weatherTime = c.time; }
        } catch (e) { /* no cache yet */ }
    }
    _fetchWeather() {
        if (!this.place.city || !Number.isFinite(this.place.lat) || !Number.isFinite(this.place.lon)) return;
        if (this.weatherTime && Date.now() - this.weatherTime < 25 * 60 * 1000) return;
        const p = this.place;
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}` +
            '&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1';
        try {
            const proc = Gio.Subprocess.new(['/usr/bin/curl', '-sf', '--max-time', '20', url],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            proc.communicate_utf8_async(null, null, (pr, res) => {
                if (this._removed) return;
                try {
                    const [, out] = pr.communicate_utf8_finish(res);
                    this.weather = B.parseForecast(out); this.weatherTime = Date.now(); this.weatherError = false;
                    GLib.mkdir_with_parents(GLib.get_home_dir() + '/.cache/caliza', 0o700);
                    GLib.file_set_contents(this._cachePath(), JSON.stringify({ city: p.city, time: this.weatherTime, data: this.weather }));
                } catch (e) { this.weatherError = true; }
                this.area.queue_repaint();
            });
        } catch (e) { this.weatherError = true; }
    }
    // ---------- drawing helpers ----------
    _text(cr, value, x, y, size, font, hex, align = 'l', maxWidth = 320) {
        cr.selectFontFace(font, Cairo.FontSlant.NORMAL, Cairo.FontWeight.NORMAL);
        cr.setFontSize(size); color(cr, hex);
        let t = String(value);
        if (cr.textExtents(t).xAdvance > maxWidth) {
            while (t.length && cr.textExtents(t + '…').xAdvance > maxWidth) t = t.slice(0, -1);
            t += '…';
        }
        const w = cr.textExtents(t).xAdvance;
        cr.moveTo(align === 'r' ? x - w : align === 'c' ? x - w / 2 : x, y); cr.showText(t);
        cr.newPath(); // showText leaves a current point; later arcs must not join it
        return w;
    }
    _spaced(cr, value, x, y, size, font, hex, spacing) {
        cr.selectFontFace(font, Cairo.FontSlant.NORMAL, Cairo.FontWeight.NORMAL); cr.setFontSize(size); color(cr, hex);
        for (const ch of value) { cr.moveTo(x, y); cr.showText(ch); x += cr.textExtents(ch).xAdvance + spacing; }
        cr.newPath();
    }
    _arrow(cr, x, baseline, up, hex) {
        const top = baseline - 9, tip = up ? top : baseline, tail = up ? baseline : top, d = up ? 3 : -3;
        color(cr, hex); cr.setLineWidth(1.2); cr.setLineCap(Cairo.LineCap.ROUND); cr.setLineJoin(Cairo.LineJoin.ROUND);
        cr.moveTo(x, tail); cr.lineTo(x, tip); cr.moveTo(x - 3, tip + d); cr.lineTo(x, tip); cr.lineTo(x + 3, tip + d); cr.stroke();
    }
    _paint(area) {
        const cr = area.get_context();
        try {
            cr.scale(this.k, this.k);
            // Fixed-height cards (weather, clock, system) sit centred when given more room.
            if (this.kind === 'clock') cr.translate((this.W - 170) / 2, (this.H - 170) / 2);
            else if (this.kind === 'weather' || this.kind === 'system') cr.translate(0, (this.H - 170) / 2);
            this['_' + this.kind](cr, this.W, this.H);
        } catch (e) { global.logError(e); } finally { cr.$dispose(); }
    }
    // ---------- cards ----------
    _clock(cr) {
        const P = this.P, c = 85, now = new Date();
        cr.setLineCap(Cairo.LineCap.ROUND);
        for (let i = 0; i < 60; i++) {
            const a = i * Math.PI / 30, major = i % 5 === 0, r1 = major ? 56 : 60;
            color(cr, P.muted, major ? 0.9 : 0.4); cr.setLineWidth(major ? 2.2 : 1);
            cr.moveTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1); cr.lineTo(c + Math.sin(a) * 64, c - Math.cos(a) * 64); cr.stroke();
        }
        const sec = now.getSeconds(), min = now.getMinutes() + sec / 60, hour = (now.getHours() % 12) + min / 60;
        const hand = (angle, len, width, hex, tail = 0) => {
            color(cr, hex); cr.setLineWidth(width);
            cr.moveTo(c - Math.sin(angle) * tail, c + Math.cos(angle) * tail);
            cr.lineTo(c + Math.sin(angle) * len, c - Math.cos(angle) * len); cr.stroke();
        };
        hand(hour * Math.PI / 6, 34, 4.5, P.text);
        hand(min * Math.PI / 30, 50, 3, P.text);
        hand(sec * Math.PI / 30, 56, 1.4, P.accent, 12);
        color(cr, P.accent); cr.arc(c, c, 4, 0, 2 * Math.PI); cr.fill();
    }
    _weatherIcon(cr, kind, x, y) {
        const P = this.P;
        // the owner 13-11: the weather sun is the same yellow as the Daylight sun (P.sun), rays included.
        const sun = (sx, sy, r) => {
            color(cr, P.sun || P.accent); cr.arc(sx, sy, r, 0, 2 * Math.PI); cr.fill();
            cr.setLineWidth(1.8); cr.setLineCap(Cairo.LineCap.ROUND);
            for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4;
                cr.moveTo(sx + Math.cos(a) * (r + 3.5), sy + Math.sin(a) * (r + 3.5)); cr.lineTo(sx + Math.cos(a) * (r + 7), sy + Math.sin(a) * (r + 7)); }
            cr.stroke();
        };
        const moon = (mx, my, r) => {
            color(cr, P.accent); cr.arc(mx, my, r, 0, 2 * Math.PI); cr.fill();
            color(cr, P.cutout); cr.arc(mx + r * 0.55, my - r * 0.35, r * 0.85, 0, 2 * Math.PI); cr.fill();
        };
        const cloud = (cx, cy, hex) => {
            color(cr, hex);
            cr.arc(cx - 8, cy + 2, 7, 0, 2 * Math.PI); cr.fill();
            cr.arc(cx + 1, cy - 3, 9, 0, 2 * Math.PI); cr.fill();
            cr.arc(cx + 10, cy + 2, 7, 0, 2 * Math.PI); cr.fill();
            cr.rectangle(cx - 8, cy + 2, 18, 7); cr.fill();
        };
        if (kind === 'sun') sun(x, y, 7);
        else if (kind === 'moon') moon(x, y, 9);
        else if (kind === 'partly' || kind === 'partlyNight') {
            if (kind === 'partly') sun(x + 5, y - 5, 6); else moon(x + 5, y - 6, 7);
            cloud(x - 2, y + 4, P.cloud);
        } else {
            cloud(x, y, P.cloud);
            if (kind === 'rain') {
                color(cr, P.accent); cr.setLineWidth(1.6); cr.setLineCap(Cairo.LineCap.ROUND);
                for (const dx of [-6, 1, 8]) { cr.moveTo(x + dx, y + 13); cr.lineTo(x + dx - 2, y + 19); }
                cr.stroke();
            } else if (kind === 'snow') {
                color(cr, P.muted); for (const dx of [-6, 1, 8]) { cr.arc(x + dx, y + 16, 1.6, 0, 2 * Math.PI); cr.fill(); }
            }
        }
    }
    _weather(cr) {
        const P = this.P, w = this.weather;
        this._text(cr, this.place.city, 22, 36, 15, F.medium, P.text, 'l', 100);
        if (!w) {
            this._text(cr, '—', 22, 96, 46, F.light, P.text);
            this._text(cr, !this.place.city ? 'Choose a location' : this.weatherError ? 'Offline' : 'Loading…', 22, 128, 12.5, F.text, P.muted);
            return;
        }
        const [label, icon] = B.weather(w.code, w.day);
        this._weatherIcon(cr, icon, this.W - 34, 31);
        this._text(cr, `${w.temp}°`, 19, 98, 50, F.light, P.text);
        this._text(cr, label, 22, 126, 13, F.medium, P.text, 'l', 130);
        this._text(cr, `H ${w.hi}°  L ${w.lo}°`, 22, 147, 12.5, F.text, P.muted);
    }
    _ring(cr, x, y, ratio) {
        const P = this.P, r = 27;
        cr.setLineWidth(6); cr.setLineCap(Cairo.LineCap.ROUND);
        color(cr, P.track); cr.arc(x, y, r, 0, 2 * Math.PI); cr.stroke();
        const v = Math.max(0, Math.min(1, ratio));
        if (v > 0.005) { color(cr, P.accent); cr.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + v * 2 * Math.PI); cr.stroke(); }
        this._text(cr, `${Math.round(v * 100)}%`, x, y + 4.5, 13, F.medium, P.text, 'c');
    }
    _system(cr, w) {
        const P = this.P, R = w - 22;
        this._text(cr, 'System', 22, 36, 15, F.medium, P.text);
        if (this.sysError || !this.mem || !this.disk) { this._text(cr, 'Data unavailable', 22, 92, 13, F.text, P.muted); return; }
        if (this.net) {
            const [down, up, unit] = rateText(this.net.rx, this.net.tx);
            let x = R - this._text(cr, `${up} ${unit}`, R, 36, 12, F.text, P.muted, 'r') - 11;
            this._arrow(cr, x, 35, true, P.muted);
            x -= 12; x -= this._text(cr, down, x, 36, 12, F.text, P.muted, 'r') + 11;
            this._arrow(cr, x, 35, false, P.muted);
        }
        const step = (w - 44) / 3, at = i => 22 + step * (i + 0.5);
        const items = [[at(0), this.cpu / 100, 'CPU', `${this.cores} cores`],
            [at(1), this.mem.used / this.mem.total, 'Memory', `${gb(this.mem.used)} / ${gb(this.mem.total)} GB`],
            [at(2), this.disk.used / this.disk.total, 'Disk', `${gb(this.disk.used)} / ${gb(this.disk.total)} GB`]];
        for (const [x, ratio, label, sub] of items) {
            this._ring(cr, x, 86, ratio);
            this._text(cr, label, x, 136, 13, F.medium, P.text, 'c');
            this._text(cr, sub, x, 153, 11.5, F.text, P.muted, 'c', step - 6);
        }
    }
    _calendar(cr, w, h) {
        const P = this.P, now = new Date(), m = B.month(now), R = w - 22, cw = (w - 44) / 7;
        this._spaced(cr, B.MONTHS[now.getMonth()].toUpperCase(), 22, 36, 12.5, F.semi, P.accent, 1.4);
        this._text(cr, String(now.getFullYear()), R, 36, 12.5, F.text, P.muted, 'r');
        const col = i => 22 + cw / 2 + i * cw;
        ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((d, i) => this._text(cr, d, col(i), 64, 11.5, F.medium, P.muted, 'c'));
        const top = 94, step = Math.min(h > 300 ? 46 : 30, (h - 26 - top) / (m.rows - 1));
        for (let d = 1; d <= m.days; d++) {
            const cell = m.lead + d - 1, x = col(cell % 7), y = top + Math.floor(cell / 7) * step;
            const today = d === now.getDate();
            if (today) { color(cr, P.accent); cr.arc(x, y - 4.5, Math.min(12, cw / 2 - 1, step / 2 - 1), 0, 2 * Math.PI); cr.fill(); }
            this._text(cr, String(d), x, y, 13, today ? F.semi : F.text, today ? P.onAccent : cell % 7 > 4 ? P.muted : P.text, 'c');
        }
    }
    // the owner 11-11 (6.ª): a real sun ball climbs the arc with the time of day; the sky under its path and
    // its halo are brightest at noon and fade towards sunset (deeper orange near the horizon). In civil
    // twilight the sun sits just under the horizon with a fading glow; at night the moon, with today's
    // phase, crosses the arc from civil dusk to civil dawn. Repainted once a minute, nothing animates.
    _daylight(cr, w, h) {
        if (!this.place.city) { this._text(cr, 'Choose a location', 22, 70, 15, F.text, this.P.muted); return; }
        const P = this.P, now = new Date(), s = B.sky(now, this.place.lat, this.place.lon), R = w - 22;
        this._text(cr, 'Daylight', 22, 36, 15, F.medium, P.text);
        if (!s) { this._text(cr, 'No sunrise today', 22, 92, 13, F.text, P.muted); return; }
        // the owner 11-11: total length of today (recomputed every repaint, so it follows the date)
        // and what is left of it right now.
        const tw = this._text(cr, 'total', R, 36, 12.5, F.text, P.muted, 'r');
        this._text(cr, B.duration(s.set - s.rise), R - tw - 5, 36, 13, F.medium, P.text, 'r');
        const day = s.phase === 'day', night = s.phase === 'night';
        const left = day ? B.duration(s.set - now) + ' left' : 'Sunrise in ' + B.duration(s.nextRise - now);
        const lw = this._text(cr, left, 22, 60, 13, F.medium, day ? P.accent : P.muted);
        const moon = night ? B.moonPhase(now) : null;
        if (moon) { // today's phase on the right; the short name when the card is narrow
            const room = R - 22 - lw - 14, full = B.moonName(moon.phase);
            cr.selectFontFace(F.text, Cairo.FontSlant.NORMAL, Cairo.FontWeight.NORMAL); cr.setFontSize(12.5);
            if (room > 40) this._text(cr, cr.textExtents(full).xAdvance <= room ? full : B.moonName(moon.phase, true), R, 60, 12.5, F.text, P.muted, 'r', room);
        }
        const x0 = 30, x1 = w - 30, base = h - 66, ctrl = 2 * Math.max(w > 400 ? 52 : 78, base - 100) - base; // arc clear of the text (wide cards: free middle), at most 100 px tall
        const at = u => [x0 + (x1 - x0) * u, (1 - u) * (1 - u) * base + 2 * u * (1 - u) * ctrl + u * u * base];
        const top = (base + ctrl) / 2, trail = u => { cr.moveTo(x0, base); for (let i = 1; i <= 40; i++) cr.lineTo(...at(u * i / 40)); };
        color(cr, P.rule); cr.setLineWidth(1); cr.moveTo(22, base); cr.lineTo(R, base); cr.stroke();
        color(cr, P.muted, night ? 0.4 : 0.55); cr.setLineWidth(1.5); cr.setDash([4, 5], 0);
        cr.moveTo(x0, base); cr.curveTo(x0 + (x1 - x0) / 3, (base + 2 * ctrl) / 3, x0 + 2 * (x1 - x0) / 3, (base + 2 * ctrl) / 3, x1, base); cr.stroke();
        cr.setDash([], 0); cr.setLineCap(Cairo.LineCap.ROUND);
        const radial = (x, y, r, hex, alpha) => {
            const g = new Cairo.RadialGradient(x, y, 0, x, y, r), [cr0, cg, cb] = rgbOf(hex);
            g.addColorStopRGBA(0, cr0, cg, cb, alpha); g.addColorStopRGBA(0.45, cr0, cg, cb, alpha * 0.4); g.addColorStopRGBA(1, cr0, cg, cb, 0);
            cr.setSource(g); cr.arc(x, y, r, 0, 2 * Math.PI); cr.fill();
        };
        if (night) {
            const [mx, my] = at(Math.min(1, Math.max(0, s.v))), r = 9, lit = P.moon;
            color(cr, lit, 0.35); cr.setLineWidth(1.6); trail(s.v); cr.stroke();
            radial(mx, my, 22, lit, 0.08 + 0.22 * moon.fraction);
            color(cr, P.card); cr.arc(mx, my, r, 0, 2 * Math.PI); cr.fill(); // hides the dashed arc behind it
            color(cr, lit, 0.2); cr.arc(mx, my, r, 0, 2 * Math.PI); cr.fillPreserve(); // earthshine
            color(cr, lit, 0.25); cr.setLineWidth(0.8); cr.stroke();
            // Lit part: limb half on the bright side, terminator ellipse back (mirrored south of the equator);
            // a thin crescent keeps at least 2 px so it still reads at this size.
            const side = (moon.phase < 0.5 ? 1 : -1) * (this.place.lat < 0 ? -1 : 1), k = Math.min(1 - 2 / r, Math.cos(2 * Math.PI * moon.phase));
            if (moon.fraction > 0.01) {
                for (let i = 0; i <= 24; i++) { const a = -Math.PI / 2 + Math.PI * i / 24; cr.lineTo(mx + side * r * Math.cos(a), my + r * Math.sin(a)); }
                for (let i = 0; i <= 24; i++) { const a = Math.PI / 2 - Math.PI * i / 24; cr.lineTo(mx + side * k * r * Math.cos(a), my + r * Math.sin(a)); }
                cr.closePath(); color(cr, lit); cr.fill();
            }
        } else {
            // e: how high the sun is (0 horizon → 1 noon); light: how bright the sky is.
            const u = Math.min(1, Math.max(0, s.u)), e = day ? Math.sin(Math.PI * u) : 0;
            const light = day ? 0.3 + 0.7 * e : 0.3 * s.f, ball = mix(P.dusk, P.sun, Math.min(1, e / 0.55));
            const [sx, sy] = day ? at(u) : [s.phase === 'dawn' ? x0 : x1, base + (1 - s.f) * 15];
            cr.save(); cr.rectangle(0, 0, w, base); cr.clip(); // nothing of the sun below the horizon
            if (day) {
                const g = new Cairo.LinearGradient(0, top, 0, base), [gr, gg, gb2] = rgbOf(P.glow);
                g.addColorStopRGBA(0, gr, gg, gb2, 0.5 * light); g.addColorStopRGBA(1, gr, gg, gb2, 0);
                trail(u); cr.lineTo(sx, base); cr.closePath(); cr.setSource(g); cr.fill();
                color(cr, ball, 0.9); cr.setLineWidth(2.2); trail(u); cr.stroke();
            } else { // twilight glow on the horizon, low and wide, fading out before the card edge
                cr.save(); cr.translate(sx, base); cr.scale(1, 0.75); radial(0, 0, 34, P.dusk, 0.45 * s.f); cr.restore();
            }
            radial(sx, sy, 10 + 14 * light, P.glow, 0.15 + 0.5 * light);
            const hi = mix(ball, '#FFFFFF', 0.5), [hr, hg, hb] = rgbOf(hi), [br, bg, bb] = rgbOf(ball);
            const shade = new Cairo.RadialGradient(sx - 2.5, sy - 2.5, 0.5, sx, sy, 8);
            shade.addColorStopRGBA(0, hr, hg, hb, 1); shade.addColorStopRGBA(1, br, bg, bb, 1);
            cr.setSource(shade); cr.arc(sx, sy, 8, 0, 2 * Math.PI); cr.fill();
            cr.restore();
        }
        // At night the arc runs sunset → next sunrise, so the labels swap sides with it.
        const ly = h - 30, [lt, ld, rt, rd] = night ? ['Sunset', s.prevSet, 'Sunrise', s.nextRise] : ['Sunrise', s.rise, 'Sunset', s.set];
        const rw = this._text(cr, lt, 22, ly, 12.5, F.text, P.muted);
        this._text(cr, B.hhmm(ld), 22 + rw + 6, ly, 13, F.medium, P.text);
        const sw = this._text(cr, B.hhmm(rd), R, ly, 13, F.medium, P.text, 'r');
        this._text(cr, rt, R - sw - 6, ly, 12.5, F.text, P.muted, 'r');
    }
    on_desklet_removed() {
        this._removed = true;
        live.delete(this); if (!live.size) screenWatchStop();
        if (this._shadowIdle) { GLib.source_remove(this._shadowIdle); this._shadowIdle = 0; }
        if (this._resizeTimer) { GLib.source_remove(this._resizeTimer); this._resizeTimer = 0; global.unset_cursor(); }
        for (const id of this._timers) GLib.source_remove(id);
        for (const [obj, id] of this._signals) obj.disconnect(id);
        this._timers = []; this._signals = [];
    }
}
function main(metadata, id) { return new CalizaWidget(metadata, id); }
