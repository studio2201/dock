// SPDX-License-Identifier: GPL-3.0-or-later
// Left-click, middle-click, and scroll-wheel application icon actions for Reef.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    build_running_dot_css, pick_cycle_window, safe_disconnect, step_scroll_delta,
} from '../../core/ui/dock_style.js';
import { MAX_TRACKED_WINDOWS } from './intellihide.js';
import { DockQuickMenu } from './quick_menu.js';

export function get_app_windows(app, isolate_workspaces, ws = global.workspace_manager.get_active_workspace()) {
    if (!app) return [];
    const raw = app.get_windows();
    if (!Array.isArray(raw)) return [];
    const limit = Math.min(raw.length, MAX_TRACKED_WINDOWS);
    const out = [];
    for (let i = 0; i < limit; i += 1) {
        const w = raw[i];
        if (!w || w.is_skip_taskbar()) continue;
        if (isolate_workspaces && ws && !w.is_on_all_workspaces() && w.get_workspace() !== ws) continue;
        out.push(w);
    }
    return out;
}

export class AppActionsController {
    constructor(dock_container, settings, extension) {
        this.dock = dock_container;
        this.settings = settings;
        this.extension = extension;
        this._icon_hooks = new Map();
        this._tracker_sigs = [];
        this._quick_menu = new DockQuickMenu(dock_container, settings, extension);
        this._last_scroll_ms = 0;
        this._scroll_delta = 0;
        this._scroll_reset_id = 0;
        this._bind_window_events();
        this.sync_icons();
    }

    _bind_window_events() {
        const tracker = Shell.WindowTracker.get_default();
        this._tracker_sigs.push(
            [tracker, tracker.connect('tracked-windows-changed', () => this.sync_icons())],
            [global.workspace_manager, global.workspace_manager.connect('active-workspace-changed',
                () => this.sync_icons())],
        );
    }

    is_menu_open() {
        if (this._quick_menu?.is_open()) return true;
        for (const app_icon of this._icon_hooks.keys()) {
            if (app_icon._menu?.isOpen) return true;
        }
        return false;
    }

    sync_dot(app_icon, iso = this.settings.isolate_workspaces(),
        ws = global.workspace_manager.get_active_workspace(), dot_color = this.settings.border_color_rgba()) {
        if (!this.settings || !app_icon._dot) return;
        const wins = get_app_windows(app_icon.app, iso, ws);
        const next_css = build_running_dot_css(dot_color, wins.length);
        if (app_icon._dot.style !== next_css) app_icon._dot.style = next_css;
        app_icon._dot.translation_y = 0;
        app_icon._dot.visible = iso ? wins.length > 0 : (app_icon.app.state !== 0 || wins.length > 0);
    }

    sync_icons() {
        const box = this.dock.dash?._box;
        if (!box) return;
        const iso = this.settings.isolate_workspaces();
        const ws = global.workspace_manager.get_active_workspace();
        const dot_color = this.settings.border_color_rgba();
        const current = new Set();
        for (const item of box.get_children()) {
            const app_icon = item?.child;
            if (!app_icon || !app_icon.app) continue;
            current.add(app_icon);
            this.sync_dot(app_icon, iso, ws, dot_color);
            if (this._icon_hooks.has(app_icon)) continue;
            const proto = Object.getPrototypeOf(app_icon);
            const orig_activate = proto.activate;
            const orig_update_dot = proto._updateRunningStyle;
            const sync_dot = () => this.sync_dot(app_icon);
            app_icon._updateRunningStyle = () => {
                orig_update_dot.call(app_icon);
                sync_dot();
            };
            app_icon.activate = (button) => this._handle_activate(app_icon, button, orig_activate);
            const scroll_sig = app_icon.connect('scroll-event', (_actor, ev) => this._handle_scroll(app_icon, ev));
            const menu_sig = app_icon.connect('menu-state-changed', (_a, open) => {
                if (!open) {
                    if (this.dock._edge_revealed) this.dock.pressure?.schedule_hide_check();
                    else this.dock.sync_visibility();
                }
            });
            const destroy_sig = app_icon.connect('destroy', () => {
                app_icon._menu?.destroy();
                app_icon._menu = null;
                this._icon_hooks.delete(app_icon);
            });
            this._icon_hooks.set(app_icon, { scroll_sig, menu_sig, destroy_sig });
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
        const event = Clutter.get_current_event();
        const mods = event ? event.get_state() : 0;
        if (button === Clutter.BUTTON_MIDDLE) {
            this._run_middle_click(app_icon, app);
            return;
        }
        if ((mods & Clutter.ModifierType.CONTROL_MASK) !== 0) {
            orig_activate.call(app_icon, button);
            return;
        }
        const iso = this.settings.isolate_workspaces();
        const action = this.settings.click_action();
        const wins = get_app_windows(app, iso);
        if (wins.length === 0) {
            this._launch_or_activate(app_icon, app, iso || action === 'launch');
            return;
        }
        if (action === 'launch' && app.can_open_new_window()) {
            this._launch_or_activate(app_icon, app, true);
            return;
        }
        const focus_win = global.display.get_focus_window();
        if (!wins.includes(focus_win)) Main.activateWindow(wins[0]);
        else if (action === 'focus-or-minimize') focus_win.minimize();
        else Main.activateWindow(wins[wins.length - 1]);
        Main.overview.hide();
    }

    _run_middle_click(app_icon, app) {
        const action = this.settings.middle_click_action();
        const wins = get_app_windows(app, this.settings.isolate_workspaces());
        if (action === 'quit') {
            for (const w of wins) w.delete(global.get_current_time());
            return;
        }
        if (action === 'minimize') {
            const focus_win = global.display.get_focus_window();
            const target = focus_win && wins.includes(focus_win) ? focus_win : wins[0];
            target?.minimize();
            return;
        }
        this._launch_or_activate(app_icon, app, true);
    }

    _cancel_scroll_reset() {
        if (this._scroll_reset_id > 0) {
            GLib.source_remove(this._scroll_reset_id);
            this._scroll_reset_id = 0;
        }
    }

    _arm_scroll_reset() {
        this._cancel_scroll_reset();
        this._scroll_reset_id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._scroll_reset_id = 0;
            this._scroll_delta = 0;
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._scroll_reset_id, '[reef] scroll-delta-reset');
    }

