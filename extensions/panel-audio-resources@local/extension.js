import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {BarLevel} from 'resource:///org/gnome/shell/ui/barLevel.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Button as PanelButton} from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

const CONTROL_CENTER = 'macos-control-center@keyunge.dev';
const glyphs = [0,1,2,3].map(i => new Gio.FileIcon({file: Gio.File.new_for_uri(import.meta.url).get_parent().get_child('sound'+i+'-symbolic.svg')}));
const OUTPUT_ICONS = ['audio-volume-muted-symbolic', 'audio-volume-low-symbolic',
    'audio-volume-medium-symbolic', 'audio-volume-high-symbolic'];
const INPUT_ICONS = ['microphone-sensitivity-muted-symbolic',
    'microphone-sensitivity-high-symbolic'];

function addHeading(box, title) {
    const row = new St.BoxLayout({style_class: 'panel-audio-resources-heading'});
    const name = new St.Label({text: title, x_expand: true});
    const value = new St.Label({style_class: 'panel-audio-resources-value'});
    row.add_child(name);
    row.add_child(value);
    box.add_child(row);
    return value;
}

class AudioRow {
    constructor(box, name, icons, maxVolume, onIconChanged = null) {
        this._name = name;
        this._icons = icons;
        this._maxVolume = maxVolume;
        this._onIconChanged = onIconChanged;
        this._value = addHeading(box, name);

        const row = new St.BoxLayout({style_class: 'panel-audio-resources-audio-row'});
        this._icon = new St.Icon({style_class: 'popup-menu-icon', icon_name: icons[0]});
        this._mute = new St.Button({
            style_class: 'button panel-audio-resources-mute',
            child: this._icon,
            can_focus: true,
        });
        this._mute.connect('clicked', () => {
            const stream = this._stream;
            if (!stream)
                return;

            if (stream.is_muted && stream.volume === 0) {
                stream.volume = Math.round(this._maxVolume * 0.25);
                stream.push_volume();
            }
            stream.change_is_muted(!stream.is_muted);
        });

        this._slider = new Slider(0);
        this._slider.x_expand = true;
        this._slider.y_align = Clutter.ActorAlign.CENTER;
        this._slider.accessible_name = `${name} volume`;
        this._sliderId = this._slider.connect('notify::value', () => {
            const stream = this._stream;
            if (!stream)
                return;

            const volume = Math.round(this._slider.value * this._maxVolume);
            stream.volume = volume;
            stream.push_volume();
            if (stream.is_muted !== (volume === 0))
                stream.change_is_muted(volume === 0);
        });

        row.add_child(this._mute);
        row.add_child(this._slider);
        box.add_child(row);
    }

    setStream(stream) {
        this._disconnect();
        this._stream = stream;
        if (stream) {
            this._signals = [
                stream.connect('notify::volume', () => this._sync()),
                stream.connect('notify::is-muted', () => this._sync()),
            ];
        }
        this._sync();
    }

    _sync() {
        const stream = this._stream;
        const volume = stream ? stream.volume / this._maxVolume : 0;
        const muted = stream?.is_muted ?? true;
        const iconIndex = muted ? 0 : Math.ceil(Math.min(volume, 1) * (this._icons.length - 1));
        const iconName = this._icons[iconIndex];

        this._icon.icon_name = iconName;
        this._onIconChanged?.(iconName);
        this._value.text = !stream ? 'No device' : muted ? 'Muted' : `${Math.round(volume * 100)}%`;
        this._mute.accessible_name = muted ? `Unmute ${this._name}` : `Mute ${this._name}`;
        this._mute.reactive = this._mute.can_focus = Boolean(stream);
        this._slider.reactive = this._slider.can_focus = Boolean(stream);
        this._slider.opacity = stream ? 255 : 105;
        this._slider.block_signal_handler(this._sliderId);
        this._slider.value = muted ? 0 : volume;
        this._slider.unblock_signal_handler(this._sliderId);
    }

    _disconnect() {
        for (const id of this._signals ?? [])
            this._stream.disconnect(id);
        this._signals = [];
    }

    destroy() {
        this._disconnect();
    }
}

function readProcFile(path) {
    try {
        const [, contents] = GLib.file_get_contents(path);
        return new TextDecoder().decode(contents);
    } catch {
        return '';
    }
}

function cpuTimes() {
    const line = readProcFile('/proc/stat').split('\n', 1)[0];
    if (!line.startsWith('cpu '))
        return null;

    // Guest time is already included in user and nice time.
    const times = line.trim().split(/\s+/).slice(1, 9).map(Number);
    if (times.length < 4 || times.some(time => !Number.isFinite(time)))
        return null;

    return {total: times.reduce((sum, time) => sum + time, 0),
        idle: times[3] + (times[4] ?? 0)};
}

