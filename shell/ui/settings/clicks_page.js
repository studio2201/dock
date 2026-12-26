// SPDX-License-Identifier: GPL-3.0-or-later
// Mouse Actions preferences group for dock icon left-click, middle-click, and scroll behavior.

import Adw from 'gi://Adw';
import { CLICK_ACTIONS, MIDDLE_CLICK_ACTIONS, SCROLL_ACTIONS, watch_setting_keys } from './gsettings.js';
import { make_combo_row } from './prefs_pages.js';

const CLICK_KEYS = Object.freeze(['click-action', 'middle-click-action', 'scroll-action']);

const CLICK_LABELS = Object.freeze([
    'Focus or Cycle Windows (Default)',
    'Focus or Minimize Window',
    'Focus, Minimize, or Cycle',
    'Launch New Window',
]);

const MIDDLE_LABELS = Object.freeze([
    'Launch New Window (Default)',
    'Minimize Focused Window',
    'Quit Application',
]);

const SCROLL_LABELS = Object.freeze([
    'Cycle Application Windows (Default)',
    'Switch Active Workspace',
    'Disabled',
]);

function sync_action_combos(settings, combos, state) {
    if (state.syncing) return;
    const { click_combo, mid_combo, scroll_combo } = combos;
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

export function build_mouse_actions_group(ext_settings, settings, signals) {
    const state = { syncing: false };
    const action_group = new Adw.PreferencesGroup({
        title: 'Mouse Actions',
        description: 'Click and scroll behavior on dock icons',
    });

    const [click_row, click_combo] = make_combo_row(
        'Left-Click', 'Action when clicking a running app icon',
        [...CLICK_LABELS], CLICK_ACTIONS.indexOf(settings.click_action()),
        (idx) => {
            if (!state.syncing && idx >= 0 && idx < CLICK_ACTIONS.length) {
                settings.set_click_action(CLICK_ACTIONS[idx]);
            }
        },
    );
    const [mid_row, mid_combo] = make_combo_row(
        'Middle-Click', 'Action when middle-clicking an app icon',
        [...MIDDLE_LABELS], MIDDLE_CLICK_ACTIONS.indexOf(settings.middle_click_action()),
        (idx) => {
            if (!state.syncing && idx >= 0 && idx < MIDDLE_CLICK_ACTIONS.length) {
                settings.set_middle_click_action(MIDDLE_CLICK_ACTIONS[idx]);
            }
        },
    );
    const [scroll_row, scroll_combo] = make_combo_row(
        'Scroll Wheel', 'Action when scrolling over an app icon',
        [...SCROLL_LABELS], SCROLL_ACTIONS.indexOf(settings.scroll_action()),
        (idx) => {
            if (!state.syncing && idx >= 0 && idx < SCROLL_ACTIONS.length) {
                settings.set_scroll_action(SCROLL_ACTIONS[idx]);
            }
        },
    );
    for (const row of [click_row, mid_row, scroll_row]) action_group.add(row);

    const combos = { click_combo, mid_combo, scroll_combo };
    const sync_actions = () => sync_action_combos(settings, combos, state);
    watch_setting_keys(ext_settings, signals, sync_actions, CLICK_KEYS);
    return action_group;
}
