// SPDX-License-Identifier: GPL-3.0-or-later
// Inline CSS generator and margin calculator for Dock floating pill and panel dock modes.

import GObject from 'gi://GObject';

export const DOCK_EDGE_MARGIN = 6;

export const EDGE_GEOMETRY = Object.freeze({
    BOTTOM: Object.freeze({
        slide_dy: 1,
        box: (m, bw, bh, cx, mg) => ({ x: cx, y: m.y + m.height - bh - mg.bottom, width: bw, height: bh }),
        hit: (m, b, p) => ({ x1: b.x - p, x2: b.x + b.width + p, y1: b.y - p, y2: m.y + m.height }),
        strip: (m, t) => ({ x: m.x, y: m.y + m.height - t, width: m.width, height: t }),
    }),
});

export function compute_dock_margins(extend_height, margin_px = DOCK_EDGE_MARGIN, dock_fixed = false) {
    const num = Number(margin_px ?? DOCK_EDGE_MARGIN);
    const gap = Math.max(0, Math.min(24, Math.round(Number.isFinite(num) ? num : DOCK_EDGE_MARGIN)));
    return { bottom: extend_height || dock_fixed ? 0 : gap };
}

export function should_build_edge_strip(require_pressure, shared_edge) {
    return !require_pressure || Boolean(shared_edge);
}

export function pick_cycle_window(wins, focus_win, up) {
    if (!Array.isArray(wins) || wins.length === 0) return null;
    const ordered = [...wins].sort((a, b) => a.get_id() - b.get_id());
    const cur_idx = Math.max(0, ordered.indexOf(focus_win));
    const next_idx = up ? (cur_idx + 1) % ordered.length : (cur_idx - 1 + ordered.length) % ordered.length;
    return ordered[next_idx];
}

export function filter_app_windows(raw, isolate_workspaces, ws, max_tracked = 128) {
    if (!Array.isArray(raw)) return [];
    const limit = Math.min(raw.length, max_tracked);
    const out = [];
    for (let i = 0; i < limit; i += 1) {
        const w = raw[i];
        if (!w || w.is_skip_taskbar()) continue;
        if (isolate_workspaces && ws && !w.is_on_all_workspaces() && w.get_workspace() !== ws) continue;
        out.push(w);
    }
    return out;
}

export function resolve_middle_click(action, wins, focus_win) {
    if (action === 'quit') return { type: 'quit', windows: wins, target: null };
    if (action === 'minimize') {
        const target = focus_win && wins.includes(focus_win) ? focus_win : wins[0];
        return { type: 'minimize', windows: wins, target: target ?? null };
    }
    return { type: 'launch', windows: wins, target: null };
}

export function resolve_click_behavior(action, wins, focus_win) {
    if (!Array.isArray(wins) || wins.length === 0) return { type: 'launch', window: null };
    if (action === 'launch') return { type: 'launch', window: wins[0] };
    if (!wins.includes(focus_win)) return { type: 'activate', window: wins[0] };
    if (action === 'focus-or-minimize') return { type: 'minimize', window: focus_win };
    if (action === 'focus-minimize-or-cycle') {
        if (wins.length === 1) return { type: 'minimize', window: focus_win };
        return { type: 'activate', window: pick_cycle_window(wins, focus_win, true) ?? wins[0] };
    }
    return { type: 'activate', window: wins[wins.length - 1] };
}

export function clamp_workspace_index(active, total, up) {
    if (!Number.isFinite(total) || total <= 0) return 0;
    return Math.max(0, Math.min(total - 1, (Number(active) || 0) + (up ? -1 : 1)));
}

export function is_shared_monitor_edge(mon, monitors) {
    if (!mon || !Array.isArray(monitors) || monitors.length <= 1) return false;
    for (const other of monitors) {
        if (!other || other === mon) continue;
        if (other.x === mon.x && other.y === mon.y && other.width === mon.width && other.height === mon.height) continue;
        if (Math.abs(other.y - (mon.y + mon.height)) <= 1 && mon.x < other.x + other.width && mon.x + mon.width > other.x) {
            return true;
        }
    }
    return false;
}

export function build_dock_background_css(settings) {
    const is_dark = settings.is_dark();
    const opacity = Math.max(0, Math.min(100, Number(settings.background_opacity()) || 0)) / 100;
    const bg_rgb = is_dark ? '24, 24, 28' : '246, 246, 250';
    const bg_alpha = Number(opacity.toFixed(2));
    const extend = Boolean(settings.extend_height());
    const show_bdr = Boolean(settings.show_border());
    const bdr_width = show_bdr ? Math.max(0, Math.min(8, Number(settings.border_width()) | 0)) : 0;
    const bdr_radius = extend ? 0 : Math.max(0, Math.min(32, Number(settings.border_radius()) | 0));
    const bdr_color = settings.border_color_rgba();

    const rules = [
        `background-color: rgba(${bg_rgb}, ${bg_alpha});`,
        `border-radius: ${bdr_radius}px;`,
    ];

    if (bdr_width > 0) {
        rules.push(`border: ${bdr_width}px solid ${bdr_color};`);
    } else {
        rules.push('border: 0px solid transparent;');
    }

    rules.push('box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);');
    return rules.join(' ');
}

export function segmented_dot_count(win_count) {
    const raw = Number(win_count);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(4, Math.floor(raw));
}

export function dot_css_for_accent(color_or_settings) {
    const color = typeof color_or_settings === 'string'
        ? color_or_settings
        : color_or_settings.border_color_rgba();
    return `background-color: ${color}; width: 5px; height: 5px; border-radius: 99px; margin: 0px 1.5px;`;
}

export function build_running_dot_css(color_or_settings, win_count) {
    const raw = Number(win_count);
    const count = Number.isFinite(raw) ? Math.floor(raw) : 0;
    if (count <= 0) return '';
    const color = typeof color_or_settings === 'string'
        ? color_or_settings
        : color_or_settings.border_color_rgba();
    const width = count >= 2 ? 14 : 6;
    const base = `background-color: ${color}; width: ${width}px; height: 6px;`;
    return `${base} border-radius: 99px; offset-y: 0px; margin-bottom: 1px;`;
}

export function step_scroll_delta(acc, dx, dy, threshold = 0.5) {
    const delta = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
    if (!Number.isFinite(delta) || delta === 0) return { acc: 0, dir: 0 };
    const next = (acc * delta < 0 ? 0 : acc) + delta;
    if (Math.abs(next) < threshold) return { acc: next, dir: 0 };
    return { acc: 0, dir: next < 0 ? -1 : 1 };
}

export function build_separator_css(icon_size, is_dark) {
    const color = is_dark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(0, 0, 0, 0.22)';
    const span = Math.max(16, Math.round((Number(icon_size) || 48) * 0.65));
    return `background-color: ${color}; width: 1px; height: ${span}px; margin: 0px 4px;`;
}

export function safe_disconnect(obj, sig) {
    if (!obj || !sig) return;
    try {
        if (typeof obj.is_destroyed === 'function' && obj.is_destroyed()) return;
        if (obj instanceof GObject.Object && !GObject.signal_handler_is_connected(obj, sig)) return;
        obj.disconnect(sig);
    } catch (_e) {
        /* ignore signal disconnect on already-disposed GObject */
    }
}
