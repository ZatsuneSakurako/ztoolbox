#!/usr/bin/env bash
#
# native-messaging.sh — install/uninstall a WebExtension native messaging host
# at user level (no sudo) for Chromium-like (Google Chrome, Chromium, Brave,
# Vivaldi) and Firefox-like (Firefox, LibreWolf) browsers on Linux.
#
# The host runs through the system-wide Node.js. If you give it a .js file the
# script generates a small POSIX shell wrapper that execs node, because a
# manifest "path" must point to a directly executable file.
#
# LibreWolf note: where LibreWolf looks for manifests depends on the build:
#   - classic package ............ ~/.librewolf/native-messaging-hosts
#   - XDG-based build (v147+) .... ~/.mozilla/native-messaging-hosts (fallback
#                                  the build actually reads), and recent
#                                  versions also accept
#                                  ~/.config/librewolf/native-messaging-hosts
#   - Flatpak .................... ~/.var/app/io.gitlab.librewolf-community/
#                                  .librewolf/native-messaging-hosts
# The script always installs into ~/.mozilla/native-messaging-hosts, adds the
# other LibreWolf locations only when that install exists on disk, and lets
# you force any extra directory with --firefox-dir.
#
# ungoogled-chrome installed using flatpak note :
# Check permissions with :    flatpak info --show-permissions io.github.ungoogled_software.ungoogled_chromium
# The extension ID will be different if the extension is added before allowing home access !
#
# 1. Allow home access        flatpak override --user --filesystem=home io.github.ungoogled_software.ungoogled_chromium
# 2. Allow `node` execution : flatpak override --user --talk-name=org.freedesktop.Flatpak io.github.ungoogled_software.ungoogled_chromium
# 3. Kill the app :           flatpak kill io.github.ungoogled_software.ungoogled_chromium
# 4. Add the extension in ungoogled-chrome
#
# Usage:
#   ./nativeMessaging_install.sh install  --name com.example.host --script /path/to/host.js \
#                                  [--chrome ID1,ID2] [--firefox ID1,ID2]
#                                  [--chrome-dir DIR]... [--firefox-dir DIR]...
#   ./nativeMessaging_install.sh uninstall --name com.example.host [--purge]
#   ./nativeMessaging_install.sh list
#
# Examples:
#   Chrome/Chromium/Brave/Vivaldi extension (32-char id):
#     ./nativeMessaging_install.sh install --name com.example.host \
#         --script ./host.js --chrome abcdabcdabcdabcdabcdabcdabcdabcd
#
#   Firefox/LibreWolf add-on (uuid or id@domain):
#     ./nativeMessaging_install.sh install --name com.example.host \
#         --script ./host.js --firefox myaddon@example.org
#
#   Force an extra manifest directory (repeatable, receives <name>.json):
#     ./nativeMessaging_install.sh install --name com.example.host --script ./host.js \
#         --firefox someaddon@example.org \
#         --firefox-dir ~/.somefork/native-messaging-hosts
#
#   Remove browser registrations only (keep files to reinstall later):
#     ./nativeMessaging_install.sh uninstall --name com.example.host
#
#   Remove browser registrations AND the stored manifests/wrapper:
#     ./nativeMessaging_install.sh uninstall --name com.example.host --purge

set -euo pipefail

# ---------------------------------------------------------------------------
# Locations — everything lives under $HOME, so no root privileges are needed.
# ---------------------------------------------------------------------------
CHROME_DIRS=(
	"${HOME}/.config/google-chrome/NativeMessagingHosts"
	"${HOME}/.config/chromium/NativeMessagingHosts"
	"${HOME}/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts"
	"${HOME}/.config/vivaldi/NativeMessagingHosts"
	"${HOME}/.var/app/io.github.ungoogled_software.ungoogled_chromium/config/chromium/NativeMessagingHosts"
)

# ~/.mozilla/native-messaging-hosts is the canonical Firefox location and is
# what XDG-mode LibreWolf reads (see header note), so it is always populated.
LIBREWOLF_ROOTS=(
	"${HOME}/.librewolf"
	"${XDG_CONFIG_HOME:-${HOME}/.config}/librewolf"
	"${HOME}/.var/app/io.gitlab.librewolf-community/.librewolf"
)

# Central store: real manifests live here, browser dirs only hold symlinks.
# Symlinks (instead of copies) mean "uninstall" never touches foreign files.
STORE_ROOT="${XDG_DATA_HOME:-${HOME}/.local/share}/native-messaging-hosts"
WRAPPER_DIR="${HOME}/.local/bin"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
info()  { printf '%s\n' "==> $*"; }
warn()  { printf '%s\n' "Warning: $*" >&2; }
die()   { printf '%s\n' "Error: $*" >&2; exit 1; }

usage() {
	sed -n '/^# Usage:/,/^#   Remove browser registrations AND/p' "$0" | sed 's/^# \{0,2\}//'
}

