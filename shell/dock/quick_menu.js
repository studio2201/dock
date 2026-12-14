// SPDX-License-Identifier: GPL-3.0-or-later
// Right-click quick context menu for Reef auto-hide, panel mode, and settings access.

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { safe_disconnect } from '../../core/ui/dock_style.js';

export const POPUP_SIDE = St.Side.BOTTOM;

export class DockQuickMenu {
    constructor(dock_container, settings, extension) {
        this.dock = dock_container;
        this.settings = settings;
        this.extension = extension;
        this._bg_signals = [];
        this._context_menu = null;
        this._menu_manager = null;
        this._bind();
    }

    _bind() {
        const btn = this.dock.dash?._showAppsIcon?.toggleButton;
        const bg = this.dock.dash?._background;
        const target = bg ?? btn ?? this.dock.actor;
        if (!target) return;
        this._menu_manager = new PopupMenu.PopupMenuManager(target);
        this._context_menu = new PopupMenu.PopupMenu(target, 0.5, POPUP_SIDE);
        Main.uiGroup.add_child(this._context_menu.actor);
        this._context_menu.actor.hide();
        this._menu_manager.addMenu(this._context_menu);
        this._bg_signals.push([
            this._context_menu,
            this._context_menu.connect('open-state-changed', (_m, open) => {
                if (!open) {
                    if (this.dock._edge_revealed || this.dock.is_pointer_inside()) this.dock.pressure?.schedule_hide_check();
                    else this.dock.sync_visibility();
                }
            }),
        ]);

        const handler = (actor, event) => {
            if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                this.open(actor);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        };
        if (btn) this._bg_signals.push([btn, btn.connect('button-press-event', handler)]);
        if (bg) {
            bg.reactive = true;
            this._bg_signals.push([bg, bg.connect('button-press-event', handler)]);
        }
    }

    is_open() {
        return Boolean(this._context_menu?.isOpen);
    }

    open(anchor = null) {
        if (!this._context_menu) return;
        const pos_actor = anchor ?? (this.dock.dash?._showAppsIcon?.visible
            ? this.dock.dash._showAppsIcon.toggleButton
            : (this.dock.dash?._background ?? this.dock.actor));
        this._context_menu.removeAll();

        const ah_item = new PopupMenu.PopupSwitchMenuItem(_('Intelligent Auto-Hide'), !this.settings.dock_fixed());
        ah_item.connect('toggled', (_item, state) => {
            this._context_menu.close({ animate: true });
            this.settings.set_dock_fixed(!state);
        });
        this._context_menu.addMenuItem(ah_item);

        const ext_item = new PopupMenu.PopupSwitchMenuItem(
            _('Extend to Screen Edges (Panel Mode)'),
            this.settings.extend_height(),
        );
        ext_item.connect('toggled', (_item, state) => {
            this._context_menu.close({ animate: true });
            this.settings.set_extend_height(state);
        });
        this._context_menu.addMenuItem(ext_item);
        this._context_menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const prefs_item = new PopupMenu.PopupMenuItem(_('Reef Settings & About…'));
        prefs_item.connect('activate', () => {
            this._context_menu.close({ animate: true });
            this.extension.openPreferences();
        });
        this._context_menu.addMenuItem(prefs_item);
        this._context_menu.open({ animate: true });
        if (pos_actor) this._context_menu._boxPointer.setPosition(pos_actor, 0.5);
    }

    destroy() {
        for (const [actor, sig] of this._bg_signals) safe_disconnect(actor, sig);
        this._bg_signals.length = 0;
        this._context_menu?.destroy();
        this._context_menu = null;
        this._menu_manager = null;
        this.dock = null;
        this.settings = null;
        this.extension = null;
    }
}
