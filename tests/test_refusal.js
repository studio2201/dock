// SPDX-License-Identifier: GPL-3.0-or-later
// Architectural lint and refusal assertions: the shape ladder must hold.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import { resolve_click_behavior, segmented_dot_count } from '../core/ui/dock_style.js';
import { sync_geometry_across_suite } from '../shell/ui/settings/color.js';
const DECODER = new TextDecoder('utf-8');
const REPO_ROOT = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_path();
const BANNED_STEMS = new Set(['util',
    'utils', 'lib', 'helper', 'helpers', 'common', 'misc', 'shared', 'base', 'core', 'types', 'mod']);
const CODE_ROOTS = ['core', 'shell'].map((name) => GLib.build_filenamev([REPO_ROOT, name]));
const is_code = (file) => CODE_ROOTS.some((root) => file.startsWith(root + '/'));

function assert(cond, msg) {
    if (!cond) throw new Error(`Verification failed: ${msg}`);
}

function read_text(path) {
    const [ok, bytes] = GLib.file_get_contents(path);
    assert(ok, `failed to read ${path}`);
    return DECODER.decode(bytes);
}

function walk_repo(dir_path, js_files, dirs) {
    dirs.push(dir_path);
    const enumerator = Gio.File.new_for_path(dir_path).enumerate_children('standard::name,standard::type',
        Gio.FileQueryInfoFlags.NONE, null);
    for (let info; (info = enumerator.next_file(null)) !== null;) {
        const name = info.get_name();
        if (name.startsWith('.') || name === 'dist' || name === 'target') continue;
        const full = GLib.build_filenamev([dir_path, name]);
        if (info.get_file_type() === Gio.FileType.DIRECTORY) walk_repo(full, js_files, dirs);
        else if (name.endsWith('.js')) js_files.push(full);
    }
    enumerator.close(null);
}

function verify_page_rules_and_lint(js_files, dirs) {
    assert(js_files.length <= 32, `expected at most 32 .js pages, found ${js_files.length}`);
    const legacy = ['imports.gi',
        'imports.ui', 'imports.misc', 'ExtensionUtils', 'Meta.LaterType', 'Clutter.Container', 'add_actor', 'remove_actor'];
    for (const file of js_files) {
        const content = read_text(file);
        const lines = content.endsWith('\n') ? content.slice(0, -1).split('\n') : content.split('\n');
        assert(lines.length >= 16 && lines.length <= 256, `Page Rule violation: ${file} has ${lines.length} lines (16..=256)`);
        assert(lines[0] === '// SPDX-License-Identifier: GPL-3.0-or-later', `Missing SPDX header in ${file}`);
        assert(lines[1].startsWith('// ') && lines[1].length >= 12, `Missing concise module description on line 2 of ${file}`);
        if (is_code(file)) for (const sym of legacy) assert(!content.includes(sym),
            `Forbidden legacy symbol '${sym}' in ${file}`);
        for (let idx = 0; idx < lines.length; idx += 1) {
            const raw = lines[idx], ln = idx + 1, code = raw.split('//')[0];
            assert(raw.length <= 128, `Line ${ln} of ${file} exceeds 128 chars (${raw.length})`);
            if (!is_code(file)) continue;
            assert(!code.trimStart().startsWith('var ') &&
                !code.includes(' var ') && !code.includes('(var '), `Forbidden var in ${file}:${ln}`);
            for (let i = 0; i < code.length - 1; i += 1) {
                const prev = i > 0 ? code[i - 1] : '';
                const prev_eq = prev === '=' || prev === '!' || prev === '<' || prev === '>';
                const next_eq = i + 2 < code.length && code[i + 2] === '=';
                assert(!(code[i] === '=' && code[i + 1] === '=' && !prev_eq && !next_eq), `Loose == in ${file}:${ln}`);
                assert(!(code[i] === '!' && code[i + 1] === '=' && !next_eq), `Loose != in ${file}:${ln}`);
            }
        }
    }
    for (const dir_path of dirs) {
        const enumerator = Gio.File.new_for_path(dir_path).enumerate_children('standard::name',
            Gio.FileQueryInfoFlags.NONE, null);
        const visible = [];
        for (let info; (info = enumerator.next_file(null)) !== null;) {
            const name = info.get_name();
            if (!name.startsWith('.') && name !== 'dist' && name !== 'target') visible.push(name);
        }
        enumerator.close(null);
        assert(visible.length <= 8, `Directory density violation: ${dir_path} has ${visible.length} visible entries (max 8)`);
        for (const name of visible) {
            if (dir_path === REPO_ROOT && name === 'core') continue;
            const stem = (name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : name).toLowerCase();
            assert(!BANNED_STEMS.has(stem), `Banned generic name '${name}' in ${dir_path}`);
        }
    }
}

