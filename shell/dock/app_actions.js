// SPDX-License-Identifier: GPL-3.0-or-later
// Left-click, middle-click, and scroll-wheel application icon actions for Dock.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    build_running_dot_css, clamp_workspace_index, dot_css_for_accent, filter_app_windows, pick_cycle_window,
    resolve_click_behavior, resolve_middle_click, safe_disconnect, segmented_dot_count, step_scroll_delta,
} from '../../core/ui/dock_style.js';
import { MAX_TRACKED_WINDOWS } from './intellihide.js';
import { DockQuickMenu } from './quick_menu.js';

export function get_app_windows(app, iso, ws = global.workspace_manager.get_active_workspace()) {
    return app ? filter_app_windows(app.get_windows(), iso, ws, MAX_TRACKED_WINDOWS) : [];
}

export class AppActionsController {
    constructor(dock_container, settings, extension) {
        this.dock = dock_container;
        this.settings = settings;
        this.extension = extension;
        this._icon_hooks = new Map();
        this._quick_menu = new DockQuickMenu(dock_container, settings, extension);
        for (const k of ['_last_scroll_us', '_scroll_delta', '_scroll_reset_id', '_sync_idle_id']) this[k] = 0;
        const tracker = Shell.WindowTracker.get_default();
        this._tracker_sigs = [
            [tracker, tracker.connect('tracked-windows-changed', () => this.sync_icons())],
            [global.workspace_manager, global.workspace_manager.connect(
                'active-workspace-changed', () => this.sync_icons())],
        ];
        this._sync_icons_now();
    }

    is_menu_open() {
        if (this._quick_menu?.is_open()) return true;
        for (const icon of this._icon_hooks.keys()) if (icon._menu?.isOpen) return true;
        return false;
    }

    _ensure_dock_dots(app_icon, dot_css) {
        const parent = app_icon._dot?.get_parent();
        if (!parent) return null;
        if (!app_icon._dock_dots) {
            const box = new St.BoxLayout({
                reactive: false, x_expand: true, y_expand: true, style: 'margin-bottom: 1px;',
                x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.END,
            });
            for (let i = 0; i < 4; i += 1) {
                box.add_child(new St.Widget({ reactive: false, visible: false, style: dot_css }));
            }
            parent.add_child(box);
            app_icon._dock_dots = box;
            box._accent_css = dot_css;
        } else if (app_icon._dock_dots._accent_css !== dot_css) {
            for (const dot of app_icon._dock_dots.get_children()) dot.style = dot_css;
            app_icon._dock_dots._accent_css = dot_css;
        }
        return app_icon._dock_dots;
    }

    sync_dot(app_icon, iso = this.settings.isolate_workspaces(),
        ws = global.workspace_manager.get_active_workspace(), dot_color = this.settings.border_color_rgba()) {
        if (!this.settings || !app_icon._dot) return;
        const wins = get_app_windows(app_icon.app, iso, ws);
        const multi = this.settings.multi_window_dots();
        const count = segmented_dot_count(wins.length);
        if (multi && count > 0) {
            app_icon._dot.visible = false;
            const box = this._ensure_dock_dots(app_icon, dot_css_for_accent(dot_color));
            if (box) {
                const dots = box.get_children();
                for (let i = 0; i < dots.length; i += 1) dots[i].visible = i < count;
                box.visible = true;
            }
            return;
        }
        if (!multi) { app_icon._dock_dots?.destroy(); app_icon._dock_dots = null; }
        else if (app_icon._dock_dots) app_icon._dock_dots.visible = false;
        const launching = !iso && app_icon.app.state !== 0 && wins.length === 0;
        const dot_count = launching ? 1 : wins.length;
        const next_css = build_running_dot_css(dot_color, dot_count);
        if (app_icon._dot.style !== next_css) app_icon._dot.style = next_css;
        app_icon._dot.translation_y = 0;
        app_icon._dot.visible = dot_count > 0;
    }

    _hook_icon(app_icon) {
        const proto = Object.getPrototypeOf(app_icon);
        const orig_activate = proto.activate;
        const orig_update_dot = proto._updateRunningStyle;
        app_icon._updateRunningStyle = () => {
            orig_update_dot.call(app_icon);
            this.sync_dot(app_icon);
        };
        app_icon.activate = (button) => this._handle_activate(app_icon, button, orig_activate);
        const scroll_sig = app_icon.connect('scroll-event', (_a, ev) => this._handle_scroll(app_icon, ev));
        const menu_sig = app_icon.connect('menu-state-changed', (_a, open) => {
            if (open) return;
            if (this.dock._edge_revealed || this.dock.is_pointer_inside()) this.dock.pressure?.schedule_hide_check();
            else this.dock.sync_visibility();
        });
        const destroy_sig = app_icon.connect('destroy', () => {
            app_icon._menu?.destroy();
            app_icon._menu = null;
            app_icon._dock_dots = null;
            this._icon_hooks.delete(app_icon);
        });
        this._icon_hooks.set(app_icon, { scroll_sig, menu_sig, destroy_sig });
    }

