import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export default class KeepLockVisible extends Extension {
    enable() {
        const shield = Main.screenShield;
        const exporter = shield?._screenSaverDBus?._dbusImpl;
        if (!shield || typeof shield._lockScreenShown !== 'function' ||
            typeof exporter?.emit_signal !== 'function')
            return;

        this._shield = shield;
        this._exporter = exporter;
        this._lockScreenShown = shield._lockScreenShown;
        this._emitSignal = exporter.emit_signal;

        const lockScreenShown = this._lockScreenShown;
        shield._lockScreenShown = function (params) {
            if (Main.sessionMode.currentMode === 'unlock-dialog')
                params = {...params, fadeToBlack: false};
            return lockScreenShown.call(this, params);
        };

        const emitSignal = this._emitSignal;
        exporter.emit_signal = function (name, parameters) {
            // Settings Daemon interprets ActiveChanged(true) as a request to
            // power off the display. The lock and GetActive still use the
            // original ScreenShield state. Suspend uses logind separately.
            if (Main.sessionMode.currentMode === 'unlock-dialog' &&
                name === 'ActiveChanged' && parameters.get_child_value(0).get_boolean())
                return;
            return emitSignal.call(this, name, parameters);
        };
    }

    disable() {
        if (this._shield)
            this._shield._lockScreenShown = this._lockScreenShown;
        if (this._exporter)
            this._exporter.emit_signal = this._emitSignal;
        this._shield = null;
        this._exporter = null;
    }
}
