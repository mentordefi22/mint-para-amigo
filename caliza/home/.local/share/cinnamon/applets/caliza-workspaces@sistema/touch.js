// SPDX-License-Identifier: GPL-2.0-or-later
const {Clutter, GLib} = imports.gi;

// St.Button's clicked path on X11 depends on optional pointer emulation.
// Own only this button's single-finger taps; leave mouse and keyboard clicked intact.
function connectClick(button, activate) {
    let contact = null;
    let handledAt = 0;
    let pending = 0;
    let origin = null;
    const cancelPending = () => { if (pending) GLib.source_remove(pending); pending = 0; };
    const now = () => GLib.get_monotonic_time();
    button.connect('touch-event', (_actor, event) => {
        handledAt = now();
        const type = event.type();
        const [x, y] = event.get_coords();
        if (type === Clutter.EventType.TOUCH_BEGIN) {
            if (contact) { contact.count++; contact.cancelled = true; }
            else { cancelPending(); origin = [x, y]; contact = {x, y, count: 1, cancelled: false}; }
        } else if (contact) {
            if (Math.hypot(x - contact.x, y - contact.y) > 12) contact.cancelled = true;
            if (type === Clutter.EventType.TOUCH_CANCEL) contact = null;
            else if (type === Clutter.EventType.TOUCH_END && --contact.count === 0) {
                const [ok, ax, ay] = button.transform_stage_point(x, y);
                const tap = !contact.cancelled && ok && ax >= 0 && ay >= 0 && ax < button.width && ay < button.height;
                contact = null;
                if (tap) {
                    // An X11 passive grab can end touch early, then replay a drag as
                    // pointer motion. Let that motion cancel before committing the tap.
                    pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
                        pending = 0; activate(); return GLib.SOURCE_REMOVE;
                    });
                }
            }
        }
        return Clutter.EVENT_STOP;
    });
    const filter = global.stage.connect('captured-event', (_actor, event) => {
        if (event.type() === Clutter.EventType.MOTION && pending) {
            const source = event.get_source_device();
            const [x, y] = event.get_coords();
            if (source && source.get_device_type() === Clutter.InputDeviceType.TOUCHSCREEN_DEVICE &&
                origin && Math.hypot(x - origin[0], y - origin[1]) > 12) cancelPending();
        }
        if (event.type() !== Clutter.EventType.BUTTON_PRESS && event.type() !== Clutter.EventType.BUTTON_RELEASE)
            return Clutter.EVENT_PROPAGATE;
        const device = event.get_source_device();
        const [x, y] = event.get_coords();
        const [ok, ax, ay] = button.transform_stage_point(x, y);
        return device && device.get_device_type() === Clutter.InputDeviceType.TOUCHSCREEN_DEVICE &&
            now() - handledAt < 1000000 && ok && ax >= 0 && ay >= 0 && ax < button.width && ay < button.height ?
            Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    });
    button.connect('destroy', () => { cancelPending(); global.stage.disconnect(filter); });
    button.connect('clicked', (...args) => {
        const event = Clutter.get_current_event();
        const device = event && event.get_source_device && event.get_source_device();
        // X11 can deliver a pointer click after the touch, even when touch returned STOP.
        // Device identity avoids dropping an immediate click from a real mouse/touchpad.
        if (device && device.get_device_type() === Clutter.InputDeviceType.TOUCHSCREEN_DEVICE &&
            now() - handledAt < 1000000) return;
        activate(...args);
    });
}

module.exports = {connectClick};
