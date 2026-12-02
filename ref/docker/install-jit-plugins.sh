#!/bin/sh
# Install the Salesforce CLI JIT (just in time) plugins that sfdx-hardis calls.
# The CLI downloads a JIT plugin the first time one of its commands runs. A CI job starts from a fresh
# container, so without this step every job that needs one downloads it again from the npm registry.
#
# - @salesforce/plugin-community: sf community publish (publish community deployment action)
# - @salesforce/plugin-signups: sf org create/list shape (hardis:config:org-init) and
#   sf org create/delete snapshot (hardis:scratch:snapshot:refresh)
#
# Each plugin gets the version the installed CLI pins in oclif.jitPlugins of its package.json, the one
# the CLI would install by itself, so the images built with an older recommended CLI match it too.
# The build fails when the CLI no longer declares one of them as a JIT plugin: it became a core plugin
# or was removed, so update JIT_PLUGINS.
#
# Works on Alpine (busybox sh) and Ubuntu (dash).
set -eu

JIT_PLUGINS="@salesforce/plugin-community @salesforce/plugin-signups"

# npm root -g, because the Ubuntu image (NodeSource Node.js) does not install global packages in /usr/local/lib
CLI_PACKAGE_JSON="$(npm root -g)/@salesforce/cli/package.json"
CLI_VERSION="$(node -e 'console.log(require(process.argv[1]).version)' "$CLI_PACKAGE_JSON")"

for plugin in $JIT_PLUGINS; do
  version="$(node -e 'const p = require(process.argv[1]); console.log((p.oclif?.jitPlugins || {})[process.argv[2]] || "")' "$CLI_PACKAGE_JSON" "$plugin")"
  if [ -z "$version" ]; then
    echo "$plugin is no longer a JIT plugin of @salesforce/cli $CLI_VERSION: it became a core plugin or was removed, update JIT_PLUGINS in ref/docker/install-jit-plugins.sh" >&2
    exit 1
  fi
  echo "Installing $plugin@$version (JIT plugin of @salesforce/cli $CLI_VERSION)"
  sf plugins install "$plugin@$version"
done

sf plugins

# Clean up npm cache
rm -rf /root/.npm/_cacache
npm cache clean --force
