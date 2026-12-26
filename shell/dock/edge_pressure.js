// SPDX-License-Identifier: GPL-3.0-or-later
// Wayland Meta.Barrier + PressureBarrier edge reveal and named auto-hide dwell timer for Dock.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import { PressureBarrier } from 'resource:///org/gnome/shell/ui/layout.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { EDGE_GEOMETRY, is_shared_monitor_edge, safe_disconnect, should_build_edge_strip } from '../../core/ui/dock_style.js';

const PRESSURE_TIMEOUT_MS = 1000;
const AUTOHIDE_DELAY_MS = 220;
const SHARED_EDGE_DWELL_MS = 200;
const EDGE_STRIP_THICKNESS = 2;

function compute_barrier_coords(monitor) {
    const x1 = monitor.x, x2 = monitor.x + monitor.width, y2 = monitor.y + monitor.height;
    return {
        x1: x1 + 16, y1: y2, x2: x2 - 16, y2,
        direction: Meta.BarrierDirection.NEGATIVE_Y,
    };
}

export class EdgePressureController {
    constructor(dock_container, settings) {
        this.dock = dock_container;
        this.settings = settings;
        this._pressure_barrier = null;
        this._barrier = null;
        this._barrier_sig = 0;
        this._edge_strip = null;
        this._strip_sig = 0;
        this._hide_timeout_id = 0;
        this._dwell_timeout_id = 0;

        this.rebuild();
    }

    rebuild() {
        this._destroy_barrier();
        this._destroy_edge_strip();

        if (this.settings.dock_fixed()) {
            this.cancel_hide_timer();
            return;
        }

        const mon = this.dock.monitor;
        if (!mon) return;
        const monitors = Main.layoutManager.monitors;
        const req_pressure = this.settings.require_pressure_to_show();
        const shared_edge = is_shared_monitor_edge(mon, monitors);

        if (req_pressure && !shared_edge) {
            try {
                const threshold = this.settings.pressure_threshold();
                this._pressure_barrier = new PressureBarrier(
                    threshold,
                    PRESSURE_TIMEOUT_MS,
                    Shell.ActionMode.NORMAL,
                );
                this._barrier_sig = this._pressure_barrier.connect('trigger', () => {
                    this._on_edge_triggered();
                });
                const coords = compute_barrier_coords(mon);
                this._barrier = new Meta.Barrier({
                    backend: global.backend,
                    x1: coords.x1,
                    y1: coords.y1,
                    x2: coords.x2,
                    y2: coords.y2,
                    directions: coords.direction,
                });
                this._pressure_barrier.addBarrier(this._barrier);
            } catch (err) {
                console.debug('[dock] PressureBarrier unavailable, using edge strip fallback:', err);
                this._destroy_barrier();
                this._build_edge_strip(mon, false);
            }
        } else if (should_build_edge_strip(req_pressure, shared_edge)) {
            this._build_edge_strip(mon, shared_edge);
        }
    }

    _build_edge_strip(mon, shared_edge = false) {
        this._edge_strip = new St.Widget({
            name: 'dock-edge-strip',
            reactive: false,
            track_hover: true,
            opacity: 0,
        });
        const rect = EDGE_GEOMETRY.BOTTOM.strip(mon, EDGE_STRIP_THICKNESS);
        this._edge_strip.set_position(rect.x, rect.y);
        this._edge_strip.set_size(rect.width, rect.height);
        Main.layoutManager.addChrome(this._edge_strip, {
            affectsStruts: false,
            trackFullscreen: false,
        });
        this.sync_edge_strip_reactive();
        this._strip_sig = this._edge_strip.connect('notify::hover', () => {
            if (this._edge_strip.hover) {
                if (shared_edge) this._arm_shared_dwell();
                else this._on_edge_triggered();
            } else {
                this._cancel_shared_dwell();
                this.schedule_hide_check();
            }
        });
    }

