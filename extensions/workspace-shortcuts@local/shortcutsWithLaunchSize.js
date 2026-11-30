import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MAX_WORKSPACES = 36;
const NUMBERED_WORKSPACES = 10;

export default class WorkspaceShortcuts extends Extension {
    #bindings = [];
    #windowSignals = [];
    #launchSizes = new WeakMap();
    #restoreStates = new WeakMap();
    #pendingToggles = new WeakSet();

    enable() {
        const settings = this.getSettings();
        const workspaceModes = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW;
        try {
            this.#bind('create-workspace', settings, workspaceModes, () => this.#createWorkspace());
            this.#bind('close-workspace', settings, workspaceModes, () => this.#closeWorkspace());
            this.#bind('resize-focused-window', settings, Shell.ActionMode.NORMAL,
                () => this.#toggleLaunchSize().catch(logError));

            for (let number = 1; number <= NUMBERED_WORKSPACES; number++) {
                this.#bind(`send-to-workspace-${number}`, settings, Shell.ActionMode.NORMAL,
                    () => this.#moveWindow(number - 1));
            }
            const remember = (_manager, actor) => this.#rememberLaunchSize(actor.meta_window);
            this.#windowSignals.push(global.window_manager.connect('map', remember));
            this.#windowSignals.push(global.window_manager.connect('size-changed', remember));
            for (const actor of global.get_window_actors())
                this.#rememberLaunchSize(actor.meta_window);
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    disable() {
        for (const id of this.#windowSignals)
            global.window_manager.disconnect(id);
        this.#windowSignals = [];
        this.#launchSizes = new WeakMap();
        this.#restoreStates = new WeakMap();
        this.#pendingToggles = new WeakSet();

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

    #rememberLaunchSize(window) {
        if (!window || window.get_window_type() !== Meta.WindowType.NORMAL ||
            this.#launchSizes.has(window) || window.is_fullscreen() || window.get_maximize_flags())
            return;

        const {width, height} = window.get_frame_rect();
        if (width > 0 && height > 0)
            this.#launchSizes.set(window, {width, height});
    }

    #waitForResize(window, resize) {
        return new Promise(resolve => {
            // Wayland windows commit new geometry asynchronously.
            const done = () => {
                window.disconnect(signal);
                GLib.Source.remove(timeout);
                resolve();
            };
            const signal = window.connect('size-changed', done);
            const timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
                window.disconnect(signal);
                resolve();
                return GLib.SOURCE_REMOVE;
            });
            resize();
        });
    }

    async #toggleLaunchSize() {
        const window = global.display.get_focus_window();
        const pending = this.#pendingToggles;
        if (!window || window.get_window_type() !== Meta.WindowType.NORMAL || pending.has(window))
            return;

        pending.add(window);
        const isLive = () => pending === this.#pendingToggles && window.get_compositor_private();
        try {
            const fullscreen = window.is_fullscreen();
            const maximized = window.get_maximize_flags();
            if (fullscreen)
                await this.#waitForResize(window, () => window.unmake_fullscreen());
            if (!isLive())
                return;
            if (maximized)
                await this.#waitForResize(window, () => window.unmaximize());
            if (!isLive())
                return;

            const previous = this.#restoreStates.get(window);
            if (previous) {
                const {x, y, width, height} = previous.frame;
                const resize = () => window.move_resize_frame(true, x, y, width, height);
                const frame = window.get_frame_rect();
                if ((previous.maximized || previous.fullscreen) &&
                    (width !== frame.width || height !== frame.height))
                    await this.#waitForResize(window, resize);
                else
                    resize();

                if (!isLive())
                    return;
                if (previous.maximized)
                    window.set_maximize_flags(previous.maximized);
                if (previous.fullscreen)
                    window.make_fullscreen();
                this.#restoreStates.delete(window);
                return;
            }

            this.#rememberLaunchSize(window);
            const launch = this.#launchSizes.get(window);
            if (!launch || !window.allows_resize()) {
                if (maximized)
                    window.set_maximize_flags(maximized);
                if (fullscreen)
                    window.make_fullscreen();
                return;
            }

            const frame = window.get_frame_rect();
            const area = window.get_work_area_current_monitor();
            const width = Math.min(launch.width, area.width);
            const height = Math.min(launch.height, area.height);
            const x = Math.max(area.x, Math.min(frame.x, area.x + area.width - width));
            const y = Math.max(area.y, Math.min(frame.y, area.y + area.height - height));

            this.#restoreStates.set(window, {frame, fullscreen, maximized});
            window.move_resize_frame(true, x, y, width, height);
        } finally {
            pending.delete(window);
        }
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
