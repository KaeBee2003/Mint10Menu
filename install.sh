
#!/usr/bin/env bash
set -euo pipefail

REPO="KaeBee2003/Mint10Menu"
VERSION="v1.0.0"
UUID="MintTenMenu@kb"
INSTALL_DIR="$HOME/.local/share/cinnamon/applets/$UUID"
TMP_DIR="$(mktemp -d)"

cleanup() {
    rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "Installing Mint10Menu $VERSION..."

# Download the versioned source archive
curl -fL \
    "https://github.com/$REPO/archive/refs/tags/$VERSION.tar.gz" \
    -o "$TMP_DIR/mint10menu.tar.gz"

# Extract archive
tar -xzf "$TMP_DIR/mint10menu.tar.gz" -C "$TMP_DIR"

SOURCE_DIR="$TMP_DIR/Mint10Menu-${VERSION#v}"

if [[ ! -f "$SOURCE_DIR/metadata.json" ]]; then
    echo "Error: Invalid Mint10Menu archive."
    exit 1
fi

if [[ "$(python3 -c "import json; print(json.load(open('$SOURCE_DIR/metadata.json'))['uuid'])")" != "$UUID" ]]; then
    echo "Error: Applet UUID does not match."
    exit 1
fi

# Back up existing installation
if [[ -d "$INSTALL_DIR" ]]; then
    BACKUP="${INSTALL_DIR}.backup.$(date +%Y%m%d%H%M%S)"
    mv "$INSTALL_DIR" "$BACKUP"
    echo "Previous installation backed up to: $BACKUP"
fi

mkdir -p "$INSTALL_DIR"

cp -a "$SOURCE_DIR/." "$INSTALL_DIR/"

echo
echo "Mint10Menu $VERSION installed successfully!"
echo "Open Cinnamon Applets settings to enable it."
