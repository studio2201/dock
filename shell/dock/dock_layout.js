// SPDX-License-Identifier: GPL-3.0-or-later
// Dock dash layout, filtered redisplay, sizer constraints, and static geometry placement.

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as OverviewControls from 'resource:///org/gnome/shell/ui/overviewControls.js';
import * as Style from '../../core/ui/dock_style.js';
import { get_app_windows } from './app_actions.js';

function center_base_icon(bi, target_sz) {
    if (!bi) return;
    const align = Clutter.ActorAlign.CENTER;
    for (const node of [bi, bi._box, bi._iconBin]) {
        if (!node) continue;
        node.x_align = align;
        node.y_align = align;
    }
    bi.setIconSize?.(target_sz);
}

function sync_sizer_constraints(dash) {
    const sizer = dash?._background?.get_first_child?.();
    const dc = dash?._dashContainer;
    if (!sizer || !dc) return;
    sizer.clear_constraints();
    sizer.add_constraint(new Clutter.BindConstraint({ source: dc, coordinate: Clutter.BindCoordinate.HEIGHT }));
    sizer.add_constraint(new Clutter.BindConstraint({ source: dc, coordinate: Clutter.BindCoordinate.WIDTH }));
}

function reset_pill_sizing(actor, dash) {
    for (const part of [actor, dash, dash._dashContainer, dash._background]) {
        if (!part) continue;
        part.set_width(-1);
        part.set_height(-1);
        part.queue_relayout?.();
    }
}

export function bind_show_apps_button(dock) {
    const btn = dock.dash.showAppsButton;
    if (!btn) return;
    dock._signals.push([btn, btn.connect('notify::checked', () => {
        if (dock._syncing_show_apps) return;
        if (btn.checked) {
            if (Main.overview.visible && Main.overview.dash?.showAppsButton) {
                Main.overview.dash.showAppsButton.checked = true;
            } else {
                Main.overview.show(OverviewControls.ControlsState.APP_GRID);
            }
        } else if (Main.overview.visible) {
            Main.overview.hide();
        }
    })]);
}

function patch_method(patches, obj, key, fn) {
    patches.push([obj, key, obj[key], Object.getOwnPropertyDescriptor(obj, key)]);
    obj[key] = fn;
}

function restore_methods(patches) {
    for (let i = patches.length - 1; i >= 0; i -= 1) {
        const [obj, key, orig, desc] = patches[i];
        if (desc) Object.defineProperty(obj, key, desc);
        else {
            delete obj[key];
            if (obj[key] !== orig) obj[key] = orig;
        }
    }
}

export function run_filtered_redisplay(dock, orig_redisplay) {
    const { settings, dash } = dock;
    if (!settings || !dash) {
        orig_redisplay?.();
        return;
    }

    const app_sys = dash._appSystem;
    const fav_obj = AppFavorites.getAppFavorites();
    const patches = [];
    if (!settings.show_favorites()) patch_method(patches, fav_obj, 'getFavoriteMap', () => ({}));
    if (!settings.show_running()) {
        patch_method(patches, app_sys, 'get_running', () => []);
    } else if (settings.isolate_workspaces()) {
        const orig_get_run = app_sys.get_running;
        patch_method(patches, app_sys, 'get_running',
            () => orig_get_run.call(app_sys).filter((app) => get_app_windows(app, true).length > 0));
    }
    try {
        orig_redisplay?.();
    } finally {
        restore_methods(patches);
    }

    const align = Clutter.ActorAlign.CENTER;
    const target_sz = Math.min(dash.iconSize, settings.dash_max_icon_size());
    dash.iconSize = target_sz;
    for (const item of dash._box.get_children()) {
        if (!item) continue;
        for (const n of [item, item.child]) {
            if (!n) continue;
            n.x_align = align;
            n.y_align = align;
        }
        center_base_icon(item.child?._delegate?.icon, target_sz);
    }
    center_base_icon(dash._showAppsIcon?.icon, target_sz);
    if (dash._separator) {
        dash._separator.x_align = align;
        dash._separator.y_align = align;
        dash._separator.remove_transition?.('height');
        dash._separator.set_height(-1);
        dash._separator.style = Style.build_separator_css(false, dash.iconSize, settings.is_dark());
    }

    dock.actions?.sync_icons();
    sync_sizer_constraints(dash);
    position_dock_actor(dock);
    dock._queue_position();
}

