import { tsImport } from "tsx/esm/api";
globalThis.fetch = async () => {
  throw Error("PDF_NETWORK_DISABLED");
};
process.once("message", async (input) => {
  try {
    const { pdfToText } = await tsImport(
      "../server/documentClaimsParse.ts",
      import.meta.url,
    );
    const text = await pdfToText(Buffer.from(input.bytes), 30);
    process.send({ ok: !!text.trim() && text.length <= 64000, text });
  } catch {
    process.send({ ok: false });
  }
});
