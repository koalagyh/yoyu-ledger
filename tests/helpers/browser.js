const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function launch() {
  return chromium.launch({ executablePath: CHROME, headless: true, args: ['--allow-file-access-from-files'] });
}

async function launchPersistent(userDataDir, options) {
  return chromium.launchPersistentContext(userDataDir, Object.assign({
    executablePath: CHROME,
    headless: true,
    args: ['--allow-file-access-from-files']
  }, options || {}));
}

function makeProfile(name) {
  const dir = path.join(os.tmpdir(), 'ledger-test-' + name + '-' + Date.now());
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function fileUrl(rel) {
  return 'file:///' + path.resolve(__dirname, '..', '..', rel).replace(/\\/g, '/');
}

module.exports = { launch, launchPersistent, makeProfile, fileUrl, CHROME };