function verify_process_boundaries() {
    const shared = [
        'shell/prefs.js',
        'shell/dock/intellihide.js',
        'core/ui/dock_style.js',
        'shell/ui/settings/gsettings.js',
        'shell/ui/settings/color.js',
        'shell/ui/settings/prefs_pages.js',
        'shell/ui/settings/clicks_page.js',
        'shell/ui/settings/behavior_page.js',
        'shell/ui/settings/appearance_page.js',
    ];
    const compositor_only = ['gi://Meta', 'gi://Clutter', 'gi://St', 'gi://Shell', 'resource:///org/gnome/shell/'];
    for (const rel of shared) {
        for (const raw of read_text(GLib.build_filenamev([REPO_ROOT, rel])).split('\n')) {
            const trimmed = raw.trimStart();
            if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
            for (const sym of compositor_only) assert(!raw.includes(sym),
                `Process-boundary violation: ${rel} imports '${sym}'`);
        }
    }
}

function verify_boundaries_and_invariants() {
    verify_process_boundaries();
    const check_files = [
        'shell/extension.js', 'shell/prefs.js', 'shell/ui/settings/prefs_pages.js',
        'shell/ui/settings/clicks_page.js', 'shell/ui/settings/behavior_page.js',
        'shell/ui/settings/appearance_page.js', 'shell/dock/dock_manager.js',
        'shell/dock/dock_container.js', 'shell/dock/dock_layout.js', 'shell/dock/intellihide.js',
        'shell/dock/edge_pressure.js', 'shell/dock/app_actions.js', 'shell/dock/quick_menu.js',
        'shell/dock/extras/dock_dnd.js', 'shell/ui/stylesheet.css', 'metadata.json',
        'shell/schemas/org.gnome.shell.extensions.reef.gschema.xml',
    ];
    const combined = check_files.map((rel) => read_text(GLib.build_filenamev([REPO_ROOT, rel]))).join('\n');
    const reqs = [
        'export default class ReefExtension extends Extension', 'this.manager.destroy()',
        'fillPreferencesWindow(window)', 'Adw.PreferencesPage', 'close-request',
        'Reef Settings & About…', 'openPreferences', 'Star Reef on GitHub',
        'Tuition, Not Coffee — Help send my daughter to college',
        'https://ubermetroid.github.io/tuition-not-coffee',
        'Derived from Dash to Dock', 'ubuntu-dock@ubuntu.com', 'dash-to-dock@micxgx.gmail.com',
        '[reef] autohide-delay', '[reef] intellihide-coalesce', 'extension-state-changed',
        'is_shared_monitor_edge', 'PressureBarrier', 'Meta.Barrier', 'ALL_WINDOWS',
        'FOCUSED_WINDOW', 'MAXIMIZED_ONLY', '"51"', '"settings-schema": "org.gnome.shell.extensions.reef"',
        'name="dock-position"', 'name="intellihide-mode"', 'name="border-color-rgba"', 'name="dock-margin"',
        'name="drag-hover-raise"', 'name="multi-window-dots"', 'focus-minimize-or-cycle',
        "'rgb(255,0,0)'", 'Gruvbox Amber', 'Kelp Emerald', 'Ocean Cyan', 'Coral Red',
        'v1.8.0', 'match_preset(', 'Screen Edge &amp; Intelligent Auto-Hide',
        '"name": "Studio 2201: Reef (Dock & Panel)"', 'Sync Color Across Suite', 'sync_color_across_suite',
        'Sync Border Geometry', 'sync_geometry_across_suite',
        'Support &amp; Community', 'Adw.ActionRow({ title: gesture, subtitle: desc })',
        'this.unload_theme()', 'load_stylesheet(file)', 'sizer.clear_constraints()', 'dash._reef_sizer_bound',
        '.reef-dock-container #dash .dash-item-container .overview-tile', 'reef-icon-tiles',
        'name="show-icon-background"', 'Show App Icon Background Tiles', 'Floating Screen-Edge Margin (px)',
        'dash._background.style = Style.build_dock_background_css',
        'build_running_dot_css(', 'dot_css_for_accent(', 'segmented_dot_count(', 'resolve_click_behavior(',
        'sync_dot(', 'center_base_icon(', 'DockDragHoverController', 'DND.addDragMonitor',
        'DND.DragMotionResult.CONTINUE', 'removeDragMonitor', '[reef] drag-hover-raise', "icon.connect('destroy'",
        'const inner_w = (bx_w + sa_w) > 0',
        'this._slide_target_shown', 'this.actor.hide()', '_queueUpdateRegions()',
        'GLib.SOURCE_CONTINUE', 'Clutter.ScrollDirection.SMOOTH', 'state.syncing',
    ];
    for (const req of reqs) assert(combined.includes(req), `Missing invariant: ${req}`);
    assert(!combined.includes('fixed_width_set') && !combined.includes('fixed_height_set') &&
        !combined.includes('is_destroyed'), 'No nonexistent Clutter methods');
    assert(!combined.includes('shiftToState') && !combined.includes('dash.iconSize = 0'), 'No pre-51/broken dash shims');
    assert(!combined.includes('sourceActor = anchor'), 'Never mutate PopupMenu.sourceActor');
    assert(!combined.includes('fav_obj.getFavoriteMap.bind'), 'No .bind() singleton chain leak');
    assert(!combined.includes('Rust installer') && !combined.includes('cargo install'), 'No Rust CLI reference');
    for (const rel of ['shell/ui/settings/prefs_pages.js', 'shell/ui/settings/clicks_page.js']) {
        const text = read_text(GLib.build_filenamev([REPO_ROOT, rel]));
        assert(!/new Gtk\.Label\(\{[^}]*&amp;/s.test(text), `Gtk.Label in ${rel} must not contain raw &amp;`);
    }
    const prefs_entry = read_text(GLib.build_filenamev([REPO_ROOT, 'shell/prefs.js']));
    for (const page_module of [
        './ui/settings/behavior_page.js', './ui/settings/appearance_page.js',
        './ui/settings/clicks_page.js', './ui/settings/prefs_pages.js',
    ]) {
        assert(prefs_entry.includes(page_module), `shell/prefs.js must import ${page_module}`);
    }
}


function verify_installed_layout() {
    const dist = GLib.build_filenamev([REPO_ROOT, 'dist']);
    if (!Gio.File.new_for_path(dist).query_exists(null)) return;
    const pattern = /(?:from|import\()\s*['"](\.[^'"]+)['"]/g;
    const stack = [dist];
    while (stack.length > 0) {
        const dir = stack.pop();
        const enumerator = Gio.File.new_for_path(dir).enumerate_children(
            'standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
        for (let info; (info = enumerator.next_file(null)) !== null;) {
            const name = info.get_name();
            if (name.startsWith('.')) continue;
            const full = GLib.build_filenamev([dir, name]);
            if (info.get_file_type() === Gio.FileType.DIRECTORY) {
                stack.push(full);
                continue;
            }
            if (!name.endsWith('.js')) continue;
            for (const match of read_text(full).matchAll(pattern)) {
                const target = Gio.File.new_for_path(full).get_parent().resolve_relative_path(match[1]);
                assert(target.query_exists(null),
                    'the installed layout does not resolve ' + match[1] + ' from ' + name);
            }
        }
        enumerator.close(null);
    }
}

function verify_upgrade_contracts() {
    const w1 = { get_id: () => 1 }, w2 = { get_id: () => 2 };
    assert(resolve_click_behavior('focus-minimize-or-cycle', null, w1).type === 'launch', 'null wins launch');
    assert(resolve_click_behavior('focus-minimize-or-cycle', [w1], w1).type === 'minimize', 'single win minimize');
    assert(resolve_click_behavior('focus-minimize-or-cycle', [w1, w2], w1).window === w2, 'multi win cycle');
    assert(segmented_dot_count(null) === 0 && segmented_dot_count(-1) === 0 && segmented_dot_count(99) === 4, 'dot clamp');
    assert(sync_geometry_across_suite(2, 16, '/nonexistent/reef/test/dir') === 0, 'geometry sync missing dir');
}

const js_files = [], dirs = [];
walk_repo(REPO_ROOT, js_files, dirs);
verify_page_rules_and_lint(js_files, dirs);
verify_boundaries_and_invariants();
verify_upgrade_contracts();
verify_installed_layout();
print(`OK: verified ${js_files.length} JS pages across ${dirs.length} directories against the shape ladder.`);
