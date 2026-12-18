#!/usr/bin/env bash
# One-click restore of my Ubuntu setup on a fresh install.
#   git clone https://github.com/themetamorphosis/ubuntu-setup && cd ubuntu-setup && ./install.sh
# Options:
#   --apps         also install my apps without asking
#   --no-apps      look & feel only, without asking
#   --no-nvidia    skip NVIDIA driver install
#   --extras FILE  path or URL to ubuntu-setup-extras.tar.gz (Apple fonts + wallpapers)
# With no --apps/--no-apps flag, the script asks. Safe to re-run.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CALLER_DIR="$PWD"
cd "$REPO"

DO_APPS="" DO_NVIDIA="" EXTRAS="${EXTRAS:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    --apps) DO_APPS=1 ;;
    --no-apps) DO_APPS=0 ;;
    --no-nvidia) DO_NVIDIA=0 ;;
    --extras)
      [[ -n "${2:-}" && "$2" != --* ]] || { echo "--extras requires a file or URL." >&2; exit 2; }
      EXTRAS="$2"; shift ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
  shift
done
if [[ -n "$EXTRAS" && "$EXTRAS" != /* && ! "$EXTRAS" =~ ^https?:// ]]; then
  EXTRAS="$CALLER_DIR/$EXTRAS"
fi

say()  { printf '\n\033[1;35m==>\033[0m \033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m  ! %s\033[0m\n' "$*"; }
FAILED=()
try()  { "$@" || { warn "failed: $*"; FAILED+=("$*"); }; }

[ "$(id -u)" -ne 0 ] || { echo "Run as your normal user, not root/sudo."; exit 1; }
grep -qi ubuntu /etc/os-release || warn "This doesn't look like Ubuntu — continuing anyway."
SCRATCH="$(mktemp -d)"
SUDO_KEEPALIVE=""
trap 'if [[ -n "$SUDO_KEEPALIVE" ]]; then kill "$SUDO_KEEPALIVE" 2>/dev/null || true; fi; rm -rf -- "$SCRATCH"' EXIT

# ask <question> <default y|n>  -> returns 0 for yes. Uses the default when there is no terminal.
ask() {
  local q="$1" def="$2" hint ans
  [ "$def" = y ] && hint="[Y/n]" || hint="[y/N]"
  if [ ! -t 0 ]; then [ "$def" = y ]; return; fi
  read -r -p "$(printf '\033[1;36m?\033[0m %s %s ' "$q" "$hint")" ans
  ans="${ans:-$def}"
  [[ "$ans" =~ ^[Yy] ]]
}

printf '\n\033[1mThis installs the MacTahoe look, GNOME extensions and settings.\033[0m\n'
if [ -z "$DO_APPS" ]; then
  echo
  echo "  Optional apps:"
  echo "    apt:     $(grep -vE '^\s*(#|$)' packages/apt.txt | tr '\n' ' ')discord mango-disk"
  echo "    snap:    $(awk '{print $1}' packages/snap.txt | tr '\n' ' ')"
  echo "    flatpak: $(awk '{print $1}' packages/flatpak.txt | tr '\n' ' ')"
  echo "    + adds the Brave, ChatGPT, Claude and GitHub CLI apt repositories"
  if ask "Install these apps too?" n; then DO_APPS=1; else DO_APPS=0; fi
fi
if [ "$DO_APPS" = 1 ] && [ -z "$DO_NVIDIA" ]; then
  DO_NVIDIA=0
  if lspci 2>/dev/null | grep -qi nvidia; then
    ask "NVIDIA GPU detected. Install the recommended NVIDIA driver?" y && DO_NVIDIA=1
  fi
fi

# Check desktop tools before changing the home directory.
for tool in dconf gsettings glib-compile-schemas fc-cache; do
  if ! command -v "$tool" >/dev/null; then
    echo "Missing $tool. Run sudo apt install dconf-cli libglib2.0-bin fontconfig and retry." >&2
    exit 1
  fi
done

# ---------------------------------------------------------------- private extras
EXTRAS_DIR="$REPO/extras"
if [ -z "$EXTRAS" ]; then
  for c in "$REPO/ubuntu-setup-extras.tar.gz" "$HOME/Downloads/ubuntu-setup-extras.tar.gz" "$HOME/ubuntu-setup-extras.tar.gz" /media/"$USER"/*/ubuntu-setup-extras.tar.gz; do
    [ -f "$c" ] && { EXTRAS="$c"; break; }
  done
fi
if [ -n "$EXTRAS" ]; then
  say "Unpacking private extras"
  if [[ "$EXTRAS" =~ ^https?:// ]]; then
    curl -fsSL "$EXTRAS" -o "$SCRATCH/extras.tar.gz"
    EXTRAS="$SCRATCH/extras.tar.gz"
  fi
  tar --no-same-owner --no-same-permissions -C "$SCRATCH" -xzf "$EXTRAS" extras
  EXTRAS_DIR="$SCRATCH/extras"
fi

if [ "$DO_APPS" = 1 ]; then
  say "Asking for sudo once (needed to install apps)"
  sudo -v
  # keep sudo alive for the duration of the script
  while true; do sudo -n true; sleep 50; kill -0 "$$" 2>/dev/null || exit; done 2>/dev/null &
  SUDO_KEEPALIVE=$!
fi

# ====================================================================== apps
if [ "$DO_APPS" = 1 ]; then
  say "Adding third-party apt repositories (Brave, ChatGPT, Claude, GitHub CLI)"
  if [ -f apt/keyrings/.paths ]; then
    while read -r name dest; do
      sudo install -D -m 644 "apt/keyrings/$name" "$dest"
    done < apt/keyrings/.paths
  fi
  for s in apt/sources/*; do sudo install -m 644 "$s" /etc/apt/sources.list.d/; done

  say "Installing apt packages"
  sudo apt-get update
  mapfile -t PKGS < <(grep -vE '^\s*(#|$)' packages/apt.txt)
  # install in one go; fall back to one-by-one so one bad package doesn't stop the rest
  sudo apt-get install -y "${PKGS[@]}" || for p in "${PKGS[@]}"; do try sudo apt-get install -y "$p"; done

  say "Installing Discord (.deb from discord.com)"
  if ! command -v discord >/dev/null; then
    tmp="$(mktemp -d)"
    chmod 755 "$tmp"
    if curl -fL "https://discord.com/api/download?platform=linux&format=deb" -o "$tmp/discord.deb"; then
      try sudo apt-get install -y "$tmp/discord.deb"
    else
      warn "Discord download failed"; FAILED+=("discord")
    fi
    rm -rf "$tmp"
  fi

  if [[ "$(dpkg-query -W -f='${db:Status-Status}' mango-disk 2>/dev/null || true)" != installed ]]; then
    say "Installing MangoDisk"
    mango_arch=""
    case "$(dpkg --print-architecture)" in
      amd64) mango_arch=x64; mango_sha=82b55eba70f6ad9019545ae638311b4034478132d2167d782f8bfbc1f24facf6 ;;
      arm64) mango_arch=arm64; mango_sha=058a48e223433310ab47231b155e81d805db2c9a5be90518477477a4370b2ffd ;;
    esac
    if [[ -n "$mango_arch" ]]; then
      mango_version=2.1.2
      mango_deb="$SCRATCH/MangoDisk-$mango_version-linux-$mango_arch.deb"
      mango_url="https://github.com/harry0703/MangoDisk/releases/download/v$mango_version/${mango_deb##*/}"
      if curl -fsSL "$mango_url" -o "$mango_deb" &&
        printf '%s  %s\n' "$mango_sha" "$mango_deb" | sha256sum --check --status; then
        chmod 755 "$SCRATCH"
        try sudo apt-get install -y "$mango_deb"
      else
        warn "MangoDisk download or checksum verification failed"
        FAILED+=("MangoDisk")
      fi
    else
      warn "MangoDisk packages are available for amd64 and arm64."
    fi
  fi

  if [ "$DO_NVIDIA" = 1 ]; then
    say "Installing recommended NVIDIA driver"
    try sudo ubuntu-drivers install
  fi

  say "Docker: adding $USER to the docker group"
  getent group docker >/dev/null && try sudo usermod -aG docker "$USER"

  say "Installing snaps"
  while read -r name channel confinement; do
    [ -n "$name" ] || continue
    snap list "$name" >/dev/null 2>&1 && continue
    try sudo snap install "$name" --channel="${channel:-latest/stable}" ${confinement:+--classic}
  done < packages/snap.txt

  say "Installing flatpaks"
  try flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
  while read -r app inst; do
    [ -n "$app" ] || continue
    if [ "$inst" = system ]; then
      try sudo flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
      try sudo flatpak install -y --noninteractive flathub "$app"
    else
      try flatpak install -y --user --noninteractive flathub "$app"
    fi
  done < packages/flatpak.txt
fi

# ====================================================================== look & feel
say "Installing GTK/shell themes -> ~/.themes"
mkdir -p ~/.themes && cp -a themes/. ~/.themes/

say "Installing icon & cursor themes -> ~/.local/share/icons"
mkdir -p ~/.local/share/icons && cp -a icons/. ~/.local/share/icons/
for d in ~/.local/share/icons/MacTahoe*; do gtk-update-icon-cache -q -f "$d" 2>/dev/null || true; done
# Cursor theme for X11/legacy apps
mkdir -p ~/.icons && ln -sfn ~/.local/share/icons/MacTahoe-light ~/.icons/MacTahoe-light 2>/dev/null || true

say "Installing GNOME Shell extensions"
EXT_DIR=~/.local/share/gnome-shell/extensions
mkdir -p "$EXT_DIR" && cp -a extensions/. "$EXT_DIR/"
for s in extensions/*/schemas; do
  [ -d "$s" ] || continue
  try glib-compile-schemas "$EXT_DIR/${s#extensions/}"
done

say "Installing app configs (kitty, btop, gtk, fonts config, default apps...)"
HOME_REPLACEMENT="${HOME//\\/\\\\}"
HOME_REPLACEMENT="${HOME_REPLACEMENT//&/\\&}"
HOME_REPLACEMENT="${HOME_REPLACEMENT//|/\\|}"
( cd home && find . \( -type f -o -type l \) -print0 ) | while IFS= read -r -d '' f; do
  f="${f#./}"; dest="$HOME/$f"
  if [[ "$f" == .gitconfig && ( -e "$dest" || -L "$dest" ) ]]; then continue; fi
  source="home/$f"
  if [ ! -L "$source" ] && grep -qIF '@HOME@' "$source"; then
    sed "s|@HOME@|$HOME_REPLACEMENT|g" "$source" > "$SCRATCH/config"
    source="$SCRATCH/config"
  fi
  if [ -e "$dest" ] && [ ! -e "$dest.pre-ubuntu-setup" ] && ! cmp -s "$source" "$dest"; then
    cp -a "$dest" "$dest.pre-ubuntu-setup"   # one-time backup of the original
  fi
  mkdir -p "$(dirname "$dest")"
  rm -f "$dest"
  cp -a "$source" "$dest"
done

if [ -d "$EXTRAS_DIR" ]; then
  say "Installing fonts & wallpapers from extras/"
  mkdir -p ~/.local/share/fonts ~/.local/share/backgrounds
  if [ -d "$EXTRAS_DIR/fonts" ]; then cp -a "$EXTRAS_DIR/fonts/." ~/.local/share/fonts/; fi
  if [ -d "$EXTRAS_DIR/wallpapers" ]; then cp -a "$EXTRAS_DIR/wallpapers/." ~/.local/share/backgrounds/; fi
  fc-cache -f >/dev/null
  if [[ "$DO_APPS" == 1 && -f "$EXTRAS_DIR/apps/iriunwebcam.deb" ]]; then
    say "Installing Iriun Webcam from private extras"
    chmod 755 "$SCRATCH"
    try sudo apt-get install -y "$EXTRAS_DIR/apps/iriunwebcam.deb"
  fi
else
  warn "No extras found: Apple fonts and wallpapers skipped (see README → 'Private extras')."
fi

# ---------------------------------------------------------------- GNOME settings
say "Applying GNOME settings (dconf)"
sed "s|@HOME@|$HOME_REPLACEMENT|g" dconf/settings.ini > "$SCRATCH/settings.ini"
dconf load / < "$SCRATCH/settings.ini"
gsettings set org.gnome.shell disable-user-extensions false

reset_missing_wallpaper() {
  local schema="$1" key="$2" uri
  uri="$(gsettings get "$schema" "$key")"
  uri="${uri:1:-1}"
  if [[ "$uri" != file://* ]] || ! GIO_USE_VFS=local gio info "$uri" >/dev/null 2>&1; then
    gsettings reset "$schema" "$key"
  fi
}
reset_missing_wallpaper org.gnome.desktop.background picture-uri
reset_missing_wallpaper org.gnome.desktop.background picture-uri-dark
reset_missing_wallpaper org.gnome.desktop.screensaver picture-uri

# ====================================================================== done
if [ ${#FAILED[@]} -gt 0 ]; then
  warn "Some steps failed (re-run ./install.sh to retry):"
  printf '    - %s\n' "${FAILED[@]}"
else
  say "All done!"
fi
cat <<'EOF'

  Next steps:
   1. LOG OUT and back in (Wayland needs this to load the GNOME extensions).
   2. Reboot if the NVIDIA driver was installed.
   3. Sign in to your apps (Brave, gh auth login, Discord, Telegram, Steam...).
EOF
[ ${#FAILED[@]} -eq 0 ]
