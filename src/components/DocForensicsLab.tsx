import React from 'react';
import '../manager.css';
import * as D from '../lib/engine/docForensics';
import { sha256Hex } from '../lib/engine/lawrenceChecks';
import { syntheticValidSaId } from '../lib/engine/syntheticSaId';
import { scanFileMarkers, type FileMarkers } from '../lib/engine/documentConsistency';
import { inspectImageForensics, type ImageForensicsResult } from '../lib/engine/imageForensics';
import { locatePdfDiscrepancyRegions, type DocumentHighlightRegion } from '../lib/engine/documentHighlights';
import { DocumentHighlightViewer } from './DocumentHighlightViewer';
import { PackConsistencyPanel, assessUploadedDocuments, type AssessedPack } from './PackConsistencyPanel';
import { parseSaId } from '../lib/engine/claimDataChecks';

function Markers({ m }: { m: FileMarkers }) {
  return <div data-testid="file-markers"><p><b>Fonts:</b> {m.fonts.length ? m.fonts.join(', ') : 'none listed'}{m.fonts_added_in_edit.length ? ` · added in a later edit: ${m.fonts_added_in_edit.join(', ')}` : ''}. <b>AI markers:</b> {m.ai_markers.length ? m.ai_markers.join('; ') : 'none found'}.</p>{m.notes.map(n => <p key={n}>{n}</p>)}</div>;
}

function Findings({ f, id }: { f: D.DocumentFinding[]; id: string }) {
  if (f.length === 0) return <p data-testid={id}>Nothing to review on this check. That does not confirm the document is genuine.</p>;
  return <div data-testid={id}>{f.map(x => <div key={x.finding_id} className="mw-panel"><p><b>{x.kind.replace(/_/g, ' ')}</b> <span className="mw-pill">{x.evidence_class.replace(/_/g, ' ')}</span></p><p>{x.summary}</p><p><b>Innocent explanations:</b> {x.innocent_explanations.join(' ')}</p><p><b>What resolves it:</b> {x.next_human_step}</p></div>)}</div>;
}
const samplePdf = () => new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Producer (Sample Editor 9)/CreationDate (D:20261001090000)/ModDate (D:20261020150000)>>endobj\ntrailer<<>>\n%%EOF\nupdate\n%%EOF\n');
const grid = (flip: boolean) => Array.from({ length: 72 }, (_, i) => ((i * 37 + (flip && i % 11 === 0 ? 90 : 0)) % 256));

