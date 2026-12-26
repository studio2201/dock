// SPDX-License-Identifier: GPL-3.0-or-later
// Multi-monitor Dock coordinator, Overview Dash controller, and Ubuntu Dock coexistence.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import { ExtensionState } from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { safe_disconnect } from '../../core/ui/dock_style.js';
import { ExtensionSettings } from '../ui/settings/gsettings.js';
import { DockContainer } from './dock_container.js';

const CONFLICTING_DOCK_UUIDS = Object.freeze([
    'ubuntu-dock@ubuntu.com',
    'dash-to-dock@micxgx.gmail.com',
]);

export class DockManager {
    constructor(extension) {
        this.extension = extension;
        this.ext_settings = extension.getSettings();
        this.settings = new ExtensionSettings(this.ext_settings);
        this.docks = [];
        this._signals = [];
        this._layout_signals = [];
        this._ext_mgr_sig = 0;
        this._flush_idle_id = 0;
        this._dirty = { rebuild: false, all: false, vis: false, style: false };
        this._overview_dash_hidden = false;
        this._current_style = null;
        this._current_theme = null;
        this._loading_theme = false;
        this._destroyed = false;

        this.load_theme();
        this._bind_theme_reload();
        this._bind_settings();
        this._bind_monitors();
        this.rebuild_docks();
    }

    load_theme() {
        if (this._loading_theme) return;
        this._loading_theme = true;
        try {
            const file = Gio.File.new_for_path(`${this.extension.path}/ui/stylesheet.css`);
            const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            if (theme && this._current_style?.equal(file) &&
                theme.get_custom_stylesheets().some((f) => f.equal(file))) {
                this._current_theme = theme;
                return;
            }
            this.unload_theme();
            if (theme) {
                theme.load_stylesheet(file);
                this._current_style = file;
                this._current_theme = theme;
            }
        } catch (err) {
            console.error(err);
        } finally {
            this._loading_theme = false;
        }
    }

    _bind_theme_reload() {
        const ctx = St.ThemeContext.get_for_stage(global.stage);
        this._signals.push(
            [ctx, ctx.connect('changed', () => {
                if (this._loading_theme) return;
                const theme = ctx.get_theme();
                if (this._current_style && theme?.get_custom_stylesheets().some((f) => f.equal(this._current_style))) {
                    this._current_theme = theme;
                    return;
                }
                this.load_theme();
            })],
            [ctx, ctx.connect('notify::scale-factor', () => this.refresh_all())],
        );
    }

    unload_theme() {
        if (!this._current_style) return;
        const was_loading = this._loading_theme;
        this._loading_theme = true;
        try {
            const theme = this._current_theme ?? St.ThemeContext.get_for_stage(global.stage).get_theme();
            theme?.unload_stylesheet(this._current_style);
        } catch (_e) {
            /* ignore stylesheet unload failure if theme context is disposed */
        } finally {
            this._loading_theme = was_loading;
        }
        this._current_style = null;
        this._current_theme = null;
    }

    has_conflicting_dock_active() {
        const mgr = Main.extensionManager;
        for (const uuid of CONFLICTING_DOCK_UUIDS) {
            const info = mgr.lookup(uuid);
            if (info && info.state === ExtensionState.ACTIVE) return true;
        }
        return false;
    }

    _hide_overview_dash() {
        const overview_dash = Main.overview.dash;
        if (!overview_dash) return;
        if (overview_dash.visible) {
            overview_dash.hide();
            this._overview_dash_hidden = true;
        }
    }

    _restore_overview_dash() {
        const overview_dash = Main.overview.dash;
        if (!overview_dash) return;
        if (this._overview_dash_hidden && !this.has_conflicting_dock_active()) {
            overview_dash.show();
        }
        this._overview_dash_hidden = false;
    }

    _bind_monitors() {
        this._layout_signals.push(
            Main.layoutManager.connect('monitors-changed', () => this.rebuild_docks()),
        );
        this._ext_mgr_sig = Main.extensionManager.connect('extension-state-changed', (_mgr, ext) => {
            if (ext && CONFLICTING_DOCK_UUIDS.includes(ext.uuid)) {
                this.rebuild_docks();
            }
        });
    }

