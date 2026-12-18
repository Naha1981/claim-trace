// Media integrity check (C1 lead): synthetic-media signal for claim photos
// and videos. The model produces a lead for a human investigator, never a
// verdict, and never blocks or auto-decides a claim.
export interface MediaCheckResult {
  /** 'checked' when the model ran; 'unavailable' when it could not run. */
  status: 'checked' | 'unavailable';
  kind: 'image' | 'video';
  /** Synthetic-media signal strength 0..1 (max frame score for video). */
  score: number | null;
  threshold: number;
  /** Lead label for the investigator. Null when the check did not run. */
  verdict_lead: 'possible_synthetic_lead' | 'no_strong_signal' | null;
  model: string;
  frames_checked?: number;
  flagged_frames?: number;
  /** Data-URL thumbnails of the highest-signal frames (video only). */
  flagged_thumbs?: string[];
  note: string;
  /** Pinned model revision (commit) that produced the score. */
  model_revision?: string;
  /** Wall time of the check, for run records. */
  duration_ms?: number;
  /** Short code saying why the check did not run (for example not_installed, digest_mismatch, timeout). */
  reason?: string;
}

export const MEDIA_CHECK_MODEL_ID = 'CommunityForensics-DeepfakeDet-ViT (MIT licence)';
export const MEDIA_CHECK_THRESHOLD = 0.5;
export const MEDIA_CHECK_LEAD_NOTE =
  'Synthetic-media signal is a lead for human review, not a finding. Compression, filters and screenshots can raise or hide the signal. A person decides.';
export const MEDIA_CHECK_CLEAN_NOTE =
  'No signal found by this check. That does not prove the media is real: generators this check does not know can pass it, and editing can hide or fake signals. A person decides.';
