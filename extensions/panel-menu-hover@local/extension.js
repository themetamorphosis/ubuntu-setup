import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import {Ornament, PopupMenu} from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {NotificationSplit} from './notifications.js';

const ACTIVE_CHECK_MS = 40;
const OPEN_DELAY_US = 120_000;
const CLOSE_DELAY_US = 240_000;
const APPLE_MENU_ROLE = 'appmenu@ChathurangaBW.github.io-0';
const APPLE_MENU_NUDGE_PX = 10;
const MOUSE_BUTTONS = Clutter.ModifierType.BUTTON1_MASK |
    Clutter.ModifierType.BUTTON2_MASK | Clutter.ModifierType.BUTTON3_MASK;

function containsPoint(actor, x, y) {
    if (!actor?.mapped || !actor.has_allocation())
        return false;

    const [left, top] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return x >= left && x < left + width && y >= top && y < top + height;
}

// Tray app menus reserve a check mark column even when nothing can be checked,
// which indents them further than the other top bar menus.
function alignTrayMenu(menu) {
    const isTray = Object.entries(Main.panel.statusArea).some(([role, button]) =>
        role.startsWith('appindicator-') && button.menu === menu);
    if (!isTray)
        return;

    const items = menu._getMenuItems();
    if (items.some(item => item._ornament === Ornament.CHECK ||
        item._ornament === Ornament.DOT || item._ornament === Ornament.NO_DOT))
        return;

    for (const item of items) {
        if (item._ornament === Ornament.NONE)
            item.setOrnament(Ornament.HIDDEN);
    }
}

export default class PanelMenuHover extends Extension {
    enable() {
        this._hovered = null;
        this._openAfter = 0;
        this._closeAfter = 0;
        this._hoverMenu = null;
        this._hoverMenuCloseId = 0;
        this._appleActor = null;
        this._notifications = new NotificationSplit();
        this._notifications.enable();
        this._enableRightHover();
        this._scheduleCheck(ACTIVE_CHECK_MS);
        this._panelEnterId = Main.panel.connect('enter-event', () => {
            this._scheduleCheck(0);
            return Clutter.EVENT_PROPAGATE;
        });
        this._panelDestroyId = Main.panel.connect('destroy', () => {
            this._panelDestroyId = 0;
            this._panelEnterId = 0;
            this._stopTimer();
            this._trackHoverMenu(null);
        });
    }

    _scheduleCheck(delay) {
        this._stopTimer();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._timer = 0;
            const pointer = global.get_pointer();
            this._update(pointer);
            const [x, y] = pointer;
            // The panel enter handlers restart checks immediately. During a
            // menu grab, keep tracking the pointer until the popup closes.
            if (this._hoverMenu || Main.panel.menuManager.activeMenu ||
                containsPoint(Main.panel, x, y))
                this._scheduleCheck(ACTIVE_CHECK_MS);
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopTimer() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
    }

    disable() {
        this._disableRightHover();
        this._stopTimer();
        if (this._panelEnterId) {
            Main.panel.disconnect(this._panelEnterId);
            this._panelEnterId = 0;
        }
        if (this._panelDestroyId) {
            Main.panel.disconnect(this._panelDestroyId);
            this._panelDestroyId = 0;
        }
        this._restoreAppleMenu();
        const menu = this._hoverMenu;
        this._trackHoverMenu(null);
        if (menu?.isOpen)
            menu.close(PopupAnimation.NONE);
        this._hovered = null;
        this._notifications.disable();
        this._notifications = null;
    }

    // The logo button sits so close to the screen edge that GNOME pushes its
    // dropdown to the right. Line its left edge up with the button instead.
    _alignAppleMenu() {
        const menu = Main.panel.statusArea[APPLE_MENU_ROLE]?.menu;
        const actor = menu?.actor;
        if (!actor || actor === this._appleActor)
            return;

        this._restoreAppleMenu();
        const reposition = actor._reposition;
        actor._reposition = function (box) {
            reposition.call(this, box);
            if (this._arrowSide !== St.Side.TOP ||
                this.text_direction === Clutter.TextDirection.RTL)
                return;

            const [buttonX] = menu.sourceActor.get_transformed_position();
            const inset = menu.box.get_theme_node().get_margin(St.Side.LEFT);
            const [ok, x] = this.get_parent().transform_stage_point(
                buttonX - inset + APPLE_MENU_NUDGE_PX, 0);
            if (ok)
                box.set_origin(Math.floor(x), box.y1);
        };
        this._appleActor = actor;
        this._appleDestroyId = actor.connect('destroy', () => (this._appleActor = null));
        actor.queue_relayout();
    }

    _restoreAppleMenu() {
        if (!this._appleActor)
            return;

        this._appleActor.disconnect(this._appleDestroyId);
        delete this._appleActor._reposition;
        this._appleActor.queue_relayout();
        this._appleActor = null;
    }

    _menuAt(x, y) {
        if (!containsPoint(Main.panel, x, y))
            return null;

        for (const {menu} of Object.values(Main.panel.statusArea)) {
            if (menu instanceof PopupMenu && menu.sourceActor?.reactive &&
                containsPoint(menu.sourceActor, x, y) && !menu.isEmpty())
                return menu;
        }
        return null;
    }