find_node() {
	# Prefer the explicit system paths; fall back to whatever is on PATH so the
	# script still works on distros that ship node elsewhere (e.g. Nix, homebrew).
	local candidate
	for candidate in /bin/node /usr/bin/node /usr/local/bin/node; do
		if [[ -x "$candidate" ]]; then
			printf '%s\n' "$candidate"
			return 0
		fi
	done
	if command -v node >/dev/null 2>&1; then
		command -v node
		return 0
	fi
	return 1
}

trim() {
	local s="$1"
	s="${s#"${s%%[![:space:]]*}"}"
	s="${s%"${s##*[![:space:]]}"}"
	printf '%s' "$s"
}

validate_name() {
	# Native messaging names are dotted, reverse-DNS-style identifiers.
	[[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._]*\.[A-Za-z0-9._]+$ ]] ||
		die "invalid host name '$1' (expected something like com.example.host)"
}

# Build a JSON string array from a comma-separated id list, with an optional
# per-item prefix (used for the chrome-extension:// scheme).
ids_to_json_array() {
	local raw="$1" prefix="$2" suffix="$3"
	local IFS=','
	local items=() out=() id
	read -r -a items <<<"$raw"
	for id in "${items[@]}"; do
		id="$(trim "$id")"
		[[ -n "$id" ]] || continue
		out+=("\"${prefix}${id}${suffix}\"")
	done
	local joined
	joined="$(IFS=,; printf '%s' "${out[*]}")"
	printf '[%s]' "$joined"
}

