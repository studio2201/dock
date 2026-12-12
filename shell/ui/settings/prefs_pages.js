// SPDX-License-Identifier: GPL-3.0-or-later
// Libadwaita Preferences Clicks & Scroll and About & Support pages, shared row builders, and border presets.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import { CLICK_ACTIONS, MIDDLE_CLICK_ACTIONS, SCROLL_ACTIONS } from './gsettings.js';

export const BORDER_PRESETS = Object.freeze([
    ['Gruvbox Amber', 'rgb(251,184,108)'],
    ['Kelp Emerald', 'rgb(46,194,126)'],
    ['Ocean Cyan', 'rgb(106,215,225)'],
    ['Coral Red', 'rgb(255,0,0)'],
]);

const INTERACTION_GUIDE = Object.freeze([
    ['Left-Click Running App Icon', 'Focus window, cycle open windows, or toggle minimize', 'Left-Click'],
    ['Middle-Click App Icon', 'Launch a new window instance, minimize, or quit application', 'Middle-Click'],
    ['Scroll Wheel Over App Icon', 'Cycle through the application windows or switch workspaces', 'Scroll Wheel'],
    ['Right-Click Dock or Show Apps', 'Quick menu for Auto-Hide, Panel Mode, and Reef Settings &amp; About…', 'Right-Click'],
    ['Push Pointer to Screen Edge', 'Reveal auto-hidden dock via Wayland pressure barrier', 'Edge Pressure'],
]);

export function make_switch_row(title, subtitle, active, on_toggle) {
    const row = new Adw.ActionRow({ title, subtitle });
    const sw = new Gtk.Switch({ active: Boolean(active), valign: Gtk.Align.CENTER });
    sw.connect('notify::active', () => on_toggle(sw.active));
    row.add_suffix(sw);
    row.activatable_widget = sw;
    return [row, sw];
}

export function make_spin_row(title, subtitle, value, min, max, step, on_change) {
    const row = new Adw.ActionRow({ title, subtitle });
    const spin = Gtk.SpinButton.new_with_range(min, max, step);
    spin.set_value(value);
    spin.set_valign(Gtk.Align.CENTER);
    spin.connect('value-changed', () => on_change(spin.get_value_as_int()));
    row.add_suffix(spin);
    row.activatable_widget = spin;
    return [row, spin];
}

export function make_combo_row(title, subtitle, items, active_idx, on_change) {
    const row = new Adw.ComboRow({
        title, subtitle, model: Gtk.StringList.new(items),
        selected: Math.max(0, active_idx),
    });
    row.connect('notify::selected', () => on_change(row.selected));
    return [row, row];
}

function add_link_row(group, title, subtitle, button_label, url, fallback_url = null) {
    const row = new Adw.ActionRow({ title, subtitle });
    const btn = new Gtk.Button({ label: button_label, valign: Gtk.Align.CENTER, css_classes: ['pill'] });
    btn.connect('clicked', () => {
        const win = btn.get_root?.() ?? null;
        const launcher = new Gtk.UriLauncher({ uri: url });
        launcher.launch(win, null, (_l, res) => {
            try { launcher.launch_finish(res); } catch (_e) {
                if (fallback_url) new Gtk.UriLauncher({ uri: fallback_url }).launch(win, null, null);
            }
        });
    });
    row.add_suffix(btn); row.activatable_widget = btn; group.add(row);
}

function build_click_action_group(settings) {
    const action_group = new Adw.PreferencesGroup({
        title: 'Icon Click &amp; Scroll Actions',
        description: 'Configure how left-click, middle-click, and mouse wheel scroll behave on dock icons',
    });

    const click_labels = [
        'Focus or Cycle Windows (Default)',
        'Focus or Minimize Window',
        'Launch New Window Instance',
    ];
    const [click_row, click_combo] = make_combo_row(
        'Left-Click Action',
        'Behavior when left-clicking a running application icon in the dock',
        click_labels,
        CLICK_ACTIONS.indexOf(settings.click_action()),
        (idx) => { if (idx >= 0 && idx < CLICK_ACTIONS.length) settings.set_click_action(CLICK_ACTIONS[idx]); },
    );
    action_group.add(click_row);

    const middle_labels = [
        'Launch New Window (Default)',
        'Minimize Focused Window',
        'Quit Application',
    ];
    const [mid_row, mid_combo] = make_combo_row(
        'Middle-Click Action',
        'Behavior when middle-clicking an application icon in the dock',
        middle_labels,
        MIDDLE_CLICK_ACTIONS.indexOf(settings.middle_click_action()),
        (idx) => {
            if (idx >= 0 && idx < MIDDLE_CLICK_ACTIONS.length) {
                settings.set_middle_click_action(MIDDLE_CLICK_ACTIONS[idx]);
            }
        },
    );
    action_group.add(mid_row);

    const scroll_labels = [
        'Cycle Application Windows (Default)',
        'Switch Active Workspace',
        'Disabled (Do Nothing)',
    ];
    const [scroll_row, scroll_combo] = make_combo_row(
        'Scroll Wheel Action',
        'Behavior when scrolling the mouse wheel or touchpad over an application icon',
        scroll_labels,
        SCROLL_ACTIONS.indexOf(settings.scroll_action()),
        (idx) => { if (idx >= 0 && idx < SCROLL_ACTIONS.length) settings.set_scroll_action(SCROLL_ACTIONS[idx]); },
    );
    action_group.add(scroll_row);
    return { group: action_group, click_combo, mid_combo, scroll_combo };
}

