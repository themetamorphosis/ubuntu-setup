import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {hexToColorArray} from './animation.js';
import {BackdropGlass} from './rendering/backdropGlass.js';

export class ModalDialogGlass {
    constructor(extensionPath, settings, logger) {
        this._params = {extensionPath, settings, logger};
        this._surfaces = new Map();
    }

    setup() {
        this._group = Main.layoutManager.modalDialogGroup;
        this._group.connectObject('child-added', () => this._queueScan(), this);
        global.stage.connectObject('before-update', () => {
            for (const {glass} of this._surfaces.values()) {
                if (glass.mapped)
                    glass.syncSources();
            }
        }, this);
        this._queueScan();
    }

    _queueScan() {
        // ModalDialog adds itself to the group before building its contents.
        this._scanId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._scanId = 0;
            for (const dialog of this._group.get_children()) {
                if (!this._surfaces.has(dialog))
                    this._attach(dialog);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _attach(dialog) {
        const layout = dialog.dialogLayout;
        const card = layout?._dialog;
        if (dialog.constructor.name !== 'AuthenticationDialog' || !card?.has_style_class_name('prompt-dialog'))
            return;

        const backedClass = 'authentication-glass-backed';
        const {settings} = this._params;
        const glass = new BackdropGlass({...this._params, owner: 'authentication'});
        // The backdrop must follow the card without contributing to its preferred size.
        glass.set_size(0, 0);
        glass.add_constraint(new Clutter.BindConstraint({
            source: card,
            coordinate: Clutter.BindCoordinate.ALL,
        }));
        glass.setCornerRadius(24);
        glass.setPadding(12);
        glass.setTintColor(...hexToColorArray(settings.get_string('panel-menu-tint-color')));
        glass.setTintStrength(settings.get_double('panel-menu-tint-strength'));
        glass.setBlurRadius(settings.get_int('panel-menu-blur-radius'));
        glass.setLiveGeometryHook(() => {
            const [width, height] = glass.get_size();
            const [x, y] = card.get_position();
            const [glassX, glassY] = glass.get_position();
            const [cardWidth, cardHeight] = card.get_size();
            if (width < 1 || height < 1 || cardWidth < 1 || cardHeight < 1)
                return;
            glass.setResolution(width, height);
            glass.setGlassGeometry(x - glassX, y - glassY, cardWidth, cardHeight);
        });
        // A paint-only sibling behind the dialog keeps the original content and modal grab intact.
        layout.insert_child_below(glass, card);
        card.add_style_class_name(backedClass);
        this._surfaces.set(dialog, {card, glass, backedClass});
        dialog.connectObject('destroy', () => this._detach(dialog), this);
    }

    _detach(dialog) {
        const {card, glass, backedClass} = this._surfaces.get(dialog);
        this._surfaces.delete(dialog);
        dialog.disconnectObject(this);
        card.remove_style_class_name(backedClass);
        glass.cleanup();
        glass.destroy();
    }

    cleanup() {
        global.stage.disconnectObject(this);
        this._group?.disconnectObject(this);
        if (this._scanId)
            GLib.source_remove(this._scanId);
        this._scanId = 0;
        for (const dialog of this._surfaces.keys())
            this._detach(dialog);
    }
}
