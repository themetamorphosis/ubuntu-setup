import Gio from 'gi://Gio';
function glyph(name) {
    return new Gio.FileIcon({file: Gio.File.new_for_uri(import.meta.url).get_parent().get_child(name+'-symbolic.svg')});
}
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
            gicon: glyph('bell'), icon_size: 19,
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
        const row = new St.BoxLayout({style_class:'mist-header'});
        this._area.add_child(row);
        row.add_child(new St.Label({y_align: Clutter.ActorAlign.CENTER,
            text: 'Notifications',
            style_class: 'panel-notifications-heading',
        }));

        this._count = new St.Label({style_class:'mist-count', y_align:Clutter.ActorAlign.CENTER});
        row.add_child(this._count);
        row.add_child(new St.Widget({x_expand:true}));
        const clear = this._list._clearButton;
        this._controls = clear.get_parent();
        this._oldLabel = clear.label;
        this._controls.remove_child(clear);
        clear.label = 'Clear All';
        this._wasExpanded = clear.x_expand;
        clear.x_expand = false;
        clear.add_style_class_name('mist-clear');
        row.add_child(clear);
        this._controls.hide();
        const update = () => {
            const n = Main.messageTray.getSources().reduce((sum,s)=>sum+s.notifications.length,0);
            this._count.text = String(n);
            this._count.visible = n>0;
            clear.visible = this._list._messageView.canClear;
        };
        this._list._messageView.connectObject('notify::can-clear',update,this);
        menu.connectObject('open-state-changed',update,this);
        this._home.remove_child(this._list);
        this._area.add_child(this._list);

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
                (_, notification) => {watchNotification(notification);update();},
                'notification-removed',update,this);
            source.notifications.forEach(watchNotification);
        };
        Main.messageTray.connectObject('source-added',
            (_, source) => {watchSource(source);update();},'source-removed',update,this);
        Main.messageTray.getSources().forEach(watchSource);

        update();
        const center = Main.panel.statusArea['macos-control-center@keyunge.dev'];
        const clockIndex = Main.panel._rightBox.get_children()
            .indexOf(center?.container ?? dateMenu.container) + (center ? 1 : 0);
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
        this._button.menu.disconnectObject(this);
        this._list._messageView.disconnectObject(this);
        const clear = this._list._clearButton;
        clear.get_parent().remove_child(clear);
        clear.remove_style_class_name('mist-clear');
        clear.label = this._oldLabel;
        clear.x_expand = this._wasExpanded;
        this._controls.add_child(clear);
        this._controls.show();
        clear.visible = !this._list._placeholder.visible;
        this._area.remove_child(this._list);
        this._home.insert_child_at_index(this._list, 0);
        this._button.destroy();
        this._button = this._area = this._list = this._home = null;
    }
}
