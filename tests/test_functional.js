// SPDX-License-Identifier: GPL-3.0-or-later
// Headless behavioural test suite: the extension logic must keep working.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import { boxes_overlap, evaluate_intellihide_overlap, IntellihideTracker, is_candidate_window_type,
    is_maximized_or_fullscreen, MAX_TRACKED_WINDOWS } from '../shell/dock/intellihide.js';
import { build_dock_background_css, build_running_dot_css, build_separator_css, compute_dock_margins, DOCK_EDGE_MARGIN,
    dot_css_for_accent, EDGE_GEOMETRY, is_shared_monitor_edge, pick_cycle_window, resolve_click_behavior,
    segmented_dot_count, should_build_edge_strip, step_scroll_delta } from '../core/ui/dock_style.js';
import { SUITE_COLOR_TARGETS, format_rgba, is_dark_rgba, parse_rgba,
    sync_color_across_suite, sync_geometry_across_suite, text_color_for_css } from '../shell/ui/settings/color.js';
import { CLICK_ACTIONS, DOCK_POSITIONS, ExtensionSettings,
    INTELLIHIDE_MODES, MIDDLE_CLICK_ACTIONS, SCROLL_ACTIONS } from '../shell/ui/settings/gsettings.js';
import { VISIBILITY_OPTIONS, apply_visibility_index, build_behavior_page,
    visibility_index_from_settings } from '../shell/ui/settings/behavior_page.js';
import { build_appearance_page } from '../shell/ui/settings/appearance_page.js';
import { BORDER_PRESETS, build_about_page, make_combo_row,
    make_spin_row, make_switch_row } from '../shell/ui/settings/prefs_pages.js';
const REPO_ROOT = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_path();
const VIS_CASES = [[0, false, true, 'ALL_WINDOWS'], [1, false, true, 'FOCUSED_WINDOW'],
    [2, false, true, 'MAXIMIZED_ONLY'], [3, false, false, null], [4, true, null, null]];