    _handle_scroll(app_icon, event) {
        const action = this.settings.scroll_action();
        if (action === 'none') return Clutter.EVENT_PROPAGATE;
        const dir = event.get_scroll_direction();
        let step_dir = 0;
        if (dir === Clutter.ScrollDirection.UP || dir === Clutter.ScrollDirection.LEFT) step_dir = -1;
        else if (dir === Clutter.ScrollDirection.DOWN || dir === Clutter.ScrollDirection.RIGHT) step_dir = 1;
        else if (dir !== Clutter.ScrollDirection.SMOOTH) return Clutter.EVENT_PROPAGATE;

        const now = Date.now();
        if (now - this._last_scroll_ms < 140) return Clutter.EVENT_STOP;
        if (dir === Clutter.ScrollDirection.SMOOTH) {
            const [dx, dy] = event.get_scroll_delta();
            const step = step_scroll_delta(this._scroll_delta, dx, dy);
            this._scroll_delta = step.acc;
            if (step.acc !== 0) this._arm_scroll_reset();
            else this._cancel_scroll_reset();
            step_dir = step.dir;
            if (step_dir === 0) return Clutter.EVENT_STOP;
        }
        this._last_scroll_ms = now;
        const up = step_dir < 0;

        if (action === 'switch-workspace') {
            const wm = global.workspace_manager;
            const active = wm.get_active_workspace_index();
            const total = wm.get_n_workspaces();
            const next_idx = Math.max(0, Math.min(total - 1, active + (up ? -1 : 1)));
            wm.get_workspace_by_index(next_idx).activate(global.get_current_time());
            return Clutter.EVENT_STOP;
        }
        const wins = get_app_windows(app_icon.app, this.settings.isolate_workspaces());
        const target = pick_cycle_window(wins, global.display.get_focus_window(), up);
        if (target) Main.activateWindow(target);
        return Clutter.EVENT_STOP;
    }

    _unhook_icon(app_icon, hook) {
        try {
            delete app_icon.activate;
            delete app_icon._updateRunningStyle;
            safe_disconnect(app_icon, hook.scroll_sig);
            safe_disconnect(app_icon, hook.menu_sig);
            safe_disconnect(app_icon, hook.destroy_sig);
            app_icon._menu?.destroy();
            app_icon._menu = null;
        } catch (_e) {
            /* ignore icon or signal already disposed during dash teardown */
        }
        this._icon_hooks.delete(app_icon);
    }

    destroy() {
        this._cancel_scroll_reset();
        for (const [obj, id] of this._tracker_sigs) safe_disconnect(obj, id);
        this._tracker_sigs.length = 0;
        for (const [app_icon, hook] of Array.from(this._icon_hooks.entries())) {
            this._unhook_icon(app_icon, hook);
        }
        this._quick_menu?.destroy();
        this._quick_menu = null;
        this.dock = null;
        this.settings = null;
        this.extension = null;
    }
}
