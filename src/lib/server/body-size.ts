// The largest request the server takes: adapter-node refuses a bigger one before the app sees it
// (BODY_SIZE_LIMIT, 512K unless set; the Docker image sets 16M). Read here the way adapter-node reads it,
// so a page can say a file is too big before sending it (docs/SPEC.md §3, "Restore a backup").
import { BODY_SIZE_LIMIT } from '$app/env/private';

/** Bytes, or Infinity; "16M" is 16 × 1024 × 1024. */
export function parseBodySize(value: string | undefined): number {
  const text = (value ?? '512K').trim();
  const unit = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[text.slice(-1).toUpperCase()];
  const bytes = unit ? Number(text.slice(0, -1)) * unit : Number(text);
  return Number.isNaN(bytes) ? 512 * 1024 : bytes;
}

export const bodySizeLimit = () => parseBodySize(BODY_SIZE_LIMIT);
