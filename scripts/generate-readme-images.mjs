#!/usr/bin/env node
/**
 * Renders the images of the vscode-sfdx-hardis README, which loads them from
 * this repository (https://github.com/hardisgroupcom/sfdx-hardis/raw/main/docs/assets/images/...):
 *
 *   docs/assets/images/vscode-extension-collage.png   the hero: three panels on the home page gradient
 *   docs/assets/images/training/badge-level-N.png     PNG copies of the course badges
 *
 * The Visual Studio Marketplace refuses SVG images in a README and strips CSS, so
 * the home page hero and the SVG badges cannot be reused as they are.
 *
 * The collage is drawn from the documentation screenshots: run this script again
 * after scripts/build-doc-images.py of vscode-sfdx-hardis refreshed them.
 *
 * Run from the repository root:
 *   node scripts/generate-readme-images.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { launchHeadlessChrome } from "./headless-chrome.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IMAGES = path.join(ROOT, "docs", "assets", "images");

// Home page hero gradient: --hd-gradient of docs/stylesheets/home.css, with the
// --cloudity-blue and --cloudity-purple of docs/stylesheets/extra.css
const GRADIENT = "linear-gradient(120deg, #0053FF 0%, #0053FF 30%, #660FF2 100%)";

const COLLAGE = {
  file: "vscode-extension-collage.png",
  width: 1280,
  height: 640,
  // One DevOps panel in the back, two productivity panels in front. `crop` keeps a
  // part of the source, in source pixels: the diagram of the pipeline, the table of the
  // Data Dictionary
  panels: [
    { source: "vscode-guide/devops-pipeline.png", crop: { x: 0, y: 0, width: 1485, height: 720 }, x: 196, y: 36, width: 888, z: 1 },
    { source: "vscode-guide/metadata-retriever.png", x: 28, y: 286, width: 500, z: 2 },
    { source: "screenshot-data-dictionary-index.png", crop: { x: 0, y: 70, width: 1125, height: 395 }, x: 724, y: 408, width: 528, z: 2 },
  ],
};

const BADGES = [1, 2, 3].map((level) => ({
  source: path.join("training", `badge-level-${level}.svg`),
  file: path.join("training", `badge-level-${level}.png`),
  width: 240,
}));

const browser = await launchHeadlessChrome();
try {
  const page = await browser.newPage();
  await renderCollage(page);
  for (const badge of BADGES) {
    await renderBadge(page, badge);
  }
} finally {
  // Always close the browser, otherwise a failing image leaves a headless Chrome process behind
  await browser.close();
}

async function renderCollage(page) {
  await page.setViewport({ width: COLLAGE.width, height: COLLAGE.height, deviceScaleFactor: 1.5 });
  const panels = COLLAGE.panels
    .map(
      (panel, index) =>
        `<canvas id="panel-${index}" data-src="${dataUri(panel.source)}" data-crop='${JSON.stringify(panel.crop || null)}' style="left:${panel.x}px;top:${panel.y}px;width:${panel.width}px;z-index:${panel.z}"></canvas>`,
    )
    .join("\n");
  await page.setContent(
    `<!DOCTYPE html><html><head><style>
      html,body{margin:0;padding:0}
      #collage{position:relative;overflow:hidden;width:${COLLAGE.width}px;height:${COLLAGE.height}px;background:${GRADIENT}}
      #collage::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 18% 20%,rgba(255,255,255,.18),transparent 45%),radial-gradient(circle at 85% 85%,rgba(0,17,53,.35),transparent 50%)}
      canvas{position:absolute;border-radius:12px;border:1px solid rgba(255,255,255,.35);box-shadow:0 24px 60px rgba(0,17,53,.55),0 4px 14px rgba(0,0,0,.25)}
    </style></head><body><div id="collage">${panels}</div></body></html>`,
    { waitUntil: "load" },
  );
  // Draws each image, or the cropped part of it, on its canvas at full resolution
  await page.evaluate(async () => {
    const canvases = [...document.querySelectorAll("canvas")];
    await Promise.all(
      canvases.map(
        (canvas) =>
          new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
              const crop = JSON.parse(canvas.dataset.crop) || {
                x: 0,
                y: 0,
                width: image.naturalWidth,
                height: image.naturalHeight,
              };
              canvas.width = crop.width;
              canvas.height = crop.height;
              canvas.getContext("2d").drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
              resolve();
            };
            image.onerror = () => reject(new Error("Cannot load a collage image"));
            image.src = canvas.dataset.src;
          }),
      ),
    );
  });
  await screenshot(page, "#collage", COLLAGE.file);
}

async function renderBadge(page, badge) {
  await page.setViewport({ width: badge.width + 40, height: badge.width * 2, deviceScaleFactor: 1 });
  await page.setContent(
    `<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0;background:transparent}img{display:block}</style></head>
    <body><img id="badge" src="${dataUri(badge.source)}" style="width:${badge.width}px"></body></html>`,
    { waitUntil: "load" },
  );
  await screenshot(page, "#badge", badge.file, { omitBackground: true });
}

async function screenshot(page, selector, file, options = {}) {
  const out = path.join(IMAGES, file);
  const element = await page.$(selector);
  await element.screenshot({ path: out, ...options });
  console.log(`Generated ${path.relative(ROOT, out)}`);
}

function dataUri(file) {
  const mime = { ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg" }[
    path.extname(file).toLowerCase()
  ];
  return `data:${mime};base64,${fs.readFileSync(path.join(IMAGES, file)).toString("base64")}`;
}
