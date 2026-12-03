// Pre-flight for `npm run dist:signed`: electron-builder signs the Windows EXE automatically
// when a code-signing certificate is provided through environment variables. This only checks
// that one is configured, so a release is never shipped unsigned by accident.
const link = process.env.CSC_LINK || process.env.WIN_CSC_LINK;
const azure = process.env.AZURE_TENANT_ID && process.env.AZURE_CLIENT_ID;
if (!link && !azure) {
  console.error(`No code-signing certificate configured.

Set ONE of:
  • CSC_LINK=<path or https URL to your .pfx/.p12>  and  CSC_KEY_PASSWORD=<its password>
    (an OV or EV code-signing certificate from a CA such as DigiCert, Sectigo or SSL.com), or
  • Azure Trusted Signing: AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, plus
    "azureSignOptions" in package.json → build.win (see electron-builder docs).

Then run:  npm run dist:signed     (signing needs a Windows machine or a signing service)
`);
  process.exit(1);
}
console.log('Code-signing certificate configured — electron-builder will sign the EXE.');
