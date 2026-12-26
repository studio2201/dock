// SPDX-License-Identifier: GPL-3.0-or-later
// Drag-and-drop hover-to-raise window controller for Dock application icons.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { safe_disconnect } from '../../../core/ui/dock_style.js';
import { get_app_windows } from '../app_actions.js';

const DRAG_HOVER_RAISE_MS = 500;

export class DockDragHoverController {
    constructor(dock_container, settings) {
        this.dock = dock_container;
        this.settings = settings;
        this._dwell_id = 0;
        this._hovered_icon = null;
        this._hover_destroy_sig = 0;
        this._stage_sig = 0;
        this._signals = [];
        this._draggable_sig = [null, 0];
        this._drag_monitor = { dragMotion: (ev) => this._on_drag_motion(ev) };
        DND.addDragMonitor(this._drag_monitor);
        this._bind_drag_end_signals();
    }

    _bind_drag_end_signals() {
        const cancel = () => this._reset_hover();
        if (Main.xdndHandler) {
            this._signals.push([Main.xdndHandler, Main.xdndHandler.connect('drag-end', cancel)]);
        }
        if (Main.overview) {
            for (const sig of ['item-drag-end', 'item-drag-cancelled', 'window-drag-end', 'window-drag-cancelled']) {
                this._signals.push([Main.overview, Main.overview.connect(sig, cancel)]);
            }
        }
    }

    _connect_stage_cancel() {
        if (this._stage_sig > 0 || !global.stage) return;
        this._stage_sig = global.stage.connect('captured-event', (_s, ev) => {
            const t = ev.type();
            if (t === Clutter.EventType.BUTTON_RELEASE || t === Clutter.EventType.TOUCH_END ||
                (t === Clutter.EventType.KEY_PRESS && ev.get_key_symbol() === Clutter.KEY_Escape)) {
                this._reset_hover();
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _disconnect_stage_cancel() {
        if (this._stage_sig <= 0) return;
        safe_disconnect(global.stage, this._stage_sig);
        this._stage_sig = 0;
    }

    _clear_draggable() {
        const [obj, id] = this._draggable_sig;
        if (obj && id > 0) safe_disconnect(obj, id);
        this._draggable_sig = [null, 0];
    }

    _track_draggable(draggable) {
        if (!draggable || draggable === this._draggable_sig[0]) return;
        this._clear_draggable();
        if (typeof draggable.connect !== 'function') return;
        this._draggable_sig = [draggable, draggable.connect('drag-end', () => this._reset_hover())];
    }

    _find_hovered_icon(target) {
        const box = this.dock?.dash?._box;
        if (!box || !target) return null;
        let cur = target;
        while (cur && cur !== box) {
            if (cur.app && box.contains(cur)) return cur;
            cur = cur.get_parent?.() ?? null;
        }
        return null;
    }

    _on_drag_motion(drag_event) {
        if (!this.dock || this.dock._destroyed || !this.settings?.drag_hover_raise()) {
            this._reset_hover();
            return DND.DragMotionResult.CONTINUE;
        }
        const src = drag_event?.source;
        if (src?.app || src?._delegate?.app) {
            this._reset_hover();
            return DND.DragMotionResult.CONTINUE;
        }
        this._track_draggable(src?._draggable ?? drag_event?.dragActor?._draggable ?? null);
        const icon = this._find_hovered_icon(drag_event?.targetActor);
        if (!icon) {
            this._reset_hover();
            return DND.DragMotionResult.CONTINUE;
        }
        if (icon !== this._hovered_icon) {
            this._clear_hover_icon();
            this._hovered_icon = icon;
            if (typeof icon.connect === 'function') {
                this._hover_destroy_sig = icon.connect('destroy', () => {
                    this._hover_destroy_sig = 0;
                    this._hovered_icon = null;
                    this._reset_hover();
                });
            }
            this._arm_timer(icon);
        }
        return DND.DragMotionResult.CONTINUE;
    }

    _clear_hover_icon() {
        if (this._hovered_icon && this._hover_destroy_sig > 0) {
            safe_disconnect(this._hovered_icon, this._hover_destroy_sig);
        }
        this._hover_destroy_sig = 0;
        this._hovered_icon = null;
    }

    _cancel_timer() {
        if (this._dwell_id <= 0) return;
        GLib.source_remove(this._dwell_id);
        this._dwell_id = 0;
    }

    _reset_hover() {
        this._cancel_timer();
        this._disconnect_stage_cancel();
        this._clear_hover_icon();
        this._clear_draggable();
    }

    _arm_timer(icon) {
        this._cancel_timer();
        this._connect_stage_cancel();
        this._dwell_id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DRAG_HOVER_RAISE_MS, () => {
            this._dwell_id = 0;
            this._raise_icon_window(icon);
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._dwell_id, '[dock] drag-hover-raise');
    }

    _raise_icon_window(icon) {
        if (!this.dock || !this.settings?.drag_hover_raise()) return;
        if (!icon || icon !== this._hovered_icon || !icon.app) return;
        if (!this.dock.dash?._box?.contains(icon)) return;
        const wins = get_app_windows(icon.app, this.settings.isolate_workspaces());
        if (wins.length === 0) return;
        Main.activateWindow(wins[0]);
        if (Main.overview.visible) Main.overview.hide();
    }

    destroy() {
        this._reset_hover();
        if (this._drag_monitor) {
            DND.removeDragMonitor(this._drag_monitor);
            this._drag_monitor = null;
        }
        for (const [obj, sig] of this._signals) safe_disconnect(obj, sig);
        this._signals.length = 0;
        this.dock = null;
        this.settings = null;
    }
}