    sync_edge_strip_reactive() {
        if (!this._edge_strip || !this.dock || !this.settings) return;
        const in_fs = Boolean(this.dock.monitor?.inFullscreen);
        this._edge_strip.reactive = this.dock._is_hidden && !Main.overview.visible &&
            (!in_fs || this.settings.autohide_in_fullscreen());
    }

    _arm_shared_dwell() {
        this._cancel_shared_dwell();
        this._dwell_timeout_id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SHARED_EDGE_DWELL_MS, () => {
            this._dwell_timeout_id = 0;
            if (this._edge_strip?.hover) this._on_edge_triggered();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._dwell_timeout_id, '[dock] shared-edge-dwell');
    }

    _cancel_shared_dwell() {
        if (this._dwell_timeout_id > 0) {
            GLib.source_remove(this._dwell_timeout_id);
            this._dwell_timeout_id = 0;
        }
    }

    _on_edge_triggered() {
        if (!this.dock || !this.settings || (Main.actionMode & Shell.ActionMode.NORMAL) === 0) return;
        if (this.dock.monitor?.inFullscreen && !this.settings.autohide_in_fullscreen()) {
            return;
        }
        this.cancel_hide_timer();
        this.dock.reveal_from_edge();
        this.schedule_hide_check(2000);
    }

    _should_skip_hide_timer() {
        const d = this.dock;
        if (!d || d.is_menu_open()) return true;
        return this.settings.intellihide() && !d.intellihide?.overlapping && !d._edge_revealed;
    }

    schedule_hide_check(delay_ms = AUTOHIDE_DELAY_MS) {
        this.cancel_hide_timer();
        if (!this.dock || this.settings.dock_fixed() || this.dock._is_hidden) {
            if (this.dock) this.dock._edge_revealed = false;
            return;
        }
        if (this._should_skip_hide_timer()) return;
        this._hide_timeout_id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay_ms, () => {
            if (!this.dock || this.settings.dock_fixed() || this.dock._is_hidden || this._should_skip_hide_timer()) {
                this._hide_timeout_id = 0;
                return GLib.SOURCE_REMOVE;
            }
            if (!this.dock.is_pointer_inside()) {
                this._hide_timeout_id = 0;
                this.dock.endEdgeReveal();
                return GLib.SOURCE_REMOVE;
            }
            if (delay_ms !== AUTOHIDE_DELAY_MS) {
                this._hide_timeout_id = 0;
                this.schedule_hide_check(AUTOHIDE_DELAY_MS);
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
        GLib.Source.set_name_by_id(this._hide_timeout_id, '[dock] autohide-delay');
    }

    cancel_hide_timer() {
        if (this._hide_timeout_id > 0) {
            GLib.source_remove(this._hide_timeout_id);
            this._hide_timeout_id = 0;
        }
    }

    _destroy_barrier() {
        if (this._pressure_barrier && this._barrier) {
            try {
                this._pressure_barrier.removeBarrier(this._barrier);
            } catch (_e) {
                /* barrier already removed during teardown */
            }
        }
        if (this._barrier) {
            try {
                this._barrier.destroy();
            } catch (_e) {
                /* barrier already disposed */
            }
            this._barrier = null;
        }
        if (this._pressure_barrier) {
            safe_disconnect(this._pressure_barrier, this._barrier_sig);
            this._barrier_sig = 0;
            try {
                this._pressure_barrier.destroy();
            } catch (_e) {
                /* pressure barrier already disposed */
            }
            this._pressure_barrier = null;
        }
    }

    _destroy_edge_strip() {
        this._cancel_shared_dwell();
        if (!this._edge_strip) return;
        safe_disconnect(this._edge_strip, this._strip_sig);
        this._strip_sig = 0;
        try {
            Main.layoutManager.removeChrome(this._edge_strip);
        } catch (_e) {
            /* edge strip already removed from layoutManager chrome */
        }
        this._edge_strip.destroy();
        this._edge_strip = null;
    }

    destroy() {
        this.cancel_hide_timer();
        this._destroy_barrier();
        this._destroy_edge_strip();
        this.dock = null;
        this.settings = null;
    }
}
