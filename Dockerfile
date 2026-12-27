# Docker image to run sfdx-hardis

# Node.js is deliberately NOT installed from Alpine's apk repo.
# As of July 2026, Alpine 3.23 ships nodejs 24.17.0, which sits in the broken band of the
# CVE-2026-48931 http.Agent security fix and hangs the Salesforce CLI / jsforce with an
# "unsettled top-level await" error (see https://github.com/hardisgroupcom/sfdx-hardis/issues/1972).
# The follow-up fix (PR #64004) landed one patch later, in Node 24.18.0, which Alpine's repo
# does not serve yet. So we copy a fixed Node 24 build from the official node image
# while keeping the official python base so pip/Zensical keeps working (no PEP-668 issues).
# The alpine3.23 variant matches the python base, so the copied binary links against the same musl,
# and the tag still follows the latest Node 24 patch. The build fails below 24.22.1 (October 2026
# security release, see distrust-ca-roots.sh below).
ARG NODE_IMAGE=node:24-alpine3.23
FROM ${NODE_IMAGE} AS node

FROM python:3.12.12-alpine3.23

LABEL maintainer="Nicolas VUILLAMY <nicolas.vuillamy@cloudity.com>"

# Copy the fixed Node.js 24 runtime (node + npm + corepack) from the official node image
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -sf /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && \
    ln -sf /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx && \
    ln -sf /usr/local/lib/node_modules/corepack/dist/corepack.js /usr/local/bin/corepack

