import Gio from 'gi://Gio';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const LIQUID_GLASS = 'liquid-glass@thinkingcoding1231.gmail.com';
const STYLE_CLASS = 'dhruva-glass-context-menu';
const SHADER_PADDING = 20;

export function applyDockMenuGlass(menu) {
    if (!menu.buttonActor || menu.buttonActor._inFolder || menu.buttonActor._inPopup ||
        menu._pickerWindows)
        return;

    const extension = Main.extensionManager.lookup(LIQUID_GLASS);
    if (extension?.state !== ExtensionState.ACTIVE)
        return;

    attachGlass(menu, Extension.lookupByUUID(LIQUID_GLASS)).catch(error =>
        console.warn(`[Dhruva] Could not apply Liquid Glass to dock menu: ${error.message}`));
}

async function attachGlass(menu, extension) {
    const settings = extension.getSettings();
    if (!settings.get_boolean('enable-extra-menu-glass'))
        return;

    const {actor, menuContainer, panel} = menu;
    let destroyed = false;
    const destroyId = actor.connect('destroy', () => { destroyed = true; });
    const dir = Gio.File.new_for_path(extension.path);
    const importer = path => import(dir.resolve_relative_path(path).get_uri());
    let renderer, geometry, animation;
    try {
        [renderer, geometry, animation] = await Promise.all([
            importer('dist/rendering/backdropGlass.js'),
            importer('dist/actors.js'),
            importer('dist/animation.js'),
        ]);
    } finally {
        if (!destroyed)
            actor.disconnect(destroyId);
    }

    if (destroyed || menu._isHiding)
        return;

    const light = St.Settings.get().color_scheme !== St.SystemColorScheme.PREFER_DARK;
    const material = light ? 'dock' : 'panel-menu';
    const glass = new renderer.BackdropGlass({
        extensionPath: extension.path,
        settings,
        owner: 'Dhruva dock context menu',
        outline: 'panel-menu',
    });
    glass.set_name('dhruva-context-menu-glass');
    glass.setPadding(SHADER_PADDING);
    glass.setCornerRadius(settings.get_double('panel-menu-corner-radius'));
    glass.setIsDock(false);
    glass.setTintColor(...animation.hexToColorArray(settings.get_string(`${material}-tint-color`)));
    glass.setTintStrength(settings.get_double(`${material}-tint-strength`));
    glass.setBrightness(settings.get_double(`${material}-brightness`));
    glass.setContrast(settings.get_double(`${material}-contrast`));
    glass.setSaturation(settings.get_double(`${material}-saturation`));
    glass.setBlurRadius(settings.get_int(`${material}-blur-radius`));
    glass.setShadowMaxRadius(geometry.GLASS_SHADOW_MAX_RADIUS);
    glass.opacity = 0;

    const padding = SHADER_PADDING + settings.get_int('panel-menu-glass-expand');
    let lastBounds = '';
    let frameId = 0;
    const sync = () => {
        const parent = actor.get_parent();
        if (!actor.mapped || !parent)
            return;

        if (!glass.get_parent()) {
            // Dhruva restacks the overlay after mapping it. Mount after that.
            parent.insert_child_below(glass, actor);
            panel.set_style('background-color: transparent; border: none; box-shadow: none; padding: 8px 6px;');
        } else if (glass.get_next_sibling() !== actor) {
            parent.set_child_below_sibling(glass, actor);
        }

        if (!menuContainer.has_allocation())
            return;

        const [x, y] = menuContainer.get_transformed_position();
        const [width, height] = menuContainer.get_transformed_size();
        const monitor = Main.layoutManager.findMonitorForActor(menuContainer);
        if (!monitor || ![x, y, width, height].every(Number.isFinite) || width < 1 || height < 1)
            return;

        const {x: mx, y: my, width: mw, height: mh} = monitor;
        const bounds = [x, y, width, height, mx, my, mw, mh].join(',');
        if (bounds !== lastBounds) {
            lastBounds = bounds;
            const rect = {x: x - mx - padding, y: y - my - padding,
                w: width + 2 * padding, h: height + 2 * padding};
            geometry.placeScreenGlass(glass, mx, my, mw, mh, rect);
            glass.setResolution(mw, mh);
            glass.setGlassGeometry(rect.x, rect.y, rect.w, rect.h);
        }

        geometry.ensureGlassAllocated(glass);
        glass.opacity = menuContainer.get_paint_opacity();
        glass.syncSources();
    };

    // The renderer samples what is already painted, so its actor sits behind the menu.
    const mount = () => {
        if (!frameId)
            frameId = global.stage.connect('before-update', sync);
        actor.queue_redraw();
    };
    actor.connect('notify::mapped', () => {
        if (actor.mapped)
            mount();
    });
    actor.connect('destroy', () => {
        if (frameId)
            global.stage.disconnect(frameId);
        glass.cleanup();
        glass.destroy();
    });

    menu.bgDrawingArea.hide();
    menu._blurPanel?.destroy();
    menu._blurPanel = null;
    panel.add_style_class_name(STYLE_CLASS);
    if (light)
        panel.add_style_class_name('dhruva-glass-context-menu-light');

    if (actor.mapped)
        mount();
}
