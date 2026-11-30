// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {MenuGlass} from './glassSurface.js';
import {hexToColorArray} from './lg/animation/colors.js';

const LIGHT_GLASS = {
    tint: [1, 1, 1],
    tintStrength: 0.12,
    blurRadius: 4,
    brightness: 1,
    contrast: 1.1,
    saturation: 1.5,
};

function dockMaterialSettings() {
    const uuid = 'liquid-glass@thinkingcoding1231.gmail.com';
    const schemas = Main.extensionManager.lookup(uuid)?.dir.get_child('schemas');
    if (!schemas?.query_exists(null))
        return null;

    const source = Gio.SettingsSchemaSource.new_from_directory(
        schemas.get_path(), Gio.SettingsSchemaSource.get_default(), false);
    const schema = source.lookup(`org.gnome.shell.extensions.${uuid}`, false);
    return schema ? new Gio.Settings({settings_schema: schema}) : null;
}

function readDockMaterial(settings) {
    if (!settings)
        return LIGHT_GLASS;
    return {
        tint: hexToColorArray(settings.get_string('dock-tint-color')),
        tintStrength: settings.get_double('dock-tint-strength'),
        blurRadius: settings.get_int('dock-blur-radius'),
        brightness: settings.get_double('dock-brightness'),
        contrast: settings.get_double('dock-contrast'),
        saturation: settings.get_double('dock-saturation'),
    };
}

export function createNetworkMenuGlass(path, indicator) {
    const {menu} = indicator;
    const settings = dockMaterialSettings();
    let lightGlass = readDockMaterial(settings);
    settings?.connectObject('changed', (_settings, key) => {
        if (key.startsWith('dock-'))
            lightGlass = readDockMaterial(settings);
    }, indicator);
    return new MenuGlass({
        path,
        owner: 'network-menu',
        menu,
        collect: () => [menu.box],
        onActive: active => {
            if (!active)
                menu.box.remove_style_class_name('cc-network-bright-text');
            indicator._syncStatusGlass(active);
        },
        onSample: luminance => {
            if (indicator._hasAdapter && luminance < 0.22 &&
                menu.box.has_style_class_name('cc-status-theme-light'))
                menu.box.add_style_class_name('cc-network-bright-text');
            else
                menu.box.remove_style_class_name('cc-network-bright-text');
        },
        radiusOf: () => 16,
        getLookOverrides: () => menu.box.has_style_class_name('cc-status-theme-light')
            ? lightGlass : null,
        material: {
            tint: [0.10, 0.10, 0.14],
            tintStrength: 0.30,
            blurRadius: 10,
            saturation: 1.4,
        },
    });
}

export function syncNetworkMenuSize(indicator) {
    const {box} = indicator.menu;
    if (indicator._hasAdapter)
        box.remove_style_class_name('cc-network-compact');
    else
        box.add_style_class_name('cc-network-compact');
}
