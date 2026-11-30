import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Settings} from '../../core/SettingsManager.js';
import {captureActorRect} from '../../core/Utils.js';
import AppContextMenu from '../context-menu/AppContextMenu.js';
import {animateIconClick} from '../effects/IconClickEffect.js';
import {animateMinimize, animateRestore} from '../effects/WindowEffects.js';
import {filterActiveWindows} from './DockRenderer.js';

export function createAppActivation(dockUI, btn, app, iconBin) {
    return (buttonNum, state = 0) => {
        const isCtrl = (state & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const newWindowAction = Settings.newWindowAction || 'ctrl-click';

        const triggerNewWindow =
            (newWindowAction === 'ctrl-click' && buttonNum === 1 && isCtrl) ||
            (newWindowAction === 'middle-click' && buttonNum === 2) ||
            (newWindowAction === 'both' && ((buttonNum === 1 && isCtrl) || buttonNum === 2));

        if (triggerNewWindow) {
            Main.overview.hide();
            const appState = app.get_state();
            if (appState === Shell.AppState.RUNNING && app.can_open_new_window && app.can_open_new_window()) {
                app.open_new_window(-1);
            } else {
                app.activate();
            }

            dockUI.scheduleCursorResetBurst();
            animateIconClick(iconBin, Settings.clickEffect);
            return;
        }

        if (buttonNum === 1) {
            Main.overview.hide();
            const windows = filterActiveWindows(dockUI, app.get_windows());

            animateIconClick(iconBin, Settings.clickEffect);

            if (Settings.clickWindowPicker && windows.length > 1) {
                new AppContextMenu(dockUI, app, btn, false, dockUI.openPrefsCallback, false, windows).show(dockUI.dockPosition);
                return;
            }

            const focusWin = global.display.get_focus_window();
            const activeWin = windows.find(w => w === focusWin);
            const firstUnminimized = windows.find(w => !w.minimized);

            if (activeWin && !activeWin.minimized) {
                animateMinimize(activeWin, btn, dockUI.dockPosition);
            } else if (firstUnminimized) {
                animateRestore(firstUnminimized, btn, dockUI.dockPosition);
            } else if (windows[0]) {
                animateRestore(windows[0], btn, dockUI.dockPosition);
            } else {
                if (app.get_state() === Shell.AppState.RUNNING && app.can_open_new_window && app.can_open_new_window()) {
                    app.open_new_window(-1);
                } else {
                    app.activate();
                }

                dockUI.scheduleCursorResetBurst();

                if (Settings.minimizeEffect !== 'none' || Settings.isolateMonitors) {
                    dockUI.pendingLaunches.push({
                        appId: app.get_id(),
                        btn,
                        iconRect: captureActorRect(btn),
                        createdAt: Date.now(),
                    });
                }
            }
        } else if (buttonNum === 3) {
            new AppContextMenu(dockUI, app, btn, isCtrl, dockUI.openPrefsCallback).show(dockUI.dockPosition);
        }
    };
}
