// SPDX-License-Identifier: GPL-3.0-or-later
// Icons & Appearance preferences page: launcher icons, dock pill styling, and border color presets.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gtk from 'gi://Gtk';
import { format_rgba, parse_rgba, sync_color_across_suite, sync_geometry_across_suite } from './color.js';
import { watch_setting_keys } from './gsettings.js';
import { BORDER_PRESETS, make_combo_row, make_spin_row, make_switch_row } from './prefs_pages.js';

const APPEARANCE_KEYS = Object.freeze([
    'dash-max-icon-size', 'show-show-apps-button', 'show-apps-at-top', 'show-favorites', 'show-running',
    'isolate-workspaces', 'multi-window-dots', 'show-icon-background', 'background-opacity', 'show-border',
    'border-width', 'border-radius', 'border-color-rgba', 'dock-margin',
]);

function match_preset(color) {
    return BORDER_PRESETS.findIndex(([, c]) => format_rgba(parse_rgba(c)) === color);
}

function build_icon_group(settings, state) {
    const icon_group = new Adw.PreferencesGroup({
        title: 'Application Icons &amp; Launcher',
        description: 'Configure icon sizing, favorites, running indicators, and workspace isolation',
    });
    const guard = (fn) => (v) => {
        if (!state.syncing) fn(v);
    };
    const [size_row, size_spin] = make_spin_row(
        'Max Icon Size (px)', 'Maximum application icon size in the dock (24–64 px)',
        settings.dash_max_icon_size(), 24, 64, 2, guard((v) => settings.set_dash_max_icon_size(v)),
    );
    const [apps_row, apps_sw] = make_switch_row(
        'Show Apps Launcher Button', 'Display the Show Apps grid button in the dock',
        settings.show_show_apps_button(), guard((v) => settings.set_show_show_apps_button(v)),
    );
    const [top_row, top_sw] = make_switch_row(
        'Place Show Apps Button at Start', 'Put Show Apps at the left edge instead of the right end',
        settings.show_apps_at_top(), guard((v) => settings.set_show_apps_at_top(v)),
    );
    const [fav_row, fav_sw] = make_switch_row(
        'Show Pinned Favorite Apps', 'Display your pinned GNOME Shell favorite applications',
        settings.show_favorites(), guard((v) => settings.set_show_favorites(v)),
    );
    const [run_row, run_sw] = make_switch_row(
        'Show Running Unpinned Apps', 'Display running applications that are not pinned to favorites',
        settings.show_running(), guard((v) => settings.set_show_running(v)),
    );
    const [iso_row, iso_sw] = make_switch_row(
        'Isolate Workspaces', 'Only show running applications that have windows on the active workspace',
        settings.isolate_workspaces(), guard((v) => settings.set_isolate_workspaces(v)),
    );
    const [dots_row, dots_sw] = make_switch_row(
        'Segmented Multi-Window Dots', 'Display 1 to 4 discrete circular indicator dots below running app icons',
        settings.multi_window_dots(), guard((v) => settings.set_multi_window_dots(v)),
    );
    const [tile_row, tile_sw] = make_switch_row(
        'Show App Icon Background Tiles', 'Draw a rounded tile behind each application icon at rest',
        settings.show_icon_background(), guard((v) => settings.set_show_icon_background(v)),
    );
    for (const r of [size_row, apps_row, top_row, fav_row, run_row, iso_row, dots_row, tile_row]) icon_group.add(r);
    return {
        group: icon_group,
        widgets: { size_spin, apps_sw, top_sw, fav_sw, run_sw, iso_sw, dots_sw, tile_sw },
    };
}

