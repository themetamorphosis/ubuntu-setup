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
        this._visible = new Set();
        this._frameId = 0;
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
        // Control Center owns end-session glass. Other modals share one backdrop.
        if (!card || hasClass(card, 'end-session-dialog'))
            return;
        const owner = hasClass(card, 'prompt-dialog') ? 'credential-prompt' : 'system-dialog';
        this._attach(card, card, owner, 24, true);
    }

    _addFolder(dialog) {
        if (dialog instanceof AppFolderDialog)
            this._attach(dialog._viewBox, dialog, 'app-folder', 32);
    }

    _attach(card, anchor, owner, radius, bind = false) {
        const parent = anchor?.get_parent();
        if (!card || !parent || this._surfaces.has(card))
            return;

        const {BackdropGlass, hexToColorArray, settings, path, isActorValid} = this._renderer;
        const freezeBackdrop = owner !== 'overview-search' && owner !== 'app-folder';
        const glass = new BackdropGlass({
            extensionPath: path, settings, logger: console, owner, outline: 'menu', freezeBackdrop,
        });
        glass.hide();
        glass.setIsDock(false);
        glass.setCornerRadius(radius);
        glass.setPadding(0);
        glass.setCornerSmoothingEnabled(false);
        // Credential labels stay white over both light and dark windows.
        const credential = owner === 'credential-prompt';
        const tint = credential ? '#171923' : settings.get_string('menu-tint-color');
        glass.setTintColor(...hexToColorArray(tint));
        glass.setTintStrength(credential ? 0.72 : 0.30 + 0.70 * settings.get_double('menu-tint-strength'));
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
        card.connectObject('destroy', () => this._detach(card, true),
            'notify::mapped', () => this._updateMapped(surface), this);
        glass.connectObject('destroy', () => {
            this._visible.delete(surface);
            this._updateFrameLoop();
            this._surfaces.delete(card);
            if (isActorValid(card)) {
                card.disconnectObject(this);
                card.remove_style_class_name(STYLE_CLASS);
            }
            glass.cleanup();
        }, this);
        this._updateMapped(surface);
    }

    _updateMapped(surface) {
        if (surface.card.mapped)
            this._visible.add(surface);
        else {
            this._visible.delete(surface);
            surface.glass.hide();
        }
        this._updateFrameLoop();
    }

    _updateFrameLoop() {
        if (this._visible.size && !this._frameId) {
            this._frameId = global.stage.connect('before-update', () => {
                for (const surface of this._visible)
                    this._sync(surface);
            });
        } else if (!this._visible.size && this._frameId) {
            global.stage.disconnect(this._frameId);
            this._frameId = 0;
        }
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
        const opacity = parent.get_paint_opacity();
        if (!opacity)
            return;

        let moved = false;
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
                moved = true;
            }
            if (surface.size?.[0] !== width || surface.size?.[1] !== height) {
                glass.set_size(width, height);
                glass.setResolution(width, height);
                glass.setGlassGeometry(0, 0, width, height);
                surface.size = [width, height];
                moved = true;
            }
        }

        const relativeOpacity = Math.min(255, Math.round(card.get_paint_opacity() * 255 / opacity));
        if (glass.opacity !== relativeOpacity)
            glass.opacity = relativeOpacity;
        if (!glass.visible)
            glass.show();
        glass.syncSources(moved);
        if (!card.has_style_class_name(STYLE_CLASS) && glass.backdropCopy())
            card.add_style_class_name(STYLE_CLASS);
    }

    _detach(card, destroying = false) {
        const surface = this._surfaces.get(card);
        if (!surface)
            return;
        const {glass} = surface;
        this._surfaces.delete(card);
        this._visible.delete(surface);
        this._updateFrameLoop();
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
        for (const [group] of this._groups)
            group.disconnectObject(this);
        for (const switcher of this._switchers)
            switcher.disconnectObject(this);
        this._switchers.clear();
        for (const card of this._surfaces.keys())
            this._detach(card);
    }
}
