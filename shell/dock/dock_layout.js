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
    if (bi.iconSize !== target_sz) bi.setIconSize(target_sz);
}

function sync_sizer_constraints(dash) {
    if (!dash || dash._dock_sizer_bound) return;
    const sizer = dash._background.get_first_child();
    const dc = dash._dashContainer;
    if (!sizer || !dc) return;
    sizer.clear_constraints();
    sizer.add_constraint(new Clutter.BindConstraint({ source: dc, coordinate: Clutter.BindCoordinate.HEIGHT }));
    sizer.add_constraint(new Clutter.BindConstraint({ source: dc, coordinate: Clutter.BindCoordinate.WIDTH }));
    dash._dock_sizer_bound = true;
}

function reset_pill_sizing(dock) {
    const { actor, dash } = dock;
    for (const part of [actor, dash, dash._dashContainer, dash._background]) {
        if (!part) continue;
        part.set_width(-1);
        part.set_height(-1);
        part.queue_relayout();
    }
    dock._panel_width_set = false;
}

export function bind_show_apps_button(dock) {
    const btn = dock.dash.showAppsButton;
    if (!btn) return;
    dock._signals.push([btn, btn.connect('notify::checked', () => {
        if (dock._syncing_show_apps) return;
        if (btn.checked) {
            if (Main.overview.visible && Main.overview.dash?.showAppsButton) {
                Main.overview.dash.showAppsButton.checked = true;
            } else Main.overview.show(OverviewControls.ControlsState.APP_GRID);
        } else if (Main.overview.visible) Main.overview.hide();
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
        else { delete obj[key]; if (obj[key] !== orig) obj[key] = orig; }
    }
}

export function adjust_dash_icon_size(dock) {
    const { dash, settings } = dock;
    if (!dash || !settings || dash._maxWidth === -1 || dash._maxHeight === -1) return;
    const items = dash._box.get_children().filter((a) => a.child?._delegate?.icon && !a.animatingOut);
    if (dash._showAppsIcon?.visible) items.push(dash._showAppsIcon);
    if (items.length === 0) return;

    const theme_node = dash.get_theme_node();
    const max_box = new Clutter.ActorBox({ x1: 0, y1: 0, x2: dash._maxWidth, y2: dash._maxHeight });
    const content = theme_node.get_content_box(max_box);
    const spacing = theme_node.get_length('spacing');
    const first_btn = items[0].child;
    const first_icon = first_btn._delegate.icon;
    first_icon.icon.ensure_style();
    const [, , icon_w] = first_icon.icon.get_preferred_size();
    const [, , btn_w] = first_btn.get_preferred_size();
    const extra_w = Math.max(0, btn_w - icon_w);
    const bg_pad_w = dash._background?.get_theme_node().get_horizontal_padding() ?? 0;
    const sep_w = dash._separator ? (dash._separator.get_preferred_width(-1)[1] + spacing) : 0;
    const avail_w = (content.x2 - content.x1) - bg_pad_w - sep_w -
        items.length * extra_w - Math.max(0, items.length - 1) * spacing;
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
    const fit_w = Math.floor(avail_w / (items.length * scale));
    const max_sz = settings.dash_max_icon_size();
    const new_sz = Math.max(16, Math.min(max_sz, Number.isFinite(fit_w) ? fit_w : max_sz));

    if (new_sz !== dash.iconSize) {
        dash.iconSize = new_sz;
        dash.emit('icon-size-changed');
    }
    for (const item of items) center_base_icon(item.child?._delegate?.icon, new_sz);
    center_base_icon(dash._showAppsIcon?.icon, new_sz);
}

export function run_filtered_redisplay(dock, orig_redisplay) {
    const { settings, dash } = dock;
    if (!settings || !dash) { orig_redisplay?.(); return; }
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
    try { orig_redisplay?.(); } finally { restore_methods(patches); }

    const align = Clutter.ActorAlign.CENTER;
    const target_sz = Math.min(dash.iconSize, settings.dash_max_icon_size());
    for (const item of dash._box.get_children()) {
        if (!item) continue;
        for (const n of [item, item.child]) { if (n) { n.x_align = align; n.y_align = align; } }
        center_base_icon(item.child?._delegate?.icon, target_sz);
    }
    center_base_icon(dash._showAppsIcon?.icon, target_sz);
    if (dash._separator) {
        dash._separator.x_align = align;
        dash._separator.y_align = align;
        dash._separator.remove_transition('height');
        dash._separator.set_height(-1);
        const sep_css = Style.build_separator_css(dash.iconSize, settings.is_dark());
        if (dash._separator.style !== sep_css) dash._separator.style = sep_css;
    }

    dock.actions?.sync_icons();
    sync_sizer_constraints(dash);
    dock.invalidate_static_box();
    position_dock_actor(dock);
    dock.intellihide?.queue_update();
}

export function apply_dash_style(dock) {
    const { actor, dash, settings } = dock;
    const extend = settings.extend_height(), tiles = settings.show_icon_background(), light = !settings.is_dark();
    actor.style_class = `dock-dock-container ${extend ? 'dock-dock-panel' : 'dock-dock-pill'}` +
        `${tiles ? ' dock-icon-tiles' : ''}${light ? ' dock-dock-light' : ''}`;
    const pad_css = !extend && settings.dock_fixed() ? `padding-bottom: ${settings.dock_margin()}px;` : '';
    if (actor.style !== pad_css) actor.style = pad_css;
    if (dash._background) dash._background.style = Style.build_dock_background_css(settings);
    if (dash._separator) {
        const sep_css = Style.build_separator_css(dash.iconSize, !light);
        if (dash._separator.style !== sep_css) dash._separator.style = sep_css;
    }
    dock.actions?.sync_icons();
    dock.invalidate_static_box();
}

export function apply_dash_layout_and_style(dock) {
    const { dash, settings } = dock;
    const extend = settings.extend_height(), align = Clutter.ActorAlign.CENTER, fill = Clutter.ActorAlign.FILL;
    apply_dash_style(dock);
    if (!extend && dock._panel_width_set) reset_pill_sizing(dock);
    for (const n of [dash, dash._background]) {
        if (!n) continue;
        n.x_expand = extend; n.y_expand = false; n.x_align = extend ? fill : align; n.y_align = align;
    }
    if (dash._dashContainer) { dash._dashContainer.x_expand = extend; dash._dashContainer.y_expand = false; }
    for (const n of [dash._dashContainer, dash._box, dash._showAppsIcon]) {
        if (n) { n.x_align = align; n.y_align = align; }
    }
    if (dash._showAppsIcon && dash._dashContainer) {
        dash._showAppsIcon.visible = settings.show_show_apps_button();
        dash._dashContainer.set_child_at_index(dash._showAppsIcon, settings.show_apps_at_top() ? 0 : 1);
    }

    sync_sizer_constraints(dash);
    const mon = dock.monitor;
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
    const v_pad = 41;
    const cross_px = Math.round((settings.dash_max_icon_size() + v_pad) * scale);
    const span_px = mon ? Math.round(mon.width * (extend ? 1.0 : 0.92)) : 640;
    const max_key = `${span_px}:${cross_px}:${settings.dash_max_icon_size()}:${scale}`;
    if (mon && max_key !== dock._last_max_icon_key) {
        dock._last_max_icon_key = max_key;
        dash.setMaxSize(span_px, cross_px);
    }

    dock.invalidate_static_box();
    dash._queueRedisplay();
    position_dock_actor(dock);
}

export function compute_static_box(dock) {
    const mon = dock.monitor;
    if (!mon) return { x: 0, y: 0, width: 0, height: 0 };
    const { dash, settings } = dock;
    const extend = settings.extend_height();
    const fixed = settings.dock_fixed();
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
    const raw_margins = Style.compute_dock_margins(extend, settings.dock_margin(), fixed);
    const margins = { bottom: Math.round(raw_margins.bottom * scale) };
    const dc = dash._dashContainer;
    const bg = dash._background;
    if (!dc || !bg) return { x: 0, y: 0, width: 0, height: 0 };
    const [, dc_h] = dc.get_preferred_height(-1);
    const [, bg_h] = bg.get_preferred_height(-1);
    let bw = mon.width;
    let cx = mon.x;
    if (!extend) {
        const bx = dash._box;
        const sa = dash._showAppsIcon;
        const [, bx_w] = bx.get_preferred_width(-1);
        const [, sa_w] = sa.visible ? sa.get_preferred_width(-1) : [0, 0];
        const [, dc_w] = dc.get_preferred_width(-1);
        const [, bg_w] = bg.get_preferred_width(-1);
        const fallback_w = dc_w > 0 && dc_w < mon.width ? dc_w : 0;
        const inner_w = (bx_w + sa_w) > 0 ? (bx_w + sa_w) : fallback_w;
        const pad_w = bg_w > inner_w && bg_w < mon.width ? bg_w - inner_w : 20;
        const alloc_w = (dc.width > 0 && dc.width < mon.width) ? dc.width + 20 : 0;
        const raw_w = (inner_w > 0 ? inner_w + pad_w : 0) || alloc_w;
        bw = Math.min(mon.width, Math.max(64, raw_w || 320));
        cx = mon.x + Math.round((mon.width - bw) / 2);
    }
    const pad_b = !extend && fixed ? Math.round(settings.dock_margin() * scale) : 0;
    const raw_h = Math.max(dc_h || 0, bg_h || 0, dc.height || 0, bg.height || 0);
    const nat_h = Math.max(48, raw_h || 68) + pad_b;
    return Style.EDGE_GEOMETRY.BOTTOM.box(mon, bw, nat_h, cx, margins);
}

export function position_dock_actor(dock) {
    if (!dock.actor || (dock._is_hidden && !dock.actor.visible && dock._slide_target_shown === false)) return;
    const extend = dock.settings.extend_height();
    if (!extend && dock._panel_width_set) { dock.actor.set_width(-1); dock._panel_width_set = false; }
    const box = dock.get_static_box();
    if (extend && (dock.actor.width !== box.width || !dock._panel_width_set)) {
        dock.actor.set_width(box.width);
        dock._panel_width_set = true;
    }
    if (dock.actor.x !== box.x || dock.actor.y !== box.y) dock.actor.set_position(box.x, box.y);
    dock._needs_reposition = false;
}

export function is_pointer_inside_dock(dock) {
    const [px, py] = global.get_pointer();
    const box = dock.get_static_box();
    const pad = Math.round(8 * (St.ThemeContext.get_for_stage(global.stage).scale_factor || 1));
    const fb = { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
    const { x1, x2, y1, y2 } = Style.EDGE_GEOMETRY.BOTTOM.hit(dock.monitor ?? fb, box, pad);
    return px >= x1 && px <= x2 && py >= y1 && py <= y2;
}
