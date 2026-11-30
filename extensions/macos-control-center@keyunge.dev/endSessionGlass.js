// SPDX-License-Identifier: MIT

import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {FrameLoop, GlassSurface, glassAvailable, monitorOf, screenRect} from './glassSurface.js';

const RADIUS = 30;
const DARK_CLASS = 'cc-end-session-dark';
const GLASS_CLASS = 'cc-end-session-glass';

// A thick frost: the heavy blur and lifted colour make the sheet read as one
// piece of material over the dimmed screen.
const DARK_MATERIAL = {
    tint: [0.20, 0.21, 0.24],
    tintStrength: 0.42,
    blurRadius: 30,
    brightness: 1.12,
    contrast: 1.0,
    saturation: 1.8,
};

const LIGHT_MATERIAL = {
    tint: [0.96, 0.96, 0.98],
    tintStrength: 0.58,
    blurRadius: 30,
    brightness: 1.08,
    contrast: 1.0,
    saturation: 1.8,
};

// A faint diagonal edge light with a wide, soft shadow, in place of the bright
// bands along the top and bottom.
const OPTICS = {
    light_angle_deg: 125,
    rim_width: 1.4,
    rim_intensity: 0.16,
    rim_directional_power: 1.0,
    ao_intensity: 0.08,
    displacement_scale: 7,
    shadow_radius: 80,
    shadow_intensity: 0.34,
};

export class EndSessionGlass {
    #dialog;
    #card;
    #surface = null;
    #loop;
    #settings;
    #dark = false;

    constructor(path) {
        const dialog = Main.endSessionDialog;
        const card = dialog?.dialogLayout?.get_children().find(
            child => child instanceof St.Widget && child.has_style_class_name('end-session-dialog'));
        if (!glassAvailable || !card)
            return;

        this.#dialog = dialog;
        this.#card = card;
        this.#loop = new FrameLoop(() => this.#sync());

        this.#settings = St.Settings.get();
        this.#settings.connectObject('notify::color-scheme', () => this.#syncAppearance(), this);
        this.#syncAppearance();

        card.connectObject('notify::mapped', () => {
            if (card.mapped) {
                this.#prepare(path);
                this.#loop.start();
            } else {
                this.#loop.stop();
                this.#surface?.hide();
                this.#card.remove_style_class_name(GLASS_CLASS);
            }
        }, this);

        if (card.mapped) {
            this.#prepare(path);
            this.#loop.start();
        }
    }

    #prepare(path) {
        if (this.#surface)
            return;

        this.#surface = new GlassSurface({path, owner: 'end-session', group: 'menu', material: DARK_MATERIAL});
        this.#surface.setLookOverrides(this.#dark ? DARK_MATERIAL : LIGHT_MATERIAL);
        this.#surface.setOptics(OPTICS);
        const layout = this.#dialog.dialogLayout;
        layout.get_parent().insert_child_below(this.#surface.actor, layout);
    }

    #syncAppearance() {
        this.#dark = this.#settings.color_scheme === St.SystemColorScheme.PREFER_DARK;
        if (this.#dark)
            this.#card.add_style_class_name(DARK_CLASS);
        else
            this.#card.remove_style_class_name(DARK_CLASS);

        this.#surface?.setLookOverrides(this.#dark ? DARK_MATERIAL : LIGHT_MATERIAL);
    }

    #sync() {
        const layout = this.#dialog.dialogLayout;
        const monitor = monitorOf(this.#card);
        const [x, y, width, height] = screenRect(this.#card);
        if (!monitor || !(width > 0 && height > 0))
            return;

        // The glass shares the modal's opacity through the stack. Follow the
        // layout's separate fade when GNOME acknowledges a dialog response.
        this.#surface.setOpacity(layout.opacity);
        const [parentX, parentY] = screenRect(layout.get_parent());
        this.#surface.sync([[x, y, width, height, RADIUS]], monitor,
            [monitor.x - parentX, monitor.y - parentY]);

        if (this.#surface.ready)
            this.#card.add_style_class_name(GLASS_CLASS);
    }

    destroy() {
        if (!this.#card)
            return;

        this.#loop.stop();
        this.#settings.disconnectObject(this);
        this.#card.disconnectObject(this);
        this.#card.remove_style_class_name(GLASS_CLASS);
        this.#card.remove_style_class_name(DARK_CLASS);
        this.#surface?.destroy();
        this.#surface = null;
        this.#card = null;
        this.#dialog = null;
    }
}
