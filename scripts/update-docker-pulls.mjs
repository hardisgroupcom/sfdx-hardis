#!/usr/bin/env node
/*
 * Aggregate Docker pull counts for all sfdx-hardis images and refresh the badge.
 *
 * sfdx-hardis ships several Docker images to two registries (Docker Hub and
 * ghcr.io, now the primary source). The historical shields.io "docker/pulls"
 * badge only counts one image on Docker Hub, so the displayed number is way too
 * low. This script sums the pull counts of every image on both registries and
 * rewrites the badge in README.md with the aggregated total.
 *
 * It also rewrites the numbers under the hero of the home page (docs/index.md,
 * between the home-stats markers): the Docker pulls, the npm downloads of the
 * last month, the GitHub stars and the contributors. A number that cannot be
 * read keeps its previous value. Each number gets an icon, and all but the
 * Docker pulls link to their page (npm package, stargazers, contributors).
 *
 * Approach mirrors MegaLinter's .automation/docker_stats.py, ported to JS:
 *   - Docker Hub: GET https://hub.docker.com/v2/repositories/<owner>/<image>/ -> pull_count
 *   - ghcr.io:    scrape the "Total downloads" figure from the public package page.
 *
 * Note: GitHub removed the CONTAINER package type from the GraphQL packages API,
 * and there is no REST field exposing container download totals, so scraping the
 * package page is the only working way to read ghcr.io download counts. No token
 * is required (public package pages are viewable anonymously).
 *
 * Usage:
 *   node scripts/update-docker-pulls.mjs           # fetch, sum, rewrite badges
 *   node scripts/update-docker-pulls.mjs --dry-run  # print the total, touch nothing
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const DOCKER_HUB_OWNER = 'hardisgroupcom';
const GHCR_OWNER = 'hardisgroupcom';
// Repo hosting the GHCR container packages, used to build the package HTML url.
const GHCR_REPO = 'sfdx-hardis';

// Every image family published by .github/workflows/deploy.yml, present on both
// docker.io/hardisgroupcom/* and ghcr.io/hardisgroupcom/*.
const IMAGES = [
  'sfdx-hardis',
  'sfdx-hardis-ubuntu',
  'sfdx-hardis-with-agents',
  'sfdx-hardis-ubuntu-with-agents',
];

const DOCKER_HUB_API = 'https://hub.docker.com/v2/repositories';
const GITHUB_PACKAGES_HTML_URL = `https://github.com/${GHCR_OWNER}/${GHCR_REPO}/pkgs/container`;

const BADGE_LINK = 'https://hub.docker.com/r/hardisgroupcom/sfdx-hardis/tags';

const NPM_LAST_MONTH_URL = 'https://api.npmjs.org/downloads/point/last-month/sfdx-hardis';
const GITHUB_REPO_API = 'https://api.github.com/repos/hardisgroupcom/sfdx-hardis';
const HOME_FILE = path.join('docs', 'index.md');
const HOME_STATS_START = '<!-- home-stats:start -->';
const HOME_STATS_END = '<!-- home-stats:end -->';
// Where each home page number links to. The Docker pulls add up several images on two registries: no page shows that total.
const NPM_PACKAGE_URL = 'https://www.npmjs.com/package/sfdx-hardis';
const GITHUB_STARS_URL = 'https://github.com/hardisgroupcom/sfdx-hardis/stargazers';
const GITHUB_CONTRIBUTORS_URL = 'https://github.com/hardisgroupcom/sfdx-hardis/graphs/contributors';
// Path data of the Material Design Icons npm, docker, star-outline and account-group (24x24)
const STAT_ICONS = {
  npm: 'M4,10V14H6V11H7V14H8V10H4M9,10V15H11V14H13V10H9M12,11V13H11V11H12M14,10V14H16V11H17V14H18V11H19V14H20V10H14M3,9H21V15H12V16H8V15H3V9Z',
  docker:
    'M21.81 10.25C21.75 10.21 21.25 9.82 20.17 9.82C19.89 9.82 19.61 9.85 19.33 9.9C19.12 8.5 17.95 7.79 17.9 7.76L17.61 7.59L17.43 7.86C17.19 8.22 17 8.63 16.92 9.05C16.72 9.85 16.84 10.61 17.25 11.26C16.76 11.54 15.96 11.61 15.79 11.61H2.62C2.28 11.61 2 11.89 2 12.24C2 13.39 2.18 14.54 2.58 15.62C3.03 16.81 3.71 17.69 4.58 18.23C5.56 18.83 7.17 19.17 9 19.17C9.79 19.17 10.61 19.1 11.42 18.95C12.54 18.75 13.62 18.36 14.61 17.79C15.43 17.32 16.16 16.72 16.78 16C17.83 14.83 18.45 13.5 18.9 12.35H19.09C20.23 12.35 20.94 11.89 21.33 11.5C21.59 11.26 21.78 10.97 21.92 10.63L22 10.39L21.81 10.25M3.85 11.24H5.61C5.69 11.24 5.77 11.17 5.77 11.08V9.5C5.77 9.42 5.7 9.34 5.61 9.34H3.85C3.76 9.34 3.69 9.41 3.69 9.5V11.08C3.7 11.17 3.76 11.24 3.85 11.24M6.28 11.24H8.04C8.12 11.24 8.2 11.17 8.2 11.08V9.5C8.2 9.42 8.13 9.34 8.04 9.34H6.28C6.19 9.34 6.12 9.41 6.12 9.5V11.08C6.13 11.17 6.19 11.24 6.28 11.24M8.75 11.24H10.5C10.6 11.24 10.67 11.17 10.67 11.08V9.5C10.67 9.42 10.61 9.34 10.5 9.34H8.75C8.67 9.34 8.6 9.41 8.6 9.5V11.08C8.6 11.17 8.66 11.24 8.75 11.24M11.19 11.24H12.96C13.04 11.24 13.11 11.17 13.11 11.08V9.5C13.11 9.42 13.05 9.34 12.96 9.34H11.19C11.11 9.34 11.04 9.41 11.04 9.5V11.08C11.04 11.17 11.11 11.24 11.19 11.24M6.28 9H8.04C8.12 9 8.2 8.91 8.2 8.82V7.25C8.2 7.16 8.13 7.09 8.04 7.09H6.28C6.19 7.09 6.12 7.15 6.12 7.25V8.82C6.13 8.91 6.19 9 6.28 9M8.75 9H10.5C10.6 9 10.67 8.91 10.67 8.82V7.25C10.67 7.16 10.61 7.09 10.5 7.09H8.75C8.67 7.09 8.6 7.15 8.6 7.25V8.82C8.6 8.91 8.66 9 8.75 9M11.19 9H12.96C13.04 9 13.11 8.91 13.11 8.82V7.25C13.11 7.16 13.04 7.09 12.96 7.09H11.19C11.11 7.09 11.04 7.15 11.04 7.25V8.82C11.04 8.91 11.11 9 11.19 9M11.19 6.72H12.96C13.04 6.72 13.11 6.65 13.11 6.56V5C13.11 4.9 13.04 4.83 12.96 4.83H11.19C11.11 4.83 11.04 4.89 11.04 5V6.56C11.04 6.64 11.11 6.72 11.19 6.72M13.65 11.24H15.41C15.5 11.24 15.57 11.17 15.57 11.08V9.5C15.57 9.42 15.5 9.34 15.41 9.34H13.65C13.57 9.34 13.5 9.41 13.5 9.5V11.08C13.5 11.17 13.57 11.24 13.65 11.24',
  star: 'M12,15.39L8.24,17.66L9.23,13.38L5.91,10.5L10.29,10.13L12,6.09L13.71,10.13L18.09,10.5L14.77,13.38L15.76,17.66M22,9.24L14.81,8.63L12,2L9.19,8.63L2,9.24L7.45,13.97L5.82,21L12,17.27L18.18,21L16.54,13.97L22,9.24Z',
  people:
    'M12,5.5A3.5,3.5 0 0,1 15.5,9A3.5,3.5 0 0,1 12,12.5A3.5,3.5 0 0,1 8.5,9A3.5,3.5 0 0,1 12,5.5M5,8C5.56,8 6.08,8.15 6.53,8.42C6.38,9.85 6.8,11.27 7.66,12.38C7.16,13.34 6.16,14 5,14A3,3 0 0,1 2,11A3,3 0 0,1 5,8M19,8A3,3 0 0,1 22,11A3,3 0 0,1 19,14C17.84,14 16.84,13.34 16.34,12.38C17.2,11.27 17.62,9.85 17.47,8.42C17.92,8.15 18.44,8 19,8M5.5,18.25C5.5,16.18 8.41,14.5 12,14.5C15.59,14.5 18.5,16.18 18.5,18.25V20H5.5V18.25M0,20V18.5C0,17.11 1.89,15.94 4.45,15.6C3.86,16.28 3.5,17.22 3.5,18.25V20H0M24,20H20.5V18.25C20.5,17.22 20.14,16.28 19.55,15.6C22.11,15.94 24,17.11 24,18.5V20Z',
};

const DRY_RUN = process.argv.includes('--dry-run');

/**
 * fetch() with a small retry/backoff, matching the resiliency of the Python
 * script's requests Session (retry on 5xx, transient network errors).
 */
