import { generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicExponent: 0x10001,
  privateKeyEncoding: { format: "pem", type: "pkcs8" },
  publicKeyEncoding: { format: "jwk" },
});

const singleLinePrivateKey = privateKey.trimEnd().replace(/\r?\n/g, " ");
const jwks = JSON.stringify({ keys: [{ use: "sig", ...publicKey }] });

console.log(`JWT_PRIVATE_KEY=${JSON.stringify(singleLinePrivateKey)}`);
console.log(`JWKS=${JSON.stringify(jwks)}`);
