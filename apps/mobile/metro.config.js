const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');
const fs = require('fs');

// Trova la root del progetto mobile e la root del monorepo
const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');
const sharedPkg = path.resolve(monorepoRoot, 'packages/shared');

const config = getDefaultConfig(projectRoot);

// 1. Monitora solo mobile e packages/shared (NON aggiungere node_modules a watchFolders per evitare scansioni di 100k+ file su Windows)
config.watchFolders = [
  projectRoot,
  sharedPkg,
];

// 2. Blocca la scansione di directory pesanti di altre app e version control
config.resolver.blockList = [
  /.*[/\\]apps[/\\](web|api)[/\\].*/,
  /.*[/\\]\.git[/\\].*/,
  /.*[/\\]\.turbo[/\\].*/,
];

// 3. Consente a Metro di risolvere i pacchetti sia in apps/mobile/node_modules sia alla radice
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

const resolvePackage = (pkg) => {
  const local = path.resolve(projectRoot, 'node_modules', pkg);
  if (fs.existsSync(local)) return local;
  return path.resolve(monorepoRoot, 'node_modules', pkg);
};

// 4. Blocca la risoluzione di react-native e react alla versione monorepo coerente
config.resolver.extraNodeModules = {
  '@harukaizen/shared': sharedPkg,
  'react-native': resolvePackage('react-native'),
  'react': resolvePackage('react'),
  'react/jsx-runtime': resolvePackage('react/jsx-runtime'),
  'react/jsx-dev-runtime': resolvePackage('react/jsx-dev-runtime'),
};

module.exports = config;
