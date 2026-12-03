import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {AppFolderDialog} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import {WorkspaceSwitcherPopup} from 'resource:///org/gnome/shell/ui/workspaceSwitcherPopup.js';

const STYLE_CLASS = 'desktop-glass-backed';

function hasClass(actor, name) {
    return actor?.has_style_class_name?.(name) ?? false;
}

export class DesktopGlass {
    constructor(renderer) {
        this._renderer = renderer;
        this._surfaces = new Map();
        this._switchers = new Set();
        this._pending = new Set();
        this._scanId = 0;
        this._groups = [
            [Main.uiGroup, actor => this._addChrome(actor)],
            [Main.layoutManager.modalDialogGroup, actor => this._addModal(actor)],
            [Main.layoutManager.overviewGroup, actor => this._addFolder(actor)],
        ];
        for (const [group, add] of this._groups) {
            group.connectObject('child-added', (_group, actor) => this._queue(group, add, actor), this);
            for (const actor of group.get_children())
                this._queue(group, add, actor);
        }

        const screenshotPanel = Main.screenshotUI?._panel;
        if (screenshotPanel)
            this._attach(screenshotPanel, screenshotPanel, 'screenshot-toolbar', 28);

        const overview = Main.overview?._overview;
        if (overview && Main.overview.searchEntry)
            this._attach(Main.overview.searchEntry, overview, 'overview-search', 18);

        global.stage.connectObject('before-update', () => {
            for (const surface of this._surfaces.values())
                this._sync(surface);
        }, this);
    }