RUN apk add --update --no-cache \
            coreutils \
            git \
            bash \
            # Required for the copied Node.js binary (musl C++ runtime)
            libstdc++ \
            # Docker client only, for MERMAID_MODES=docker and the Zensical fallback
            # (needs the docker socket of the CI host, no engine runs in this image)
            docker-cli \
            # Java runtime for PMD / code-analyzer, no JDK tools needed
            openjdk17-jre-headless \
            # Required for puppeteer
            chromium \
            nss \
            freetype \
            harfbuzz \
            ca-certificates \
        ttf-freefont && \
    # Pull latest security patches for base packages (openssl, openjdk, etc.)
    apk upgrade --no-cache && \
    # Clean up package cache
    rm -rf /var/cache/apk/*

# Do not use puppeteer embedded chromium
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD="true"
ENV CHROMIUM_PATH="/usr/bin/chromium-browser"
ENV PUPPETEER_EXECUTABLE_PATH="${CHROMIUM_PATH}"
# Browserforce (browser deployment actions) uses the same chromium, never a Playwright download
ENV CHROME_BIN="${CHROMIUM_PATH}"
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1"

# Add node packages to path #
# hadolint ignore=DL3044
ENV PATH="/node_modules/.bin:${PATH}"

# Set Java environment for code scanner (PMD)
ENV JAVA_HOME=/usr/lib/jvm/java-17-openjdk
ENV PATH="${JAVA_HOME}/bin:${PATH}"

# Node.js 24.22.1 stops trusting the emSign roots of the compromised eMudhra CA (October 2026).
# Fail on an older Node.js, and turn the same roots off in the system and Java trust stores.
# Python tools that use certifi (requests...) are pointed at the system bundle; pip already uses it.
# NODE_MIN_VERSION is for the Node 24 line: change it with NODE_IMAGE.
ARG NODE_MIN_VERSION=24.22.1
RUN --mount=type=bind,source=ref/docker/distrust-ca-roots.sh,target=/tmp/distrust-ca-roots.sh \
    { [ "$(apk version -t "$(node -p process.versions.node)" "${NODE_MIN_VERSION}")" != "<" ] || \
        { echo "Node.js $(node --version) is older than ${NODE_MIN_VERSION}" >&2; exit 1; }; } && \
    # distrust-ca-roots.sh skips the Java store when keytool is missing: fail instead
    java -version && command -v keytool && docker --version && \
    sh /tmp/distrust-ca-roots.sh
ENV REQUESTS_CA_BUNDLE="/etc/ssl/certs/ca-certificates.crt"

ARG SFDX_CLI_VERSION=latest
ARG SFDX_HARDIS_VERSION=latest
# Default to a placeholder so deploy workflows (remote install) do not fail on missing file
ARG SFDX_HARDIS_TGZ=defaults/empty.tgz

# Include pre-packaged plugin from the build context when provided.
# Not in /tmp, emptied below: the plugins folder refers to this file, and npm update fails without it.
COPY ${SFDX_HARDIS_TGZ} /opt/sfdx-hardis/sfdx-hardis.tgz

# Install npm packages +install sfdx plugins & display versions
RUN npm install --no-cache yarn -g && \
    npm install --no-cache @salesforce/cli@${SFDX_CLI_VERSION} -g && \
        sf plugins install @salesforce/plugin-packaging && \
        sf plugins install @salesforce/plugin-deploy-retrieve && \
        # Prefer local plugin package (built from current sources); fallback to registry version
        if echo 'y' | sf plugins install file:/opt/sfdx-hardis/sfdx-hardis.tgz; then \
            echo 'Installed local sfdx-hardis package'; \
        else \
            echo 'Local package not found; installing sfdx-hardis@'"${SFDX_HARDIS_VERSION}"; \
            echo 'y' | sf plugins install sfdx-hardis@${SFDX_HARDIS_VERSION}; \
        fi && \
    echo 'y' | sf plugins install sfdx-git-delta && \
    echo 'y' | sf plugins install sfdmu && \
    echo 'y' | sf plugins install sfdx-browserforce-plugin && \
    # Keep TypeScript 6 in the plugins folder. Without a pin, npm resolves the optional typescript peer
    # dependency (cosmiconfig-typescript-loader, i18next) to TypeScript 7, whose native Go compiler
    # binary ships golang.org/x/text 0.38.0 (CVE-2026-56851, CVE-2026-56852, not fixed in 7.0.2).
    # Remove the pin once a TypeScript 7 release ships golang.org/x/text 0.41.0 or later.
    SF_PLUGINS_DIR="${SF_DATA_DIR:-$HOME/.local/share/sf}" && \
    npm --prefix "$SF_PLUGINS_DIR" install typescript@6 --omit=dev --no-audit --no-fund && \
    test "$(node -p "require('$SF_PLUGINS_DIR/node_modules/typescript/package.json').version.split('.')[0]")" = "6" && \
    sf version --verbose --json && \
    # Clean up npm cache and temporary files
    rm -rf /root/.npm/_cacache && \
    rm -rf /tmp/* && \
    npm cache clean --force

# Salesforce CLI JIT plugins called by sfdx-hardis, so a CI job never downloads them on first use.
# Separate step: the cleanup above empties /tmp, where the script is mounted.
RUN --mount=type=bind,source=ref/docker/install-jit-plugins.sh,target=/tmp/install-jit-plugins.sh \
    sh /tmp/install-jit-plugins.sh

# Optionally install coding agent CLIs: Codex for the Codex AI provider, the others for the jobs of the users
# Note: some agents may crash on Alpine/musl at runtime. If so, use the Ubuntu-based image instead.
# Use --build-arg INSTALL_AGENTS=true to include agent CLIs (sfdx-hardis-with-agents images)
ARG INSTALL_AGENTS=false
RUN if [ "$INSTALL_AGENTS" = "true" ]; then \
    (npm install --no-cache @anthropic-ai/claude-code@latest -g && claude --version || echo 'WARNING: claude-code install or version check failed') && \
    (npm install --no-cache @openai/codex@latest -g && codex --version || echo 'WARNING: codex install or version check failed') && \
    (npm install --no-cache @google/gemini-cli@latest -g && gemini --version || echo 'WARNING: gemini-cli install or version check failed') && \
    (npm install --no-cache @github/copilot@latest -g && copilot --version || echo 'WARNING: copilot install or version check failed') && \
    npm cache clean --force; \
fi

ENV MERMAID_MODES="docker"

# Workaround for https://github.com/forcedotcom/salesforcedx-apex/issues/213
COPY ref/workarounds/dateUtil.js /usr/local/lib/node_modules/@salesforce/cli/node_modules/@salesforce/apex-node/lib/src/utils/dateUtil.js
COPY ref/workarounds/junitReporter.js /usr/local/lib/node_modules/@salesforce/cli/node_modules/@salesforce/apex-node/lib/src/reporters/junitReporter.js
