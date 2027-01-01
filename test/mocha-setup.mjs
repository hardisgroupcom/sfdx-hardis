// Loaded by mocha before any test (.mocharc.json "require").
// No test may open a report, a file or a browser on the desktop of the person running it.
import process from 'node:process';

process.env.NO_OPEN = 'true';
// The Salesforce logger writes its file from a worker thread, which inherits "import=tsx/esm" and looks for it
// from the current folder: it fails when a test has moved to a temporary folder. No test needs that file.
process.env.SF_DISABLE_LOG_FILE = 'true';