function sync_action_combos(settings, click_combo, mid_combo, scroll_combo) {
    const c_idx = Math.max(0, CLICK_ACTIONS.indexOf(settings.click_action()));
    if (click_combo.selected !== c_idx) click_combo.selected = c_idx;
    const m_idx = Math.max(0, MIDDLE_CLICK_ACTIONS.indexOf(settings.middle_click_action()));
    if (mid_combo.selected !== m_idx) mid_combo.selected = m_idx;
    const s_idx = Math.max(0, SCROLL_ACTIONS.indexOf(settings.scroll_action()));
    if (scroll_combo.selected !== s_idx) scroll_combo.selected = s_idx;
}

function build_interaction_guide_group() {
    const guide_group = new Adw.PreferencesGroup({
        title: 'Quick Interaction Reference',
        description: 'Everyday mouse and edge gestures built into Reef',
    });
    for (const [gesture, desc, badge_text] of INTERACTION_GUIDE) {
        const row = new Adw.ActionRow({ title: gesture, subtitle: desc });
        const badge = new Gtk.Label({
            label: badge_text,
            valign: Gtk.Align.CENTER,
            css_classes: ['dimmed', 'monospace'],
        });
        row.add_suffix(badge);
        guide_group.add(row);
    }
    return guide_group;
}

export function build_clicks_page(ext_settings, settings, signals) {
    const page = new Adw.PreferencesPage({
        title: 'Clicks & Scroll',
        icon_name: 'input-mouse-symbolic',
    });

    const { group: action_group, click_combo, mid_combo, scroll_combo } = build_click_action_group(settings);
    page.add(action_group);

    const sync_actions = () => sync_action_combos(settings, click_combo, mid_combo, scroll_combo);
    for (const key of ['click-action', 'middle-click-action', 'scroll-action']) {
        if (ext_settings.settings_schema?.has_key(key)) {
            signals.push([ext_settings, ext_settings.connect(`changed::${key}`, sync_actions)]);
        }
    }

    page.add(build_interaction_guide_group());
    return page;
}

function build_about_header_group(version_name) {
    const header_group = new Adw.PreferencesGroup({
        title: 'Reef — Wayland-Native Intelligent Dock for GNOME 51',
        description: 'Fast screen-edge dock with pressure barriers, Kelp-friendly window-dodge intellihide, ' +
            'scroll window cycling, and custom pill styling.',
    });

    const ver_row = new Adw.ActionRow({
        title: 'Reef Release Version',
        subtitle: 'Zero-subprocess, zero-telemetry Wayland dock extension for GNOME Shell',
    });
    const clean_ver = String(version_name || '1.7.3').replace(/^v/, '');
    ver_row.add_suffix(new Gtk.Label({
        label: `v${clean_ver}`, valign: Gtk.Align.CENTER, css_classes: ['monospace'],
    }));
    header_group.add(ver_row);

    const lic_row = new Adw.ActionRow({
        title: 'Open-Source License',
        subtitle: 'Derived from Dash to Dock (Michele Gaio, Canonical Ltd., &amp; contributors) — free software forever',
    });
    lic_row.add_suffix(new Gtk.Label({
        label: 'GPL-3.0-or-later', valign: Gtk.Align.CENTER, css_classes: ['monospace'],
    }));
    header_group.add(lic_row);
    return header_group;
}

function build_support_group() {
    const support_group = new Adw.PreferencesGroup({
        title: 'Support &amp; Community',
        description: 'If Reef improves your daily workflow alongside Kelp, starring the repository or sponsoring ' +
            'development helps keep GNOME 51 support fast and rock-solid.',
    });

    add_link_row(
        support_group,
        'Star Reef on GitHub',
        'Star studio2201/reef to help other GNOME &amp; Linux users discover Reef',
        'Star on GitHub',
        'https://github.com/studio2201/reef',
    );
    add_link_row(
        support_group,
        'Tuition, Not Coffee — Help send my daughter to college',
        "Skip the coffee — 100% of sponsorships go toward my daughter's college &amp; future fund",
        'Tuition, Not Coffee',
        'https://ubermetroid.github.io/tuition-not-coffee',
        'https://github.com/studio2201/reef',
    );
    add_link_row(
        support_group,
        'Project Website &amp; Documentation',
        'Explore the Reef feature guide, Kelp integration overview, and configuration reference',
        'Open Website',
        'https://studio2201.github.io/reef/',
    );
    add_link_row(
        support_group,
        'Report an Issue or Request a Feature',
        'Found a bug or have a feature request? Open an issue on GitHub',
        'Report Issue',
        'https://github.com/studio2201/reef/issues',
    );

    return support_group;
}

export function build_about_page(version_name = 'v1.7.3') {
    const page = new Adw.PreferencesPage({
        title: 'About & Support',
        icon_name: 'help-about-symbolic',
    });

    page.add(build_about_header_group(version_name));
    page.add(build_support_group());
    return page;
}
