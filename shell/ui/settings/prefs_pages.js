// SPDX-License-Identifier: GPL-3.0-or-later
// Libadwaita shared row builders, border color presets, and About & Support page.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

export const BORDER_PRESETS = Object.freeze([
    ['Gruvbox Amber', 'rgb(251,184,108)'],
    ['Kelp Emerald', 'rgb(46,194,126)'],
    ['Ocean Cyan', 'rgb(106,215,225)'],
    ['Coral Red', 'rgb(255,0,0)'],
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
        title,
        subtitle,
        model: Gtk.StringList.new(items),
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
            try {
                launcher.launch_finish(res);
            } catch (err) {
                if (fallback_url) {
                    new Gtk.UriLauncher({ uri: fallback_url }).launch(win, null, null);
                } else {
                    console.debug('[reef] URI launch failed:', err);
                }
            }
        });
    });
    row.add_suffix(btn);
    row.activatable_widget = btn;
    group.add(row);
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
    const clean_ver = String(version_name || '1.7.4').replace(/^v/, '');
    ver_row.add_suffix(new Gtk.Label({
        label: `v${clean_ver}`,
        valign: Gtk.Align.CENTER,
        css_classes: ['monospace'],
    }));
    header_group.add(ver_row);

    const lic_row = new Adw.ActionRow({
        title: 'Open-Source License',
        subtitle: 'Derived from Dash to Dock (Michele Gaio, Canonical Ltd., &amp; contributors) — free software forever',
    });
    lic_row.add_suffix(new Gtk.Label({
        label: 'GPL-3.0-or-later',
        valign: Gtk.Align.CENTER,
        css_classes: ['monospace'],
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

export function build_about_page(version_name = 'v1.7.4') {
    const page = new Adw.PreferencesPage({
        title: 'About & Support',
        icon_name: 'help-about-symbolic',
    });

    page.add(build_about_header_group(version_name));
    page.add(build_support_group());
    return page;
}
