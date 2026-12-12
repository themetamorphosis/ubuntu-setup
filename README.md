# ubuntu-setup

My Ubuntu 26.04 (GNOME 50, Wayland) desktop: a macOS-style **MacTahoe** look, liquid-glass extensions, and my apps. Restore it with one command.

## Restore on Ubuntu 26.04

Run this in a terminal inside your GNOME desktop session. It installs the desktop setup and apps. Put the private archive in `~/Downloads` first to restore the same wallpaper, lock screen and fonts.

```bash
sudo apt-get update && sudo apt-get install -y git && (
  setup_dir=$(mktemp -d) &&
  trap 'rm -rf -- "$setup_dir"' EXIT &&
  git clone --depth 1 https://github.com/themetamorphosis/ubuntu-setup.git "$setup_dir" &&
  "$setup_dir/install.sh" --apps --no-nvidia
)
```

Log out and back in to load the extensions. The command uses the machine's existing graphics driver. Omit `--no-nvidia` to get the driver prompt on NVIDIA hardware, and reboot if you install a driver.
Use `--no-apps` for desktop settings only. Running `./install.sh` from a checkout prompts before installing apps and needs no sudo for the desktop-only setup.
Overwritten config files get a one-time `*.pre-ubuntu-setup` backup.

## What it sets up

| | |
|---|---|
| **Look** | MacTahoe GTK and shell themes, MacTahoe icons and cursor, GTK 3 and GTK 4 overrides, SF Pro fonts and wallpaper with the private archive |
| **Extensions** | Liquid Glass menus and dock, Liquid Glass Widgets, GClip and its Liquid Glass companion, Lockscreen Studio, macOS Control Center, Dhruva dock, AppMenu, Kiwi, Just Perfection, Rounded Window Corners, Panel Menu Hover, Sound & System Usage, User Themes, workspace shortcuts, Tiling Assistant and AppIndicators |
| **GNOME settings** | Keybindings (Alt+Return terminal, Alt+B browser, Alt+F fullscreen, Alt+D Spotlight), dock and app layout, touchpad, three workspaces, night light and extension settings |
| **Apps (apt)** *(optional)* | Brave, ChatGPT, Claude, GitHub CLI, kitty, mpv, Celluloid, Resources, btop, Docker, Discord, GSmartControl, MangoDisk, IBus Cangjie tables and Iriun Webcam with the private archive |
| **Apps (snap/flatpak)** *(optional)* | Zed editor, Steam (+ kisak-fresh graphics), Telegram, LibreOffice, YACReader |
| **Configs** | Zed (Onyx theme, VSCode keymap, reuse the existing window from the CLI), kitty, btop (tokyo-night), GTK 3/4, fontconfig, default apps (Brave, mpv, kitty), git (gh credential helper) |

## Lock screen

Both MacTahoe themes style the lock screen clock and password field. Restore leaves your automatic locking, idle timeout and accessibility preferences in place.

To keep the display on after locking, enable **Keep Lock Screen Visible** in Extensions after logging back in. It suppresses GNOME’s screen saver activation signal, so other apps listening for that signal may miss lock events. The extension is off by default on restore.

## Private extras

`./export.sh` packages the local fonts, wallpapers, and the installed Iriun Webcam version's installer if its `.deb` is in `~/Downloads`. The archive is private and defaults to `~/ubuntu-setup-extras.tar.gz`. Set `EXTRAS_OUTPUT` to save it elsewhere.

On the new PC, `install.sh` finds it automatically if it's in `~/`, `~/Downloads`, the repo folder, or a mounted USB drive. You can also pass it directly:

```bash
./install.sh --extras /path/to/ubuntu-setup-extras.tar.gz
./install.sh --extras https://example.com/my-private-link.tar.gz
```

Without the archive, the desktop and lock screen use Ubuntu's default wallpaper and the system substitutes available fonts.

## Updating the repo after changing your setup

```bash
cd ~/ubuntu-setup && ./export.sh
git add -A && git commit -m "update setup" && git push
```

`export.sh` re-captures themes, icons, extensions, selected config files and GNOME settings, snaps, and flatpaks. Review the diff before pushing. Update `packages/apt.txt` and `apt/` by hand when you change your APT setup.

## Layout

```
install.sh        one-click restore
export.sh         capture current PC → repo
packages/         apt.txt, snap.txt, flatpak.txt
apt/              third-party repo definitions + signing keys
themes/ icons/    MacTahoe themes
extensions/       GNOME Shell extensions
home/             dotfiles, mirrored relative to $HOME
dconf/            GNOME settings
extras/           (git-ignored) manually unpacked private assets
```

Display layout, browser profiles and web apps, application logins, clipboard history, and SSH/GPG keys stay local.
