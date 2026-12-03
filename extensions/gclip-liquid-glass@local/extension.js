import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {DesktopGlass} from './desktopGlass.js';

const GLASS_UUID = 'liquid-glass@thinkingcoding1231.gmail.com';
const STYLE_CLASS = 'gclip-liquid-glass';
const CORNER_RADIUS = 26;
const MATERIAL_KEYS = {
    'blur-radius': ['setBlurRadius', 'get_int'],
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
            const [{BackdropGlass}, {hexToColorArray, startSyncLoop, stopStageLoop}, {isActorValid}] =
                await Promise.all([import(dist + '/rendering/backdropGlass.js'),
                    import(dist + '/animation.js'), import(dist + '/actors.js')]);
            if (lifetime.is_cancelled() || this._renderer || provider.state !== ExtensionState.ACTIVE)
                return;

            const schema = Gio.SettingsSchemaSource.new_from_directory(
                provider.path + '/schemas', Gio.SettingsSchemaSource.get_default(), false
            ).lookup(provider.metadata['settings-schema'], false);
            const settings = new Gio.Settings({settings_schema: schema});
            this._renderer = {BackdropGlass, hexToColorArray, startSyncLoop, stopStageLoop, isActorValid,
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
            extensionPath: path, settings, logger: console, owner: 'GClip',
            freezeBackdrop: true,
        });
        glass.hide();
        glass.setPadding(0);
        glass.setCornerRadius(CORNER_RADIUS);
        glass.setCornerSmoothingEnabled(false);
        glass.setIsDock(false);

        const applyMaterial = () => {
            glass.setTintColor(...hexToColorArray(settings.get_string('menu-tint-color')));
            // Keep the text contrast previously supplied by the panel's extra tint.
            glass.setTintStrength(0.30 + 0.70 * settings.get_double('menu-tint-strength'));
            for (const [key, [setter, getter]] of Object.entries(MATERIAL_KEYS))
                glass[setter](settings[getter]('menu-' + key));
        };
        applyMaterial();

        const keys = ['tint-color', 'tint-strength', ...Object.keys(MATERIAL_KEYS)];
        const materialIds = keys.map(key => settings.connect(
            'changed::menu-' + key, applyMaterial));
        const slot = () => {
            let id = 0;
            return {get: () => id, set: value => { id = value; }};
        };
        const frame = slot();
        const first = slot();
        const surface = {glass, panel, renderer, materialIds, frame, first, bounds: null};
        surface.panelDestroyedId = panel.connect('destroy', () => {
            surface.panel = null;
        });
        this._surfaces.set(actor, surface);
        this._chrome.insert_child_below(glass, actor);

        startSyncLoop(frame, first, {
            alive: () => this._surfaces.has(actor),
            errorTag: 'GClip Liquid Glass',
            step: () => {
                if (!surface.panel || !panel.mapped)
                    return;

                // The first capture uses the settled card, not its opening scale.
                if (!glass.visible && (actor.scale_x !== 1 || actor.scale_y !== 1))
                    return;

                const [x, y] = panel.get_transformed_position();
                const [width, height] = panel.get_transformed_size();
                if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
                    return;

                if (!actor._closing) {
                    const monitor = Main.layoutManager.monitors.find(m =>
                        x + width / 2 >= m.x && x + width / 2 < m.x + m.width &&
                        y + height / 2 >= m.y && y + height / 2 < m.y + m.height);
                    if (!monitor)
                        return;

                    const bounds = [monitor.x, monitor.y, monitor.width, monitor.height, x, y, width, height];
                    if (!surface.bounds?.every((value, i) => value === bounds[i])) {
                        if (!surface.bounds || bounds.slice(0, 4).some((value, i) => value !== surface.bounds[i])) {
                            glass.set_position(monitor.x, monitor.y);
                            glass.set_size(monitor.width, monitor.height);
                            glass.setResolution(monitor.width, monitor.height);
                        }
                        glass.setGlassGeometry(x - monitor.x, y - monitor.y, width, height);
                        surface.bounds = bounds;
                        glass.syncSources(true);
                    }
                }

                if (!surface.bounds)
                    return;
                const opacity = panel.get_paint_opacity();
                if (glass.opacity !== opacity)
                    glass.opacity = opacity;
                if (!glass.visible)
                    glass.show();
                glass.syncSources();
                if (!panel.has_style_class_name(STYLE_CLASS) && glass.backdropCopy())
                    panel.add_style_class_name(STYLE_CLASS);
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