export function apply_dash_layout_and_style(dock) {
    const { actor, dash, settings } = dock;
    const extend = settings.extend_height();
    const tiles = settings.show_icon_background();
    const orient = Clutter.Orientation.HORIZONTAL;
    const align = Clutter.ActorAlign.CENTER;
    const fill = Clutter.ActorAlign.FILL;
    const light = !settings.is_dark();
    actor.style_class = `reef-dock-container ${extend ? 'reef-dock-panel' : 'reef-dock-pill'} ` +
        `reef-dock-horizontal${tiles ? ' reef-icon-tiles' : ''}${light ? ' reef-dock-light' : ''}`;
    actor.style = !extend && settings.dock_fixed() ? `padding-bottom: ${settings.dock_margin()}px;` : '';
    actor.orientation = orient;
    if (!extend) reset_pill_sizing(actor, dash);
    dash.x_expand = extend;
    dash.y_expand = false;
    dash.x_align = extend ? fill : align;
    dash.y_align = align;

    if (dash._dashContainer) {
        dash._dashContainer.orientation = orient;
        dash._dashContainer.x_expand = extend;
        dash._dashContainer.y_expand = false;
        dash._dashContainer.x_align = align;
        dash._dashContainer.y_align = align;
    }
    if (dash._box) {
        dash._box.x_align = align;
        dash._box.y_align = align;
        if (dash._box.layout_manager) dash._box.layout_manager.orientation = orient;
    }
    if (dash._showAppsIcon && dash._dashContainer) {
        dash._showAppsIcon.x_align = align;
        dash._showAppsIcon.y_align = align;
        dash._showAppsIcon.visible = settings.show_show_apps_button();
        dash._dashContainer.set_child_at_index(dash._showAppsIcon, settings.show_apps_at_top() ? 0 : 1);
    }
    if (dash._background) {
        dash._background.x_expand = extend;
        dash._background.y_expand = false;
        dash._background.x_align = extend ? fill : align;
        dash._background.y_align = align;
        dash._background.style = Style.build_dock_background_css(settings);
    }

    sync_sizer_constraints(dash);
    const mon = dock.monitor;
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
    const v_pad = 41;
    const cross_px = Math.round((settings.dash_max_icon_size() + v_pad) * scale);
    const span_px = mon ? Math.round(mon.width * (extend ? 1.0 : 0.92)) : 640;
    const max_key = `${span_px}:${cross_px}:${settings.dash_max_icon_size()}`;
    if (mon && max_key !== dock._last_max_icon_key) {
        dock._last_max_icon_key = max_key;
        dash.setMaxSize(span_px, cross_px);
    }

    dash._queueRedisplay();
    position_dock_actor(dock);
    dock._queue_position();
}

export function compute_static_box(dock) {
    const mon = dock.monitor;
    if (!mon) return { x: 0, y: 0, width: 0, height: 0 };
    const { dash, settings } = dock;
    const extend = settings.extend_height();
    const fixed = settings.dock_fixed();
    const margins = Style.compute_dock_margins('BOTTOM', extend, settings.dock_margin(), fixed);
    const dc = dash?._dashContainer;
    const bg = dash?._background;
    const bx = dash?._box;
    const sa = dash?._showAppsIcon;
    const [, bx_w] = bx?.get_preferred_width?.(-1) ?? [0, 0];
    const [, sa_w] = (sa?.visible ? sa?.get_preferred_width?.(-1) : null) ?? [0, 0];
    const [, dc_w] = dc?.get_preferred_width?.(-1) ?? [0, 0];
    const [, dc_h] = dc?.get_preferred_height?.(-1) ?? [0, 0];
    const [, bg_w] = bg?.get_preferred_width?.(-1) ?? [0, 0];
    const [, bg_h] = bg?.get_preferred_height?.(-1) ?? [0, 0];
    const fallback_w = dc_w > 0 && dc_w < mon.width ? dc_w : 0;
    const inner_w = (bx_w + sa_w) > 0 ? (bx_w + sa_w) : fallback_w;
    const pad_w = bg_w > inner_w && bg_w < mon.width ? bg_w - inner_w : 20;
    const alloc_w = (dc?.width > 0 && dc.width < mon.width) ? dc.width + 20 : 0;
    const raw_w = (inner_w > 0 ? inner_w + pad_w : 0) || alloc_w;
    const pad_b = !extend && fixed ? settings.dock_margin() : 0;
    const raw_h = Math.max(dc_h || 0, bg_h || 0, dc?.height || 0, bg?.height || 0);
    const nat_w = Math.max(64, raw_w || 320);
    const nat_h = Math.max(48, raw_h || 68) + pad_b;
    const bw = extend ? mon.width : nat_w;
    const cx = extend ? mon.x : mon.x + Math.round((mon.width - bw) / 2);
    return Style.EDGE_GEOMETRY.BOTTOM.box(mon, bw, nat_h, cx, mon.y, margins);
}

export function position_dock_actor(dock) {
    if (!dock.actor) return;
    if (!dock.settings.extend_height()) {
        for (const a of [dock.actor, dock.dash, dock.dash?._dashContainer]) a?.set_width?.(-1);
    }
    dock.actor.set_height(-1);
    const box = compute_static_box(dock);
    if (dock.settings.extend_height() && dock.actor.width !== box.width) {
        dock.actor.set_width(box.width);
    }
    if (dock.actor.x !== box.x || dock.actor.y !== box.y) {
        dock.actor.set_position(box.x, box.y);
    }
}

export function safe_disconnect(obj, sig) {
    if (!obj || !sig) return;
    try {
        obj.disconnect(sig);
    } catch (_e) {
        /* ignore signal disconnect on already-disposed GObject */
    }
}

export function is_pointer_inside_dock(dock) {
    if (!dock._is_hidden) {
        const hovered = dock.actor.hover || dock.dash?.hover ||
            dock.pressure?._edge_strip?.hover || dock.dash?.showAppsButton?.hover;
        if (hovered) return true;
        for (const item of dock.dash?._box?.get_children?.() ?? []) {
            if (item?.hover || item?.child?.hover) return true;
        }
    }
    const [px, py] = global.get_pointer();
    const box = compute_static_box(dock);
    const pad = 8;
    const fb = { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
    const { x1, x2, y1, y2 } = Style.EDGE_GEOMETRY.BOTTOM.hit(dock.monitor ?? fb, box, pad);
    return px >= x1 && px <= x2 && py >= y1 && py <= y2;
}
