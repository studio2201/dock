// SPDX-License-Identifier: GPL-3.0-or-later
// Typed wrapper (ExtensionSettings) around Reef and GNOME desktop GSettings schemas and change watchers.

import Gio from 'gi://Gio';
import { format_rgba, parse_rgba } from './color.js';

const INTERFACE_SCHEMA = 'org.gnome.desktop.interface';
const INTERFACE_KEY = 'gtk-theme';

function settings_new_schema(schema) {
    const source = Gio.SettingsSchemaSource.get_default();
    if (!source) return null;
    return source.lookup(schema, true) ? new Gio.Settings({ schema_id: schema }) : null;
}

export function watch_setting_keys(ext_settings, signals, sync_fn, keys) {
    for (const key of keys) {
        signals.push([ext_settings, ext_settings.connect(`changed::${key}`, sync_fn)]);
    }
}

export const DOCK_POSITIONS = Object.freeze(['BOTTOM']);
export const INTELLIHIDE_MODES = Object.freeze(['ALL_WINDOWS', 'FOCUSED_WINDOW', 'MAXIMIZED_ONLY']);
export const CLICK_ACTIONS = Object.freeze(['focus-or-cycle', 'focus-or-minimize', 'focus-minimize-or-cycle', 'launch']);
export const MIDDLE_CLICK_ACTIONS = Object.freeze(['launch', 'minimize', 'quit']);
export const SCROLL_ACTIONS = Object.freeze(['cycle-windows', 'switch-workspace', 'none']);

const BOOL_KEYS = Object.freeze({
    'autohide-in-fullscreen': true,
    'dock-fixed': false,
    'drag-hover-raise': true,
    'extend-height': false,
    'intellihide': true,
    'isolate-workspaces': false,
    'multi-monitor': false,
    'multi-window-dots': true,
    'require-pressure-to-show': true,
    'show-apps-at-top': false,
    'show-border': true,
    'show-favorites': true,
    'show-icon-background': false,
    'show-running': true,
    'show-show-apps-button': true,
});

const UINT_BOUNDS = Object.freeze({
    'background-opacity': [0, 100, 80],
    'border-radius': [0, 32, 16],
    'border-width': [0, 8, 2],
    'dash-max-icon-size': [24, 64, 48],
    'dock-margin': [0, 24, 6],
    'pressure-threshold': [20, 500, 100],
});

const ENUM_SPEC = Object.freeze({
    'click-action': [CLICK_ACTIONS, 'focus-or-cycle'],
    'dock-position': [DOCK_POSITIONS, 'BOTTOM'],
    'intellihide-mode': [INTELLIHIDE_MODES, 'ALL_WINDOWS'],
    'middle-click-action': [MIDDLE_CLICK_ACTIONS, 'launch'],
    'scroll-action': [SCROLL_ACTIONS, 'cycle-windows'],
});

export class ExtensionSettings {
    constructor(ext_settings) {
        this.ext = ext_settings;
        this._int = null;
        this._int_checked = false;
        this._int_sig = 0;
        this._cache = new Map();
        this._dark_cache = undefined;
        this._ext_sig = ext_settings.connect('changed', (_s, key) => this._cache.delete(key));

        for (const key of Object.keys(BOOL_KEYS)) {
            const prop = key.replace(/-/g, '_');
            this[prop] = () => {
                if (this._cache.has(key)) return this._cache.get(key);
                const val = this.ext.get_boolean(key);
                this._cache.set(key, val);
                return val;
            };
            this[`set_${prop}`] = (v) => {
                const val = Boolean(v);
                this._cache.set(key, val);
                this.ext.set_boolean(key, val);
            };
        }

        for (const [key, [min, max]] of Object.entries(UINT_BOUNDS)) {
            const prop = key.replace(/-/g, '_');
            this[prop] = () => {
                if (this._cache.has(key)) return this._cache.get(key);
                const val = Math.max(min, Math.min(max, this.ext.get_uint(key)));
                this._cache.set(key, val);
                return val;
            };
            this[`set_${prop}`] = (v) => {
                const clamped = Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
                this._cache.set(key, clamped);
                this.ext.set_uint(key, clamped);
            };
        }

        for (const [key, [allowed, def]] of Object.entries(ENUM_SPEC)) {
            const prop = key.replace(/-/g, '_');
            this[prop] = () => {
                if (this._cache.has(key)) return this._cache.get(key);
                const raw = this.ext.get_string(key);
                const val = allowed.includes(raw) ? raw : def;
                this._cache.set(key, val);
                return val;
            };
            this[`set_${prop}`] = (v) => {
                const valid = allowed.includes(v) ? v : def;
                if (this[prop]() !== valid) {
                    this._cache.set(key, valid);
                    this.ext.set_string(key, valid);
                }
            };
        }
    }

    border_color_rgba() {
        const key = 'border-color-rgba';
        if (this._cache.has(key)) return this._cache.get(key);
        const val = format_rgba(parse_rgba(this.ext.get_string(key)));
        this._cache.set(key, val);
        return val;
    }

    set_border_color_rgba(css_str) {
        const key = 'border-color-rgba';
        const val = format_rgba(parse_rgba(css_str));
        this._cache.set(key, val);
        this.ext.set_string(key, val);
    }

    interface_settings() {
        if (!this._int_checked) {
            this._int_checked = true;
            this._int = settings_new_schema(INTERFACE_SCHEMA);
            if (this._int) {
                this._int_sig = this._int.connect('changed', () => {
                    this._dark_cache = undefined;
                });
            }
        }
        return this._int;
    }

    is_dark() {
        if (this._dark_cache !== undefined) return this._dark_cache;
        const int_s = this.interface_settings();
        if (!int_s) return (this._dark_cache = true);
        const theme = int_s.get_string(INTERFACE_KEY).toLowerCase();
        const scheme = int_s.get_string('color-scheme');
        this._dark_cache = theme.endsWith('dark') || theme.endsWith('inverse') || scheme === 'prefer-dark';
        return this._dark_cache;
    }

    reset_defaults() {
        const all_keys = [
            ...Object.keys(BOOL_KEYS),
            ...Object.keys(UINT_BOUNDS),
            ...Object.keys(ENUM_SPEC),
            'border-color-rgba',
        ];
        this.ext.delay();
        for (const key of all_keys) this.ext.reset(key);
        this.ext.apply();
        this._cache.clear();
    }

    destroy() {
        if (this._ext_sig > 0 && this.ext) {
            this.ext.disconnect(this._ext_sig);
            this._ext_sig = 0;
        }
        if (this._int_sig > 0 && this._int) {
            this._int.disconnect(this._int_sig);
            this._int_sig = 0;
        }
        this._cache.clear();
        this._int = null;
        this.ext = null;
    }
}
