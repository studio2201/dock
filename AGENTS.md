# AGENTS.md — Dock Architectural Invariants & Engineering Standards

## 1. Global Engineering Philosophy

Dock (`dock@studio2201.github.io`) is built on four uncompromising engineering pillars:

1. **Linus Torvalds' "Good Taste"**: Eliminate special-case branching through clean data representation (immutable frozen enums, pure rectangle overlap predicates, and unified horizontal/vertical dock axis transforms).
2. **UNIX Philosophy**: Each module ("page") does one thing well, composes cleanly via explicit imports, and avoids hidden global state.
3. **NASA JPL Power-of-10 Safety Rules**:
   - All window-list and actor scans (`intellihide.js`, `app_actions.js`) enforce an explicit upper iteration bound (`MAX_TRACKED_WINDOWS = 128`).
   - Zero dynamic code evaluation (`eval`, `Function`) and zero synchronous subprocess or blocking disk I/O in the compositor.
   - All `GLib.timeout_add` sources are deterministically named via `GLib.Source.set_name_by_id` and removed on teardown.
4. **OWASP Zero-Trust & Multi-Distro Security**:
   - Zero shell subprocesses (`GLib.spawn_*`, `Gio.Subprocess`) or `systemctl`/`pkexec` calls; integrates natively with `systemd-logind` lock/suspend via `"session-modes": ["user"]` and Mutter compositor signals across Fedora, Debian, Ubuntu, Arch, openSUSE, and NixOS.
   - All CSS color inputs (`shell/ui/settings/color.js`) are clamped and sanitized before style generation.

---

## 2. The Page Rule & Directory Density (Enforced by `tests/test_refusal.js`)

- **File Line Bounds**: Every `.js` source file in the repository (`core/`, `shell/`, `tests/`) **must** be between **16 and 256 lines** (`16..=256`), and every line **must** be at most **128 characters** (`<= 128`).
- **Directory Density**: Every directory in the repository (`root`, `core/`, `shell/`, `tests/`, and all subdirectories) **must** contain **at most 8 visible entries** (`<= 8`).
- **Banned Generic Names**: Generic grab-bag names (`util`, `utils`, `lib`, `helper`, `helpers`, `common`, `misc`, `shared`, `base`, `core`, `types`, `mod`) are strictly forbidden, the single exception being the repository-root `core/` domain tree that the openOODA anatomy mandates.
- **2-Line SPDX + Concise Module Header**:
   - Line 1 of every `.js` file must be `// SPDX-License-Identifier: GPL-3.0-or-later`.
   - Line 2 of every `.js` file must be a concise single-line module description (`// <Concise module description>`).

---

## 3. Process-Boundary & GNOME Shell / EGO Lifecycle Invariants (`tests/test_refusal.js`)

- **ES2022 Strictness**: Zero `var` declarations (`const`/`let` only) and zero loose equality operators (`===`/`!==` only).
- **Process Boundary Separation**: `shell/prefs.js` runs in the GTK4 `gnome-extensions-app` process. Neither `prefs.js` nor any module in its import chain (`shell/dock/intellihide.js`, `core/ui/dock_style.js`, `shell/ui/settings/gsettings.js`, `shell/ui/settings/color.js`, `shell/ui/settings/prefs_pages.js`, `shell/ui/settings/clicks_page.js`, `shell/ui/settings/behavior_page.js`, `shell/ui/settings/appearance_page.js`) may import compositor-only typelibs (`gi://Meta`, `gi://Clutter`, `gi://St`, `gi://Shell`, `resource:///org/gnome/shell/*`).
- **Deterministic EGO Teardown**: `shell/extension.js` performs zero top-level work at import time and deterministically cleans up all `Meta.Barrier` / `PressureBarrier` instances, chrome actors, struts, named `GLib` timers, and signals while restoring `Main.overview.dash` on `disable()`.

---

## 4. Functional Page Map

### Verification & Test Suite (`tests/` — 2 pages)
- [`tests/test_refusal.js`](tests/test_refusal.js): Zero-dependency GJS architectural lint, Page Rule (`16..=256` lines, `<= 8` entries/dir), process-boundary check, and invariant audit (`gjs -m tests/test_refusal.js`).
- [`tests/test_functional.js`](tests/test_functional.js): Headless behavioral test suite over the dock, settings and color helpers, with the GTK4/Libadwaita Preferences inspection (`gjs -m tests/test_functional.js`).

### GNOME Shell Extension (`shell/` + `core/` — 16 JS pages across 2 domain trees; 18 total with `tests/`)
- **Root Entrypoints**:
  - [`shell/extension.js`](shell/extension.js): `DockExtension extends Extension` EGO lifecycle entrypoint.
  - [`shell/prefs.js`](shell/prefs.js): `DockPreferences extends ExtensionPreferences` 3-tab GTK4 / Libadwaita preferences UI.
- **Dock Engine (`shell/dock/` — 7 pages)**:
  - [`dock_manager.js`](shell/dock/dock_manager.js): Multi-monitor dock lifecycle coordinator, overview dash restoration, and Ubuntu Dock / Dash to Dock safe coexistence.
  - [`dock_container.js`](shell/dock/dock_container.js): Screen-edge dock chrome actor (`St.BoxLayout` + native `Dash.Dash`), workspace strut management, visibility state machine, and slide animations.
  - [`dock_layout.js`](shell/dock/dock_layout.js): Dash layout, filtered redisplay, sizer bind constraints, and static box placement.
  - [`intellihide.js`](shell/dock/intellihide.js): Pure window-dodge overlap evaluator (`ALL_WINDOWS`, `FOCUSED_WINDOW`, `MAXIMIZED_ONLY`) and active-workspace geometry tracker.
  - [`edge_pressure.js`](shell/dock/edge_pressure.js): Wayland `Meta.Barrier` + `LayoutManager.PressureBarrier` edge reveal and named auto-hide dwell timer.
  - [`app_actions.js`](shell/dock/app_actions.js): Left-click focus/cycle/minimize, middle-click launch/minimize/quit, and scroll-wheel window/workspace cycling.
  - [`quick_menu.js`](shell/dock/quick_menu.js): Right-click quick context menu for Intelligent Auto-Hide, Panel Mode, and Settings access.
- **UI, Styling & Settings (`core/ui/` + `shell/ui/` — 7 JS pages + stylesheet)**:
  - [`dock_style.js`](core/ui/dock_style.js), [`stylesheet.css`](shell/ui/stylesheet.css)
  - `settings/`: [`color.js`](shell/ui/settings/color.js), [`gsettings.js`](shell/ui/settings/gsettings.js), [`prefs_pages.js`](shell/ui/settings/prefs_pages.js), [`clicks_page.js`](shell/ui/settings/clicks_page.js), [`behavior_page.js`](shell/ui/settings/behavior_page.js), [`appearance_page.js`](shell/ui/settings/appearance_page.js)
    - [`prefs_pages.js`](shell/ui/settings/prefs_pages.js): shared Libadwaita row builders, border color presets, and the About & Support page.
    - [`clicks_page.js`](shell/ui/settings/clicks_page.js): Mouse Actions preferences group (left-click, middle-click, and scroll wheel combos).
    - [`behavior_page.js`](shell/ui/settings/behavior_page.js): Behavior page (unified Dock Visibility selector, edge pressure, layout, Mouse Actions, and Reset).
    - [`appearance_page.js`](shell/ui/settings/appearance_page.js): Appearance page (icons, collapsed Icon Visibility, floating margin, and Accent Border expander with unified Suite sync).
