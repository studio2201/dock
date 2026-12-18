// SPDX-License-Identifier: GPL-3.0-or-later
// Pure window-dodge overlap evaluator and active-workspace geometry tracker for Dock.

import GLib from 'gi://GLib';
import { safe_disconnect } from '../../core/ui/dock_style.js';

export const MAX_TRACKED_WINDOWS = 128;
const WIN_NORMAL = 0;
const WIN_DIALOG = 3;
const WIN_MODAL_DIALOG = 4;

export function is_candidate_window_type(wtype) {
    return wtype === WIN_NORMAL || wtype === WIN_DIALOG || wtype === WIN_MODAL_DIALOG;
}

export function boxes_overlap(a, b) {
    if (!a || !b || a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function is_maximized_or_fullscreen(meta_win) {
    return Boolean(meta_win && (meta_win.fullscreen ||
        meta_win.maximized_horizontally || meta_win.maximized_vertically));
}

function disconnect_list(obj, list) {
    for (const id of list) safe_disconnect(obj, id);
    list.length = 0;
}

export function evaluate_intellihide_overlap(static_box, windows, mode = 'ALL_WINDOWS', focus_app_id = null) {
    if (!static_box || !Array.isArray(windows)) return false;
    const limit = Math.min(windows.length, MAX_TRACKED_WINDOWS);
    for (let i = 0; i < limit; i += 1) {
        const w = windows[i];
        if (!w || !w.visible || w.minimized || w.skip_taskbar) continue;
        if (mode === 'FOCUSED_WINDOW') {
            const matches_focus = Boolean(w.focused) || (focus_app_id !== null && w.app_id === focus_app_id);
            if (!matches_focus) continue;
        } else if (mode === 'MAXIMIZED_ONLY') {
            if (!w.maximized && !w.fullscreen) continue;
        }
        if (boxes_overlap(static_box, w.rect)) {
            return true;
        }
    }
    return false;
}

export class IntellihideTracker {
    constructor(dock_container, settings, on_change) {
        this.dock = dock_container;
        this.settings = settings;
        this.on_change = on_change;
        this._display_signals = [];
        this._track_disp_signals = [];
        this._ws_disp_signals = [];
        this._wm_signals = [];
        this._window_signals = new Map();
        this._idle_id = 0;
        this.overlapping = false;
        this._last_overlapping = null;
        this._last_fullscreen = null;
        this._tracking_active = null;

        this.sync_tracking();
    }

    _notify_workspace_redisplay() {
        if (!this.settings?.isolate_workspaces()) return;
        this.dock?.dash?._queueRedisplay();
        this.dock?.actions?.sync_icons();
    }

    sync_tracking() {
        if (typeof global === 'undefined' || !global.display) return;
        const d = global.display;
        const wm = global.workspace_manager;
        const want_track = !this.settings.dock_fixed() && this.settings.intellihide();
        const want_win = want_track || this.settings.isolate_workspaces();
        const track_changed = want_track !== this._tracking_active;

        if (this._display_signals.length === 0) {
            this._display_signals.push(d.connect('in-fullscreen-changed', () => this.queue_update()));
        }
        if (want_win && this._ws_disp_signals.length === 0) {
            this._ws_disp_signals.push(d.connect('window-created', (_disp, win) => {
                this._track_window(win); this._notify_workspace_redisplay();
                if (this._tracking_active) this.queue_update();
            }));
        }
        // Track wm independently so a null workspace_manager on the first call still reconnects.
        if (want_win && wm && this._wm_signals.length === 0) {
            this._wm_signals.push(wm.connect('active-workspace-changed', () => {
                this._sync_tracked_windows(); this._notify_workspace_redisplay();
                if (this._tracking_active) this.queue_update();
            }));
        }
        if (!want_win && (this._ws_disp_signals.length > 0 || this._wm_signals.length > 0)) {
            disconnect_list(d, this._ws_disp_signals);
            disconnect_list(wm, this._wm_signals);
        }
        if (want_track && !this._tracking_active) {
            this._track_disp_signals.push(
                d.connect('restacked', () => this.queue_update()),
                d.connect('notify::focus-window', () => this.queue_update()),
                d.connect('grab-op-end', () => this.queue_update()),
            );
        } else if (!want_track) disconnect_list(d, this._track_disp_signals);
        this._tracking_active = want_track;
        if (!want_win || track_changed) {
            for (const meta_win of Array.from(this._window_signals.keys())) this._untrack_window(meta_win);
        }
        if (want_win && (track_changed || this._window_signals.size === 0)) this._sync_tracked_windows();
    }

    queue_update() {
        if (this._idle_id > 0) return;
        this._idle_id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idle_id = 0;
            this.update();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._idle_id, '[dock] intellihide-coalesce');
    }

    _cancel_queued_update() {
        if (this._idle_id > 0) {
            GLib.source_remove(this._idle_id);
            this._idle_id = 0;
        }
    }

    _track_window(meta_win) {
        if (!meta_win || this._window_signals.has(meta_win)) return;
        if (!is_candidate_window_type(meta_win.get_window_type()) || meta_win.is_skip_taskbar()) return;
        if (this._window_signals.size >= MAX_TRACKED_WINDOWS) return;
        const ids = [
            meta_win.connect('workspace-changed', () => {
                this._notify_workspace_redisplay();
                if (this._tracking_active) this.queue_update();
            }),
            meta_win.connect('unmanaged', () => {
                this._untrack_window(meta_win);
                this._notify_workspace_redisplay();
                if (this._tracking_active) this.queue_update();
            }),
        ];
        const pairs = ids.map((id) => [meta_win, id]);
        if (this._tracking_active) {
            const q = () => this.queue_update();
            for (const sig of ['position-changed', 'size-changed', 'shown', 'notify::minimized',
                'notify::fullscreen', 'notify::maximized-horizontally', 'notify::maximized-vertically',
                'notify::skip-taskbar']) pairs.push([meta_win, meta_win.connect(sig, q)]);
            const wa = meta_win.get_compositor_private?.();
            if (wa) pairs.push([wa, wa.connect('notify::visible', q)]);
        }
        this._window_signals.set(meta_win, pairs);
    }

    _untrack_window(meta_win) {
        const ids = this._window_signals.get(meta_win);
        if (!ids) return;
        for (const [obj, id] of ids) safe_disconnect(obj, id);
        this._window_signals.delete(meta_win);
    }

    _sync_tracked_windows() {
        if (typeof global === 'undefined' || !global.get_window_actors) return;
        const actors = global.get_window_actors();
        const active = new Set();
        for (let i = 0; i < actors.length && active.size < MAX_TRACKED_WINDOWS; i += 1) {
            const meta_win = actors[i].get_meta_window();
            if (!meta_win) continue;
            if (!is_candidate_window_type(meta_win.get_window_type()) || meta_win.is_skip_taskbar()) continue;
            active.add(meta_win);
            this._track_window(meta_win);
        }
        for (const tracked of Array.from(this._window_signals.keys())) {
            if (!active.has(tracked)) this._untrack_window(tracked);
        }
    }

    collect_workspace_windows(mode = this.settings.intellihide_mode()) {
        if (typeof global === 'undefined' || !global.get_window_actors) return [];
        const actors = global.get_window_actors();
        if (actors.length === 0) return [];
        const ws = global.workspace_manager.get_active_workspace();
        const focus_win = global.display.get_focus_window();
        const mon = this.dock.monitor;
        const focus_app = mode === 'FOCUSED_WINDOW' && focus_win
            ? (focus_win.get_gtk_application_id() || focus_win.get_wm_class() || null)
            : null;
        const list = [];

        for (let i = 0; i < actors.length && list.length < MAX_TRACKED_WINDOWS; i += 1) {
            const actor = actors[i];
            const meta = actor.get_meta_window();
            if (!meta || !actor.visible || meta.minimized) continue;
            if (!is_candidate_window_type(meta.get_window_type()) || meta.is_skip_taskbar()) continue;
            if (!meta.is_on_all_workspaces() && ws && meta.get_workspace() !== ws) continue;
            const max_fs = is_maximized_or_fullscreen(meta);
            if (mode === 'MAXIMIZED_ONLY' && !max_fs) continue;
            const app_id = meta.get_gtk_application_id() || meta.get_wm_class() || null;
            if (mode === 'FOCUSED_WINDOW' && meta !== focus_win && (focus_app === null || app_id !== focus_app)) {
                continue;
            }
            const rect = meta.get_frame_rect();
            if (mon && !boxes_overlap(mon, rect)) continue;
            list.push({
                rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
                visible: true, minimized: false, skip_taskbar: false,
                focused: meta === focus_win, app_id, maximized: max_fs, fullscreen: Boolean(meta.fullscreen),
            });
        }
        return list;
    }

    update() {
        this._cancel_queued_update();
        if (!this.settings || !this.dock) return false;
        const in_fs = Boolean(this.dock.monitor?.inFullscreen);
        if (this.settings.dock_fixed() || !this.settings.intellihide()) {
            this.overlapping = !this.settings.dock_fixed() && !this.settings.intellihide();
        } else {
            const mode = this.settings.intellihide_mode();
            const static_box = this.dock.get_static_box();
            const windows = this.collect_workspace_windows(mode);
            const focus_win = windows.find((w) => w.focused);
            this.overlapping = evaluate_intellihide_overlap(static_box, windows, mode, focus_win ? focus_win.app_id : null);
        }
        const changed = this.overlapping !== this._last_overlapping || in_fs !== this._last_fullscreen;
        if (changed) {
            this._last_overlapping = this.overlapping;
            this._last_fullscreen = in_fs;
            this.on_change(this.overlapping);
        }
        return changed;
    }

    destroy() {
        this._cancel_queued_update();
        if (typeof global !== 'undefined' && global.display) {
            for (const list of [this._display_signals, this._track_disp_signals, this._ws_disp_signals]) {
                disconnect_list(global.display, list);
            }
        }
        if (typeof global !== 'undefined' && global.workspace_manager) {
            disconnect_list(global.workspace_manager, this._wm_signals);
        }
        for (const meta_win of Array.from(this._window_signals.keys())) this._untrack_window(meta_win);
        this.dock = null;
        this.settings = null;
        this.on_change = null;
    }
}