function memoryUsage() {
    const data = readProcFile('/proc/meminfo');
    const total = Number(data.match(/^MemTotal:\s+(\d+)/m)?.[1]);
    const available = Number(data.match(/^MemAvailable:\s+(\d+)/m)?.[1]);
    if (!(total > 0) || !(available >= 0 && available <= total))
        return null;

    return {total, used: total - available};
}

const AudioResourcesButton = GObject.registerClass(
class AudioResourcesButton extends PanelButton {
    _init() {
        super._init(0.5, 'Sound and System Usage');
        this._icon = new St.Icon({
            style_class: 'system-status-icon',
            gicon: glyphs[0], icon_size: 19,
        });
        this.add_child(this._icon);
        this.menu.box.add_style_class_name('panel-audio-resources-menu');

        this._mixer = getMixerControl();
        const volumeMax = this._mixer.get_vol_max_norm();
        const audio = this._addContent();
        this._output = new AudioRow(audio, 'Output', OUTPUT_ICONS, volumeMax,
            iconName => (this._icon.gicon = glyphs[OUTPUT_ICONS.indexOf(iconName)]));
        this._input = new AudioRow(audio, 'Microphone', INPUT_ICONS, volumeMax);
        this._mixer.connectObject(
            'state-changed', () => this._syncAudio(),
            'default-sink-changed', () => this._syncAudio(),
            'default-source-changed', () => this._syncAudio(),
            this);
        this._syncAudio();

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const resources = this._addContent();
        this._cpu = this._addMeter(resources, 'CPU');
        this._memory = this._addMeter(resources, 'RAM');
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addSettingsAction('Sound Settings…', 'gnome-sound-panel.desktop');

        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open) {
                this._cpu.value.text = 'Sampling…';
                this._cpu.bar.value = 0;
                this._updateResources();
                this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                    this._updateResources();
                    return GLib.SOURCE_CONTINUE;
                });
            } else {
                this._stopSampling();
            }
        });

        this.connect('destroy', () => {
            this._stopSampling();
            this._mixer.disconnectObject(this);
            this._input.destroy();
            this._output.destroy();
        });
    }

    _addContent() {
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'panel-audio-resources-content',
            x_expand: true,
        });
        item.add_child(box);
        this.menu.addMenuItem(item);
        return box;
    }

    _addMeter(box, name) {
        const value = addHeading(box, name);
        const bar = new BarLevel({
            style_class: 'barlevel panel-audio-resources-meter',
            accessible_name: `${name} usage`,
        });
        box.add_child(bar);
        return {value, bar};
    }

    _syncAudio() {
        this._output.setStream(this._mixer.get_default_sink());
        const source = this._mixer.get_default_source();
        this._input.setStream(source && !source.get_name()?.endsWith('.monitor') ? source : null);
    }

    _updateResources() {
        const current = cpuTimes();
        const previous = this._lastCpu;
        this._lastCpu = current;
        if (current && previous && current.total > previous.total) {
            const fraction = Math.clamp(1 - (current.idle - previous.idle) /
                (current.total - previous.total), 0, 1);
            this._cpu.value.text = `${Math.round(fraction * 100)}%`;
            this._cpu.bar.value = fraction;
        } else if (!current) {
            this._cpu.value.text = 'Unavailable';
            this._cpu.bar.value = 0;
        }

        const memory = memoryUsage();
        if (memory) {
            const gib = 1024 * 1024;
            const fraction = memory.used / memory.total;
            this._memory.value.text = `${(memory.used / gib).toFixed(1)} / ` +
                `${(memory.total / gib).toFixed(1)} GiB (${Math.round(fraction * 100)}%)`;
            this._memory.bar.value = fraction;
        } else {
            this._memory.value.text = 'Unavailable';
            this._memory.bar.value = 0;
        }
    }

    _stopSampling() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
        this._lastCpu = null;
    }
});

export default class AudioResourcesExtension extends Extension {
    enable() {
        this._button = new AudioResourcesButton();
        const rightBox = Main.panel._rightBox;
        const control = Main.panel.statusArea[CONTROL_CENTER]?.container;
        const position = rightBox.get_children().indexOf(control);
        Main.panel.addToStatusArea(this.uuid, this._button, position < 0 ? 0 : position, 'right');
    }

    disable() {
        this._button?.destroy();
        this._button = null;
    }
}
