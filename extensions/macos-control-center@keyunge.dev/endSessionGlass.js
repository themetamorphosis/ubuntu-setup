// SPDX-License-Identifier: MIT

import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {FrameLoop, GlassSurface, glassAvailable, monitorOf, screenRect} from './glassSurface.js';

const RADIUS = 24;
const DARK_CLASS = 'cc-end-session-dark';
const GLASS_CLASS = 'cc-end-session-glass';

const DARK_MATERIAL = {
    tint: [0.10, 0.10, 0.14],
    tintStrength: 0.30,
    blurRadius: 10,
    saturation: 1.4,
};

const LIGHT_MATERIAL = {
    tint: [1, 1, 1],
    tintStrength: 0.52,
    blurRadius: 10,
    saturation: 1.25,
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
        this.#surface.setLookOverrides(this.#dark ? null : LIGHT_MATERIAL);
        const layout = this.#dialog.dialogLayout;
        layout.get_parent().insert_child_below(this.#surface.actor, layout);
    }

    #syncAppearance() {
        this.#dark = this.#settings.color_scheme === St.SystemColorScheme.PREFER_DARK;
        if (this.#dark)
            this.#card.add_style_class_name(DARK_CLASS);
        else
            this.#card.remove_style_class_name(DARK_CLASS);

        this.#surface?.setLookOverrides(this.#dark ? null : LIGHT_MATERIAL);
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
