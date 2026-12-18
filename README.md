<p align="center">
  <img src="docs/desktop.svg" width="100%" alt="Ubuntu Setup — my MacTahoe and Liquid Glass desktop on Ubuntu 26.04, GNOME 50 and Wayland">
</p>

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> &nbsp; · &nbsp;
  <a href="#desktop">Desktop</a> &nbsp; · &nbsp;
  <a href="#shortcuts">Shortcuts</a> &nbsp; · &nbsp;
  <a href="#private-extras">Private extras</a> &nbsp; · &nbsp;
  <a href="#save-your-setup">Save your setup</a>
</p>

## Quick start

This is my **Ubuntu 26.04** desktop, from the glass menus and dock to the shortcuts I use every day. Run the command below in a terminal inside your **GNOME session** to restore it.

> [!IMPORTANT]
> This installs apps, adds third-party APT repositories, adds your account to the Docker group and applies my GNOME settings. For the desktop alone, replace `--apps` with `--no-apps`. For my fonts and wallpaper, put the [private archive](#private-extras) in `~/Downloads` first.

```bash
sudo apt-get update && sudo apt-get install -y git dconf-cli libglib2.0-bin fontconfig && (
  setup_dir=$(mktemp -d) &&
  trap 'rm -rf -- "$setup_dir"' EXIT &&
  git clone --depth 1 https://github.com/themetamorphosis/ubuntu-setup.git "$setup_dir" &&
  "$setup_dir/install.sh" --apps --no-nvidia
)
```

**Log out and back in** to load the extensions. The command keeps your current graphics driver.

<details>
<summary><strong>Install options and backups</strong></summary>

From a local checkout, run [`./install.sh`](install.sh) to choose interactively.

| Option | What it does |
| --- | --- |
| `--apps` | Install the desktop and apps without the app selection prompt |
| `--no-apps --no-nvidia` | Restore only the desktop, without sudo |
| `--no-nvidia` | Skip the driver prompt. Omit this on NVIDIA hardware to get the prompt, then reboot if you install a driver |
| `--extras FILE` | Use a local archive or a private download URL |

Changed app config files get a one-time `*.pre-ubuntu-setup` backup. An existing `~/.gitconfig` stays in place. The backup does not cover GNOME settings.

</details>

## Desktop

| | What I use |
| --- | --- |
| 🎨 **Appearance** | MacTahoe light and dark themes, matching icons and cursor, GTK 3 and 4 overrides, neutral inset sidebars in Files and Document Viewer |
| 🫧 **Glass** | Liquid Glass menus, dock and widgets, macOS Control Center, rounded window corners |
| 🧭 **Navigation** | Dhruva dock, AppMenu, Panel Menu Hover, five workspaces, Tiling Assistant and touchpad settings |
| 🌙 **After dark** | Night Light off (3900 K when enabled), Lockscreen Studio, a custom clock and a rounded password field |
| 🛠️ **Tools** | GClip with Liquid Glass, Sound & System Usage, Kiwi, Just Perfection, User Themes and AppIndicators |

<details>
<summary><strong>Apps and dotfiles</strong></summary>

- **Browser and communication** — Brave, ChatGPT, Claude, Discord and Telegram.
- **Development** — Zed with Ayu Dark and VSCode keybindings, kitty, GitHub CLI, Docker, Make and G++. Zed reuses the existing window when opened from the terminal.
- **Media and productivity** — Godot 4, LibreSprite, Pixelorama, LibreOffice, YACReader, mpv, Celluloid, Steam with kisak-fresh graphics, IBus Cangjie tables and Iriun Webcam when its installer is in the private archive.
- **System tools** — Resources, btop with Tokyo Night, GSmartControl and MangoDisk.
- **Defaults** — Brave for browsing, mpv for video, kitty for the terminal, fontconfig settings and a GitHub CLI credential helper for new Git configs.

Browse the [APT list](packages/apt.txt), [Snaps](packages/snap.txt), [Flatpaks](packages/flatpak.txt), [direct installs](install.sh) and [dotfiles](home/).

</details>

<details>
<summary><strong>Keep the lock screen visible</strong></summary>

Restore preserves your automatic locking, idle timeout and accessibility preferences. To keep the display on after locking, enable **Keep Lock Screen Visible** in Extensions after logging back in.

This extension is off by default. It suppresses GNOME’s screen saver activation signal, so other apps listening for that signal may miss lock events.

</details>

## Shortcuts

| Action | Keys | Action | Keys |
| --- | --- | --- | --- |
| Terminal | <kbd>Alt</kbd> + <kbd>Enter</kbd> | Browser | <kbd>Alt</kbd> + <kbd>B</kbd> |
| Spotlight | <kbd>Alt</kbd> + <kbd>D</kbd> | Fullscreen | <kbd>Alt</kbd> + <kbd>F</kbd> |

## Private extras

Before wiping the machine, copy `ubuntu-setup-extras.tar.gz` to private storage **off the system drive**. Verify it with `gzip -t ubuntu-setup-extras.tar.gz` after copying. GitHub alone cannot restore the fonts and wallpaper.

For the closest match, use the standard Ubuntu 26.04 GNOME 50 desktop with the same display resolution and scaling. The restore relies on Ubuntu’s bundled shell extensions. Display arrangements, browser-installed web apps, sign-ins and the current state of open windows are outside this backup. The look-only option skips app installation, so some launchers may be absent.

[`./export.sh`](export.sh) bundles local fonts, wallpapers and the installed version of Iriun Webcam if its matching `.deb` is in `~/Downloads`. The archive defaults to `~/ubuntu-setup-extras.tar.gz`. Set `EXTRAS_OUTPUT` to change the destination.

On the new PC, put the archive in `~/Downloads`, your home directory, the repo folder or a mounted USB drive. The installer finds it automatically. Without it, Ubuntu uses available fonts and falls back to its default wallpaper if the saved image is missing.

<details>
<summary><strong>Specify an archive manually</strong></summary>

Choose one of these commands from a local checkout.

```bash
./install.sh --extras /path/to/ubuntu-setup-extras.tar.gz
./install.sh --extras https://example.com/my-private-link.tar.gz
```

</details>

## Save your setup

After changing your desktop, capture the themes, icons, extensions, selected configs, GNOME settings, Snaps and Flatpaks in your checkout.

```bash
cd ~/ubuntu-setup && ./export.sh
git status --short
git diff --stat
```

Review the changes and any new files before publishing. Update [`packages/apt.txt`](packages/apt.txt) and [`apt/`](apt/) by hand when you change APT packages or sources.

```bash
git add -A && git commit -m "Update desktop setup" && git push
```

<details>
<summary><strong>Repository map</strong></summary>

| Path | Contents |
| --- | --- |
| [`install.sh`](install.sh) · [`export.sh`](export.sh) | Restore and capture scripts |
| [`packages/`](packages/) · [`apt/`](apt/) | Package lists, third-party repositories and signing keys |
| [`themes/`](themes/) · [`icons/`](icons/) | MacTahoe themes, icons and cursors |
| [`extensions/`](extensions/) · [`dconf/`](dconf/) | GNOME Shell extensions and desktop settings |
| [`home/`](home/) | Dotfiles relative to `$HOME` |
| `extras/` | Manually unpacked private assets, ignored by Git |

</details>

Display layout, browser profiles and web apps, application logins, clipboard history and SSH/GPG keys stay local.

<p align="center"><a href="#quick-start">↑ Back to quick start</a></p>
