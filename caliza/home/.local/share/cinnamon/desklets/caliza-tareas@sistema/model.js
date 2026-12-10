// Lógica pura: también verificable sin Cinnamon ni entrada de ratón.
function cpuSample(text) {
    const a = text.split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    if (a.length < 8 || a.some(x => !Number.isFinite(x))) throw Error('Invalid CPU data');
    // guest y guest_nice ya están incluidos en user/nice.
    return { total: a.slice(0, 8).reduce((x, y) => x + y, 0), idle: a[3] + a[4] };
}
function cpuPercent(old, now) {
    const delta = old ? now.total - old.total : 0;
    return delta > 0 ? Math.max(0, Math.min(100, 100 * (1 - (now.idle - old.idle) / delta))) : 0;
}
function memory(text) {
    let m = {};
    text.split('\n').forEach(line => { let a = line.match(/^(\w+):\s+(\d+)/); if (a) m[a[1]] = Number(a[2]) * 1024; });
    if (!m.MemTotal || !Number.isFinite(m.MemAvailable)) throw Error('Invalid memory data');
    return { total: m.MemTotal, used: m.MemTotal - m.MemAvailable };
}
function network(text, physical) {
    let result = {};
    text.split('\n').forEach(line => {
        let a = line.split(':'); if (a.length !== 2) return;
        let name = a[0].trim(), fields = a[1].trim().split(/\s+/).map(Number);
        if (name === 'lo' || !physical(name) || fields.length < 16) return;
        result[name] = { rx: fields[0], tx: fields[8] };
    });
    return result;
}
function rates(old, now, seconds) {
    let rx = 0, tx = 0;
    for (let name of Object.keys(now)) {
        if (!old || !old[name] || seconds <= 0) continue;
        rx += Math.max(0, now[name].rx - old[name].rx) / seconds;
        tx += Math.max(0, now[name].tx - old[name].tx) / seconds;
    }
    return { rx, tx };
}
function agenda(data, now) {
    if (!data || !Array.isArray(data.events) || !Array.isArray(data.tasks)) throw Error('Invalid agenda');
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const clock = now.getHours() * 60 + now.getMinutes();
    return {
        events: data.events.filter(e => e && e.date === day && typeof e.title === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time) && Number(e.time.slice(0, 2)) * 60 + Number(e.time.slice(3)) >= clock)
            .sort((a, b) => a.time.localeCompare(b.time)).slice(0, 2),
        tasks: data.tasks.filter(t => t && typeof t.title === 'string' && t.done !== true).length
    };
}
class Pomodoro {
    constructor(duration = 1500) { this.duration = duration; this.reset(); }
    reset() { this.remaining = this.duration; this.running = false; this.deadline = 0; }
    toggle(now) {
        if (this.running) { this.tick(now); this.running = false; }
        else { if (this.remaining <= 0) this.remaining = this.duration; this.deadline = now + this.remaining; this.running = true; }
    }
    tick(now) {
        if (!this.running) return false;
        this.remaining = Math.max(0, this.deadline - now);
        if (this.remaining === 0) { this.running = false; return true; }
        return false;
    }
    text() { let n = Math.ceil(this.remaining); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }
}
// Caliza: Shift + arrastrar ajusta a una cuadrícula con origen propio (p. ej. 32/69 cada 8 px).
function snap(value, origin, step) { return origin + Math.round((value - origin) / step) * step; }
if (typeof module !== 'undefined') module.exports = { cpuSample, cpuPercent, memory, network, rates, agenda, Pomodoro, snap };
