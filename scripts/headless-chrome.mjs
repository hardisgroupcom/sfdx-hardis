/**
 * Starts the headless Chrome that the documentation scripts render with: the
 * annotated screenshots, the Pull Request comment banners and the README images.
 *
 * Its own headless Chrome, never the user's browser: these scripts only render
 * local files, so they need no session, and an isolated instance cannot be
 * blocked by whatever the user is doing in theirs.
 *
 * Chrome is found the same way as the runtime commands: PUPPETEER_EXECUTABLE_PATH,
 * then the installations chrome-launcher finds.
 *
 * puppeteer-core and chrome-launcher are imported on the first launch, so a
 * script that only checks its committed images does not load them.
 */
import fs from "fs";

export async function launchHeadlessChrome({ args = [] } = {}) {
  const { default: puppeteer } = await import("puppeteer-core");
  return puppeteer.launch({ executablePath: await findChrome(), headless: true, args });
}

async function findChrome() {
  const fromEnv = process.env.PUPPETEER_EXECUTABLE_PATH || "";
  if (fromEnv !== "" && fs.existsSync(fromEnv)) {
    return fromEnv;
  }
  const { Launcher } = await import("chrome-launcher");
  const installations = Launcher.getInstallations();
  if (installations && installations.length > 0) {
    return installations[0];
  }
  throw new Error("No Chrome installation found. Install Chrome or set PUPPETEER_EXECUTABLE_PATH.");
}
