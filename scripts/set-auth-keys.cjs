const { execSync, spawnSync } = require("child_process");
const fs = require("fs");

// Single-line PKCS8 private key (newlines -> spaces), exactly as
// @convex-dev/auth's `generateKeys()` produces it.
const pem = fs.readFileSync("/tmp/jwt_key.pem", "utf8").trimEnd().replace(/\n/g, " ");
const jwks = fs.readFileSync("/tmp/jwks.json", "utf8").trim();

fs.writeFileSync("/tmp/jwt_private_key.txt", pem);
fs.writeFileSync("/tmp/jwks_value.txt", jwks);

function setEnv(name, file) {
  const res = spawnSync(
    "npx",
    ["convex", "env", "set", name, "--from-file", file, "--force"],
    { stdio: "inherit", shell: false },
  );
  if (res.status !== 0) {
    console.error(`Failed to set ${name}`);
    process.exit(1);
  }
  console.log(`${name} set`);
}

setEnv("JWT_PRIVATE_KEY", "/tmp/jwt_private_key.txt");
setEnv("JWKS", "/tmp/jwks_value.txt");