    _queue_flush(flag) {
        if (this._destroyed) return;
        this._dirty[flag] = true;
        if (this._flush_idle_id > 0) return;
        this._flush_idle_id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._flush_idle_id = 0;
            const { rebuild, all, vis, style } = this._dirty;
            this._dirty.rebuild = this._dirty.all = this._dirty.vis = this._dirty.style = false;
            if (rebuild) this.rebuild_docks();
            else if (all) this.refresh_all();
            else {
                if (vis) this.refresh_visibility();
                if (style) this.refresh_style();
            }
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._flush_idle_id, '[dock] settings-flush');
    }

    _bind_settings() {
        const bind_group = (keys, flag) => {
            for (const k of keys) {
                this._signals.push([this.ext_settings, this.ext_settings.connect(
                    `changed::${k}`, () => this._queue_flush(flag),
                )]);
            }
        };
        bind_group(['multi-monitor'], 'rebuild');
        bind_group([
            'background-opacity', 'show-border', 'border-width',
            'border-radius', 'border-color-rgba', 'show-icon-background', 'multi-window-dots',
        ], 'style');
        bind_group([
            'dock-fixed', 'intellihide', 'intellihide-mode',
            'require-pressure-to-show', 'pressure-threshold', 'autohide-in-fullscreen',
        ], 'vis');
        bind_group([
            'extend-height', 'dash-max-icon-size', 'show-apps-at-top', 'show-show-apps-button',
            'show-favorites', 'show-running', 'isolate-workspaces', 'dock-margin',
        ], 'all');

        const int_s = this.settings.interface_settings();
        if (int_s) {
            this._signals.push(
                [int_s, int_s.connect('changed::gtk-theme', () => this._queue_flush('style'))],
                [int_s, int_s.connect('changed::color-scheme', () => this._queue_flush('style'))],
            );
        }
    }

    rebuild_docks() {
        if (this._destroyed) return;
        this._destroy_docks();
        if (this.has_conflicting_dock_active()) {
            this._overview_dash_hidden = false;
            return;
        }
        this._hide_overview_dash();
        const monitors = Main.layoutManager.monitors;
        if (monitors.length === 0) return;

        if (this.settings.multi_monitor()) {
            for (let idx = 0; idx < monitors.length; idx += 1) {
                this.docks.push(new DockContainer(idx, this.settings, this.extension));
            }
        } else {
            this.docks.push(new DockContainer(Main.layoutManager.primaryIndex, this.settings, this.extension));
        }
    }

    refresh_style() {
        if (this._destroyed || this.has_conflicting_dock_active()) return;
        for (const dock of this.docks) dock.apply_style();
    }

    refresh_visibility() {
        if (this._destroyed || this.has_conflicting_dock_active()) return;
        for (const dock of this.docks) dock.refresh_visibility();
    }

    refresh_all() {
        if (this._destroyed || this.has_conflicting_dock_active()) return;
        this._hide_overview_dash();
        for (const dock of this.docks) dock.apply_layout_and_style();
    }

    _destroy_docks() {
        for (const dock of this.docks) {
            try { dock.destroy(); } catch (err) { console.error(err); }
        }
        this.docks.length = 0;
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        if (this._flush_idle_id > 0) {
            GLib.source_remove(this._flush_idle_id);
            this._flush_idle_id = 0;
        }
        if (this._ext_mgr_sig > 0 && Main.extensionManager) {
            safe_disconnect(Main.extensionManager, this._ext_mgr_sig);
            this._ext_mgr_sig = 0;
        }
        for (const id of this._layout_signals) safe_disconnect(Main.layoutManager, id);
        this._layout_signals.length = 0;
        for (const [obj, sig] of this._signals) safe_disconnect(obj, sig);
        this._signals.length = 0;
        this._destroy_docks();
        this._restore_overview_dash();
        this.unload_theme();
        this.settings?.destroy();
        this.settings = null;
        this.ext_settings = null;
        this.extension = null;
    }
}