async function fetchWithRetry(url, options = {}, retries = 3) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, options);
      if (resp.status >= 500 && attempt < retries) {
        throw new Error(`HTTP ${resp.status}`);
      }
      return resp;
    } catch (e) {
      lastError = e;
      if (attempt < retries) {
        const delayMs = 500 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastError;
}

/** Docker Hub pull_count for a single repository. */
async function getDockerHubPulls(image) {
  const url = `${DOCKER_HUB_API}/${DOCKER_HUB_OWNER}/${image}/`;
  try {
    const resp = await fetchWithRetry(url);
    if (!resp.ok) {
      console.warn(`Docker Hub: ${image} -> HTTP ${resp.status}, counting 0`);
      return 0;
    }
    const data = await resp.json();
    return typeof data.pull_count === 'number' ? data.pull_count : 0;
  } catch (e) {
    console.warn(`Docker Hub: ${image} -> ${e.message}, counting 0`);
    return 0;
  }
}

/** GHCR download count: scrape "Total downloads" from the public package page. */
async function getGhcrDownloads(image) {
  const url = `${GITHUB_PACKAGES_HTML_URL}/${image}`;
  try {
    const resp = await fetchWithRetry(url);
    if (!resp.ok) {
      console.warn(`GHCR: ${image} -> HTTP ${resp.status}, counting 0`);
      return 0;
    }
    const html = await resp.text();
    const match = html.match(/Total downloads<\/span>\s*<h3[^>]*title="([\d,]+)"/);
    if (match) {
      return parseInt(match[1].replace(/,/g, ''), 10);
    }
    console.warn(`GHCR: ${image} -> "Total downloads" not found, counting 0`);
    return 0;
  } catch (e) {
    console.warn(`GHCR: ${image} -> ${e.message}, counting 0`);
    return 0;
  }
}

/** Human-readable formatting: 1234567 -> "1.2M" (ported from number_human_format). */
function numberHumanFormat(num, roundTo = 1) {
  const suffixes = ['', 'k', 'M', 'G', 'T', 'P'];
  let magnitude = 0;
  let value = num;
  while (Math.abs(value) >= 1000 && magnitude < suffixes.length - 1) {
    magnitude += 1;
    value = value / 1000.0;
  }
  return `${value.toFixed(roundTo)}${suffixes[magnitude]}`;
}

function buildBadgeLine(humanTotal) {
  const message = encodeURIComponent(humanTotal).replace(/-/g, '--');
  const badgeUrl = `https://img.shields.io/badge/Docker%20Pulls-${message}-blue`;
  return `[![Docker Pulls](${badgeUrl})](${BADGE_LINK})`;
}

/**
 * Replace the Docker Pulls badge line in a file. Matches both the historical
 * dynamic shields badge and the static badge this script produces, so it is
 * idempotent across runs.
 */
function updateBadgeInFile(relPath, humanTotal) {
  const filePath = path.join(repoRoot, relPath);
  if (!fs.existsSync(filePath)) {
    console.warn(`Skipping ${relPath}: file not found`);
    return false;
  }
  const original = fs.readFileSync(filePath, 'utf8');
  const badgeRegex = /\[!\[Docker Pulls\]\(https:\/\/img\.shields\.io\/[^)]*\)\]\([^)]*\)/;
  if (!badgeRegex.test(original)) {
    console.warn(`Skipping ${relPath}: Docker Pulls badge not found`);
    return false;
  }
  const updated = original.replace(badgeRegex, buildBadgeLine(humanTotal));
  if (updated === original) {
    console.log(`${relPath}: badge already up to date`);
    return false;
  }
  if (!DRY_RUN) {
    fs.writeFileSync(filePath, updated);
  }
  console.log(`${relPath}: badge updated`);
  return true;
}

