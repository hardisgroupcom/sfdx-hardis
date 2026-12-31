import c from 'chalk';
import fs from './fsUtils.js';
import { glob } from './globUtils.js';
import type { Browser } from 'puppeteer-core';
import sortArray from './sortArray.js';
import * as chromeLauncher from 'chrome-launcher';
import { loadYaml } from './yamlUtils.js';
import { uxLog } from './index.js';
import { SfError } from '@salesforce/core';
import { GLOB_IGNORE_PATTERNS } from './projectUtils.js';
import { t } from './i18n.js';

const listViewRegex = /objects\/(.*)\/listViews\/(.*)\.listView-meta\.xml/gi;

export async function restoreListViewMine(listViewStrings: Array<string>, conn: any, options: any = { debug: false }) {
  const listViewItems: any[] = [];
  for (const listViewStr of listViewStrings) {
    // Format Object:ListViewName
    const splits = listViewStr.split(':');
    if (splits.length === 2) {
      listViewItems.push({ object: splits[0], listViewName: splits[1] });
    } else {
      // sfdx file path format
      listViewRegex.lastIndex = 0;
      const m = listViewRegex.exec(listViewStr);
      if (!m) {
        uxLog(
          "error",
          this,
          c.red(
            `Unable to find list view object and name from ${listViewStr}. Use format ${c.bold(
              'Object:ListViewName'
            )} , or ${c.bold('.../objects/OBJECT/listViews/LISTVIEWNAME.listview-meta.xml')}`
          )
        );
        continue;
      }
      listViewItems.push({ object: m[1], listViewName: m[2] });
    }
  }

  // Build login url
  const instanceUrl = conn.instanceUrl;
  const loginUrl = `${instanceUrl}/secur/frontdoor.jsp?sid=${conn.accessToken}`;

  // Get chrome/chromium executable path using the utility function
  const chromeExecutablePath = getChromeExecutablePath();

  // Start puppeteer
  let browser: Browser;
  try {
    const { default: puppeteer } = await import('puppeteer-core');
    browser = await puppeteer.launch({
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
      headless: !(options.debug === true),
      executablePath: chromeExecutablePath
    });
  } catch (e: any) {
    uxLog("error", this, c.red("List view 'Mine' has not been restored: error while trying to launch Puppeteer (browser simulator)."));
    uxLog("error", this, c.red(e.message));
    uxLog("error", this, c.red(t('youMightNeedToSetThePuppeteerexecutablepath')));
    return { error: e };
  }
  const page = await browser.newPage();
  const success: any[] = [];
  const failed: any[] = [];
  const unnecessary: any[] = [];

  // Process login page. A Lightning page keeps connections open for as long as it lives, so
  // waiting for the network to go idle only ever ends with a timeout: wait for the page load, which
  // also lets frontdoor.jsp finish the redirect that sets the session cookie.
  try {
    await page.goto(loginUrl, { waitUntil: 'load', timeout: 60000 });
  } catch (e: any) {
    // The url this failed on is the frontdoor one, and its sid parameter is a
    // live access token: a navigation error carries the whole url in its
    // message, and this message goes to the CI log.
    const reason = String(e.message || e).replace(/sid=[^&\s'"]+/g, 'sid=[redacted]');
    uxLog("warning", this, c.yellow(`List views 'Mine' have not been restored: the org could not be opened in the browser simulator (${reason}).`));
    await browser.close();
    return { success, failed: listViewItems.map((item) => `${item.object}:${item.listViewName}`), unnecessary, error: e };
  }

  // Restore list views with Mine option
  for (const listView of listViewItems) {
    const objectName = listView.object;
    const listViewName = listView.listViewName;

    // Build start URL to see the listview
    const instanceUrl = conn.instanceUrl;
    const setupObjectUrl = `${instanceUrl}/lightning/o/${objectName}/list?filterName=${listViewName}`;

    try {
      // Open ListView url in org. goto() already waits for its own navigation: waiting for another
      // one on top of it timed out whenever Lightning did not navigate a second time.
      await page.goto(setupObjectUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });

      // Open ListView settings
      // Lightning renders its controls before it shows them: a hidden one is found at once and then
      // refuses the click ("Node is either not clickable"), so every wait is for a visible element
      const filterButton = await page.waitForSelector('.filterButton', { visible: true });
      if (filterButton) {
        await filterButton.click();
      } else {
        throw new SfError('Puppeteer: .filterButton not found');
      }

      // Open Filter by owner popup
      const filterByOwnerButtons = await page.waitForSelector("xpath///div[contains(text(), 'Filter by Owner')]", { visible: true });
      if (filterByOwnerButtons) {
        await filterByOwnerButtons.click();
      } else {
        throw new SfError('Puppeteer: .filterByOwnerButtons not found');
      }

      // Select Mine value
      const mineValue = await page.waitForSelector('input[value="mine"]');
      if (mineValue) {
        // The radio input itself is hidden by the Lightning styling: click the element drawn next to it
        await mineValue.evaluate((input) => {
          const clickable = (input.nextElementSibling ?? input) as unknown as { click: () => void };
          clickable.click();
        });
      } else {
        throw new SfError('Puppeteer: input[value="mine"] not found');
      }

      // Click done
      // The label is the button's own text now; older Lightning releases wrapped it in a span
      const doneButtons = await page.waitForSelector("xpath///button[normalize-space()='Done'] | //span[contains(text(), 'Done')]", { visible: true });
      if (doneButtons) {
        await doneButtons.click();
      } else {
        throw new SfError('Puppeteer: Done button not found');
      }

      // Save
      try {
        // Lightning dropped the saveButton class: the button is found by its label as well
        const saveButton = await page.waitForSelector("xpath///button[normalize-space()='Save'] | //button[contains(@class, 'saveButton')]", { timeout: 3000, visible: true });
        if (saveButton) {
          await saveButton.click();
        } else {
          throw new SfError('Puppeteer: .saveButton not found');
        }
      } catch {
        unnecessary.push(`${objectName}:${listViewName}`);
        uxLog(
          "warning",
          this,
          c.yellow(
            `Unable to hit save button, but it's probably because ${objectName}.${listViewName} was already set to "Mine"`
          )
        );
        continue;
      }

      // Confirmed saved toast
      await page.waitForSelector("xpath///span[contains(text(), 'List view updated.')]");
      success.push(`${objectName}:${listViewName}`);
      uxLog("success", this, c.green(t('successfullySetAsMine', { objectName, listViewName })));
    } catch (e) {
      // Unexpected puppeteer error
      failed.push(`${objectName}:${listViewName}`);
      uxLog("error", this, c.red(t('puppeteerErrorWhileProcessing', { objectName, listViewName, as: (e as Error).message })));
    }
  }
  // Close puppeteer browser
  await browser.close();
  return { success, failed, unnecessary };
}

// listMajorOrgs globs the whole repository for branch config files and parses them all, and its
// callers invoke it repeatedly in the same process (scope computation, branch filters, comment
// scans): the result is computed once and reused. Every branch config file writer clears the
// cache (setInConfigFile in src/config/index.ts, writeActions / writeTestClasses in
// actionUtils.ts). A deep copy is returned so callers cannot alter the cached orgs.
let listMajorOrgsCache: any[] | null = null;

export function clearListMajorOrgsCache() {
  listMajorOrgsCache = null;
}

// List all yml files in config/branches and build list of major orgs from them
export async function listMajorOrgs(): Promise<any[]> {
  if (listMajorOrgsCache) {
    return structuredClone(listMajorOrgsCache);
  }
  const majorOrgs: any[] = [];
  const branchConfigPattern = '**/config/branches/.sfdx-hardis.*.yml';
  const configFiles = await glob(branchConfigPattern, { ignore: GLOB_IGNORE_PATTERNS });
  for (const configFile of configFiles) {
    const props = (loadYaml(fs.readFileSync(configFile, 'utf-8'), configFile) || {}) as any;
    listViewRegex.lastIndex = 0;
    const branchNameRegex = /\.sfdx-hardis\.(.*)\.yml/gi;
    const m = branchNameRegex.exec(configFile);
    if (m) {
      props.branchName = m[1];
    }
    majorOrgs.push(props);
  }
  // Clumsy sorting but not other way :/
  const majorOrgsSorted: any = [];
  // Main
  for (const majorOrg of majorOrgs) {
    if (isProduction(majorOrg?.branchName || "")) {
      majorOrg.level = majorOrg.level || 100;
      majorOrgsSorted.push(majorOrg);
    }
  }
  // Preprod
  for (const majorOrg of majorOrgs) {
    if (isPreprod(majorOrg?.branchName || "")) {
      majorOrg.level = majorOrg.level || 90;
      majorOrgsSorted.push(majorOrg);
    }
  }
  // uat run
  for (const majorOrg of majorOrgs) {
    if (isUatRun(majorOrg?.branchName || "")) {
      majorOrg.level = majorOrg.level || 80;
      majorOrgsSorted.push(majorOrg);
    }
  }
  // uat
  for (const majorOrg of majorOrgs) {
    if (isUat(majorOrg?.branchName || "")) {
      majorOrg.level = majorOrg.level || 70;
      majorOrgsSorted.push(majorOrg);
    }
  }
  // integration
  for (const majorOrg of majorOrgs) {
    if (isIntegration(majorOrg?.branchName || "")) {
      majorOrg.level = majorOrg.level || 50;
      majorOrgsSorted.push(majorOrg);
    }
  }
  // Add remaining major branches
  for (const majorOrg of sortArray(majorOrgs, { by: ['branchName'], order: ['asc'] }) as any[]) {
    if (majorOrgsSorted.filter(org => org.branchName === majorOrg.branchName).length === 0) {
      majorOrg.level = majorOrg.level || 40;
      majorOrgsSorted.push(majorOrg);
    }
  }
  const completedMajorOrgs = majorOrgsSorted.map((majorOrg: any) => {
    if (majorOrg?.mergeTargets?.length > 0) {
      return majorOrg;
    }
    const declaredAsFinal = Array.isArray(majorOrg.mergeTargets) || isProduction(majorOrg.branchName);
    majorOrg.mergeTargets = guessMatchingMergeTargets(majorOrg.branchName, majorOrgs);
    // Lets hardis:project:pipeline:describe tell a declared step from a guessed one. A branch
    // that declares an empty list, or a production branch, is final on purpose: nothing was guessed.
    majorOrg.mergeTargetsGuessed = majorOrg.mergeTargets.length > 0 || !declaredAsFinal;
    return majorOrg;
  });
  listMajorOrgsCache = completedMajorOrgs;
  return structuredClone(completedMajorOrgs);
}

function guessMatchingMergeTargets(branchName: string, majorOrgs: any[]): string[] {
  if (isProduction(branchName)) {
    return [];
  }
  else if (isPreprod(branchName)) {
    return majorOrgs.filter(org => isProduction(org.branchName)).map(org => org.branchName);
  }
  else if (isUat(branchName)) {
    return majorOrgs.filter(org => isPreprod(org.branchName)).map(org => org.branchName);
  }
  else if (isUatRun(branchName)) {
    return majorOrgs.filter(org => isPreprod(org.branchName)).map(org => org.branchName);
  }
  else if (isIntegration(branchName)) {
    return majorOrgs.filter(org => isUat(org.branchName)).map(org => org.branchName);
  }
  if (branchName.toLowerCase().includes('training')) {
    uxLog('log', this, c.grey(t('branchAppearsToBeTrainingBranchThat', { branchName })));
    return [];
  }
  uxLog("warning", this, c.yellow(`Unable to guess merge targets for ${branchName}.
Please set them manually in config/branches/.sfdx-hardis.${branchName}.yml
Example:
mergeTargets:
  - preprod
`));
  return [];
}

export function isProduction(branchName) {
  return branchName.toLowerCase().startsWith("prod") || branchName.toLowerCase().startsWith("main");
}

export function isPreprod(branchName) {
  return branchName.toLowerCase().startsWith("preprod") || branchName.toLowerCase().startsWith("staging");
}

export function isUat(branchName) {
  return (branchName.toLowerCase().startsWith("uat") || branchName.toLowerCase().startsWith("recette")) && !branchName.toLowerCase().includes("run");
}

export function isIntegration(branchName) {
  return branchName.toLowerCase().startsWith("integ");
}

export function isUatRun(branchName) {
  return (branchName.toLowerCase().startsWith("uat") || branchName.toLowerCase().startsWith("recette")) && branchName.toLowerCase().includes("run");
}

/**
 * A retrofit branch carries the changes of an upstream major branch down to another one
 * (ex: main is merged into retrofit/from-main, which is then merged into integration).
 * Retrofit branches have no org config file, so they never appear in listMajorOrgs():
 * they are identified by their name, like the other branch kinds above.
 */
export function isRetrofit(branchName: string): boolean {
  // Matches the retrofit/<name> convention produced by hardis:work:new, so an ordinary branch
  // named retrofit-JIRA-123 or retrofitting-legacy is not mistaken for one.
  const name = (branchName || "").toLowerCase();
  return name === "retrofit" || name.startsWith("retrofit/");
}

/**
 * Get the Chrome/Chromium executable path for Puppeteer
 * This is used by various commands that need browser automation
 * @returns string - Path to Chrome executable, or empty string if not found
 */
export function getChromeExecutablePath(): string {
  let chromeExecutablePath = process.env?.PUPPETEER_EXECUTABLE_PATH || "";
  if (chromeExecutablePath === "" || !fs.existsSync(chromeExecutablePath)) {
    const chromePaths = chromeLauncher.Launcher.getInstallations();
    if (chromePaths && chromePaths.length > 0) {
      chromeExecutablePath = chromePaths[0];
    }
  }
  return chromeExecutablePath;
}