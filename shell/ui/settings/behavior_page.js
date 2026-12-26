// SPDX-License-Identifier: GPL-3.0-or-later
// Behavior preferences page: dock visibility, edge reveal, layout, mouse actions, and reset.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import { build_mouse_actions_group } from './clicks_page.js';
import { INTELLIHIDE_MODES, watch_setting_keys } from './gsettings.js';
import { make_combo_row, make_spin_row, make_switch_row } from './prefs_pages.js';

const BEHAVIOR_KEYS = Object.freeze([
    'dock-fixed', 'intellihide', 'intellihide-mode', 'drag-hover-raise',
    'require-pressure-to-show', 'pressure-threshold', 'autohide-in-fullscreen', 'extend-height', 'multi-monitor',
]);

export const VISIBILITY_OPTIONS = Object.freeze([
    Object.freeze({ label: 'Dodge All Windows (Default)', fixed: false, ih: true, mode: INTELLIHIDE_MODES[0] }),
    Object.freeze({ label: 'Dodge Focused App', fixed: false, ih: true, mode: INTELLIHIDE_MODES[1] }),
    Object.freeze({ label: 'Dodge Maximized Windows', fixed: false, ih: true, mode: INTELLIHIDE_MODES[2] }),
    Object.freeze({ label: 'Always Auto-Hide', fixed: false, ih: false, mode: null }),
    Object.freeze({ label: 'Always Visible (Fixed)', fixed: true, ih: null, mode: null }),
]);

export function visibility_index_from_settings(dock_fixed, intellihide, mode) {
    if (dock_fixed) return 4;
    if (!intellihide) return 3;
    const mode_idx = INTELLIHIDE_MODES.indexOf(mode);
    return mode_idx >= 0 ? mode_idx : 0;
}

export function apply_visibility_index(settings, idx) {
    const opt = VISIBILITY_OPTIONS[idx];
    if (!opt) return;
    if (settings.dock_fixed() !== opt.fixed) settings.set_dock_fixed(opt.fixed);
    if (opt.ih !== null && settings.intellihide() !== opt.ih) settings.set_intellihide(opt.ih);
    if (opt.mode !== null && settings.intellihide_mode() !== opt.mode) settings.set_intellihide_mode(opt.mode);
}

function build_visibility_layout_group(settings, state) {
    const group = new Adw.PreferencesGroup({
        title: 'Visibility &amp; Layout',
        description: 'Auto-hide behavior, edge reveal, and multi-monitor layout',
    });
    const guard = (fn) => (v) => {
        if (!state.syncing) fn(v);
    };
    const init_vis = visibility_index_from_settings(
        settings.dock_fixed(), settings.intellihide(), settings.intellihide_mode(),
    );
    const [vis_row, vis_combo] = make_combo_row(
        'Dock Visibility', 'Control when the dock stays visible or dodges windows',
        VISIBILITY_OPTIONS.map((o) => o.label), init_vis,
        (idx) => {
            if (state.syncing) return;
            state.syncing = true;
            try {
                apply_visibility_index(settings, idx);
            } finally {
                state.syncing = false;
            }
            state.on_sync?.();
        },
    );
    const [press_row, press_sw] = make_switch_row(
        'Require Edge Pressure', 'Push pointer against the bottom edge to reveal the hidden dock',
        settings.require_pressure_to_show(), guard((v) => settings.set_require_pressure_to_show(v)),
    );
    const [fs_row, fs_sw] = make_switch_row(
        'Allow Reveal in Fullscreen', 'Permit edge reveal while a fullscreen app is active',
        settings.autohide_in_fullscreen(), guard((v) => settings.set_autohide_in_fullscreen(v)),
    );
    const [ext_row, ext_sw] = make_switch_row(
        'Extend to Screen Edges (Panel Mode)', 'Stretch the dock across the full screen width',
        settings.extend_height(), guard((v) => settings.set_extend_height(v)),
    );
    const [mm_row, mm_sw] = make_switch_row(
        'Show on All Monitors', 'Display the dock on every connected monitor',
        settings.multi_monitor(), guard((v) => settings.set_multi_monitor(v)),
    );
    const [thresh_row, thresh_spin] = make_spin_row(
        'Edge Pressure Threshold (px)', 'Pointer travel distance required to reveal (20–500 px)',
        settings.pressure_threshold(), 20, 500, 10, guard((v) => settings.set_pressure_threshold(v)),
    );
    const [dhr_row, dhr_sw] = make_switch_row(
        'Raise Window on Drag-Hover', 'Hover a drag over a running app icon for 500 ms to raise it',
        settings.drag_hover_raise(), guard((v) => settings.set_drag_hover_raise(v)),
    );
    const adv_row = new Adw.ExpanderRow({
        title: 'Advanced',
        subtitle: 'Pressure sensitivity and drag-hover raising',
        expanded: false,
    });
    adv_row.add_row(thresh_row);
    adv_row.add_row(dhr_row);

    for (const r of [vis_row, press_row, fs_row, ext_row, mm_row, adv_row]) group.add(r);
    return {
        group,
        widgets: { vis_combo, press_row, press_sw, thresh_row, thresh_spin, fs_row, fs_sw, ext_sw, mm_sw, dhr_sw },
    };
}

