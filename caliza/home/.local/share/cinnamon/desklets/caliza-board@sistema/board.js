// Pure logic for the Caliza board (no Cinnamon imports; testable with node).
const rad = Math.PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, obl = rad * 23.4397;
const toDays = d => d.valueOf() / dayMs - 0.5 + J1970 - J2000;
const fromJulian = j => new Date((j + 0.5 - J1970) * dayMs);
// Sunrise/sunset (suncalc method, -0.833° horizon; -6° gives civil dawn/dusk). Offline, so Daylight never needs network.
function sunTimes(date, lat, lon, horizon = -0.833) {
    const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    const lw = rad * -lon, phi = rad * lat, d = toDays(noon);
    const n = Math.round(d - 0.0009 - lw / (2 * Math.PI));
    const ds = 0.0009 + lw / (2 * Math.PI) + n;
    const M = rad * (357.5291 + 0.98560028 * ds);
    const L = M + rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI;
    const dec = Math.asin(Math.sin(obl) * Math.sin(L));
    const transit = x => J2000 + x + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    const noonJ = transit(ds);
    const w = Math.acos((Math.sin(horizon * rad) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)));
    if (!Number.isFinite(w)) return null; // polar day/night
    const setJ = transit(0.0009 + (w + lw) / (2 * Math.PI) + n);
    return { rise: fromJulian(noonJ - (setJ - noonJ)), set: fromJulian(setJ) };
}
// Moon phase (suncalc getMoonIllumination, low precision, ~1 h): phase 0 new, 0.25 first quarter,
// 0.5 full, 0.75 last quarter; fraction = lit share of the disc.
const ra = (l, b) => Math.atan2(Math.sin(l) * Math.cos(obl) - Math.tan(b) * Math.sin(obl), Math.cos(l));
const dec = (l, b) => Math.asin(Math.sin(b) * Math.cos(obl) + Math.cos(b) * Math.sin(obl) * Math.sin(l));
function moonPhase(date) {
    const d = toDays(date), M = rad * (357.5291 + 0.98560028 * d);
    const L = M + rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI;
    const sRa = ra(L, 0), sDec = dec(L, 0), sDist = 149598000;
    const Lm = rad * (218.316 + 13.176396 * d), Mm = rad * (134.963 + 13.064993 * d), Fm = rad * (93.272 + 13.22935 * d);
    const l = Lm + rad * 6.289 * Math.sin(Mm), b = rad * 5.128 * Math.sin(Fm), dist = 385001 - 20905 * Math.cos(Mm);
    const mRa = ra(l, b), mDec = dec(l, b);
    const phi = Math.acos(Math.sin(sDec) * Math.sin(mDec) + Math.cos(sDec) * Math.cos(mDec) * Math.cos(sRa - mRa));
    const inc = Math.atan2(sDist * Math.sin(phi), dist - sDist * Math.cos(phi));
    const angle = Math.atan2(Math.cos(sDec) * Math.sin(sRa - mRa),
        Math.sin(sDec) * Math.cos(mDec) - Math.cos(sDec) * Math.sin(mDec) * Math.cos(sRa - mRa));
    return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / Math.PI };
}
const MOON_NAMES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
const MOON_SHORT = ['New moon', 'Crescent', '1st quarter', 'Gibbous', 'Full moon', 'Gibbous', 'Last quarter', 'Crescent'];
const moonName = (phase, short = false) => (short ? MOON_SHORT : MOON_NAMES)[Math.round(phase * 8) % 8];
// Where the sky is right now for Daylight (the owner 11-11, 6.ª). 'day' sunrise→sunset (u 0→1 along the arc);
// 'dawn'/'dusk' civil twilight with the sun just under the horizon (f = light left, 1 at the horizon → 0 at
// -6°); 'night' civil dusk→next civil dawn (v 0→1, the moon's arc). Returns null on polar day/night.
function sky(now, lat, lon) {
    const at = k => new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, 12);
    const sun = k => sunTimes(at(k), lat, lon), civil = k => sunTimes(at(k), lat, lon, -6) || sun(k);
    const t = sun(0);
    if (!t) return null;
    const c = civil(0), base = { rise: t.rise, set: t.set };
    if (now < c.rise || now > c.set) {
        const before = now < c.rise;
        const from = before ? civil(-1).set : c.set, to = before ? c.rise : civil(1).rise;
        const prevSet = before ? (sun(-1) || t).set : t.set, nextRise = before ? t.rise : (sun(1) || t).rise;
        return Object.assign(base, { phase: 'night', v: (now - from) / (to - from), prevSet, nextRise });
    }
    if (now < t.rise) return Object.assign(base, { phase: 'dawn', u: 0, f: (now - c.rise) / (t.rise - c.rise), nextRise: t.rise });
    if (now > t.set) return Object.assign(base, { phase: 'dusk', u: 1, f: 1 - (now - t.set) / (c.set - t.set), nextRise: (sun(1) || t).rise });
    return Object.assign(base, { phase: 'day', u: (now - t.rise) / (t.set - t.rise), f: 1 });
}
const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function duration(ms) { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`; }
// Monday-first month: leading blanks + day count.
function month(date) {
    const first = new Date(date.getFullYear(), date.getMonth(), 1);
    const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;
    return { lead, days, rows: Math.ceil((lead + days) / 7) };
}
// WMO weather codes → label + icon kind.
function weather(code, isDay) {
    const c = Number(code);
    if (c === 0) return isDay ? ['Sunny', 'sun'] : ['Clear', 'moon'];
    if (c === 1 || c === 2) return ['Partly cloudy', isDay ? 'partly' : 'partlyNight'];
    if (c === 3) return ['Cloudy', 'cloud'];
    if (c === 45 || c === 48) return ['Fog', 'cloud'];
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return ['Rain', 'rain'];
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['Snow', 'snow'];
    if (c >= 95) return ['Storm', 'rain'];
    return ['—', 'cloud'];
}
function parseForecast(text) {
    const j = JSON.parse(text);
    if (!j.current || !Number.isFinite(j.current.temperature_2m)) throw Error('Bad forecast');
    return { temp: Math.round(j.current.temperature_2m), code: j.current.weather_code, day: j.current.is_day === 1,
        hi: Math.round(j.daily.temperature_2m_max[0]), lo: Math.round(j.daily.temperature_2m_min[0]) };
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
if (typeof module !== 'undefined') module.exports = { sunTimes, moonPhase, moonName, sky, hhmm, duration, month, weather, parseForecast, MONTHS };
