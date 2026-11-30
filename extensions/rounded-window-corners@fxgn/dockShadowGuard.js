import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';

import {CLIP_SHADOW_EFFECT} from './utils/constants.js';

const GUARD_EFFECT = 'Dock Animation Shadow Guard';

const DockShadowGuard = GObject.registerClass({
    GTypeName: 'RwcDockShadowGuard',
}, class DockShadowGuard extends Clutter.Effect {
    vfunc_paint(node, paintContext, paintFlags) {
        const source = this.get_actor().get_constraints().find(
            constraint => constraint instanceof Clutter.BindConstraint)?.source;

        // Dhruva deforms the window actor. The separately drawn shadow should
        // only be visible once the window is back to its normal shape.
        if (source?.get_effect('we-minimize-effect') ||
            source?.get_effect('we-unminimize-effect'))
            return;

        super.vfunc_paint(node, paintContext, paintFlags);
    }
});

function guardShadow(shadow) {
    const clip = shadow.get_effect(CLIP_SHADOW_EFFECT);
    if (!clip || shadow.get_effect(GUARD_EFFECT))
        return;

    // Run before the offscreen clipping effect, which may reuse its texture.
    shadow.remove_effect(clip);
    shadow.add_effect_with_name(GUARD_EFFECT, new DockShadowGuard());
    shadow.add_effect_with_name(CLIP_SHADOW_EFFECT, clip);
}

export function guardDockAnimationShadows() {
    const group = global.window_group;
    const id = group.connect('child-added', (_group, child) => guardShadow(child));
    for (const child of group.get_children())
        guardShadow(child);

    return () => {
        group.disconnect(id);
        for (const child of group.get_children()) {
            if (child.get_effect(GUARD_EFFECT))
                child.remove_effect_by_name(GUARD_EFFECT);
        }
    };
}
