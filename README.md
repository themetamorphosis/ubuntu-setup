# ubuntu-setup

My Ubuntu 26.04 (GNOME 50, Wayland) desktop: a macOS-style **MacTahoe** look, liquid-glass extensions, and my apps. Restore it with one command.

## Fresh install → my PC

```bash
sudo apt install -y git
git clone https://github.com/themetamorphosis/ubuntu-setup.git ~/ubuntu-setup
cd ~/ubuntu-setup && ./install.sh
```

It installs the look, extensions and settings, then **asks** whether you also want the apps (listed below) and, if there's an NVIDIA GPU, the driver. Answering no keeps it look-only, and then it doesn't need `sudo` at all.

Then **log out and back in** (reboot if the NVIDIA driver was installed).

Options: `--apps` / `--no-apps` (skip the question), `--no-nvidia`, `--extras <file-or-url>`.
Safe to re-run. Overwritten config files get a one-time `*.pre-ubuntu-setup` backup.

## What it sets up

| | |
|---|---|
| **Look** | MacTahoe GTK/shell themes (Dark-solid), MacTahoe icons + cursor, libadwaita (GTK4) theme with overrides, SF Pro fonts\* |
| **Extensions** | Just Perfection, macOS Control Center, Liquid Glass, Liquid Glass Widgets, AppMenu, Stage Mode Arc, Kiwi, Dhruva dock, Rounded Window Corners, User Themes, Workspace Shortcuts / App Launch, + Ubuntu's Tiling Assistant & AppIndicators |
| **GNOME settings** | All dconf settings: keybindings (Alt+Return terminal, Alt+B browser, Alt+F fullscreen, Alt+D spotlight…), extension settings, app folders, touchpad, mutter… |
| **Apps (apt)** *(optional)* | Brave, ChatGPT, Claude, GitHub CLI, kitty, mpv, Celluloid, Resources, btop, Docker, Discord |
| **Apps (snap/flatpak)** *(optional)* | Zed editor, Steam (+ kisak-fresh graphics), Telegram, YACReader |
| **Configs** | Zed (Onyx theme, VSCode keymap), kitty, btop (tokyo-night), GTK 3/4, fontconfig, default apps (Brave, mpv, kitty), git (gh credential helper) |

## Private extras (fonts + wallpapers)

Apple fonts and the macOS wallpapers can't be shared publicly, so they are **not in this repo**.
`./export.sh` packs them into `~/ubuntu-setup-extras.tar.gz` (~600 MB). Keep that file on a USB stick or cloud drive.

On the new PC, `install.sh` finds it automatically if it's in `~/`, `~/Downloads`, the repo folder, or a mounted USB drive. You can also pass it directly:

```bash
./install.sh --extras /path/to/ubuntu-setup-extras.tar.gz
./install.sh --extras https://example.com/my-private-link.tar.gz
```

Without it, everything else still installs and you get Ubuntu's default wallpaper and fonts.

## Updating the repo after changing your setup

```bash
cd ~/ubuntu-setup && ./export.sh
git add -A && git commit -m "update setup" && git push
```

`export.sh` re-captures themes, icons, extensions, configs, dconf settings (with history, window positions and similar private data filtered out), snaps, flatpaks, and apt repos.
`packages/apt.txt` is hand-edited, so add new apt packages there yourself.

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
extras/           (git-ignored) fonts + wallpapers
```

Not included: hardware-specific settings (monitors), browser profiles and app logins, SSH/GPG keys.