async function main() {
  let total = 0;
  console.log('Fetching Docker pull counts...\n');
  for (const image of IMAGES) {
    const [dockerHub, ghcr] = await Promise.all([
      getDockerHubPulls(image),
      getGhcrDownloads(image),
    ]);
    const imageTotal = dockerHub + ghcr;
    total += imageTotal;
    console.log(
      `${image}: Docker Hub ${dockerHub.toLocaleString('en-US')} + ghcr.io ${ghcr.toLocaleString('en-US')} = ${imageTotal.toLocaleString('en-US')}`,
    );
  }

  const humanTotal = numberHumanFormat(total);
  console.log(`\nTotal pulls across all images and registries: ${total.toLocaleString('en-US')} (${humanTotal})`);

  if (total === 0) {
    console.error('Total is 0 - refusing to overwrite the badge. Check network access and tokens.');
    process.exit(1);
  }

  const changedReadme = updateBadgeInFile('README.md', humanTotal);
  const changedHome = await updateHomeStats(total);

  if (DRY_RUN) {
    console.log('\nDry run - no files were written.');
  } else if (!changedReadme && !changedHome) {
    console.log('\nNo badge changes needed.');
  }
}

/** Rewrites the numbers under the hero of the home page. Returns true when the file changed. */
async function updateHomeStats(dockerTotal) {
  const filePath = path.join(repoRoot, HOME_FILE);
  const original = fs.readFileSync(filePath, 'utf8');
  const start = original.indexOf(HOME_STATS_START);
  const end = original.indexOf(HOME_STATS_END);
  if (start === -1 || end < start) {
    console.warn(`Skipping ${HOME_FILE}: ${HOME_STATS_START} not found`);
    return false;
  }
  const block = original.substring(start, end);
  // One stat per line: the icon sits between the number and the label
  const previous = (label) => block.match(new RegExp(`<strong>([^<]+)</strong>[^\\n]*?${label}</span>`))?.[1] ?? '?';
  const [npmMonth, stars, contributors] = await Promise.all([getNpmDownloadsLastMonth(), getGitHubStars(), getGitHubContributors()]);
  const stats = [
    {
      value: npmMonth ? numberHumanFormat(npmMonth, 0) : previous('npm downloads a month'),
      label: 'npm downloads a month',
      icon: STAT_ICONS.npm,
      url: NPM_PACKAGE_URL,
    },
    { value: numberHumanFormat(dockerTotal, 0), label: 'Docker image pulls', icon: STAT_ICONS.docker },
    { value: stars ? String(stars) : previous('stars on GitHub'), label: 'stars on GitHub', icon: STAT_ICONS.star, url: GITHUB_STARS_URL },
    {
      value: contributors ? String(contributors) : previous('contributors'),
      label: 'contributors',
      icon: STAT_ICONS.people,
      url: GITHUB_CONTRIBUTORS_URL,
    },
  ];
  const lines = [HOME_STATS_START, '<div class="hd-stats" markdown="0">', ...stats.map(homeStatHtml), '</div>', ''];
  const updated = original.substring(0, start) + lines.join('\n') + original.substring(end);
  if (updated === original) {
    console.log(`${HOME_FILE}: home page numbers already up to date`);
    return false;
  }
  if (!DRY_RUN) {
    fs.writeFileSync(filePath, updated);
  }
  console.log(`${HOME_FILE}: home page numbers updated (${stats.map(({ value, label }) => `${value} ${label}`).join(', ')})`);
  return true;
}

