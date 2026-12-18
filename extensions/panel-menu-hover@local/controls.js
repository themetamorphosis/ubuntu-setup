import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
const center=Clutter.ActorAlign.CENTER;
const box=(style_class,vertical=false)=>new St.BoxLayout({style_class,orientation:vertical?Clutter.Orientation.VERTICAL:Clutter.Orientation.HORIZONTAL});
const label=(text,style_class='mc-label')=>new St.Label({text,style_class,y_align:center});
const icon=(icon_name,size=17)=>new St.Icon({icon_name,icon_size:size,y_align:center});
function button(name,child,action,style_class='mc-round'){
    const b=new St.Button({accessible_name:name,child,style_class,can_focus:true});
    b.connect('clicked',action);
    return b;
}
export class Controls {
    constructor(q) {
        this.menu=q.menu;
        this.grid=this.menu._grid;
        this.page=box('mc-home',true);
        const top=box('mc-row');
        this.page.add_child(top);
        const left=box('mc-links',true);
        top.add_child(left);
        const first=key=>q[key]?.quickSettingsItems?.[0];
        const settings=id=>{
            this.menu.close();
            const sys=Shell.AppSystem.get_default();
            (sys.lookup_app('gnome-'+id+'-panel.desktop')??sys.lookup_app('org.gnome.Settings.desktop'))?.activate();
        };
        const link=(name,symbol,target,action)=>{
            const row=box('mc-link');row.x_expand=true;
            const glyph=icon(symbol,16);glyph.add_style_class_name('mc-dot');
            row.add_child(glyph);row.add_child(label(name));
            const b=button(name,row,action,'mc-line');b.child.x_align=Clutter.ActorAlign.START;
            b.x_align=Clutter.ActorAlign.FILL;
            left.add_child(b);
            if(target){
                const sync=()=>target.checked?glyph.add_style_class_name('mc-on'):glyph.remove_style_class_name('mc-on');
                target.connectObject('notify::checked',sync,b);
                sync();
            }
        };
        const wifi=q._network?._wirelessToggle;
        const net=wifi?.visible?wifi:q._network?._wiredToggle;
        link(wifi?.visible?'Wi-Fi':'Network',wifi?.visible?'network-wireless-signal-excellent-symbolic':'network-wired-symbolic',net,()=>settings(wifi?.visible?'wifi':'network'));
        link('Bluetooth','bluetooth-symbolic',first('_bluetooth'),()=>settings('bluetooth'));
        const dnd=first('_doNotDisturb');
        link('Focus','weather-clear-night-symbolic',dnd,()=>{if(dnd)dnd.checked=!dnd.checked;});
        const media=box('mc-media',true);top.add_child(media);
        const note=icon('audio-x-generic-symbolic',21);
        note.x_align=Clutter.ActorAlign.START;
        media.add_child(note);
        const title=label('Not Playing'),artist=label('','mc-detail');
        media.add_child(title);media.add_child(artist);
        const transport=box('mc-transport');media.add_child(transport);
        const source=Main.panel.statusArea.dateMenu._messageList._messageView._mediaSource;
        let player=null;
        const play=icon('media-playback-start-symbolic',20);
        const prev=button('Previous',icon('media-skip-backward-symbolic'),()=>player?.previous(),'mc-key');
        const toggle=button('Play or pause',play,()=>player?.playPause(),'mc-key');
        const next=button('Next',icon('media-skip-forward-symbolic'),()=>player?.next(),'mc-key');
        for (const b of [prev,toggle,next])transport.add_child(b);
        const sync=()=>{
            const players=source?.players??[];
            player=players.find(p=>p.status==='Playing')??players[0];
            title.text=player?.trackTitle||'Not Playing';
            artist.text=player?.trackArtists?.join(' · ')||'';
            play.icon_name=player?.status==='Playing'?'media-playback-pause-symbolic':'media-playback-start-symbolic';
            prev.reactive=!!player?.canGoPrevious;next.reactive=!!player?.canGoNext;toggle.reactive=!!player;
        };
        const watch=()=>{
            for(const p of source?.players??[]){
                p.disconnectObject(media);
                if(this.menu.isOpen)p.connectObject('changed',sync,media);
            }
            sync();
        };
        source?.connectObject('player-added',watch,'player-removed',watch,media);
        const tools=box('mc-tools');this.page.add_child(tools);
        const tool=(name,symbol,fn,item)=>{
            const b=button(name,icon(symbol,19),fn);
            tools.add_child(b);
            if(item){
                const refresh=()=>item.checked?b.add_style_class_name('mc-lit'):b.remove_style_class_name('mc-lit');
                item.connectObject('notify::checked',refresh,b);refresh();
            }
        };
        const dark=first('_darkMode'),night=first('_nightLight');
        tool('Dark Mode','weather-clear-night-symbolic',()=>dark?.emit('clicked',1),dark);
        tool('Night Light','night-light-symbolic',()=>{if(night?.visible)night.checked=!night.checked;else settings('display');},night);
        tool('Screenshot','camera-photo-symbolic',()=>{this.menu.close(0);Main.screenshotUI.open();});
        tool('Displays','video-display-symbolic',()=>settings('display'));
        tool('Settings','emblem-system-symbolic',()=>settings('settings'));
        const bar=(name,key,symbol)=>{
            const item=first(key);
            if(!item?.slider)return;
            const row=box('mc-card',true);
            const heading=box('mc-heading');
            heading.add_child(icon(symbol,15));heading.add_child(label(name));
            row.add_child(heading);
            const slider=new Slider(item.slider.value);
            slider.accessible_name=name;
            slider.add_style_class_name('mc-bar');
            const refresh=()=>{
                slider.maximum_value=item.slider.maximum_value;
                slider.value=item.slider.value;
                row.visible=item.visible;
            };
            item.connectObject('notify::visible',refresh,row);
            item.slider.connectObject('notify::value',refresh,'notify::maximum-value',refresh,row);
            slider.connect('notify::value',()=>{if(item.slider.value!==slider.value)item.slider.value=slider.value;});
            row.add_child(slider);this.page.add_child(row);refresh();
        };
        bar('Display','_brightness','display-brightness-symbolic');
        bar('Sound','_volumeOutput','audio-volume-high-symbolic');
        const all=button('All Controls',label('All Controls   ›'),()=>this.switchPage(true),'mc-more');
        this.page.add_child(all);
        this.back=button('Control Center',label('‹   Control Center'),()=>this.switchPage(false),'mc-more');
        this.menu.box.insert_child_at_index(this.back,0);
        this.menu.box.add_child(this.page);
        this.menu.connectObject('open-state-changed',(_,opened)=>{
            if(opened)this.switchPage(false);
            watch();
        },this.page);
        this.switchPage(false);
    }
    switchPage(full){
        this.back.visible=full;
        this.grid.visible=full;
        if(full) for(const c of this.menu._overlay.get_constraints()) if(c instanceof Clutter.BindConstraint && !Number.isFinite(c.offset)) c.offset=0;
        this.menu._overlay.visible=full;
        this.page.visible=!full;
    }
    destroy(){
        this.switchPage(true);
        this.grid.show();
        this.menu._overlay.show();
        this.page.destroy();
        this.back.destroy();
    }
}