function build_color_rows(settings, state) {
    const color_row = new Adw.ActionRow({
        title: 'Accent Border Color', subtitle: 'Pick a custom RGBA color or select a Kelp color preset below',
    });
    const rgba = new Gdk.RGBA();
    if (!rgba.parse(settings.border_color_rgba())) rgba.parse('rgb(255,0,0)');
    const color_btn = new Gtk.ColorDialogButton({
        dialog: new Gtk.ColorDialog({ with_alpha: true }), rgba, valign: Gtk.Align.CENTER,
    });
    color_row.add_suffix(color_btn);
    color_row.activatable_widget = color_btn;

    const preset_labels = [...BORDER_PRESETS.map(([label]) => label), 'Custom Color'];
    const init_idx = match_preset(settings.border_color_rgba());
    let on_pick = null;
    color_btn.connect('notify::rgba', () => {
        if (state.syncing) return;
        const picked = color_btn.get_rgba();
        if (picked) settings.set_border_color_rgba(picked.to_string());
        on_pick?.();
    });
    const [preset_row, preset_combo] = make_combo_row(
        'Quick Color Presets', 'One-click color presets matching Kelp active window borders',
        preset_labels, init_idx >= 0 ? init_idx : BORDER_PRESETS.length,
        (idx) => {
            if (state.syncing) return;
            if (idx >= 0 && idx < BORDER_PRESETS.length) {
                const css_color = BORDER_PRESETS[idx][1], next_rgba = new Gdk.RGBA();
                settings.set_border_color_rgba(css_color);
                if (next_rgba.parse(css_color)) color_btn.set_rgba(next_rgba);
                on_pick?.();
            }
        },
    );
    return {
        rows: [color_row, preset_row],
        widgets: { color_btn, preset_combo },
        set_pick: (fn) => {
            on_pick = fn;
        },
    };
}

function build_suite_sync_rows(settings, colors) {
    const sync_row = new Adw.ActionRow({
        title: 'Sync Color Across Suite',
        subtitle: 'Apply this accent border color to all installed Studio 2201 extensions (Coral, Kelp, Reef, Seabed, Shoal)',
    });
    const sync_btn = new Gtk.Button({ label: 'Sync Suite Color', valign: Gtk.Align.CENTER, css_classes: ['pill'] });
    colors.set_pick(() => sync_btn.set_label('Sync Suite Color'));
    sync_btn.connect('clicked', () => {
        const count = sync_color_across_suite(settings.border_color_rgba());
        sync_btn.set_label(`Synced (${count})`);
    });
    sync_row.add_suffix(sync_btn);
    sync_row.activatable_widget = sync_btn;

    const geo_row = new Adw.ActionRow({
        title: 'Sync Border Geometry',
        subtitle: 'Apply border width and corner radius across Studio 2201 extensions (Coral, Kelp, Reef, Seabed)',
    });
    const geo_btn = new Gtk.Button({ label: 'Sync Border Geometry', valign: Gtk.Align.CENTER, css_classes: ['pill'] });
    geo_btn.connect('clicked', () => {
        const count = sync_geometry_across_suite(settings.border_width(), settings.border_radius());
        geo_btn.set_label(`Synced (${count})`);
    });
    geo_row.add_suffix(geo_btn);
    geo_row.activatable_widget = geo_btn;
    return { sync_row, geo_row, reset_geo: () => geo_btn.set_label('Sync Border Geometry') };
}