export function DocForensicsLab() {
  const [pdf, setPdf] = React.useState<{ name: string; sha: string; scan: D.PdfEditScan; markers: FileMarkers; highlights: DocumentHighlightRegion[] } | null>(null);
  const [reading, setReading] = React.useState<{ name: string; result: AssessedPack } | null>(null);
  const [readingError, setReadingError] = React.useState('');
  const [dod, setDod] = React.useState('2026-10-02');
  const [claimDod, setClaimDod] = React.useState('2026-10-04');
  const [issued, setIssued] = React.useState('2026-11-20');
  const [sid, setSid] = React.useState(() => syntheticValidSaId('800101500908'));
  const [ser, setSer] = React.useState('DC-77120'); const [ref, setRef] = React.useState('DC-77102');
  async function scan(name: string, bytes: Uint8Array, readDocument = true) {
    const pdfScan = D.scanPdfForEdits(bytes);
    setPdf({
      name,
      sha: await sha256Hex(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer),
      scan: pdfScan,
      markers: scanFileMarkers(bytes),
      highlights: locatePdfDiscrepancyRegions({ pdfBytes: bytes, documentId: name, documentTitle: name, findings: pdfScan.findings }),
    });
    // Also read the document itself: type, fields off the page, and the
    // within-document findings. Best-effort: the edit scan above already ran
    // locally; reading needs sign-in on hosts that require it. The built-in
    // sample bytes are not a real PDF, so they skip the server reader.
    setReading(null); setReadingError('');
    if (!readDocument) return;
    try {
      const result = await assessUploadedDocuments([{ name, bytes }]);
      setReading({ name, result });
    } catch (e) {
      setReadingError(e instanceof Error ? e.message : 'The document could not be read here. Sign in and try again.');
    }
  }
  const [img, setImg] = React.useState<{ name: string; sha: string; bytes: number; markers: FileMarkers; exif: ImageForensicsResult } | null>(null);
  async function hashImage(x: File) {
    const b = await x.arrayBuffer();
    const u8 = new Uint8Array(b);
    setImg({
      name: x.name,
      bytes: b.byteLength,
      sha: await sha256Hex(b),
      markers: scanFileMarkers(u8),
      exif: inspectImageForensics(u8, { filename: x.name, claim_date_of_death: claimDod, claim_submitted_at: '2026-10-20' }),
    });
  }
  async function fetchSamplePdf() { const r = await fetch('/samples/claim-sample-edited.pdf'); const b = await r.blob(); const f = new File([b], 'claim-sample-edited.pdf', { type: 'application/pdf' }); await scan(f.name, new Uint8Array(await f.arrayBuffer())); }
  async function fetchSampleImage() { const r = await fetch('/claimtrace-logo.png'); const b = await r.blob(); await hashImage(new File([b], 'sample-photo.png', { type: 'image/png' })); }
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) { const x = e.target.files?.[0]; if (x) await scan(x.name, new Uint8Array(await x.arrayBuffer())); }
  const dates = D.dateConflictFindings({ claim_id: 'CLM-2026-00887', claim_date_of_death: claimDod, document_label: 'Death certificate', document_date_of_death: dod, document_issue_date: issued, claim_submitted_at: '2026-10-20' });
  const serial = D.serialFindings({ claim_id: 'CLM-2026-00887', document_label: 'Death certificate', serial_number: ser, reference_serial_number: ref });
  const sig = D.signatureReuseFindings([{ claim_id: 'CLM-A', doctor_id: 'DR-1', signature_hash: 'h1' }, { claim_id: 'CLM-B', doctor_id: 'DR-2', signature_hash: 'h1' }, { claim_id: 'CLM-C', doctor_id: 'DR-3', signature_hash: 'h2' }]);
  const dh1 = D.dHashFromGray(9, 8, grid(false)), dh2 = D.dHashFromGray(9, 8, grid(true));
  const sim = D.perceptualHashesSimilar(dh1, dh2);
  const valid = D.saIdChecksumValid(sid);
  const parsedId = parseSaId(sid);
  return <div className="mw-page" data-testid="doc-lab">
    <h1>Document forensics</h1>
    <p className="mw-grey">Every result is an inconsistency to review, with innocent explanations and what resolves it. Nothing is rejected or sent by this screen, and no check alone proves a document is false.</p>
    <PackConsistencyPanel />
    <section className="mw-panel"><h2>PDF edit scan and file fingerprint</h2>
      <input type="file" accept="application/pdf" aria-label="Upload a PDF" onChange={onFile} /> <button className="mw-btn" onClick={() => scan('sample-edited.pdf', samplePdf(), false)}>Use the sample edited PDF</button> <button className="mw-btn" onClick={() => void fetchSamplePdf()}>Upload the sample PDF file</button>
      {pdf && <div data-testid="pdf-out"><p>{pdf.name}: SHA-256 <code>{pdf.sha}</code>. Incremental updates: {pdf.scan.incremental_update_count}. Producer: {pdf.scan.producer || 'not stated'}. Created {pdf.scan.creation_date || 'n/a'}, modified {pdf.scan.mod_date || 'n/a'}.</p><Findings f={pdf.scan.findings} id="pdf-findings" /><Markers m={pdf.markers} />{pdf.highlights.length > 0 && <div style={{ marginTop: '0.75rem' }}><h3>Highlighted page &amp; header regions</h3><DocumentHighlightViewer regions={pdf.highlights} /></div>}
        {reading && reading.name === pdf.name && reading.result.documents[0] && <div data-testid="pdf-reading"><p><b>Read as:</b> {reading.result.documents[0].type.replace(/_/g, ' ')}{reading.result.documents[0].error ? ` (${reading.result.documents[0].error})` : ''}</p>{!reading.result.documents[0].error && Object.keys(reading.result.documents[0].fields).length > 0 && <dl>{Object.entries(reading.result.documents[0].fields).map(([k, val]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{val}</dd></div>)}</dl>}<Findings f={reading.result.findings} id="pdf-read-findings" /></div>}
        {readingError && reading?.name !== pdf.name && <p data-testid="pdf-reading-error">Document reading unavailable here: {readingError}</p>}
      </div>}
    </section>
    <section className="mw-panel" data-testid="img-panel"><h2>Photo fingerprint (SHA-256) &amp; EXIF inspection</h2>
      <input type="file" accept="image/*" aria-label="Upload a photo" onChange={e => { const x = e.target.files?.[0]; if (x) void hashImage(x); }} /> <button className="mw-btn" onClick={() => void fetchSampleImage()}>Upload the sample photo file</button>
      {img && <p data-testid="photo-hash-out">{img.name}, {img.bytes} bytes. SHA-256 <code>{img.sha}</code>. The same photo on two claims gives the same hash. A different hash does not prove a different photo, because resizing changes it.</p>}
      {img && <p data-testid="photo-exif-out"><b>EXIF &amp; container header ({img.exif.container.toUpperCase()}):</b> Camera: {[img.exif.camera_make, img.exif.camera_model].filter(Boolean).join(' ') || 'none recorded'} · Software: {img.exif.software || 'none recorded'} · Captured: {img.exif.captured_at || 'not recorded'} · Modified: {img.exif.modified_at || 'not recorded'}{img.exif.metadata_stripped ? ' · JPEG EXIF stripped (common after messaging-app re-compression)' : ''}.</p>}
      {img && img.exif.findings.length > 0 && <Findings f={img.exif.findings} id="photo-exif-findings" />}
      {img && <Markers m={img.markers} />}
    </section>
    <section className="mw-panel"><h2>Dates on the document against the claim</h2>
      <label>Date of death on certificate <input type="date" aria-label="Certificate date" value={dod} onChange={e => setDod(e.target.value)} /></label> <label>Date of death on claim <input type="date" aria-label="Claim date" value={claimDod} onChange={e => setClaimDod(e.target.value)} /></label> <label>Certificate issued <input type="date" aria-label="Issue date" value={issued} onChange={e => setIssued(e.target.value)} /></label>
      <Findings f={dates} id="date-findings" /></section>
    <section className="mw-panel"><h2>Serial number against the reference record</h2>
      <label>Serial on document <input aria-label="Serial" value={ser} onChange={e => setSer(e.target.value)} /></label> <label>Reference serial <input aria-label="Reference serial" value={ref} onChange={e => setRef(e.target.value)} /></label>
      <Findings f={serial} id="serial-findings" /></section>
    <section className="mw-panel"><h2>SA ID number checksum</h2>
      <label>ID number <input aria-label="ID number" value={sid} onChange={e => setSid(e.target.value)} /></label>
      <p data-testid="id-out">{!valid ? 'The check digit does not match, an inconsistency to review. Common cause: a typing slip when the number was captured.' : parsedId && !parsedId.birth_date ? `The check digit is consistent, but the first six digits (${sid.slice(0, 6)}) are not a real date of birth, an inconsistency to review.` : 'The check digit is consistent.'}</p></section>
    <section className="mw-panel"><h2>Same signature image under different doctors</h2><Findings f={sig} id="sig-findings" /></section>
    <section className="mw-panel"><h2>Image similarity (perceptual hash)</h2>
      <p data-testid="img-out">Distance {sim.distance} of 64 bits: {sim.similar ? 'visually similar, so the same photo may have been re-saved or reused. Ordinary re-saves and crops do this.' : 'not similar.'}</p></section>
  </div>;
}