    _isRightMenu(menu) {
        return Boolean(menu?.sourceActor && Main.panel._rightBox.contains(menu.sourceActor));
    }

    _enableRightHover() {
        const box = Main.panel._rightBox;
        this._rightEnterId = box.connect('enter-event', () => {
            this._scheduleCheck(0);
            return Clutter.EVENT_PROPAGATE;
        });

        // With a menu grab, Shell sends pointer handoffs through the menu
        // manager instead of the panel's enter handler.
        const manager = Main.panel.menuManager;
        this._previousChangeMenu = manager._changeMenu;
        this._hadChangeMenu = Object.hasOwn(manager, '_changeMenu');
        this._changeMenu = menu => {
            const [x, y, modifiers] = global.get_pointer();
            if (this._isRightMenu(menu) && !(modifiers & MOUSE_BUTTONS) &&
                containsPoint(menu.sourceActor, x, y))
                this._openRightMenu(menu);
            else
                this._previousChangeMenu.call(manager, menu);
        };
        manager._changeMenu = this._changeMenu;
    }

    _disableRightHover() {
        Main.panel._rightBox.disconnect(this._rightEnterId);
        const manager = Main.panel.menuManager;
        if (manager._changeMenu === this._changeMenu) {
            if (this._hadChangeMenu)
                manager._changeMenu = this._previousChangeMenu;
            else
                delete manager._changeMenu;
        }
    }

    _openRightMenu(menu) {
        const outgoing = Main.panel.menuManager.activeMenu;
        if (!outgoing || outgoing === menu || !this._isRightMenu(outgoing)) {
            menu.open(PopupAnimation.NONE);
            return;
        }

        // Keep Shell's modal-grab handoff. During open() it synchronously
        // closes the old menu with a fade, which keeps both backdrops mapped.
        const close = outgoing.close;
        const hadClose = Object.hasOwn(outgoing, 'close');
        outgoing.close = () => close.call(outgoing, PopupAnimation.NONE);
        try {
            menu.open(PopupAnimation.NONE);
        } finally {
            if (hadClose)
                outgoing.close = close;
            else
                delete outgoing.close;
        }
    }

    _overPopup(menu, x, y) {
        if (containsPoint(menu.actor, x, y))
            return true;

        // AppMenu can put a separate submenu next to the main dropdown.
        if (this._isRightMenu(menu))
            return false;
        let actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        while (actor) {
            const popup = actor._delegate;
            if (popup instanceof PopupMenu && popup.isOpen &&
                popup.sourceActor && menu.actor.contains(popup.sourceActor))
                return true;
            actor = actor.get_parent();
        }
        return false;
    }

    _trackHoverMenu(menu) {
        if (this._hoverMenuCloseId)
            this._hoverMenu.disconnect(this._hoverMenuCloseId);

        this._hoverMenu = menu;
        this._hoverMenuCloseId = 0;
        if (!menu) {
            this._closeAfter = 0;
            return;
        }

        this._hoverMenuCloseId = menu.connect('open-state-changed', (closedMenu, isOpen) => {
            if (isOpen)
                return;

            // GNOME assigns the replacement before it closes the old popup.
            // Follow that handoff even if the pointer has already left the bar.
            const active = Main.panel.menuManager.activeMenu;
            this._trackHoverMenu(active !== closedMenu && active?.isOpen ? active : null);
        });
    }

    _update([x, y, modifiers]) {
        this._alignAppleMenu();
        const now = GLib.get_monotonic_time();
        const active = Main.panel.menuManager.activeMenu;
        const menu = Main.sessionMode.isLocked ? null : this._menuAt(x, y);
        if (menu !== this._hovered) {
            this._hovered = menu;
            this._openAfter = menu ? now + (this._isRightMenu(menu) ? 0 : OPEN_DELAY_US) : 0;
        }

        if (menu && active === menu)
            this._openAfter = 0;

        // Before a hover opens it, and again if the app refreshes its items.
        if (menu)
            alignTrayMenu(menu);
        if (active && active !== menu)
            alignTrayMenu(active);

        if (modifiers & MOUSE_BUTTONS) {
            this._closeAfter = 0;
            if (this._openAfter)
                this._openAfter = now + OPEN_DELAY_US;
            return;
        }

        if (this._hoverMenu) {
            if (this._hoverMenu === menu ||
                (!menu && this._overPopup(this._hoverMenu, x, y))) {
                this._closeAfter = 0;
                return;
            }
            if (menu)
                this._closeAfter = 0;
            else
                this._closeAfter ||= now + CLOSE_DELAY_US;
        }

        const canOpen = this._hoverMenu ||
            (!active && (Main.actionMode & (Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW)));
        if (canOpen && this._openAfter && now >= this._openAfter) {
            this._openAfter = 0;
            if (this._isRightMenu(menu))
                this._openRightMenu(menu);
            else
                menu.open(active ? PopupAnimation.FADE : PopupAnimation.FULL);
            if (menu.isOpen && Main.panel.menuManager.activeMenu === menu) {
                if (this._hoverMenu !== menu)
                    this._trackHoverMenu(menu);
                this._closeAfter = 0;
                return;
            }
        }

        if (this._closeAfter && now >= this._closeAfter)
            this._hoverMenu.close(this._isRightMenu(this._hoverMenu)
                ? PopupAnimation.NONE : PopupAnimation.FADE);
    }
}