function build_style_group(settings, state) {
    const style_group = new Adw.PreferencesGroup({
        title: 'Dock Pill Styling &amp; Color Presets',
        description: 'Customize background opacity, border thickness, corner rounding, and 1-click Kelp color presets',
    });
    const guard = (fn) => (v) => {
        if (!state.syncing) fn(v);
    };
    const [op_row, op_spin] = make_spin_row(
        'Background Opacity (%)', 'Opacity of the dock pill background (0–100%)',
        settings.background_opacity(), 0, 100, 5, guard((v) => settings.set_background_opacity(v)),
    );
    const [bdr_row, bdr_sw] = make_switch_row(
        'Show Accent Border Ring', 'Draw a high-contrast border around the dock pill matching Kelp',
        settings.show_border(), guard((v) => settings.set_show_border(v)),
    );
    const colors = build_color_rows(settings, state);
    const { sync_row, geo_row, reset_geo } = build_suite_sync_rows(settings, colors);

    const [bw_row, bw_spin] = make_spin_row(
        'Border Width (px)', 'Thickness of the dock border ring (0–8 px, default 2 px)',
        settings.border_width(), 0, 8, 1, guard((v) => {
            settings.set_border_width(v);
            reset_geo();
        }),
    );
    const [br_row, br_spin] = make_spin_row(
        'Border Corner Radius (px)', 'Corner rounding of the floating dock pill (0–32 px)',
        settings.border_radius(), 0, 32, 2, guard((v) => {
            settings.set_border_radius(v);
            reset_geo();
        }),
    );
    const [mg_row, mg_spin] = make_spin_row(
        'Floating Screen-Edge Margin (px)',
            'Gap between the floating dock pill and the bottom screen edge (0–24 px, default 6 px)',
        settings.dock_margin(), 0, 24, 1, guard((v) => settings.set_dock_margin(v)),
    );
    for (const r of [op_row, bdr_row, ...colors.rows, sync_row, bw_row, br_row, geo_row, mg_row]) style_group.add(r);
    return {
        group: style_group,
        widgets: { op_spin, bdr_sw, ...colors.widgets, bw_spin, br_spin, mg_spin },
    };
}

function sync_appearance_widgets(settings, widgets, state) {
    const { size_spin, apps_sw, top_sw, fav_sw, run_sw, iso_sw, dots_sw, tile_sw } = widgets;
    const { op_spin, bdr_sw, bw_spin, br_spin, mg_spin, color_btn, preset_combo } = widgets;
    state.syncing = true;
    try {
        if (size_spin.get_value_as_int() !== settings.dash_max_icon_size()) {
            size_spin.set_value(settings.dash_max_icon_size());
        }
        if (apps_sw.active !== settings.show_show_apps_button()) apps_sw.active = settings.show_show_apps_button();
        if (top_sw.active !== settings.show_apps_at_top()) top_sw.active = settings.show_apps_at_top();
        if (fav_sw.active !== settings.show_favorites()) fav_sw.active = settings.show_favorites();
        if (run_sw.active !== settings.show_running()) run_sw.active = settings.show_running();
        if (iso_sw.active !== settings.isolate_workspaces()) iso_sw.active = settings.isolate_workspaces();
        if (dots_sw.active !== settings.multi_window_dots()) dots_sw.active = settings.multi_window_dots();
        if (tile_sw.active !== settings.show_icon_background()) tile_sw.active = settings.show_icon_background();
        if (op_spin.get_value_as_int() !== settings.background_opacity()) {
            op_spin.set_value(settings.background_opacity());
        }
        if (bdr_sw.active !== settings.show_border()) bdr_sw.active = settings.show_border();
        if (bw_spin.get_value_as_int() !== settings.border_width()) bw_spin.set_value(settings.border_width());
        if (br_spin.get_value_as_int() !== settings.border_radius()) br_spin.set_value(settings.border_radius());
        if (mg_spin.get_value_as_int() !== settings.dock_margin()) mg_spin.set_value(settings.dock_margin());
        const next_color = settings.border_color_rgba();
        const next_rgba = new Gdk.RGBA();
        if (next_rgba.parse(next_color) && !color_btn.get_rgba().equal(next_rgba)) color_btn.set_rgba(next_rgba);
        const next_idx = match_preset(next_color);
        const target_idx = next_idx >= 0 ? next_idx : BORDER_PRESETS.length;
        if (preset_combo.selected !== target_idx) preset_combo.selected = target_idx;
    } finally {
        state.syncing = false;
    }
}

export function build_appearance_page(ext_settings, settings, signals) {
    const page = new Adw.PreferencesPage({ title: 'Icons & Appearance', icon_name: 'applications-graphics-symbolic' });
    const state = { syncing: false };
    const icons = build_icon_group(settings, state);
    page.add(icons.group);
    const style = build_style_group(settings, state);
    page.add(style.group);

    const widgets = { ...icons.widgets, ...style.widgets };
    const sync_style = () => sync_appearance_widgets(settings, widgets, state);
    watch_setting_keys(ext_settings, signals, sync_style, APPEARANCE_KEYS);
    return page;
}
