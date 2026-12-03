import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {DesktopGlass} from './desktopGlass.js';

const GLASS_UUID = 'liquid-glass@thinkingcoding1231.gmail.com';
const STYLE_CLASS = 'gclip-liquid-glass';
const PADDING = 20;
const MATERIAL_KEYS = {
    'tint-strength': ['setTintStrength', 'get_double'],
    'blur-radius': ['setBlurRadius', 'get_int'],
    'corner-radius': ['setCornerRadius', 'get_double'],
    'brightness': ['setBrightness', 'get_double'],
    'contrast': ['setContrast', 'get_double'],
    'saturation': ['setSaturation', 'get_double'],
};

export default class DesktopLiquidGlassExtension extends Extension {
    enable() {
        const lifetime = new Gio.Cancellable();
        this._lifetime = lifetime;
        this._surfaces = new Map();
        this._chrome = Main.layoutManager.uiGroup;
        this._chrome.connectObject('child-added', (_group, actor) => this._attach(actor),
            'child-removed', (_group, actor) => this._detach(actor), this);
        Main.extensionManager.connectObject('extension-state-changed', (_manager, extension) => {
            if (extension.uuid === GLASS_UUID)
                this._refresh();
        }, this);
        this._refresh();
    }

    disable() {
        this._desktopGlass?.destroy();
        this._desktopGlass = null;
        this._lifetime.cancel();
        this._lifetime = null;
        this._chrome.disconnectObject(this);
        Main.extensionManager.disconnectObject(this);
        for (const actor of this._surfaces.keys())
            this._detach(actor);
        this._chrome = null;
        this._renderer = null;
    }

    async _refresh() {
        const provider = Main.extensionManager.lookup(GLASS_UUID);
        if (provider?.state !== ExtensionState.ACTIVE) {
            this._desktopGlass?.destroy();
            this._desktopGlass = null;
            this._renderer = null;
            for (const actor of this._surfaces.keys())
                this._detach(actor);
            return;
        }

        if (this._renderer)
            return;

        const lifetime = this._lifetime;
        try {
            const dist = Gio.File.new_for_path(provider.path).get_child('dist').get_uri();
            const [{BackdropGlass}, {hexToColorArray, startSyncLoop, stopStageLoop}] =
                await Promise.all([import(dist + '/rendering/backdropGlass.js'),
                    import(dist + '/animation.js')]);
            if (lifetime.is_cancelled() || this._renderer || provider.state !== ExtensionState.ACTIVE)
                return;

            const schema = Gio.SettingsSchemaSource.new_from_directory(
                provider.path + '/schemas', Gio.SettingsSchemaSource.get_default(), false
            ).lookup(provider.metadata['settings-schema'], false);
            const settings = new Gio.Settings({settings_schema: schema});
            this._renderer = {BackdropGlass, hexToColorArray, startSyncLoop, stopStageLoop,
                settings, path: provider.path};
            this._desktopGlass = new DesktopGlass(this._renderer);
            for (const actor of this._chrome.get_children())
                this._attach(actor);
        } catch (error) {
            if (!lifetime.is_cancelled())
                console.warn('Desktop Liquid Glass could not load: ' + error);
        }
    }

    _attach(actor) {
        const renderer = this._renderer;
        if (!renderer || this._surfaces.has(actor))
            return;

        const panel = actor.get_children().find(child => child.has_style_class_name?.('gclip-popup'));
        if (!panel)
            return;

        const {BackdropGlass, hexToColorArray, settings, path, startSyncLoop} = renderer;
        const glass = new BackdropGlass({
            extensionPath: path, settings, logger: console, owner: 'GClip', outline: 'menu',
        });
        glass.setPadding(PADDING);
        glass.setShadowMaxRadius(50);
        glass.setIsDock(false);

        const applyMaterial = () => {
            glass.setTintColor(...hexToColorArray(settings.get_string('menu-tint-color')));
            for (const [key, [setter, getter]] of Object.entries(MATERIAL_KEYS))
                glass[setter](settings[getter]('menu-' + key));
        };
        applyMaterial();

        const keys = ['tint-color', ...Object.keys(MATERIAL_KEYS)];
        const materialIds = keys.map(key => settings.connect(
            'changed::menu-' + key, applyMaterial));
        const slot = () => {
            let id = 0;
            return {get: () => id, set: value => { id = value; }};
        };
        const frame = slot();
        const first = slot();
        const surface = {glass, panel, renderer, materialIds, frame, first};
        surface.panelDestroyedId = panel.connect('destroy', () => {
            surface.panel = null;
        });
        this._surfaces.set(actor, surface);
        this._chrome.insert_child_below(glass, actor);
        panel.add_style_class_name(STYLE_CLASS);

        startSyncLoop(frame, first, {
            alive: () => this._surfaces.has(actor),
            errorTag: 'GClip Liquid Glass',
            step: () => {
                const [x, y] = panel.get_transformed_position();
                const [width, height] = panel.get_transformed_size();
                if (!Number.isFinite(x) || !Number.isFinite(y) || !(width > 0 && height > 0))
                    return;

                const monitor = Main.layoutManager.monitors.find(m =>
                    x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height);
                if (!monitor)
                    return;

                if (glass.x !== monitor.x || glass.y !== monitor.y)
                    glass.set_position(monitor.x, monitor.y);
                if (glass.width !== monitor.width || glass.height !== monitor.height) {
                    glass.set_size(monitor.width, monitor.height);
                    glass.setResolution(monitor.width, monitor.height);
                }
                glass.setGlassGeometry(x - monitor.x - PADDING, y - monitor.y - PADDING,
                    width + PADDING * 2, height + PADDING * 2);
                glass.opacity = panel.get_paint_opacity();
                glass.syncSources();
            },
        });
    }

    _detach(actor) {
        const surface = this._surfaces.get(actor);
        if (!surface)
            return;

        this._surfaces.delete(actor);
        const {glass, panel, panelDestroyedId, renderer, materialIds, frame, first} = surface;
        renderer.stopStageLoop(frame, first);
        for (const id of materialIds)
            renderer.settings.disconnect(id);
        if (panel) {
            panel.disconnect(panelDestroyedId);
            panel.remove_style_class_name(STYLE_CLASS);
        }
        glass.cleanup();
        glass.destroy();
    }
}