    _queue(group, add, actor) {
        // Shell actors are often parented before their constructor creates the visible card.
        this._pending.add(() => {
            if (group.get_children().includes(actor))
                add(actor);
        });
        this._scanId ||= GLib.idle_add_once(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._scanId = 0;
            const pending = this._pending;
            this._pending = new Set();
            for (const add of pending)
                add();
        });
    }

    _addChrome(actor) {
        if (hasClass(actor, 'switcher-popup')) {
            // The switcher only allocates its own lists. Place the glass beside the popup.
            const addList = child => {
                if (hasClass(child, 'switcher-list'))
                    this._attach(child, actor, 'window-switcher', 24);
            };
            this._switchers.add(actor);
            actor.connectObject('child-added', (_actor, child) => addList(child),
                'destroy', () => this._switchers.delete(actor), this);
            actor.get_children().forEach(addList);
        } else if (actor instanceof WorkspaceSwitcherPopup) {
            for (const monitorPopup of actor.get_children()) {
                const list = monitorPopup.get_first_child();
                if (hasClass(list, 'workspace-switcher'))
                    this._attach(list, actor, 'workspace-switcher', 20);
            }
        } else if (hasClass(actor, 'window-menu')) {
            this._attach(actor._delegate?.box, actor, 'window-menu', 18);
        } else if (actor._delegate?.sourceActor?.glass &&
            actor._delegate.sourceActor._menu?.actor === actor) {
            this._attach(actor._delegate.box, actor, 'desktop-widget-menu', 18);
        } else if (hasClass(actor, 'dhruva-start-overlay')) {
            const card = actor.get_children().find(child => hasClass(child, 'dhruva-start-menu-box'));
            this._attach(card, card, 'dock-app-menu', 24);
        } else {
            const card = actor.get_children().find(child => hasClass(child, 'dhruva-emoji-card'));
            if (card)
                this._attach(card, card, 'dock-emoji-picker', 20);
            const overflow = actor.get_children().find(child => child.name === 'DhruvaOverflowContainer');
            if (overflow)
                this._attach(overflow, overflow, 'dock-overflow', 16);
        }
    }

    _addModal(dialog) {
        const card = dialog.dialogLayout?._dialog;
        if (!card || hasClass(card, 'end-session-dialog') || dialog.constructor.name === 'AuthenticationDialog')
            return;
        this._attach(card, card, 'system-dialog', 24, true);
    }

    _addFolder(dialog) {
        if (dialog instanceof AppFolderDialog)
            this._attach(dialog._viewBox, dialog, 'app-folder', 32);
    }

    _attach(card, anchor, owner, radius, bind = false) {
        const parent = anchor?.get_parent();
        if (!card || !parent || this._surfaces.has(card))
            return;

        const {BackdropGlass, hexToColorArray, settings, path} = this._renderer;
        const glass = new BackdropGlass({extensionPath: path, settings, logger: console, owner, outline: 'menu'});
        glass.hide();
        glass.setIsDock(false);
        glass.setCornerRadius(radius);
        glass.setPadding(12);
        glass.setTintColor(...hexToColorArray(settings.get_string('menu-tint-color')));
        glass.setTintStrength(settings.get_double('menu-tint-strength'));
        glass.setBlurRadius(settings.get_int('menu-blur-radius'));
        if (bind) {
            glass.set_size(0, 0);
            glass.add_constraint(new Clutter.BindConstraint({
                source: card,
                coordinate: Clutter.BindCoordinate.ALL,
            }));
        }

        const surface = {card, glass, parent, bind, position: null, size: null};
        glass.setLiveGeometryHook(() => {
            // Bin layout can update bound dialog dimensions after the frame hook.
            if (!bind)
                return;
            const [glassWidth, glassHeight] = glass.get_size();
            const bounds = this._boundsInside(card, glass);
            if (glassWidth > 0 && glassHeight > 0 && bounds) {
                glass.setResolution(glassWidth, glassHeight);
                glass.setGlassGeometry(...bounds);
            }
        });
        this._surfaces.set(card, surface);
        parent.insert_child_below(glass, anchor);
        card.connectObject('destroy', () => this._detach(card, true), this);
        glass.connectObject('destroy', () => {
            this._surfaces.delete(card);
            glass.cleanup();
        }, this);
        this._sync(surface);
    }

    _boundsInside(card, actor) {
        const [stageX, stageY] = card.get_transformed_position();
        const [stageWidth, stageHeight] = card.get_transformed_size();
        const [start, x, y] = actor.transform_stage_point(stageX, stageY);
        const [end, right, bottom] = actor.transform_stage_point(stageX + stageWidth, stageY + stageHeight);
        const width = Math.round(right - x);
        const height = Math.round(bottom - y);
        if (!start || !end || ![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
            return null;
        return [Math.round(x), Math.round(y), width, height];
    }

    _sync(surface) {
        const {card, glass, parent, bind} = surface;
        if (!card.mapped) {
            if (glass.visible)
                glass.hide();
            return;
        }
        const opacity = parent.get_paint_opacity();
        if (!opacity)
            return;

        if (!bind) {
            const bounds = this._boundsInside(card, parent);
            if (!bounds)
                return;
            let [x, y, width, height] = bounds;
            const insets = card.desktopGlassInsets?.();
            if (insets) {
                x += insets.left;
                y += insets.top;
                width -= insets.left + insets.right;
                height -= insets.top + insets.bottom;
            }
            if (!(width > 0 && height > 0))
                return;
            if (surface.position?.[0] !== x || surface.position?.[1] !== y) {
                glass.set_position(x, y);
                surface.position = [x, y];
            }
            if (surface.size?.[0] !== width || surface.size?.[1] !== height) {
                glass.set_size(width, height);
                glass.setResolution(width, height);
                glass.setGlassGeometry(0, 0, width, height);
                surface.size = [width, height];
            }
        }

        const relativeOpacity = Math.min(255, Math.round(card.get_paint_opacity() * 255 / opacity));
        if (glass.opacity !== relativeOpacity)
            glass.opacity = relativeOpacity;
        if (!glass.visible)
            glass.show();
        glass.syncSources();
        if (!card.has_style_class_name(STYLE_CLASS) && glass.backdropCopy())
            card.add_style_class_name(STYLE_CLASS);
    }

    _detach(card, destroying = false) {
        const surface = this._surfaces.get(card);
        if (!surface)
            return;
        const {glass} = surface;
        this._surfaces.delete(card);
        card.disconnectObject(this);
        if (!destroying)
            card.remove_style_class_name(STYLE_CLASS);
        glass.disconnectObject(this);
        glass.cleanup();
        glass.destroy();
    }

    destroy() {
        if (this._scanId)
            GLib.Source.remove(this._scanId);
        this._pending.clear();
        global.stage.disconnectObject(this);
        for (const [group] of this._groups)
            group.disconnectObject(this);
        for (const switcher of this._switchers)
            switcher.disconnectObject(this);
        this._switchers.clear();
        for (const card of this._surfaces.keys())
            this._detach(card);
    }
}
