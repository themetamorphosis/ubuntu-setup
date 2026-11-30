import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MAX_WORKSPACES = 36;
const NUMBERED_WORKSPACES = 10;

export default class WorkspaceShortcuts extends Extension {
    #bindings = [];

    enable() {
        const settings = this.getSettings();
        const workspaceModes = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW;
        try {
            this.#bind('create-workspace', settings, workspaceModes, () => this.#createWorkspace());
            this.#bind('close-workspace', settings, workspaceModes, () => this.#closeWorkspace());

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
