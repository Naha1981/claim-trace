import { tsImport } from 'tsx/esm/api';
// Bounded-lifetime parser process with application fetch disabled. Not an OS
// security sandbox: deployment-level network/resource controls remain required.
globalThis.fetch = async () => { throw Error('DOCUMENT_NETWORK_DISABLED'); };
process.once('message', async input => {
  try {
    const { pdfToText } = await tsImport('./documentClaimsParse.ts', import.meta.url);
    const text = await pdfToText(Buffer.from(input.bytes), 10);
    if (text.length > 64000) throw Error('DOCUMENT_LIMIT');
    process.send({ ok: true, text });
  } catch { process.send({ ok: false }); }
});
