#!/usr/bin/env bash
# Capture this PC's current customization into the repo.
# Run this whenever you change your setup, then commit + push.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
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

# ---------------------------------------------------------------- dotfiles / app configs
say "App configs"
rm -rf home && mkdir -p home/.config
HOME_FILES=(
  .gitconfig
  .gtkrc-2.0
  .config/kitty
  .config/btop/btop.conf
  .config/btop/themes
  .config/gtk-3.0/settings.ini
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
# Sections that are per-machine state, history or private -> dropped.
DROP_SECTIONS='window-state|/state/|^\[org/gnome/portal|evolution|update-notifier|apps/update-manager|baobab|papers|^\[org/gnome/control-center\]|file-chooser|system/location|goa|settings-daemon/global-shortcuts/|notifications/application/|^\[org/gnome/clocks\]|world-clocks|color-chooser'
# Keys that are history / private / version noise -> dropped.
DROP_KEYS='^(looking-glass-history|command-history|welcome-dialog-last-shown-version|last-folder-path|recent-files|window-size|window-maximized|window-height|window-width|is-maximized|detected-extra-menus|last-viewed-page|show-hidden)='
dconf dump / | awk -v ds="$DROP_SECTIONS" -v dk="$DROP_KEYS" '
  /^\[/ { skip = ($0 ~ ds); if (!skip) print; next }
  skip  { next }
  $0 ~ dk { next }
  { print }
' | sed "s|$HOME|@HOME@|g" > dconf/settings.ini

# ---------------------------------------------------------------- packages
say "Package lists"
mkdir -p packages
# Snaps you installed yourself (not Ubuntu's defaults/runtimes)
snap list 2>/dev/null | awk 'NR>1 {print $1, $4, ($6 ~ /classic/ ? "classic" : "")}' \
  | grep -vE '^(bare|core[0-9]*|snapd|snapd-desktop-integration|gnome-[0-9a-z-]+|gtk-common-themes|mesa-[0-9]+|firefox|firmware-updater|desktop-security-center|prompting-client|snap-store|hwctl) ' \
  > packages/snap.txt || true
# Flatpaks (user + system)
flatpak list --app --columns=application,installation 2>/dev/null > packages/flatpak.txt || true
# packages/apt.txt is hand-curated: edit it when you install something new.

# ---------------------------------------------------------------- third-party apt repos
say "Third-party apt repositories"
rm -rf apt && mkdir -p apt/sources apt/keyrings
for s in /etc/apt/sources.list.d/*; do
  case "$s" in *ubuntu.sources*|*.orig|*.save) continue;; esac
  cp "$s" apt/sources/
  # copy the key each source references
  grep -ohE '(signed-by=|Signed-By: )[^] ]+' "$s" | sed -E 's/^(signed-by=|Signed-By: )//' | while read -r k; do
    [ -f "$k" ] && cp "$k" "apt/keyrings/$(basename "$k")" && echo "$(basename "$k") $k" >> apt/keyrings/.paths
  done
done
[ -f apt/keyrings/.paths ] && sort -u -o apt/keyrings/.paths apt/keyrings/.paths

# ---------------------------------------------------------------- private extras (NOT committed)
say "Private extras -> extras/ (git-ignored: Apple fonts, wallpapers)"
rm -rf extras && mkdir -p extras/fonts extras/wallpapers
cp -a "$HOME"/.local/share/fonts/. extras/fonts/ 2>/dev/null || true
cp -a "$HOME"/.local/share/backgrounds/. extras/wallpapers/ 2>/dev/null || true
tar -C "$REPO" -czf "$HOME/ubuntu-setup-extras.tar.gz" extras
say "Done. Private extras archived at ~/ubuntu-setup-extras.tar.gz — keep it on a USB/Drive."
echo "    Now: git add -A && git commit -m 'update setup' && git push"
