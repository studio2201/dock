// SPDX-License-Identifier: GPL-3.0-or-later
// Dock & Behavior preferences page: auto-hide, intellihide dodge mode, and multi-monitor layout.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import { INTELLIHIDE_MODES, watch_setting_keys } from './gsettings.js';
import { make_combo_row, make_spin_row, make_switch_row } from './prefs_pages.js';

const BEHAVIOR_KEYS = Object.freeze([
    'dock-fixed', 'intellihide', 'intellihide-mode', 'drag-hover-raise',
    'require-pressure-to-show', 'pressure-threshold', 'autohide-in-fullscreen', 'extend-height', 'multi-monitor',
]);

function build_position_group(settings, state) {
    const pos_group = new Adw.PreferencesGroup({
        title: 'Screen Edge &amp; Intelligent Auto-Hide',
        description: 'Configure bottom-edge auto-hide behavior and how Reef dodges open windows',
    });
    const guard = (fn) => (v) => {
        if (!state.syncing) fn(v);
    };
    const [fixed_row, fixed_sw] = make_switch_row(
        'Fixed Dock (Always Visible)', 'Reserve a permanent workspace strut instead of auto-hiding',
        settings.dock_fixed(), guard((v) => settings.set_dock_fixed(v)),
    );
    const [ih_row, ih_sw] = make_switch_row(
        'Intelligent Window Dodge (Intellihide)', 'Show dock on empty desktop and hide only when windows overlap',
        settings.intellihide(), guard((v) => settings.set_intellihide(v)),
    );
    const ih_labels = [
        'All Windows — Kelp Friendly (Default)',
        'Focused Application Windows Only',
        'Maximized & Fullscreen Windows Only',
    ];
    const [mode_row, mode_combo] = make_combo_row(
        'Intellihide Dodge Mode', 'All Windows prevents the dock from covering unfocused tiled columns in Kelp',
        ih_labels, INTELLIHIDE_MODES.indexOf(settings.intellihide_mode()),
        guard((idx) => {
            if (idx >= 0 && idx < INTELLIHIDE_MODES.length) {
                settings.set_intellihide_mode(INTELLIHIDE_MODES[idx]);
            }
        }),
    );
    for (const r of [fixed_row, ih_row, mode_row]) pos_group.add(r);
    return { group: pos_group, widgets: { fixed_sw, ih_sw, mode_combo } };
}

function build_edge_group(settings, state) {
    const edge_group = new Adw.PreferencesGroup({
        title: 'Edge Pressure &amp; Multi-Monitor Layout',
        description: 'Configure Wayland bottom-edge pressure reveal and full-width panel geometry',
    });
    const guard = (fn) => (v) => {
        if (!state.syncing) fn(v);
    };
    const [press_row, press_sw] = make_switch_row(
        'Require Edge Pressure to Reveal', 'Push the pointer against the bottom screen edge to reveal the hidden dock',
        settings.require_pressure_to_show(), guard((v) => settings.set_require_pressure_to_show(v)),
    );
    const [thresh_row, thresh_spin] = make_spin_row(
        'Edge Pressure Threshold (px)', 'Pointer travel distance required to trigger edge reveal (20–500 px)',
        settings.pressure_threshold(), 20, 500, 10, guard((v) => settings.set_pressure_threshold(v)),
    );
    const [fs_row, fs_sw] = make_switch_row(
        'Allow Edge Reveal in Fullscreen', 'Permit edge pressure to reveal the dock while a fullscreen app is active',
        settings.autohide_in_fullscreen(), guard((v) => settings.set_autohide_in_fullscreen(v)),
    );
    const [ext_row, ext_sw] = make_switch_row(
        'Extend Dock to Screen Edges (Panel Mode)', 'Stretch the dock across the full screen width instead of a pill',
        settings.extend_height(), guard((v) => settings.set_extend_height(v)),
    );
    const [mm_row, mm_sw] = make_switch_row(
        'Show Dock on All Monitors', 'Display a Reef dock on every connected monitor',
        settings.multi_monitor(), guard((v) => settings.set_multi_monitor(v)),
    );
    const [dhr_row, dhr_sw] = make_switch_row(
        'Raise Window on Drag-Hover',
        'Hover a drag over a running app icon for 500ms to raise its window',
        settings.drag_hover_raise(), guard((v) => settings.set_drag_hover_raise(v)),
    );
    for (const r of [press_row, thresh_row, fs_row, ext_row, mm_row, dhr_row]) edge_group.add(r);

    const reset_row = new Adw.ActionRow({
        title: 'Reset to Reef Defaults (border=2, margin=6)',
        subtitle: 'Restore Bottom Auto-Hide, Kelp-friendly All Windows dodge, 48px icons, and Coral Red border',
    });
    const reset_btn = new Gtk.Button({
        label: 'Reset Defaults', valign: Gtk.Align.CENTER, css_classes: ['destructive-action', 'pill'],
    });
    reset_btn.connect('clicked', () => {
        if (!state.syncing) settings.reset_defaults();
    });
    reset_row.add_suffix(reset_btn);
    reset_row.activatable_widget = reset_btn;
    edge_group.add(reset_row);
    return { group: edge_group, widgets: { press_sw, thresh_spin, fs_sw, ext_sw, mm_sw, dhr_sw } };
}

function sync_behavior_widgets(settings, widgets, state) {
    const { fixed_sw, ih_sw, mode_combo, press_sw, thresh_spin, fs_sw, ext_sw, mm_sw, dhr_sw } = widgets;
    state.syncing = true;
    try {
        if (fixed_sw.active !== settings.dock_fixed()) fixed_sw.active = settings.dock_fixed();
        if (ih_sw.active !== settings.intellihide()) ih_sw.active = settings.intellihide();
        const m_idx = Math.max(0, INTELLIHIDE_MODES.indexOf(settings.intellihide_mode()));
        if (mode_combo.selected !== m_idx) mode_combo.selected = m_idx;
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
    } finally {
        state.syncing = false;
    }
}

export function build_behavior_page(ext_settings, settings, signals) {
    const page = new Adw.PreferencesPage({ title: 'Dock & Behavior', icon_name: 'preferences-system-symbolic' });
    const state = { syncing: false };
    const position = build_position_group(settings, state);
    page.add(position.group);
    const edge = build_edge_group(settings, state);
    page.add(edge.group);

    const widgets = { ...position.widgets, ...edge.widgets };
    const sync_behavior = () => sync_behavior_widgets(settings, widgets, state);
    watch_setting_keys(ext_settings, signals, sync_behavior, BEHAVIOR_KEYS);
    return page;
}
