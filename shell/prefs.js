// SPDX-License-Identifier: GPL-3.0-or-later
// 3-tab GTK4 / Libadwaita preferences UI for Dock behavior, appearance, and about.

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { build_appearance_page } from './ui/settings/appearance_page.js';
import { build_behavior_page } from './ui/settings/behavior_page.js';
import { ExtensionSettings } from './ui/settings/gsettings.js';
import { build_about_page } from './ui/settings/prefs_pages.js';

export default class DockPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const ext_settings = this.getSettings();
        const settings = new ExtensionSettings(ext_settings);
        const signals = [];
        window.set_default_size(760, 680);
        window.add(build_behavior_page(ext_settings, settings, signals));
        window.add(build_appearance_page(ext_settings, settings, signals));
        window.add(build_about_page(this.metadata?.['version-name']));
        let cleaned = false;
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            for (const [obj, sig] of signals) obj.disconnect(sig);
            signals.length = 0;
            settings.destroy();
        };
        window.connect('close-request', () => {
            cleanup();
            return false;
        });
        window.connect('destroy', cleanup);
    }
}
