import React from 'react';
import type { ConsentPolicyInput, EvidenceItemRecord, RoleId } from '../../lib/engine/types';
import { apiFetch } from '../../utils/format';

type Props = {
  policy: ConsentPolicyInput;
  evidenceItems: EvidenceItemRecord[];
  activeRole: RoleId;
  onRefresh: () => Promise<void> | void;
};

type LocationFix = { latitude: number; longitude: number; accuracy_m: number };

function currentLocation(): Promise<LocationFix> {
  if (!navigator.geolocation) return Promise.reject(new Error('This browser does not provide location access.'));
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy_m: position.coords.accuracy,
      }),
      (error) => reject(new Error(
        error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied. Allow location access and try again.'
          : error.code === error.TIMEOUT
            ? 'The GPS reading timed out. Move to an open area and try again.'
            : 'The device could not determine a location.',
      )),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  });
}

function blobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The captured photograph could not be prepared.'));
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('The captured photograph could not be prepared.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * First release is an operator-assisted, still-photo workflow. A private, one-use
 * insured-facing invitation flow and independent identity binding are separate work
 * before production rollout; do not describe this screen as proof of policy consent.
 */
export function ConsentLocationCapture({ policy, evidenceItems, activeRole, onRefresh }: Props) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const [address, setAddress] = React.useState('');
  const [latitude, setLatitude] = React.useState('');
  const [longitude, setLongitude] = React.useState('');
  const [accuracy, setAccuracy] = React.useState('20');
  const [source, setSource] = React.useState('');
  const [cameraReady, setCameraReady] = React.useState(false);
  const [gpsAccuracy, setGpsAccuracy] = React.useState<number | null>(null);
  const [acknowledged, setAcknowledged] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');

  const linkedEvidence = evidenceItems.filter((item) =>
    item.case_ref === policy.policy_id &&
    item.source_adapter.includes('Consent Assurance'),
  );

  const stopCamera = React.useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraReady(false);
  }, []);

  React.useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const saveAddressReference = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const result = await apiFetch<{ ok: boolean; address_reference: { reference_set: boolean } }>(
        '/api/consent/address-reference',
        activeRole,
        {
          method: 'POST',
          body: JSON.stringify({
            policy_id: policy.policy_id,
            address,
            latitude: Number(latitude),
            longitude: Number(longitude),
            accuracy_m: Number(accuracy),
            source,
          }),
        },
      );
      setMessage(result.address_reference.reference_set
        ? 'Declared address reference saved. Exact address and coordinates are kept out of the general dashboard.'
        : 'Address reference was not saved.');
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the address reference.');
    } finally {
      setBusy(false);
    }
  };

  const startCamera = async () => {
    setError('');
    setMessage('');
    try {
      if (!window.isSecureContext) throw new Error('Camera and GPS capture require a secure HTTPS connection.');
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not support camera capture.');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error('Camera preview is unavailable.');
      video.srcObject = stream;
      await video.play();
      setCameraReady(true);
      setMessage('Camera ready. Frame the outside of the declared property, without entering the home.');
    } catch (e) {
      stopCamera();
      setError(e instanceof Error ? e.message : 'Camera could not be started.');
    }
  };

  const capturePhoto = async () => {
    setError('');
    setMessage('');
    if (!acknowledged) {
      setError('The person being insured must acknowledge the photo and location processing before capture.');
      return;
    }
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('Start the camera and wait for the preview before taking the photograph.');
      return;
    }
    setBusy(true);
    try {
      const fix = await currentLocation();
      setGpsAccuracy(fix.accuracy_m);
      const canvas = document.createElement('canvas');
      const maxWidth = 1440;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Photo capture is unavailable on this device.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((value) => value
          ? resolve(value)
          : reject(new Error('Could not create the property photograph.')), 'image/jpeg', 0.9);
      });
      const photoData = await blobAsDataUrl(blob);
      const result = await apiFetch<{
        ok: boolean;
        assessment: {
          status: 'consistent' | 'discrepancy' | 'inconclusive';
          distance_m: number | null;
          gps_accuracy_m: number;
          reason: string;
          device_location_attested: boolean;
        };
        evidence: { evidence_id: string; sha256: string; original_stored: boolean };
      }>('/api/consent/location-capture', activeRole, {
        method: 'POST',
        body: JSON.stringify({
          policy_id: policy.policy_id,
          capture_processing_acknowledged: true,
          latitude: fix.latitude,
          longitude: fix.longitude,
          accuracy_m: fix.accuracy_m,
          mime_type: 'image/jpeg',
          filename: `consent-location-${policy.policy_id}.jpg`,
          photo_base64: photoData,
        }),
      });
      const distance = result.assessment.distance_m === null
        ? 'distance unavailable'
        : `${result.assessment.distance_m} m from the address reference`;
      setMessage(
        `Capture recorded: ${result.assessment.status.replace(/_/g, ' ')} · ${distance} · evidence ${result.evidence.evidence_id}. ${result.assessment.reason}`,
      );
      setAcknowledged(false);
      stopCamera();
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The location capture could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const lastStatus = policy.consent_location_last_status;
  const statusLabel = lastStatus
    ? lastStatus === 'consistent' ? 'Location consistent' : lastStatus === 'discrepancy' ? 'Location discrepancy' : 'Location inconclusive'
    : 'No location capture yet';

  return (
    <section className="v2-card v2-pad mt-4" aria-labelledby={`consent-location-${policy.policy_id}`} data-testid="consent-location-assurance">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="v2-eyebrow">Consent Assurance · GEO-01</p>
          <h3 id={`consent-location-${policy.policy_id}`}>Residential location corroboration</h3>
          <p className="v2-muted v2-small">Compare a camera photo and device-reported GPS with the insurer's address reference. This checks proximity, not the legal parcel boundary.</p>
          <p className="v2-muted v2-small">The person being insured is holding this device and agrees to this outdoor photograph and the processing of its location for this policy. This acknowledgement is for the capture process only; it is not the policy's informed-consent record.</p>
        </div>
        <span className="v2-tag">{statusLabel}</span>
      </div>

      {policy.assured_address_reference_set ? (
        <div className="v2-note mt-3" data-testid="consent-address-reference-ready">
          <strong>Declared address reference is set.</strong> The actual address and exact coordinates are hidden from this dashboard view.
          <span> Address provenance is retained for authorised review.</span>
        </div>
      ) : (
        <form className="mt-4 grid gap-3" onSubmit={saveAddressReference} data-testid="consent-address-reference-form">
          <div>
            <h4 className="font-semibold">1. Set the insurer-verified residential reference</h4>
            <p className="v2-muted v2-small">Enter the address from the insurer's policy/application record and coordinates from the insurer's approved geocoding or field-verification process. ClaimTrace records the stated source; it does not independently validate the geocoder or property point.</p>
          </div>
          <label className="grid gap-1 text-sm">
            Declared residential address
            <textarea className="v2-input" rows={2} maxLength={500} required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address as recorded by the insurer" />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="grid gap-1 text-sm">Latitude
              <input className="v2-input" inputMode="decimal" required value={latitude} onChange={(e) => setLatitude(e.target.value)} placeholder="-26.2041" />
            </label>
            <label className="grid gap-1 text-sm">Longitude
              <input className="v2-input" inputMode="decimal" required value={longitude} onChange={(e) => setLongitude(e.target.value)} placeholder="28.0473" />
            </label>
            <label className="grid gap-1 text-sm">Reference accuracy (m)
              <input className="v2-input" type="number" min="0" max="50" step="1" required value={accuracy} onChange={(e) => setAccuracy(e.target.value)} />
            </label>
          </div>
          <label className="grid gap-1 text-sm">How was this address point established?
            <input className="v2-input" required minLength={4} maxLength={120} value={source} onChange={(e) => setSource(e.target.value)} placeholder="For example: approved geocoder plus proof-of-address review" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button className="v2-btn v2-btn-primary" type="submit" disabled={busy}>Save verified address reference</button>
            <span className="v2-muted v2-small">Restricted to signed-in insurer evidence writers.</span>
          </div>
        </form>
      )}

      {policy.assured_address_reference_set ? (
        <div className="mt-4 grid gap-3">
          <div>
            <h4 className="font-semibold">2. Capture the property exterior</h4>
            <p className="v2-muted v2-small">The person being insured should hold the device and stand outside the declared property. Avoid capturing people, neighbours, number plates or unrelated private spaces.</p>
          </div>
          <video ref={videoRef} playsInline muted className={`w-full max-h-72 rounded-lg bg-black object-cover ${cameraReady ? '' : 'hidden'}`} aria-label="Live property camera preview" />
          <div className="flex flex-wrap gap-2">
            {!cameraReady
              ? <button type="button" className="v2-btn v2-btn-ghost" onClick={() => void startCamera()} disabled={busy}>Start rear camera</button>
              : <>
                  <button type="button" className="v2-btn v2-btn-primary" onClick={() => void capturePhoto()} disabled={busy || !acknowledged}>{busy ? 'Saving evidence…' : 'Capture photo and verify location'}</button>
                  <button type="button" className="v2-btn v2-btn-ghost" onClick={stopCamera} disabled={busy}>Stop camera</button>
                </>}
          </div>
          {cameraReady ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
              <span>The person being insured is holding this device and agrees to this outdoor photograph and the processing of its location for this policy. This acknowledgement is for the capture process only; it is not the policy's informed-consent record.</span>
            </label>
          ) : null}
          {gpsAccuracy !== null ? <p className="v2-muted v2-small">Last reported device GPS accuracy: {Math.round(gpsAccuracy)} m. A fresh reading is taken at capture.</p> : null}
        </div>
      ) : null}

      {lastStatus ? (
        <div className="mt-4 border-t pt-3" data-testid="consent-location-last-result">
          <h4 className="font-semibold">Latest recorded assessment</h4>
          <ul className="v2-facts mt-2">
            <li><span>Location result</span><strong>{statusLabel}</strong></li>
            <li><span>Distance from address reference</span><strong>{policy.consent_location_last_distance_m == null ? 'Unavailable' : `${policy.consent_location_last_distance_m} m`}</strong></li>
            <li><span>Capture time</span><strong>{policy.consent_location_last_captured_at ? new Date(policy.consent_location_last_captured_at).toLocaleString() : 'Unavailable'}</strong></li>
            <li><span>Vault evidence</span><strong>{policy.consent_location_last_evidence_id || 'Not linked'}</strong></li>
          </ul>
        </div>
      ) : null}

      {linkedEvidence.length > 0 ? <p className="v2-muted v2-small mt-3">{linkedEvidence.length} Consent Assurance evidence item{linkedEvidence.length === 1 ? '' : 's'} linked to this policy.</p> : null}
      {message ? <p className="v2-note mt-3" role="status">{message}</p> : null}
      {error ? <p className="v2-error mt-3" role="alert">{error}</p> : null}
      <details className="mt-4 v2-small">
        <summary>Evidence limitations and release boundary</summary>
        <p className="mt-2">Browser GPS is device-reported, can be inaccurate or spoofed, and is not hardware-attested. A photograph and a nearby GPS reading do not verify who held the phone, that the person lives at the property, ownership, voluntary choice, comprehension or policy consent. Discrepancies are review prompts only.</p>
        <p className="mt-2">This first release is operator-assisted and uses a still photo. An insured-facing single-use invitation, independent identity binding, approved consent wording, video/liveness checks, retention policy and insurer legal approval are required before a live rollout.</p>
      </details>
    </section>
  );
}
