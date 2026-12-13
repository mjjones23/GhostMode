/**
 * Demo-purchase safety: staging flags must keep StoreKit unlocks off.
 * Run: node scripts/test-demo-purchases-staging.js
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const Module = require('module');
const babel = require('@babel/core');

const ROOT = path.join(__dirname, '..');
const cjsPlugin = require.resolve(
  '@babel/plugin-transform-modules-commonjs'
);

function loadAppModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const { code } = babel.transformSync(source, {
    filename: fullPath,
    plugins: [cjsPlugin],
    babelrc: false,
    configFile: false,
  });
  const mod = { exports: {} };
  const dirname = path.dirname(fullPath);
  const localRequire = (request) => {
    if (request.startsWith('.')) {
      const resolved = Module._resolveFilename(request, {
        id: fullPath,
        filename: fullPath,
        paths: Module._nodeModulePaths(dirname),
      });
      if (resolved.endsWith('.js') && resolved.startsWith(ROOT)) {
        return loadAppModule(path.relative(ROOT, resolved));
      }
    }
    return require(request);
  };
  // eslint-disable-next-line no-new-func
  Function('exports', 'require', 'module', '__filename', '__dirname', code)(
    mod.exports,
    localRequire,
    mod,
    fullPath,
    dirname
  );
  return mod.exports;
}

function run() {
  process.env.EXPO_PUBLIC_USE_DEMO_PURCHASES = 'true';
  process.env.EXPO_PUBLIC_APP_ENV = 'staging';
  delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY;

  const revenuecat = loadAppModule('config/revenuecat.js');
  assert.strictEqual(revenuecat.USE_DEMO_PURCHASES, true);
  assert.strictEqual(revenuecat.REVENUECAT_IOS_API_KEY, '');

  const source = fs.readFileSync(
    path.join(ROOT, 'services/purchasesService.js'),
    'utf8'
  );
  assert.ok(source.includes('USE_DEMO_PURCHASES'));
  assert.ok(source.includes('Demo / catalog mode can never unlock Pro'));
  assert.ok(source.includes('success: false'));

  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  assert.strictEqual(eas.build.staging.env.EXPO_PUBLIC_USE_DEMO_PURCHASES, 'true');

  console.log('test-demo-purchases-staging: ok');
}

run();
