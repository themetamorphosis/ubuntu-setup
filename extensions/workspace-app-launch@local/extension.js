import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import {Extension, InjectionManager}
    from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export default class WorkspaceAppLaunch extends Extension {
    enable() {
        this._injections = new InjectionManager();
        this._injections.overrideMethod(Shell.App.prototype, 'activate', original =>
            function () {
                if (this.get_state() === Shell.AppState.RUNNING) {
                    const workspace = global.workspace_manager.get_active_workspace();
                    const windows = this.get_windows().filter(window =>
                        window.get_window_type() === Meta.WindowType.NORMAL ||
                        window.get_window_type() === Meta.WindowType.DIALOG);
                    const here = windows.find(window =>
                        window.is_on_all_workspaces() || window.get_workspace() === workspace);

                    if (here && here !== windows[0])
                        return this.activate_window(here, global.get_current_time());

                    if (windows.length && !here) {
                        if (this.can_open_new_window())
                            return this.open_new_window(workspace.index());

                        Main.notify(this.get_name(), 'This app is already open on another workspace and supports only one window.');
                        return;
                    }
                }

                return original.call(this);
            });
    }

    disable() {
        this._injections?.clear();
        this._injections = null;
    }
}