/** One number of the home page: a link opening in a new tab when it has a url, its icon before the label */
function homeStatHtml({ value, label, icon, url }) {
  const content = `<strong>${value}</strong><span><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${icon}"/></svg>${label}</span>`;
  return url
    ? `<a class="hd-stat" href="${url}" target="_blank" rel="noopener">${content}</a>`
    : `<div class="hd-stat">${content}</div>`;
}

async function getNpmDownloadsLastMonth() {
  try {
    const resp = await fetchWithRetry(NPM_LAST_MONTH_URL);
    const data = resp.ok ? await resp.json() : null;
    return typeof data?.downloads === 'number' ? data.downloads : 0;
  } catch (e) {
    console.warn(`npm: ${e.message}, keeping the previous number`);
    return 0;
  }
}

async function getGitHubStars() {
  try {
    const resp = await fetchWithRetry(GITHUB_REPO_API, { headers: githubHeaders() });
    const data = resp.ok ? await resp.json() : null;
    return typeof data?.stargazers_count === 'number' ? data.stargazers_count : 0;
  } catch (e) {
    console.warn(`GitHub stars: ${e.message}, keeping the previous number`);
    return 0;
  }
}

/** Counts the contributors page by page: the API returns 100 of them at most per page */
async function getGitHubContributors() {
  let count = 0;
  try {
    for (let page = 1; page <= 10; page++) {
      const resp = await fetchWithRetry(`${GITHUB_REPO_API}/contributors?per_page=100&page=${page}`, { headers: githubHeaders() });
      if (!resp.ok) {
        return 0;
      }
      const contributors = await resp.json();
      count += contributors.length;
      if (contributors.length < 100) {
        break;
      }
    }
    return count;
  } catch (e) {
    console.warn(`GitHub contributors: ${e.message}, keeping the previous number`);
    return 0;
  }
}

/** The token of the workflow avoids the rate limit of anonymous calls, when there is one */
function githubHeaders() {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'sfdx-hardis-docs' };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
