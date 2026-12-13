// SPDX-License-Identifier: GPL-3.0-or-later
// Clicks & Scroll preferences page: click/scroll action combos and interaction quick reference.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import { CLICK_ACTIONS, MIDDLE_CLICK_ACTIONS, SCROLL_ACTIONS, watch_setting_keys } from './gsettings.js';
import { make_combo_row } from './prefs_pages.js';

const CLICK_KEYS = Object.freeze(['click-action', 'middle-click-action', 'scroll-action']);

const INTERACTION_GUIDE = Object.freeze([
    ['Left-Click Running App Icon', 'Focus window, cycle open windows, or toggle minimize', 'Left-Click'],
    ['Middle-Click App Icon', 'Launch a new window instance, minimize, or quit application', 'Middle-Click'],
    ['Scroll Wheel Over App Icon', 'Cycle through the application windows or switch workspaces', 'Scroll Wheel'],
    ['Right-Click Dock or Show Apps', 'Quick menu for Auto-Hide, Panel Mode, and Reef Settings &amp; About…', 'Right-Click'],
    ['Push Pointer to Screen Edge', 'Reveal auto-hidden dock via Wayland pressure barrier', 'Edge Pressure'],
]);

function build_click_action_group(settings, state) {
    const action_group = new Adw.PreferencesGroup({
        title: 'Icon Click &amp; Scroll Actions',
        description: 'Configure how left-click, middle-click, and mouse wheel scroll behave on dock icons',
    });

    const click_labels = [
        'Focus or Cycle Windows (Default)',
        'Focus or Minimize Window',
        'Focus, Minimize, or Cycle',
        'Launch New Window Instance',
    ];
    const [click_row, click_combo] = make_combo_row(
        'Left-Click Action',
        'Behavior when left-clicking a running application icon in the dock',
        click_labels,
        CLICK_ACTIONS.indexOf(settings.click_action()),
        (idx) => {
            if (!state.syncing && idx >= 0 && idx < CLICK_ACTIONS.length) {
                settings.set_click_action(CLICK_ACTIONS[idx]);
            }
        },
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
            if (!state.syncing && idx >= 0 && idx < MIDDLE_CLICK_ACTIONS.length) {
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
        (idx) => {
            if (!state.syncing && idx >= 0 && idx < SCROLL_ACTIONS.length) {
                settings.set_scroll_action(SCROLL_ACTIONS[idx]);
            }
        },
    );
    action_group.add(scroll_row);
    return { group: action_group, click_combo, mid_combo, scroll_combo };
}

function sync_action_combos(settings, click_combo, mid_combo, scroll_combo, state) {
    state.syncing = true;
    try {
        const c_idx = Math.max(0, CLICK_ACTIONS.indexOf(settings.click_action()));
        if (click_combo.selected !== c_idx) click_combo.selected = c_idx;
        const m_idx = Math.max(0, MIDDLE_CLICK_ACTIONS.indexOf(settings.middle_click_action()));
        if (mid_combo.selected !== m_idx) mid_combo.selected = m_idx;
        const s_idx = Math.max(0, SCROLL_ACTIONS.indexOf(settings.scroll_action()));
        if (scroll_combo.selected !== s_idx) scroll_combo.selected = s_idx;
    } finally {
        state.syncing = false;
    }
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
    const state = { syncing: false };

    const { group: action_group, click_combo, mid_combo, scroll_combo } = build_click_action_group(settings, state);
    page.add(action_group);

    const sync_actions = () => sync_action_combos(settings, click_combo, mid_combo, scroll_combo, state);
    watch_setting_keys(ext_settings, signals, sync_actions, CLICK_KEYS);

    page.add(build_interaction_guide_group());
    return page;
}