    sync_icons() {
        if (!this.dock || this._sync_idle_id > 0) return;
        this._sync_idle_id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._sync_idle_id = 0;
            this._sync_icons_now();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._sync_idle_id, '[dock] sync-icons');
    }

    _sync_icons_now() {
        const box = this.dock?.dash?._box;
        if (!box || !this.settings) return;
        const iso = this.settings.isolate_workspaces(), ws = global.workspace_manager.get_active_workspace();
        const dot_color = this.settings.border_color_rgba(), current = new Set();
        for (const item of box.get_children()) {
            const app_icon = item?.child;
            if (!app_icon?.app) continue;
            current.add(app_icon);
            this.sync_dot(app_icon, iso, ws, dot_color);
            if (!this._icon_hooks.has(app_icon)) this._hook_icon(app_icon);
        }
        for (const [app_icon, hook] of Array.from(this._icon_hooks.entries())) {
            if (!current.has(app_icon)) this._unhook_icon(app_icon, hook);
        }
    }

    _launch_or_activate(app_icon, app, allow_new_window) {
        app_icon.animateLaunch();
        if (allow_new_window && app.can_open_new_window()) app.open_new_window(-1);
        else app.activate();
        Main.overview.hide();
    }

    _handle_activate(app_icon, button, orig_activate) {
        const app = app_icon.app;
        if (!app) return orig_activate.call(app_icon, button);
        if (button === Clutter.BUTTON_MIDDLE) return this._run_middle_click(app_icon, app);
        const mods = Clutter.get_current_event()?.get_state() ?? 0;
        if ((mods & Clutter.ModifierType.CONTROL_MASK) !== 0) return orig_activate.call(app_icon, button);
        const iso = this.settings.isolate_workspaces();
        const action = this.settings.click_action();
        const wins = get_app_windows(app, iso);
        const focus_win = global.display.get_focus_window();
        let res = resolve_click_behavior(action, wins, focus_win);
        if (res.type === 'launch') {
            if (wins.length === 0 || app.can_open_new_window()) {
                this._launch_or_activate(app_icon, app, iso || action === 'launch');
                return;
            }
            res = resolve_click_behavior('focus-or-cycle', wins, focus_win);
        }
        if (res.type === 'minimize') res.window?.minimize();
        else if (res.window) Main.activateWindow(res.window);
        Main.overview.hide();
    }

    _run_middle_click(app_icon, app) {
        const wins = get_app_windows(app, this.settings.isolate_workspaces());
        const res = resolve_middle_click(
            this.settings.middle_click_action(), wins, global.display.get_focus_window(),
        );
        if (res.type === 'quit') for (const w of res.windows) w.delete(global.get_current_time());
        else if (res.type === 'minimize') res.target?.minimize();
        else this._launch_or_activate(app_icon, app, true);
    }

    _cancel_scroll_reset() {
        if (this._scroll_reset_id <= 0) return;
        GLib.source_remove(this._scroll_reset_id);
        this._scroll_reset_id = 0;
    }

    _arm_scroll_reset() {
        this._cancel_scroll_reset();
        this._scroll_reset_id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._scroll_reset_id = 0;
            this._scroll_delta = 0;
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._scroll_reset_id, '[dock] scroll-delta-reset');
    }

    _handle_scroll(app_icon, event) {
        const action = this.settings.scroll_action();
        if (action === 'none') return Clutter.EVENT_PROPAGATE;
        const dir = event.get_scroll_direction();
        const up_d = dir === Clutter.ScrollDirection.UP || dir === Clutter.ScrollDirection.LEFT;
        const dn_d = dir === Clutter.ScrollDirection.DOWN || dir === Clutter.ScrollDirection.RIGHT;
        const smooth = dir === Clutter.ScrollDirection.SMOOTH;
        if (!up_d && !dn_d && !smooth) return Clutter.EVENT_PROPAGATE;
        const now = GLib.get_monotonic_time();
        if (now - this._last_scroll_us < 140000) return Clutter.EVENT_STOP;
        let step_dir = up_d ? -1 : 1;
        if (smooth) {
            const [dx, dy] = event.get_scroll_delta();
            const step = step_scroll_delta(this._scroll_delta, dx, dy);
            this._scroll_delta = step.acc;
            if (step.acc !== 0) this._arm_scroll_reset();
            else this._cancel_scroll_reset();
            if (step.dir === 0) return Clutter.EVENT_STOP;
            step_dir = step.dir;
        }
        this._last_scroll_us = now;
        const up = step_dir < 0;
        if (action === 'switch-workspace') {
            const wm = global.workspace_manager;
            const idx = clamp_workspace_index(wm.get_active_workspace_index(), wm.get_n_workspaces(), up);
            wm.get_workspace_by_index(idx).activate(global.get_current_time());
            return Clutter.EVENT_STOP;
        }
        const wins = get_app_windows(app_icon.app, this.settings.isolate_workspaces());
        const target = pick_cycle_window(wins, global.display.get_focus_window(), up);
        if (target) Main.activateWindow(target);
        return Clutter.EVENT_STOP;
    }

    _unhook_icon(app_icon, hook) {
        try {
            delete app_icon.activate; delete app_icon._updateRunningStyle;
            app_icon._dock_dots?.destroy(); app_icon._dock_dots = null;
            if (app_icon._dot) { app_icon._dot.style = ''; app_icon._updateRunningStyle?.(); }
            for (const sig of [hook.scroll_sig, hook.menu_sig, hook.destroy_sig]) safe_disconnect(app_icon, sig);
            app_icon._menu?.destroy(); app_icon._menu = null;
        } catch (_e) { /* ignore icon or signal already disposed during dash teardown */ }
        this._icon_hooks.delete(app_icon);
    }

    destroy() {
        if (this._sync_idle_id > 0) { GLib.source_remove(this._sync_idle_id); this._sync_idle_id = 0; }
        this._cancel_scroll_reset();
        for (const [obj, id] of this._tracker_sigs) safe_disconnect(obj, id);
        this._tracker_sigs.length = 0;
        for (const [app_icon, hook] of Array.from(this._icon_hooks.entries())) this._unhook_icon(app_icon, hook);
        this._quick_menu?.destroy();
        this._quick_menu = null;
        for (const k of ['dock', 'settings', 'extension']) this[k] = null;
    }
}
