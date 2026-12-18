// SPDX-License-Identifier: MIT

import GLib from 'gi://GLib';
import St from 'gi://St';

import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';

import {GlassRim} from './glass.js';
import {glassAvailable, MenuGlass} from './glassSurface.js';

/**
 * Finds the widgets that get a glass region. Media transport buttons are
 * part of their card's region.
 *
 * @param {Clutter.Actor} root
 * @returns {St.Widget[]} visible bubbles in layout order
 */
export function collectBubbles(root) {
    const targets = [];

    const isBubble = actor => actor instanceof St.Widget && (
        actor.has_style_class_name('cc-pill') ||
        actor.has_style_class_name('cc-card') ||
        actor.has_style_class_name('cc-bottom-button') ||
        actor.has_style_class_name('cc-gallery-row') ||
        actor.has_style_class_name('cc-segment-button') ||
        actor.has_style_class_name('cc-battery-hero') ||
        // Adopted Quick Settings are regions of the same menu glass surface;
        // they inherit its user-selected Control Center material and radius.
        actor.has_style_class_name('quick-toggle') ||
        (actor.has_style_class_name('cc-icon-button') &&
            !actor.has_style_class_name('cc-media-button')));

    const visit = parent => {
        for (const child of parent.get_children()) {
            if (!child.visible)
                continue;

            if (isBubble(child))
                targets.push(child);
            else
                visit(child);
        }
    };
    visit(root);

    return targets;
}

/**
 * Real glass takes over the look of a menu: the fills, borders and the drawn
 * rim of the bubbles give way to the glass behind them.
 *
 * @param {St.Widget} box the menu's box
 * @param {boolean} active
 */
export function setGlassActive(box, active) {
    if (active)
        box.add_style_class_name('cc-glass-active');
    else
        box.remove_style_class_name('cc-glass-active');

    const setRims = actor => {
        for (const child of actor.get_children()) {
            if (child instanceof GlassRim)
                child.visible = !active;
            else
                setRims(child);
        }
    };
    setRims(box);
}

/**
 * The corner radius of a bubble's glass, px. Capsules and circles ask for more
 * than they can have, which the shader limits to half their shorter side; the
 * cards keep the radius macOS gives them.
 *
 * @param {Clutter.Actor} actor
 * @returns {number}
 */
export function glassRadiusOf(actor) {
    if (actor.has_style_class_name('cc-media-card'))
        return 30;
    if (actor.has_style_class_name('cc-card') || actor.has_style_class_name('cc-battery-hero'))
        return 26;
    return 999;
}

/** What the glass behind a menu is made of: dark and smoked, under white text. */
export const MENU_GLASS = {
    tint: [0.10, 0.10, 0.14],
    tintStrength: 0.30,
    cornerRadius: 30,
    blurRadius: 10,
    brightness: 1.0,
    saturation: 1.4,
};

/**
 * Give the whole popup one fade. Keep its backdrop alive until the BoxPointer
 * actually hides, and keep backend refreshes out of the fade.
 */
export function configureControlCenterMotion(panel, path) {
    const {menu} = panel;
    const {actor} = menu;
    actor.set({scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0});
    const open = menu.open.bind(menu);
    const close = menu.close.bind(menu);
    menu.open = animate => open(animate & PopupAnimation.FADE);
    menu.close = animate => close(animate & PopupAnimation.FADE);

    // The layout stays fixed between edits. Keep only the actor list,
    // never the rectangles: transforms, fade and live backdrop still update.
    let bubbles = null;
    const collectPanel = () => {
        if (panel._editMode || panel._gallery?.visible || panel._adopted?.size) {
            bubbles = null;
            return collectBubbles(menu.box);
        }
        return bubbles ??= collectBubbles(menu.box);
    };
    const glass = glassAvailable ? new MenuGlass({
        path,
        owner: 'control-center',
        menu,
        collect: collectPanel,
        onActive: active => {
            // While hidden, keep the settled tile styles for the next open.
            // A visible sheet still needs the fallback if glass drops out.
            if ((active || actor.mapped) &&
                (!active || !menu.box.has_style_class_name('cc-glass-active') || panel._editMode || panel._adopted?.size))
                setGlassActive(menu.box, active);
        },
        radiusOf: glassRadiusOf,
        material: MENU_GLASS,
        keepDuringFade: true,
    }) : null;

    let refreshId = 0;
    let prepareId = 0;
    let needsRefresh = false;
    let bluetoothProbe = null;
    let lastProbe = 0;

    const refreshBluetooth = () => {
        const now = GLib.get_monotonic_time();
        // BlueZ already watches power and service changes. Coalesce probes
        // on fast pointer handoffs without preventing a new USB adapter scan.
        if (!bluetoothProbe && (!lastProbe || now - lastProbe > 2000000)) {
            lastProbe = now;
            bluetoothProbe = panel._initBluetooth()
                .catch(error => console.warn(`[macos-control-center] Bluetooth refresh failed: ${error.message}`))
                .finally(() => { bluetoothProbe = null; });
        }
    };

    const queueRefresh = () => {
        if (!needsRefresh || refreshId || actor.get_transition('opacity'))
            return;

        refreshId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            refreshId = 0;
            if (!menu.isOpen || actor.get_transition('opacity'))
                return GLib.SOURCE_REMOVE;

            needsRefresh = false;
            panel._mpris?._selectPlayer();
            if (!panel._wifiReady)
                panel._initWifi();
            refreshBluetooth();
            panel._reconcileAdoptedToggles();
            if (panel._gallery.visible)
                panel._refreshGallery();
            return GLib.SOURCE_REMOVE;
        });
    };

    menu.connectObject('open-state-changed', (_menu, open) => {
        bubbles = null;
        needsRefresh = open;
        if (open)
            queueRefresh();
        else
            panel._endDrag();
    }, panel);
    actor.connectObject('transitions-completed', queueRefresh, panel);

    glass?.prepare();
    // Allow asynchronous shader loading and theme setup to finish first.
    prepareId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 450, () => {
        prepareId = 0;
        if (glass?.ready && !actor.mapped)
            setGlassActive(menu.box, true);
        // Resolve styles once while idle so the first open can reuse the
        // theme nodes. Avoid loading hidden gallery and edit controls.
        const prepareStyles = widget => {
            if (widget instanceof St.Widget)
                widget.ensure_style();
            for (const child of widget.get_children()) {
                if (child.visible)
                    prepareStyles(child);
            }
        };
        if (actor.get_stage() && !actor.mapped) {
            prepareStyles(actor);
            menu.box.get_preferred_size();
        }
        refreshBluetooth();
        return GLib.SOURCE_REMOVE;
    });
    panel.connect('destroy', () => {
        if (prepareId)
            GLib.source_remove(prepareId);
        if (refreshId)
            GLib.source_remove(refreshId);
    });
    return glass;
}