# All candidate manifest dirs for the Firefox family. "probe" keeps only the
# ones that exist (plus ~/.mozilla); "all" lists every candidate, which is
# what uninstall wants so it can clean up leftovers too.
firefox_dirs() {
	local mode="$1" root
	printf '%s\n' "${HOME}/.mozilla/native-messaging-hosts"
	if [[ "$mode" == "all" ]]; then
		for root in "${LIBREWOLF_ROOTS[@]}"; do
			printf '%s\n' "${root}/native-messaging-hosts"
		done
	else
		for root in "${LIBREWOLF_ROOTS[@]}"; do
			[[ -d "$root" ]] && printf '%s\n' "${root}/native-messaging-hosts"
		done
	fi
	if [[ ${#EXTRA_FIREFOX_DIRS[@]} -gt 0 ]]; then
		printf '%s\n' "${EXTRA_FIREFOX_DIRS[@]}"
	fi
}

# ---------------------------------------------------------------------------
# Install
# ---------------------------------------------------------------------------
do_install() {
	local name="$NAME" script="$NODE_SCRIPT"
	[[ -n "$name" ]] || die "install requires --name"
	[[ -n "$script" ]] || die "install requires --script"
	validate_name "$name"

	[[ -f "$script" ]] || die "script not found: $script"
	script="$(realpath -e "$script")"

	local chrome_json='' firefox_json=''
	if [[ -n "$CHROME_IDS" ]]; then
		chrome_json="$(ids_to_json_array "$CHROME_IDS" "chrome-extension://" "/")"
		[[ "$chrome_json" != "[]" ]] || die "--chrome produced no extension ids"
	fi
	if [[ -n "$FIREFOX_IDS" ]]; then
		firefox_json="$(ids_to_json_array "$FIREFOX_IDS" "" "")"
		[[ "$firefox_json" != "[]" ]] || die "--firefox produced no extension ids"
	fi
	[[ -n "$chrome_json" || -n "$firefox_json" ]] ||
		die "nothing to allow: pass --chrome and/or --firefox"

	local node_bin
	node_bin="$(find_node)" || die "node not found in /bin, /usr/bin or PATH"
	info "using node: ${node_bin}"

	local store_dir="${STORE_ROOT}/${name}"
	mkdir -p "$store_dir"

	# Resolve how the manifest should launch the host.
	local host_path
	if [[ "$script" == *.js ]]; then
		host_path="${WRAPPER_DIR}/${name}"
		mkdir -p "$WRAPPER_DIR"
		cat >"$host_path" <<WRAPPER
#!/bin/sh
export NODE_OPTIONS="--enable-source-maps"
in_flatpak() {
  [ -f /.flatpak-info ]
}
if in_flatpak; then
  exec flatpak-spawn --host '${node_bin}' '${script}' "\$@"
else
  exec '${node_bin}' '${script}' "\$@"
fi
WRAPPER
		chmod 755 "$host_path"
		info "wrapper created: ${host_path}"
	else
		[[ -x "$script" ]] || die "script is not executable: $script"
		host_path="$script"
	fi

	if [[ -n "$chrome_json" ]]; then
		cat >"${store_dir}/chrome.json" <<MANIFEST
{
  "name": "${name}",
  "description": "${name} native messaging host",
  "path": "${host_path}",
  "type": "stdio",
  "allowed_origins": ${chrome_json}
}
MANIFEST
	fi

	if [[ -n "$firefox_json" ]]; then
		cat >"${store_dir}/firefox.json" <<MANIFEST
{
  "name": "${name}",
  "description": "${name} native messaging host",
  "path": "${host_path}",
  "type": "stdio",
  "allowed_extensions": ${firefox_json}
}
MANIFEST
	fi

	local dir target
	if [[ -n "$chrome_json" ]]; then
		for dir in "${CHROME_DIRS[@]}"; do
			mkdir -p "$dir"
			target="${dir}/${name}.json"
			ln -sfn "${store_dir}/chrome.json" "$target"
			info "installed: ${target}"
		done
		if [[ ${#EXTRA_CHROME_DIRS[@]} -gt 0 ]]; then
			for dir in "${EXTRA_CHROME_DIRS[@]}"; do
				mkdir -p "$dir"
				target="${dir}/${name}.json"
				ln -sfn "${store_dir}/chrome.json" "$target"
				info "installed: ${target}"
			done
		fi
	fi

	if [[ -n "$firefox_json" ]]; then
		while IFS= read -r dir; do
			mkdir -p "$dir"
			target="${dir}/${name}.json"
			ln -sfn "${store_dir}/firefox.json" "$target"
			info "installed: ${target}"
		done < <(firefox_dirs probe)
	fi

	info "done. Restart your browsers, then call the host from the extension with:"
	info "  browser.runtime.connectNative('${name}')   // Firefox-like"
	info "  chrome.runtime.connectNative('${name}')    // Chromium-like"
}

# ---------------------------------------------------------------------------
# Uninstall
# ---------------------------------------------------------------------------
do_uninstall() {
	local name="$NAME"
	[[ -n "$name" ]] || die "uninstall requires --name"
	validate_name "$name"

	local store_dir="${STORE_ROOT}/${name}"
	local removed=0 dir target link_target

	for dir in "${CHROME_DIRS[@]}"; do
		target="${dir}/${name}.json"
		[[ -L "$target" ]] || continue
		link_target="$(readlink "$target")"
		# Only remove links that point into our own store — never foreign files.
		if [[ "$link_target" == "${STORE_ROOT}"/* ]]; then
			rm -f "$target"
			info "removed: ${target}"
			removed=$((removed + 1))
		else
			warn "skipping ${target}: symlink points outside ${STORE_ROOT} (${link_target})"
		fi
	done

	while IFS= read -r dir; do
		target="${dir}/${name}.json"
		[[ -L "$target" ]] || continue
		link_target="$(readlink "$target")"
		if [[ "$link_target" == "${STORE_ROOT}"/* ]]; then
			rm -f "$target"
			info "removed: ${target}"
			removed=$((removed + 1))
		else
			warn "skipping ${target}: symlink points outside ${STORE_ROOT} (${link_target})"
		fi
	done < <(firefox_dirs all)

	if ((removed == 0)); then
		warn "no browser registrations found for '${name}'"
	fi

	if ((PURGE)); then
		[[ -f "${WRAPPER_DIR}/${name}" && "${WRAPPER_DIR}" != "/" ]] &&
			rm -f "${WRAPPER_DIR}/${name}" && info "removed: ${WRAPPER_DIR}/${name}"
		[[ -d "$store_dir" ]] && rm -rf "$store_dir" && info "removed: ${store_dir}"
	else
		info "stored manifests kept in ${store_dir}; pass --purge to delete them too"
	fi
}

# ---------------------------------------------------------------------------
# List
# ---------------------------------------------------------------------------
do_list() {
	local d name target
	shopt -s nullglob
	for d in "${STORE_ROOT}"/*/; do
		name="$(basename "$d")"
		printf '%s\n' "  ${name}"
		for target in "$d"/*.json; do
			printf '    manifest: %s\n' "$(readlink -f "$target")"
		done
		if [[ -x "${WRAPPER_DIR}/${name}" ]]; then
			printf '    wrapper:  %s\n' "${WRAPPER_DIR}/${name}"
		fi
	done
	shopt -u nullglob
}

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
CMD="${1:-}"
shift || true

CHROME_IDS='' FIREFOX_IDS='' NAME='' NODE_SCRIPT=''
PURGE=0
EXTRA_CHROME_DIRS=()
EXTRA_FIREFOX_DIRS=()

while (($#)); do
	case "$1" in
		--name)        NAME="${2-}"; shift 2 ;;
		--script)      NODE_SCRIPT="${2-}"; shift 2 ;;
		--chrome)      CHROME_IDS="${2-}"; shift 2 ;;
		--firefox)     FIREFOX_IDS="${2-}"; shift 2 ;;
		--chrome-dir)  EXTRA_CHROME_DIRS+=("$(trim "${2-}")"); shift 2 ;;
		--firefox-dir) EXTRA_FIREFOX_DIRS+=("$(trim "${2-}")"); shift 2 ;;
		--purge)       PURGE=1; shift ;;
		-h|--help)     usage; exit 0 ;;
		*)             die "unknown option: $1 (see --help)" ;;
	esac
done

case "$CMD" in
	install)   do_install ;;
	uninstall) do_uninstall ;;
	list)      do_list ;;
	'')        usage; die "no command given (install | uninstall | list)" ;;
	*)         die "unknown command: $CMD (install | uninstall | list)" ;;
esac
