// SPDX-License-Identifier: GPL-3.0-or-later
// Screen-edge dock chrome actor, native Dash.Dash host, strut manager, and slide animator.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Dash from 'resource:///org/gnome/shell/ui/dash.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { safe_disconnect } from '../../core/ui/dock_style.js';
import { AppActionsController } from './app_actions.js';
import {
    adjust_dash_icon_size, apply_dash_layout_and_style, apply_dash_style, bind_show_apps_button, compute_static_box,
    is_pointer_inside_dock, position_dock_actor, run_filtered_redisplay,
} from './dock_layout.js';
import { EdgePressureController } from './edge_pressure.js';
import { DockDragHoverController } from './extras/dock_dnd.js';
import { IntellihideTracker } from './intellihide.js';
const SLIDE_DURATION_MS = 180;
const DockDash = GObject.registerClass(class DockDash extends Dash.Dash {
    _init(on_redisplay, on_adjust_size) {
        this._dock_redisplay = on_redisplay;
        this._dock_adjust_size = on_adjust_size;
        super._init();
    }
    _redisplay() {
        if (this._dock_redisplay) this._dock_redisplay(() => super._redisplay()); else super._redisplay();
    }
    _adjustIconSize() {
        if (this._dock_adjust_size) this._dock_adjust_size(); else super._adjustIconSize();
    }
    _onDestroy() {
        if (this._dragMonitor) { DND.removeDragMonitor(this._dragMonitor); this._dragMonitor = null; }
        this._dock_redisplay = null; this._dock_adjust_size = null;
        super._onDestroy();
    }
});
export class DockContainer {
    constructor(monitor_index, settings, extension) {
        this.monitor_index = monitor_index;
        this.settings = settings;
        this.extension = extension;
        for (const k of ['_chrome_added', '_chrome_struts', '_edge_revealed',
            '_is_hidden', '_syncing_show_apps', '_panel_width_set', '_needs_reposition', '_destroyed']) this[k] = false;
        this._pos_idle_id = 0; this._slide_target_ty = 0; this._last_max_icon_key = '';
        this._slide_target_shown = null; this._cached_static_box = null;
        this._signals = []; this._overview_signals = [];
        this.actor = new St.BoxLayout({
            name: 'dock-dock', style_class: 'dock-dock-container dock-dock-pill', reactive: true,
            track_hover: true, clip_to_allocation: false, orientation: Clutter.Orientation.HORIZONTAL,
        });
        this.dash = new DockDash((orig) => run_filtered_redisplay(this, orig), () => adjust_dash_icon_size(this));
        this.actor.add_child(this.dash);
        bind_show_apps_button(this);
        this._bind_hover_and_allocation();
        this._bind_overview();
        if (global.display) {
            const fs_id = global.display.connect('in-fullscreen-changed', () => {
                if (this.monitor?.inFullscreen) this._edge_revealed = false;
                this.sync_visibility();
            });
            this._signals.push([global.display, fs_id]);
        }
        this._sync_chrome();
        this.apply_layout_and_style();
        this.actions = new AppActionsController(this, this.settings, this.extension);
        this.dnd = new DockDragHoverController(this, this.settings);
        this.pressure = new EdgePressureController(this, this.settings);
        this.intellihide = new IntellihideTracker(this, this.settings, () => this.sync_visibility());
        this.intellihide.update();
    }
    get monitor() {
        return Main.layoutManager.monitors[this.monitor_index] ?? Main.layoutManager.primaryMonitor ?? null;
    }
    _bind_hover_and_allocation() {
        const on_hover = () => {
            if (this.actor.hover) this.pressure?.cancel_hide_timer();
            else this.pressure?.schedule_hide_check();
        };
        const q_pos = () => {
            const prev = this._cached_static_box;
            this.invalidate_static_box();
            const next = this.get_static_box();
            this._queue_position();
            if (!prev || prev.x !== next.x || prev.y !== next.y ||
                prev.width !== next.width || prev.height !== next.height) {
                this.intellihide?.queue_update();
            }
        };
        const size_target = this.dash._background ?? this.actor;
        this._signals.push(
            [size_target, size_target.connect('notify::width', q_pos)],
            [size_target, size_target.connect('notify::height', q_pos)],
            [this.actor, this.actor.connect('notify::hover', on_hover)],
        );
    }
    _queue_position() {
        if (this._pos_idle_id > 0) return;
        this._pos_idle_id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._pos_idle_id = 0;
            position_dock_actor(this);
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._pos_idle_id, '[dock] position-actor');
    }
    _bind_overview() {
        const sync_sa = (v) => {
            const btn = this.dash?.showAppsButton;
            if (!btn || btn.checked === v) return;
            this._syncing_show_apps = true;
            try { btn.checked = v; } finally { this._syncing_show_apps = false; }
        };
        this._overview_signals.push(
            Main.overview.connect('showing', () => {
                this._edge_revealed = false;
                this.sync_visibility();
            }),
            Main.overview.connect('hidden', () => {
                sync_sa(false);
                this._edge_revealed = false;
                this.sync_visibility();
            }),
        );
        const ov_sa = Main.overview.dash?.showAppsButton;
        if (ov_sa) this._signals.push([ov_sa, ov_sa.connect('notify::checked', () => sync_sa(ov_sa.checked))]);
    }
    _remove_chrome() {
        if (!this._chrome_added) return;
        try { Main.layoutManager.removeChrome(this.actor); } catch (err) { console.debug('[dock] removeChrome:', err); }
        this._chrome_added = false;
    }
    _sync_chrome() {
        const want_struts = this.settings.dock_fixed() && !this.monitor?.inFullscreen;
        if (this._chrome_added && this._chrome_struts === want_struts) return;
        this._remove_chrome();
        Main.layoutManager.addChrome(this.actor, { affectsStruts: want_struts, trackFullscreen: false });
        this._chrome_added = true;
        this._chrome_struts = want_struts;
    }
    invalidate_static_box() {
        this._cached_static_box = null;
        this._needs_reposition = true;
    }
    apply_style() { apply_dash_style(this); }
    refresh_visibility() {
        this._sync_chrome();
        const extend = this.settings.extend_height();
        const pad = !extend && this.settings.dock_fixed() ? `padding-bottom: ${this.settings.dock_margin()}px;` : '';
        if (this.actor.style !== pad) this.actor.style = pad;
        this.invalidate_static_box();
        this.pressure?.rebuild();
        this.intellihide?.sync_tracking();
        if (this.intellihide && !this.intellihide.update()) this.sync_visibility();
    }
    apply_layout_and_style() {
        this._sync_chrome();
        apply_dash_layout_and_style(this);
        this.pressure?.rebuild();
        this.intellihide?.sync_tracking();
        if (this.intellihide && !this.intellihide.update()) this.sync_visibility();
    }
    get_static_box() {
        if (!this._cached_static_box) this._cached_static_box = compute_static_box(this);
        return this._cached_static_box;
    }
    is_pointer_inside() { return is_pointer_inside_dock(this); }
    is_menu_open() { return Boolean(this.actions?.is_menu_open()); }
    reveal_from_edge() {
        this._edge_revealed = true;
        this._slide(true);
    }
    endEdgeReveal() {
        this._edge_revealed = false;
        this.sync_visibility();
    }
    sync_visibility() {
        if (this._destroyed || !this.actor) return;
        const in_fs = Boolean(this.monitor?.inFullscreen && !Main.overview.visible);
        if (this.settings.dock_fixed()) this._sync_chrome();
        const fs_block = in_fs && !(this.settings.autohide_in_fullscreen() && this._edge_revealed);
        if (fs_block) {
            this._slide(false);
            this.pressure?.sync_edge_strip_reactive();
            return;
        }
        const want_hide = !this.settings.dock_fixed() && !Main.overview.visible && !this.is_menu_open() &&
            (!this.settings.intellihide() || this._edge_revealed || this.intellihide?.overlapping);
        const show = Main.overview.visible || this.settings.dock_fixed() || this._edge_revealed ||
            (!this._is_hidden && this.is_pointer_inside()) || this.is_menu_open() ||
            (this.settings.intellihide() && !this.intellihide?.overlapping);
        if (want_hide && !this._is_hidden && this.is_pointer_inside() && !this.actor.hover) {
            this.pressure?.schedule_hide_check();
        }
        this._slide(show);
        this.pressure?.sync_edge_strip_reactive();
    }
    _slide(show) {
        if (this._destroyed || !this.actor) return;
        if (!show) this._edge_revealed = false;
        if (this._slide_target_shown === show && !show && !this.actor.visible) return;
        const transitioned = this._slide_target_shown !== show;
        if (show && !this.actor.visible) this.actor.show();
        if (this._needs_reposition || !this._cached_static_box) position_dock_actor(this);
        const box = this.get_static_box();
        const ty = show ? 0 : (this.monitor ? (this.monitor.y + this.monitor.height - box.y + 12) : box.height + 36);
        const finish = () => {
            if (this._destroyed || !this.actor || this._slide_target_shown !== show) return;
            this.actor.translation_y = ty;
            this.actor.opacity = show ? 255 : 0;
            if (!show) this.actor.hide();
            else if (transitioned && this.settings.dock_fixed()) Main.layoutManager._queueUpdateRegions();
        };
        if (!transitioned && this._slide_target_ty === ty) {
            const ok = show
                ? (!this._is_hidden && this.actor.visible && this.actor.reactive)
                : (!this.actor.visible || this.actor.get_transition('translation-y'));
            if (ok) return;
        }
        this._slide_target_shown = show;
        this._slide_target_ty = ty;
        this._is_hidden = !show;
        this.pressure?.sync_edge_strip_reactive();
        this.actor.reactive = show;
        this.actor.remove_all_transitions();
        if (show) this.actor.show();
        if (!this.actor.mapped || (!show && !this.actor.visible) ||
            (this.actor.translation_y === ty && this.actor.opacity === (show ? 255 : 0))) {
            this.actor.translation_y = ty;
            this.actor.opacity = show ? 255 : 0;
            finish();
            return;
        }
        this.actor.ease({
            translation_y: ty, opacity: show ? 255 : 0,
            duration: SLIDE_DURATION_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD, onStopped: () => finish(),
        });
    }
    destroy() {
        this._destroyed = true;
        if (this._pos_idle_id > 0) { GLib.source_remove(this._pos_idle_id); this._pos_idle_id = 0; }
        for (const id of this._overview_signals) safe_disconnect(Main.overview, id);
        for (const [obj, sig] of this._signals) safe_disconnect(obj, sig);
        this._overview_signals.length = 0;
        this._signals.length = 0;
        for (const ctrl of ['pressure', 'intellihide', 'actions', 'dnd']) { this[ctrl]?.destroy(); this[ctrl] = null; }
        this._remove_chrome();
        this.actor?.destroy();
        for (const k of ['actor', 'dash', '_cached_static_box', 'settings', 'extension']) this[k] = null;
    }
}
