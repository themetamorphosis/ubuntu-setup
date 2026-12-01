import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const ROLE = 'panel-menu-hover-notifications';

const NotificationButton = GObject.registerClass(
class PanelNotificationButton extends PanelMenu.Button {
    _init() {
        super._init(0.5, 'Notifications');
        this.add_child(new St.Icon({
            icon_name: 'preferences-system-notifications-symbolic',
            style_class: 'system-status-icon',
        }));
    }
});

// Moves GNOME's notification list out of the clock menu into its own top bar
// button, so the clock opens only the calendar.
export class NotificationSplit {
    enable() {
        const dateMenu = Main.panel.statusArea.dateMenu;
        this._list = dateMenu._messageList;
        this._home = this._list.get_parent();

        this._button = new NotificationButton();
        const {menu} = this._button;
        menu.box.add_style_class_name('datemenu-popover');
        menu.box.add_style_class_name('panel-notifications-popover');

        // The theme styles the list through this name.
        this._area = new St.BoxLayout({
            name: 'calendarArea',
            style_class: 'panel-notifications-area',
            orientation: Clutter.Orientation.VERTICAL,
        });
        menu.box.add_child(this._area);
        this._area.add_child(new St.Label({
            text: 'Notifications',
            style_class: 'panel-notifications-heading',
        }));

        this._home.remove_child(this._list);
        this._area.add_child(this._list);
        const view = this._list._messageView;
        const updateEmptyState = () => {
            if (view.empty)
                this._area.add_style_class_name('is-empty');
            else
                this._area.remove_style_class_name('is-empty');
        };
        view.connectObject('notify::empty', updateEmptyState, this);
        updateEmptyState();

        menu.actor.connectObject(
            'captured-event::button', (_, event) =>
                this._list.maybeCollapseMessageGroupForEvent(event),
            'captured-event::touch', (_, event) =>
                this._list.maybeCollapseMessageGroupForEvent(event),
            'captured-event::key', (_, event) =>
                this._list.maybeCollapseMessageGroupForEvent(event),
            this);

        // Close the list when a notification opens its app.
        const watchNotification = notification => notification.connectObject(
            'activated', () => menu.close(), this);
        const watchSource = source => {
            source.connectObject('notification-added',
                (_, notification) => watchNotification(notification), this);
            source.notifications.forEach(watchNotification);
        };
        Main.messageTray.connectObject('source-added',
            (_, source) => watchSource(source), this);
        Main.messageTray.getSources().forEach(watchSource);

        // Sit just left of the clock when the clock is on the right side.
        const clockIndex = Main.panel._rightBox.get_children()
            .indexOf(dateMenu.container);
        Main.panel.addToStatusArea(ROLE, this._button,
            Math.max(0, clockIndex), 'right');
    }

    disable() {
        Main.messageTray.disconnectObject(this);
        for (const source of Main.messageTray.getSources()) {
            source.disconnectObject(this);
            source.notifications.forEach(n => n.disconnectObject(this));
        }

        this._button.menu.close();
        this._list._messageView.disconnectObject(this);
        this._area.remove_child(this._list);
        this._home.insert_child_at_index(this._list, 0);
        this._button.destroy();
        this._button = this._area = this._list = this._home = null;
    }
}