function build_reset_group(settings, state) {
    const group = new Adw.PreferencesGroup();
    const reset_row = new Adw.ActionRow({
        title: 'Reset to Defaults',
        subtitle: 'Restore all Dock preferences to their default values',
    });
    const reset_btn = new Gtk.Button({
        label: 'Reset Defaults', valign: Gtk.Align.CENTER, css_classes: ['destructive-action', 'pill'],
    });
    reset_btn.connect('clicked', () => {
        if (!state.syncing) settings.reset_defaults();
    });
    reset_row.add_suffix(reset_btn);
    reset_row.activatable_widget = reset_btn;
    group.add(reset_row);
    return group;
}

function sync_behavior_widgets(settings, widgets, state) {
    if (state.syncing) return;
    const { vis_combo, press_row, press_sw, thresh_row, thresh_spin, fs_row, fs_sw, ext_sw, mm_sw, dhr_sw } = widgets;
    state.syncing = true;
    try {
        const auto_hide = !settings.dock_fixed();
        const vis_idx = visibility_index_from_settings(
            settings.dock_fixed(), settings.intellihide(), settings.intellihide_mode(),
        );
        if (vis_combo.selected !== vis_idx) vis_combo.selected = vis_idx;
        if (press_sw.active !== settings.require_pressure_to_show()) {
            press_sw.active = settings.require_pressure_to_show();
        }
        if (thresh_spin.get_value_as_int() !== settings.pressure_threshold()) {
            thresh_spin.set_value(settings.pressure_threshold());
        }
        if (fs_sw.active !== settings.autohide_in_fullscreen()) fs_sw.active = settings.autohide_in_fullscreen();
        if (ext_sw.active !== settings.extend_height()) ext_sw.active = settings.extend_height();
        if (mm_sw.active !== settings.multi_monitor()) mm_sw.active = settings.multi_monitor();
        if (dhr_sw.active !== settings.drag_hover_raise()) dhr_sw.active = settings.drag_hover_raise();
        press_row.set_sensitive(auto_hide);
        fs_row.set_sensitive(auto_hide);
        thresh_row.set_sensitive(auto_hide && settings.require_pressure_to_show());
    } finally {
        state.syncing = false;
    }
}

export function build_behavior_page(ext_settings, settings, signals) {
    const page = new Adw.PreferencesPage({ title: 'Behavior', icon_name: 'preferences-system-symbolic' });
    const state = { syncing: false, on_sync: null };
    const vis_layout = build_visibility_layout_group(settings, state);
    page.add(vis_layout.group);
    page.add(build_mouse_actions_group(ext_settings, settings, signals));
    page.add(build_reset_group(settings, state));

    const sync_behavior = () => sync_behavior_widgets(settings, vis_layout.widgets, state);
    state.on_sync = sync_behavior;
    sync_behavior();
    watch_setting_keys(ext_settings, signals, sync_behavior, BEHAVIOR_KEYS);
    return page;
}
