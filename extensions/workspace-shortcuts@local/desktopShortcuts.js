import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MAX_WORKSPACES = 36;
const NUMBERED_WORKSPACES = 10;
const WINDOW_WIDTH = 480;
const WINDOW_HEIGHT = 622;

export default class WorkspaceShortcuts extends Extension {
    #bindings = [];

    enable() {
        const settings = this.getSettings();
        const workspaceModes = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW;
        try {
            this.#bind('create-workspace', settings, workspaceModes, () => this.#createWorkspace());
            this.#bind('close-workspace', settings, workspaceModes, () => this.#closeWorkspace());
            this.#bind('resize-focused-window', settings, Shell.ActionMode.NORMAL,
                () => this.#resizeFocusedWindow());

            for (let number = 1; number <= NUMBERED_WORKSPACES; number++) {
                this.#bind(`send-to-workspace-${number}`, settings, Shell.ActionMode.NORMAL,
                    () => this.#moveWindow(number - 1));
            }
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    disable() {
        for (const name of this.#bindings)
            Main.wm.removeKeybinding(name);
        this.#bindings = [];
    }

    #bind(name, settings, modes, handler) {
        const flags = Meta.KeyBindingFlags.IGNORE_AUTOREPEAT;
        if (Main.wm.addKeybinding(name, settings, flags, modes, handler) === Meta.KeyBindingAction.NONE)
            throw new Error(`Could not register ${name}`);
        this.#bindings.push(name);
    }

    #createWorkspace() {
        const manager = global.workspace_manager;
        if (manager.n_workspaces >= MAX_WORKSPACES)
            return;

        // Let the overview process the new workspace before switching to it.
        const workspace = manager.append_new_workspace(false, global.get_current_time());
        if (workspace)
            Main.wm.actionMoveWorkspace(workspace);
    }

    #closeWorkspace() {
        const manager = global.workspace_manager;
        if (manager.n_workspaces > 1)
            manager.remove_workspace(manager.get_active_workspace(), global.get_current_time());
    }

    #resizeFocusedWindow() {
        const window = global.display.get_focus_window();
        if (!window || window.get_window_type() !== Meta.WindowType.NORMAL)
            return;

        if (window.is_fullscreen())
            window.unmake_fullscreen();
        if (window.maximizedHorizontally || window.maximizedVertically)
            window.unmaximize();
        if (!window.allows_resize())
            return;

        const frame = window.get_frame_rect();
        const area = window.get_work_area_current_monitor();
        const width = Math.min(WINDOW_WIDTH, area.width);
        const height = Math.min(WINDOW_HEIGHT, area.height);
        const x = Math.max(area.x, Math.min(frame.x, area.x + area.width - width));
        const y = Math.max(area.y, Math.min(frame.y, area.y + area.height - height));
        window.move_resize_frame(true, x, y, width, height);
    }

    #moveWindow(index) {
        const window = global.display.get_focus_window();
        if (!window || window.is_on_all_workspaces())
            return;

        const manager = global.workspace_manager;
        const timestamp = global.get_current_time();
        while (manager.n_workspaces <= index) {
            if (!manager.append_new_workspace(false, timestamp))
                return;
        }

        const workspace = manager.get_workspace_by_index(index);
        Main.wm.actionMoveWindow(window, workspace);
    }
}
