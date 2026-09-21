const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);

// The mobile app imports the SHARED Convex backend sources (schema +
// generated api) that live one level above this folder. Metro only resolves
// files inside its watched roots, so add the repo root explicitly.
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "..");

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

// Keep module resolution anchored to the mobile app's own node_modules.
config.resolver.disableHierarchicalLookup = false;

module.exports = config;