const assert = (cond, msg) => { if (!cond) throw new Error(`Verification failed: ${msg}`); };
const read_src = (r) => new TextDecoder('utf-8').decode(GLib.file_get_contents(GLib.build_filenamev([REPO_ROOT, ...r]))[1]);
function prepare_test_environment() {
    const tmp_dir = GLib.dir_make_tmp('dock-verify-XXXXXX'), xml = 'org.gnome.shell.extensions.dock.gschema.xml';
    const dst_xml = Gio.File.new_for_path(GLib.build_filenamev([tmp_dir, xml]));
    Gio.File.new_for_path(GLib.build_filenamev([REPO_ROOT, 'shell', 'schemas', xml])).copy(
        dst_xml, Gio.FileCopyFlags.OVERWRITE, null, null);
    assert(Gio.Subprocess.new(['glib-compile-schemas', tmp_dir], Gio.SubprocessFlags.NONE).wait_check(null), 'schemas');
    const src = Gio.SettingsSchemaSource.new_from_directory(tmp_dir, Gio.SettingsSchemaSource.get_default(), false);
    const mem_backend = Gio.memory_settings_backend_new();
    const schema = src.lookup('org.gnome.shell.extensions.dock', true);
    const ext_settings = new Gio.Settings({ settings_schema: schema, backend: mem_backend });
    return { tmp_dir, dst_xml, ext_settings, mem_backend, settings: new ExtensionSettings(ext_settings) };
}
function verify_suite_color_sync(s, _ext, tmp_dir, mem_backend) {
    const suite_dir = GLib.build_filenamev([tmp_dir, 'dock@studio2201.github.io', 'schemas']);
    const suite_comp = GLib.build_filenamev([suite_dir, 'gschemas.compiled']);
    GLib.mkdir_with_parents(suite_dir, 0o755);
    Gio.File.new_for_path(GLib.build_filenamev([tmp_dir, 'gschemas.compiled'])).copy(
        Gio.File.new_for_path(suite_comp), Gio.FileCopyFlags.OVERWRITE, null, null);
    assert(SUITE_COLOR_TARGETS.length === 5 && sync_color_across_suite('#6ad7e1', tmp_dir, mem_backend) === 1 &&
        s.border_color_rgba() === 'rgba(106, 215, 225, 1)' &&
        sync_geometry_across_suite(4, 20, tmp_dir, mem_backend) === 1 && s.border_width() === 4 &&
        s.border_radius() === 20 && sync_geometry_across_suite(99, 99, tmp_dir, mem_backend) === 1 &&
        s.border_width() === 8 && s.border_radius() === 32, 'suite color & geometry sync');
    s.reset_defaults();
    for (const p of [suite_comp, suite_dir, GLib.build_filenamev([tmp_dir, 'dock@studio2201.github.io'])])
        Gio.File.new_for_path(p).delete(null);
}
function verify_settings_and_dots(s, ext_settings) {
    assert(s.dock_position() === 'BOTTOM' && !s.dock_fixed() && s.intellihide() && !s.show_icon_background() &&
        s.intellihide_mode() === 'ALL_WINDOWS' && s.dash_max_icon_size() === 48 && s.border_width() === 2 &&
        s.dock_margin() === 6 && s.multi_window_dots() && s.drag_hover_raise() && DOCK_POSITIONS.length === 1 &&
        INTELLIHIDE_MODES.length === 3 && BORDER_PRESETS.length === 4 && CLICK_ACTIONS.length === 4 &&
        MIDDLE_CLICK_ACTIONS.length === 3 && SCROLL_ACTIONS.length === 3 && typeof make_switch_row === 'function' &&
        typeof make_spin_row === 'function' && typeof make_combo_row === 'function', 'defaults, enums & builders');
    for (const [m, v] of [['show_icon_background', true], ['dock_position', 'LEFT']]) s[`set_${m}`](v);
    assert(s.show_icon_background() && s.dock_position() === 'BOTTOM', 'toggle & locked bottom');
    for (const [m, v] of [['dock_position', 'INVALID'], ['dash_max_icon_size', 999], ['dock_margin', 99]]) s[`set_${m}`](v);
    assert(s.dock_position() === 'BOTTOM' && s.dash_max_icon_size() === 64 && s.dock_margin() === 24, 'clamp max');
    for (const [m, v] of [['dash_max_icon_size', 10], ['dock_margin', -5], ['border_color_rgba', '#2ec27e']]) s[`set_${m}`](v);
    const d1 = build_running_dot_css(s, 1), d2 = build_running_dot_css(s, 3), seg = dot_css_for_accent(s);
    assert(s.dash_max_icon_size() === 24 && s.dock_margin() === 0 &&
        s.border_color_rgba() === 'rgba(46, 194, 126, 1)' && !build_running_dot_css(s, 0) &&
        !build_running_dot_css(s, NaN) && d1.includes('rgba(46, 194, 126, 1)') && d1.includes('width: 6px;') &&
        d2.includes('width: 14px;') && segmented_dot_count(0) === 0 && segmented_dot_count(-2) === 0 &&
        segmented_dot_count(NaN) === 0 && segmented_dot_count(1) === 1 && segmented_dot_count(3) === 3 &&
        segmented_dot_count(4) === 4 && segmented_dot_count(7) === 4 && seg.includes('width: 5px; height: 5px;'), 'dots');
    s.set_dash_max_icon_size(56); assert(s.dash_max_icon_size() === 56, 'cached icon size read');
    ext_settings.set_uint('dash-max-icon-size', 36); ext_settings.set_boolean('dock-fixed', true);
    assert(s.dash_max_icon_size() === 36 && s.dock_fixed() === true, 'cache invalidated on external change');
    s.reset_defaults(); s.set_dash_max_icon_size(40);
    const c_short = parse_rgba('#f00');
    assert(!s.dock_fixed() && s.dock_margin() === 6 && !s.show_icon_background() &&
        s.border_color_rgba() === 'rgba(255, 0, 0, 1)' && !ext_settings.get_has_unapplied() &&
        ext_settings.get_uint('dash-max-icon-size') === 40 && c_short.red === 255 && c_short.green === 0 &&
        c_short.blue === 0 && is_dark_rgba({ red: 10, green: 10, blue: 10 }) &&
        text_color_for_css('rgb(0,0,0)') === '#ffffff' && format_rgba(c_short) === 'rgba(255, 0, 0, 1)', 'reset & color');
    s.reset_defaults(); assert(s.dash_max_icon_size() === 48, 'reset icon size');
}
function verify_dock_geometry(s) {
    const m_pill = compute_dock_margins(false), m_panel = compute_dock_margins(true), m_cust = compute_dock_margins(false, 14);
    assert(m_pill.bottom === DOCK_EDGE_MARGIN && m_panel.bottom === 0 && compute_dock_margins(false, 6, true).bottom === 0 &&
        m_cust.bottom === 14 && compute_dock_margins(false, NaN).bottom === DOCK_EDGE_MARGIN &&
        should_build_edge_strip(false, false) && !should_build_edge_strip(true, false) &&
        should_build_edge_strip(false, true) && should_build_edge_strip(true, true), 'margins & edge strip gating');
    const w1 = { get_id: () => 1 }, w2 = { get_id: () => 2 }, w3 = { get_id: () => 3 }, rcb = resolve_click_behavior;
    assert(pick_cycle_window([w3, w1, w2], w1, true) === w2 && pick_cycle_window([w3, w1, w2], w2, true) === w3 &&
        pick_cycle_window([w3, w1, w2], w1, false) === w3 && rcb('focus-minimize-or-cycle', [], w1).type === 'launch' &&
        rcb('launch', [w1], w1).type === 'launch' && rcb('focus-minimize-or-cycle', [w1, w2], w3).window === w1 &&
        rcb('focus-or-minimize', [w1, w2], w1).type === 'minimize' &&
        rcb('focus-minimize-or-cycle', [w1], w1).type === 'minimize' &&
        rcb('focus-or-cycle', [w1, w2, w3], w1).window === w3 &&
        rcb('focus-minimize-or-cycle', [w3, w1, w2], w1).window === w2, 'scroll cycle & click behavior');
    const mon_l = { x: 0, y: 0, width: 1920, height: 1080 }, mon_r = { x: 1920, y: 0, width: 1920, height: 1080 };
    const mon_b = { x: 0, y: 1080, width: 1920, height: 1080 }, mon_diag = { x: 1920, y: 1080, width: 1920, height: 1080 };
    assert(is_shared_monitor_edge(mon_l, [mon_l, mon_b]) && !is_shared_monitor_edge(mon_l, [mon_l, mon_r]) &&
        !is_shared_monitor_edge(mon_l, [mon_l, mon_diag]) && !is_shared_monitor_edge(null, [mon_l]) &&
        EDGE_GEOMETRY.BOTTOM.slide_dy === 1 &&
        EDGE_GEOMETRY.BOTTOM.box(mon_l, 400, 68, 760, { bottom: 6 }).y === 1006, 'shared edge & box');
    const css = build_dock_background_css(s), dl_src = read_src(['shell', 'dock', 'dock_layout.js']);
    const sep_reset = dl_src.indexOf('dash._separator.set_height(-1);');
    assert(css.includes('border: 2px solid rgba(255, 0, 0, 1);') && css.includes('border-radius: 16px;') &&
        build_separator_css(48, true).includes('width: 1px;') && dl_src.includes('const v_pad = 41;') &&
        !dl_src.includes('border_width() * 2') && dl_src.includes("dash._separator.remove_transition('height');") &&
        sep_reset !== -1 && sep_reset < dl_src.indexOf('dash._separator.style ='), 'pill css, separator & v_pad');
    const aa_src = read_src(['shell', 'dock', 'app_actions.js']), ep = read_src(['shell', 'dock', 'edge_pressure.js']);
    const dc = read_src(['shell', 'dock', 'dock_container.js']), dm = read_src(['shell', 'dock', 'dock_manager.js']);
    const slide = dc.slice(dc.indexOf('_slide(show)'));
    const style = dl_src.slice(dl_src.indexOf('export function apply_dash_style'),
        dl_src.indexOf('export function apply_dash_layout_and_style'));
    let s1 = step_scroll_delta(0, 0, 0.2), s2 = step_scroll_delta(s1.acc, 0, 0.2), s3 = step_scroll_delta(s2.acc, 0, 0.2);
    assert(aa_src.split('app_icon._menu?.destroy()').length >= 3 && aa_src.includes('delete app_icon.activate;') &&
        !aa_src.includes('child-added') && aa_src.includes('_dock_dots') && !ep.includes('!this.dock._edge_revealed') &&
        ep.includes('this.dock._is_hidden') && dc.includes('this._needs_reposition') &&
        slide.indexOf('this.actor.show()') < slide.indexOf('position_dock_actor(this)') &&
        dl_src.includes('dock._needs_reposition = false;') && style.includes('dock.invalidate_static_box()') &&
        dm.split('this._current_theme = theme;').length === 4 && s1.dir === 0 && s2.dir === 0 && s3.dir === 1 &&
        s3.acc === 0 && step_scroll_delta(0, -0.6, 0.1).dir === -1 && step_scroll_delta(0.4, 0, -0.2).acc === -0.2 &&
        step_scroll_delta(0.3, 0, 0).acc === 0, 'AppMenu, edge_pressure, slide, style inv, theme & scroll');
}
function verify_intellihide_geometry() {
    const dock_box = { x: 640, y: 1006, width: 640, height: 68 };
    const mk = (x, focused, app_id) => ({ rect: { x, y: 38, width: 632, height: 1036 },
        visible: true, minimized: false, focused, app_id });
    const strip_cols = [mk(6, true, 'a'), mk(644, false, 'b'), mk(1282, false, 'c')];
    const dnd_src = read_src(['shell', 'dock', 'extras', 'dock_dnd.js']);
    assert(dnd_src.includes('DND.addDragMonitor') && dnd_src.includes('DND.DragMotionResult.CONTINUE') &&
        dnd_src.includes('removeDragMonitor') && dnd_src.includes('[dock] drag-hover-raise') &&
        boxes_overlap(dock_box, strip_cols[1].rect) && !boxes_overlap(dock_box, { x: 0, y: 0, width: 99, height: 99 }) &&
        evaluate_intellihide_overlap(dock_box, strip_cols, 'ALL_WINDOWS', 'a') === true &&
        evaluate_intellihide_overlap(dock_box, strip_cols, 'FOCUSED_WINDOW', 'a') === false &&
        evaluate_intellihide_overlap(dock_box, strip_cols, 'MAXIMIZED_ONLY', 'a') === false &&
        !is_maximized_or_fullscreen({ is_maximized: () => true }) &&
        is_maximized_or_fullscreen({ is_maximized: () => false, maximized_vertically: true }) &&
        is_maximized_or_fullscreen({ maximized_horizontally: true }) && is_maximized_or_fullscreen({ fullscreen: true }) &&
        MAX_TRACKED_WINDOWS === 128 && is_candidate_window_type(0) && is_candidate_window_type(3) &&
        is_candidate_window_type(4) && !is_candidate_window_type(1), 'dnd, overlap, dodge & mutter 51');
}
function verify_intellihide_tracker(s) {
    const dock_box = { x: 640, y: 1006, width: 640, height: 68 }, disp_cbs = {}, wm_cbs = {}, wmm_cbs = {}, win_cbs = {};
    let next_id = 1, on_chg = 0, redisplays = 0, syncs = 0, actors = [], focus_w = null;
    const mk_ev = (m) => ({ connect: (sig, fn) => (m[sig] = { id: next_id++, fn }, m[sig].id),
        disconnect: (id) => Object.keys(m).forEach((k) => m[k].id === id && delete m[k]) });
    const win = { get_window_type: () => 0, is_skip_taskbar: () => false, is_on_all_workspaces: () => true,
        get_gtk_application_id: () => 'a', get_wm_class: () => 'a', get_frame_rect: () => dock_box, ...mk_ev(win_cbs) };
    globalThis.global = { display: { ...mk_ev(disp_cbs), get_focus_window: () => focus_w },
        workspace_manager: { ...mk_ev(wm_cbs), get_active_workspace: () => null },
        window_manager: mk_ev(wmm_cbs), get_window_actors: () => actors };
    const dock = { monitor: null, get_static_box: () => dock_box, dash: { _queueRedisplay: () => (redisplays += 1) },
        actions: { sync_icons: () => (syncs += 1) } };
    const trk = new IntellihideTracker(dock, s, () => (on_chg += 1));
    const sync_cfg = (fixed, ih, iso) => {
        for (const [k, v] of [['dock_fixed', fixed], ['intellihide', ih], ['isolate_workspaces', iso]]) s[`set_${k}`](v);
        trk.sync_tracking();
    };
    try {
        assert(on_chg === 0 && Boolean(wmm_cbs.map) && Boolean(wmm_cbs.destroy), 'H6 & window_manager sigs');
        trk.update(); trk.update(); assert(on_chg === 1, 'on_change fires only on initial transition');
        actors = [{ visible: true, get_meta_window: () => win }];
        trk.update(); trk.update(); assert(trk.overlapping && on_chg === 2, 'on_change fires once on overlap');
        focus_w = { get_gtk_application_id: () => 'a', get_wm_class: () => 'a',
            get_frame_rect: () => ({ x: 1920, y: 0, width: 800, height: 600 }) };
        dock.monitor = { x: 0, y: 0, width: 1920, height: 1080 };
        s.set_intellihide_mode('FOCUSED_WINDOW'); trk.sync_tracking(); trk.update();
        assert(trk.overlapping, 'FOCUSED_WINDOW cross-monitor same-app dodge');
        s.set_intellihide_mode('MAXIMIZED_ONLY'); trk.sync_tracking();
        assert(!win_cbs['position-changed'] && !win_cbs['size-changed'], 'MAXIMIZED_ONLY skips geom sigs');
        s.set_intellihide_mode('ALL_WINDOWS'); dock.monitor = null; focus_w = null; actors = [];
        sync_cfg(true, true, false); disp_cbs['window-created']?.fn(null, win);
        assert(trk._window_signals.size === 0 && !wmm_cbs.map, '0 window & wm_mgr sigs when dock-fixed');
        sync_cfg(false, true, false); wm_cbs['active-workspace-changed'].fn();
        assert(redisplays === 0 && syncs === 0, 'no workspace redisplay when isolated=false');
        sync_cfg(false, true, true);
        for (const fn of [wm_cbs['active-workspace-changed'].fn, () => disp_cbs['window-created'].fn(null, win),
            () => win_cbs['workspace-changed'].fn(), () => win_cbs['unmanaged'].fn()]) fn();
        trk.update(); sync_cfg(true, true, true); disp_cbs['window-created'].fn(null, win);
        assert(redisplays === 5 && syncs === 5 && !trk._tracking_active && !win_cbs['position-changed'] &&
            Boolean(win_cbs['workspace-changed']), 'H10 ws/win redisplay & fixed ws sigs');
        for (const fn of [wm_cbs['active-workspace-changed'].fn, win_cbs['workspace-changed'].fn,
            win_cbs['unmanaged'].fn]) fn();
        sync_cfg(false, false, true); disp_cbs['window-created'].fn(null, win);
        assert(redisplays === 9 && syncs === 9 && trk._idle_id === 0 && !trk._tracking_active &&
            !win_cbs['position-changed'], 'fixed & no-intellihide isolate-ws');
        actors = [{ visible: true, get_meta_window: () => win }]; sync_cfg(false, true, true);
        assert(trk._tracking_active && Boolean(win_cbs['position-changed']), 're-enable tracking adds geom sigs');
        trk.destroy();
    } finally { s.reset_defaults(); delete globalThis.global; }
}
async function verify_gtk_pages(ext_settings, s) {
    assert(VISIBILITY_OPTIONS.length === 5, '5 dock visibility modes');
    for (const [idx, fixed, ih, mode] of VIS_CASES) {
        apply_visibility_index(s, idx);
        assert(s.dock_fixed() === fixed && (ih === null || s.intellihide() === ih) &&
            (mode === null || s.intellihide_mode() === mode) &&
            visibility_index_from_settings(s.dock_fixed(), s.intellihide(), s.intellihide_mode()) === idx, `vis ${idx}`);
    }
    assert(visibility_index_from_settings(true, false, 'MAXIMIZED_ONLY') === 4 &&
        visibility_index_from_settings(false, false, 'FOCUSED_WINDOW') === 3 &&
        visibility_index_from_settings(false, true, 'UNKNOWN') === 0, 'vis edge mappings');
    s.reset_defaults();
    try {
        const Gtk = (await import('gi://Gtk?version=4.0')).default, Adw = (await import('gi://Adw?version=1')).default;
        if (!Gtk.init_check()) return;
        Adw.init();
        const signals = [], p0 = build_behavior_page(ext_settings, s, signals);
        const p1 = build_appearance_page(ext_settings, s, signals), p2 = build_about_page();
        assert(p0.get_title() === 'Behavior' && p1.get_title() === 'Appearance' &&
            p2.get_title() === 'About & Support', '3 GTK4 pages built');
        let reset_btn = null, sync_btn = null;
        const rows = new Map(), walk = (w) => {
            if (!w) return;
            if (w instanceof Gtk.Label) assert(!w.get_text().includes('&amp;'), `Unescaped &amp;: ${w.get_text()}`);
            if (w instanceof Adw.PreferencesRow && !rows.has(w.get_title())) rows.set(w.get_title(), w);
            if (w instanceof Gtk.Button && w.get_label() === 'Reset Defaults') reset_btn = w;
            if (w instanceof Gtk.Button && w.get_label() === 'Sync Style Across Suite') sync_btn = w;
            for (let c = w.get_first_child?.(); c; c = c.get_next_sibling?.()) walk(c);
        };
        for (const p of [p0, p1, p2]) walk(p);
        const [vis, press, fs, thresh, adv, icon_vis, bdr, top, mg] = ['Dock Visibility', 'Require Edge Pressure',
            'Allow Reveal in Fullscreen', 'Edge Pressure Threshold (px)', 'Advanced', 'Icon Visibility',
            'Accent Border', 'Place Show Apps Button at Start', 'Floating Edge Margin (px)'].map((k) => rows.get(k));
        assert(vis && press && fs && thresh && adv && icon_vis && bdr && top && mg && sync_btn &&
            rows.has('Left-Click') && rows.has('Middle-Click') && rows.has('Scroll Wheel') &&
            !adv.expanded && !icon_vis.expanded && bdr.show_enable_switch && bdr.enable_expansion, 'UI structure');
        for (const [idx, fixed, ih, mode] of [...VIS_CASES].reverse()) {
            vis.selected = idx;
            assert(s.dock_fixed() === fixed && (ih === null || s.intellihide() === ih) &&
                (mode === null || s.intellihide_mode() === mode) && press.sensitive === !fixed &&
                fs.sensitive === !fixed, `combo->settings & gating ${idx}`);
        }
        s.set_dock_fixed(true); assert(vis.selected === 4 && !press.sensitive && !fs.sensitive && !thresh.sensitive, 'fixed');
        s.set_dock_fixed(false); s.set_require_pressure_to_show(false); assert(press.sensitive && !thresh.sensitive, 'press');
        s.set_intellihide(false); assert(vis.selected === 3, 'settings->combo autohide');
        s.set_intellihide(true); s.set_intellihide_mode('FOCUSED_WINDOW');
        s.set_show_show_apps_button(false); s.set_extend_height(true); bdr.enable_expansion = false;
        assert(vis.selected === 1 && !top.sensitive && !mg.sensitive && !s.show_border(), 'combo foc & appearance gating');
        s.set_show_border(true); assert(bdr.enable_expansion, 'show-border->expander');
        const pairs = [['border_color_rgba', '#2ec27e'], ['dock_fixed', true], ['pressure_threshold', 250],
            ['click_action', 'focus-minimize-or-cycle'], ['scroll_action', 'none'], ['drag_hover_raise', false],
            ['multi_window_dots', false]];
        for (const [m, v] of pairs) s[`set_${m}`](v);
        reset_btn.emit('clicked');
        for (const [m] of pairs) assert(ext_settings.get_user_value(m.replace(/_/g, '-')) === null, `Reset ${m}`);
        for (const [obj, sig] of signals) obj.disconnect(sig);
    } catch (e) { if (String(e).includes('Verification failed')) throw e; }
}
const { tmp_dir, dst_xml, ext_settings, mem_backend, settings: s } = prepare_test_environment();
for (const fn of [verify_suite_color_sync, verify_settings_and_dots, verify_dock_geometry, verify_intellihide_geometry,
    verify_intellihide_tracker]) fn(s, ext_settings, tmp_dir, mem_backend);
await verify_gtk_pages(ext_settings, s); s.destroy();
for (const p of [dst_xml.get_path(), GLib.build_filenamev([tmp_dir, 'gschemas.compiled']), tmp_dir])
    Gio.File.new_for_path(p).delete(null);
print('OK: the headless behavioural suite passed.');
