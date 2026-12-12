#!/usr/bin/env bash
# Capture this PC's current customization into the repo.
# Run this whenever you change your setup, then commit + push.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXTRAS_OUTPUT="${EXTRAS_OUTPUT:-$HOME/ubuntu-setup-extras.tar.gz}"
cd "$REPO"
say() { printf '\033[1;35m==>\033[0m %s\n' "$*"; }

# ---------------------------------------------------------------- themes & icons
say "Themes (~/.themes)"
rm -rf themes && mkdir -p themes
cp -a "$HOME"/.themes/MacTahoe* themes/

say "Icon & cursor themes"
rm -rf icons && mkdir -p icons
cp -a "$HOME"/.local/share/icons/MacTahoe* icons/

# ---------------------------------------------------------------- GNOME extensions
say "GNOME Shell extensions (user-installed)"
rm -rf extensions && mkdir -p extensions
cp -a "$HOME"/.local/share/gnome-shell/extensions/. extensions/
find extensions -name .git -prune -exec rm -rf -- {} +

# ---------------------------------------------------------------- dotfiles / app configs
say "App configs"
# Keep the repo's portable gh helpers instead of copying the live Git config.
find home -mindepth 1 -maxdepth 1 ! -name .gitconfig -exec rm -rf -- {} +
HOME_FILES=(
  .gtkrc-2.0
  .config/kitty
  .config/btop/btop.conf
  .config/btop/themes
  .config/gtk-3.0/settings.ini
  .config/gtk-3.0/gtk.css
  .config/gtk-4.0
  .config/fontconfig
  .config/mimeapps.list
  .config/xdg-terminals.list
  .config/dhruva@narkagni
  .local/share/dhruva@narkagni
  .config/zed/settings.json
  .config/zed/themes
)
for f in "${HOME_FILES[@]}"; do
  [ -e "$HOME/$f" ] || { echo "  skip (missing): $f"; continue; }
  mkdir -p "home/$(dirname "$f")"
  cp -a "$HOME/$f" "home/$f"
done
# Make absolute home paths portable
grep -rIl "$HOME" home 2>/dev/null | while read -r f; do
  sed -i "s|$HOME|@HOME@|g" "$f"
done

# ---------------------------------------------------------------- GNOME settings (dconf)
say "GNOME settings (dconf, filtered for privacy)"
mkdir -p dconf
# Preserve the destination's accessibility, automatic locking and idle settings.
# Sections that are per-machine state, history or private -> dropped.
DROP_SECTIONS='^\[org/gnome/desktop/(a11y/|session\])|window-state|/state/|^\[org/gnome/portal|evolution|update-notifier|apps/update-manager|baobab|papers|^\[org/gnome/control-center\]|file-chooser|system/location|goa|settings-daemon/global-shortcuts/|notifications/application/|^\[org/gnome/clocks\]|world-clocks|color-chooser'
# Keys that are history / private / version noise -> dropped.
DROP_KEYS='^(toolkit-accessibility|idle-dim|idle-delay|lock-enabled|ubuntu-lock-on-suspend|last-selected-power-profile|application-children|looking-glass-history|command-history|welcome-dialog-last-shown-version|last-folder-path|recent-files|window-size|window-maximized|window-height|window-width|is-maximized|detected-extra-menus|last-viewed-page|show-hidden)='
dconf dump / | awk -v ds="$DROP_SECTIONS" -v dk="$DROP_KEYS" '
  /^\[/ {
    desktop = ($0 ~ /^\[org\/gnome\/(desktop\/|(mutter|shell)(\/|\])|settings-daemon\/plugins\/|nautilus\/preferences\]|calculator\])/ ||
               $0 == "[net/nokyan/Resources]")
    skip = (!desktop || $0 ~ ds)
    if (!skip) print
    next
  }
  skip  { next }
  $0 ~ dk { next }
  { print }
' | sed -E -e "/^enabled-extensions=/ {
    s/'keep-lock-visible@local', *//
    s/(, *)?'keep-lock-visible@local'//
    s/^enabled-extensions=\[\]$/enabled-extensions=@as []/
  }" | sed "s|$HOME|@HOME@|g" > dconf/settings.ini

# ---------------------------------------------------------------- packages
say "Package lists"
mkdir -p packages
# Snaps you installed yourself (not Ubuntu's defaults/runtimes)
LC_ALL=C snap list 2>/dev/null | awk 'NR>1 {print $1, $4 ($6 ~ /classic/ ? " classic" : "")}' \
  | grep -vE '^(bare|core[0-9]*|snapd|snapd-desktop-integration|gnome-[0-9a-z-]+|gtk-common-themes|mesa-[0-9]+|firefox|firmware-updater|desktop-security-center|prompting-client|snap-store|hwctl) ' \
  > packages/snap.txt || true
# Flatpaks (user + system)
flatpak list --app --columns=application,installation 2>/dev/null > packages/flatpak.txt || true
# packages/apt.txt is hand-curated: edit it when you install something new.

# ---------------------------------------------------------------- private extras (NOT committed)
say "Archiving private fonts, wallpapers, and local installers"
scratch="$(mktemp -d)"
archive=""
trap 'rm -rf -- "$scratch"; if [[ -n "$archive" ]]; then rm -f -- "$archive"; fi' EXIT
mkdir -p "$scratch/extras"/{fonts,wallpapers,apps}
for pair in fonts:fonts backgrounds:wallpapers; do
  source="$HOME/.local/share/${pair%:*}"
  if [[ -d "$source" ]]; then cp -a "$source/." "$scratch/extras/${pair#*:}/"; fi
done
version="$(dpkg-query -W -f='${Version}' iriunwebcam 2>/dev/null || true)"
iriun="$HOME/Downloads/iriunwebcam-$version.deb"
if [[ -n "$version" && -f "$iriun" ]]; then
  cp -- "$iriun" "$scratch/extras/apps/iriunwebcam.deb"
fi
archive="$(mktemp -- "$EXTRAS_OUTPUT.XXXXXX")"
tar -C "$scratch" -czf "$archive" extras
mv -fT -- "$archive" "$EXTRAS_OUTPUT"
archive=""
say "Private extras archived at $EXTRAS_OUTPUT"
echo "    Now: git add -A && git commit -m 'update setup' && git push"
