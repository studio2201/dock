<p align="center">
  <img src="brand/icon-160.png" width="128" height="128" alt="Reef Icon" />
</p>

# Reef

[![CI & EGO Bundle Verification](https://github.com/studio2201/reef/actions/workflows/ci.yml/badge.svg)](https://github.com/studio2201/reef/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/studio2201/reef)](https://github.com/studio2201/reef/releases/latest)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Star on GitHub](https://img.shields.io/github/stars/studio2201/reef?style=social)](https://github.com/studio2201/reef)

**Reef** (`reef@studio2201.github.io`) is a fast, Wayland-native intelligent dock extension for **GNOME Shell 51**. It turns GNOME's Overview Dash into a responsive screen-edge dock with **Wayland pressure barriers**, **Kelp-friendly window-dodge intellihide**, **mouse-wheel window & workspace cycling**, **floating pill or full-edge panel styling**, and a **4-tab Libadwaita Settings & About dialog**.

Derived from [Dash to Dock](https://github.com/ubuntu/dash-to-dock) (`micheleg/dash-to-dock` / `ubuntu/dash-to-dock`) — stripped of ~85% of legacy Ubuntu Unity and GNOME 3 bloat, and engineered under the same strict [`AGENTS.md`](AGENTS.md) Page Rule and EGO standards as [**Kelp**](https://github.com/studio2201/kelp). Official project artwork is archived in [`brand/`](shell/brand/) (`icon-512.png`, `icon-256.png`, `icon-160.png`, `favicon-64.png`).

> 🌐 [**Project Website (`studio2201.github.io/reef`)**](https://studio2201.github.io/reef/) · 🧪 [**Studio 2201 Lab (`studio2201.com/lab`)**](https://studio2201.com/lab) · ⭐ [**Star studio2201/reef on GitHub**](https://github.com/studio2201/reef)

---

## Designed to Pair with Kelp (and Standalone GNOME)

| Feature | Default | Why It Matters |
| :--- | :--- | :--- |
| **Kelp-Friendly Intellihide (`ALL_WINDOWS`)** | **Active** | Stays visible on an empty desktop and automatically slides away whenever *any* window on the active workspace overlaps the dock — so Reef never pops up over unfocused tiled columns in **Kelp Seahorse** (`1 → 1/2 → 1/3`) or **Octopus** (`2D Grid`) modes. |
| **Wayland Edge Pressure Reveal** | **`100 px`** | Push your pointer against the bottom screen edge to smoothly slide the hidden dock into view over tiled or maximized windows. |
| **Unified Visual Language** | **`2 px` border · `6 px` margin** | Matches Kelp out of the box with a `2 px` Coral Red border (`rgb(255,0,0)`), configurable `0–24 px` floating screen-edge gap (default `6 px`), `16 px` pill radius, `80%` dark/light adaptive opacity, accent-colored running indicators (`6 px` dot for 1 window, `14×6 px` capsule for 2+ windows), and the same 4 quick color presets (*Gruvbox Amber*, *Kelp Emerald*, *Ocean Cyan*, *Coral Red*). |
| **Scroll-Wheel Window Cycling** | **`cycle-windows`** | Scroll up or down over any running application icon in the dock to cycle through its open windows on the fly (or switch workspaces). |
| **Right-Click Quick Menu** | **Built-in** | Right-click the dock background or the **Show Apps** button to toggle **Intelligent Auto-Hide**, toggle **Panel Mode**, or open **Reef Settings & About…**. |

---

## Quick Install

Download `reef@studio2201.github.io.shell-extension.zip` from [**GitHub Releases (`v1.7.3`)**](https://github.com/studio2201/reef/releases/latest):

```bash
gnome-extensions install --force reef@studio2201.github.io.shell-extension.zip
gnome-extensions enable reef@studio2201.github.io
```

Open the 4-tab Libadwaita Preferences window anytime by right-clicking the dock and choosing **Reef Settings & About…**, or by running:

```bash
gnome-extensions prefs reef@studio2201.github.io
```

---

## 4-Tab Libadwaita Settings & About Window

| Tab | Controls Included |
| :--- | :--- |
| **1. Dock & Behavior** | Fixed Dock vs. Intelligent Auto-Hide, Intellihide Dodge Mode (`All Windows — Kelp Friendly`, `Focused Application Windows Only`, `Maximized & Fullscreen Windows Only`), Edge Pressure toggle & threshold (`20–500 px`), Fullscreen Reveal toggle, Extend to Screen Edges (`Panel Mode`), Multi-Monitor toggle, and **Reset to Reef Defaults**. |
| **2. Icons & Appearance** | Max Icon Size (`24–64 px`), Show Apps Button visibility & start/end placement, Pinned Favorites toggle, Running Unpinned Apps toggle, Workspace Isolation toggle, App Icon Background Tiles toggle, Background Opacity (`0–100%`), Accent Border toggle, Border Width (`0–8 px`), Corner Radius (`0–32 px`), Floating Screen-Edge Margin (`0–24 px`), Custom RGBA Color Picker, **Quick Color Presets** (*Gruvbox Amber*, *Kelp Emerald*, *Ocean Cyan*, *Coral Red*), and **Sync Color Across Suite** (`Sync Suite Color`). |
| **3. Clicks & Scroll** | Left-Click Action (`Focus or Cycle Windows`, `Focus or Minimize`, `Launch New Window`), Middle-Click Action (`Launch New Window`, `Minimize`, `Quit Application`), Scroll Wheel Action (`Cycle Application Windows`, `Switch Active Workspace`, `Disabled`), and Quick Interaction Reference. |
| **4. About & Support** | Release version (`v1.7.3`), `GPL-3.0-or-later` license & Dash to Dock attribution, **Star Reef on GitHub**, **Tuition, Not Coffee — Help send my daughter to college**, **Project Website**, and **Report an Issue**. |

---

## Multi-Distro & `systemd` Integration

Reef works out of the box across **GNOME Shell 51** on **Fedora, Debian, Ubuntu, Arch Linux, openSUSE, and NixOS**:

- **Zero-Polling & Idle-Coalesced Compositor Path**: Uses event-driven single-shot dwell timers (`[reef] autohide-delay`), idle-coalesced window tracking (`[reef] intellihide-coalesce`), and shared-interior-edge `Meta.Barrier` suppression for multi-monitor Wayland setups.
- **`systemd-logind` Lock & Suspend Lifecycle**: Cleanly tears down all `Meta.Barrier` / `PressureBarrier` instances, workspace struts, chrome actors, and named `GLib` timers on screen lock (`unlock-dialog`) or suspend, and restores GNOME's native Overview Dash on disable.
- **Ubuntu Dock & Dash to Dock Safe Coexistence**: Automatically detects `ubuntu-dock@ubuntu.com` and `dash-to-dock@micxgx.gmail.com` via `Main.extensionManager` (including live `extension-state-changed` transitions) so Overview Dash visibility is never corrupted.
- **Universal Packaging Support (`.rpm`, `.deb`, `pacman`, Flatpak, Snap, AppImage)**: Uses `Shell.AppSystem.get_default()` and `Shell.WindowTracker` rather than hardcoded `/usr/share/applications` paths.
- **Zero Subprocesses or Telemetry**: Never spawns external processes (`GLib.spawn_*` / `Gio.Subprocess`) or makes network calls.

---

## Verification & Development

Reef enforces strict architectural invariants (`16..=256` lines per `.js` file, `<= 200` chars per line, `<= 8` visible entries per directory, zero banned filenames, and strict process-boundary separation between `prefs.js` and compositor modules) verified by `tests/verify.js`:

```bash
xmllint --noout extension/schemas/*.xml
glib-compile-schemas --strict --dry-run extension/schemas
gjs -m tests/verify.js
gnome-extensions pack extension --force --out-dir=dist \
  --schema=schemas/org.gnome.shell.extensions.reef.gschema.xml \
  --extra-source=dock --extra-source=ui
pipx run shexli dist/reef@studio2201.github.io.shell-extension.zip
```

---

## Links

- 🌐 **Project Website**: [**studio2201.github.io/reef**](https://studio2201.github.io/reef/)
- 🧪 **Studio 2201 Lab**: [**studio2201.com/lab**](https://studio2201.com/lab)
- ⭐ **Star on GitHub**: [**github.com/studio2201/reef**](https://github.com/studio2201/reef)

---

## License & Attribution

Released under the [GNU General Public License v3.0 or later](LICENSE) (`GPL-3.0-or-later`).

Derived from [Dash to Dock](https://github.com/micheleg/dash-to-dock) / [Ubuntu Dock](https://github.com/ubuntu/dash-to-dock) (`GPL-2.0-or-later`), Copyright (C) Michele Gaio `<micxgx@gmail.com>`, Canonical Ltd. / Marco Trevisan, and Dash to Dock contributors. Redistributed under `GPL-3.0-or-later` pursuant to Section 9 of GPLv2.
