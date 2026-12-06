import {FilesetResolver, ObjectDetector} from '@mediapipe/tasks-vision';

export interface DetectedPerson {
  id: string;
  /** Left-to-right display order */
  order: number;
  /** Normalized [0..1] coordinates relative to image width & height */
  x: number;
  y: number;
  width: number;
  height: number;
  /** width * height in normalized [0..1] space */
  area: number;
  score: number;
  /** Whether the person passes the distance/size filter */
  passesFilter: boolean;
  /** Manual user override: true = force include, false = force exclude, null = follow filter */
  manualIncluded: boolean | null;
}

export type AIModelStatus = 'idle' | 'loading' | 'ready' | 'error';

let detectorPromise: Promise<ObjectDetector> | null = null;
let cachedDetector: ObjectDetector | null = null;

async function createDetector(): Promise<ObjectDetector> {
  const vision = await FilesetResolver.forVisionTasks('/wasm');
  try {
    return await ObjectDetector.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: '/models/efficientdet_lite0.tflite',
        delegate: 'GPU',
      },
      scoreThreshold: 0.3,
      categoryAllowlist: ['person'],
      runningMode: 'IMAGE',
    });
  } catch {
    // Fallback cleanly to CPU delegate if WebGL/GPU delegate is unavailable
    return await ObjectDetector.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: '/models/efficientdet_lite0.tflite',
        delegate: 'CPU',
      },
      scoreThreshold: 0.3,
      categoryAllowlist: ['person'],
      runningMode: 'IMAGE',
    });
  }
}

export async function getPersonDetector(): Promise<ObjectDetector> {
  if (cachedDetector) return cachedDetector;
  if (!detectorPromise) {
    detectorPromise = createDetector()
      .then((detector) => {
        cachedDetector = detector;
        return detector;
      })
      .catch((err) => {
        detectorPromise = null;
        throw err;
      });
  }
  return detectorPromise;
}

export interface DistanceThresholds {
  minHeightRatio: number;
  minAreaRatio: number;
}

/**
 * Maps a user-friendly sensitivity value [0..100] to height & area cutoffs.
 * Default sensitivity = 50 -> minHeightRatio = 0.18 (18%), minAreaRatio = 0.025 (2.5%).
 */
export function sensitivityToThresholds(sensitivity: number): DistanceThresholds {
  // sensitivity 0 (lenient / keep distant) -> 8% height, 0.8% area
  // sensitivity 50 (default spec) -> 18% height, 2.5% area
  // sensitivity 100 (strict / foreground only) -> 32% height, 6.0% area
  const clamped = Math.max(0, Math.min(100, sensitivity));
  if (clamped <= 50) {
    const t = clamped / 50;
    return {
      minHeightRatio: 0.08 + t * (0.18 - 0.08),
      minAreaRatio: 0.008 + t * (0.025 - 0.008),
    };
  }
  const t = (clamped - 50) / 50;
  return {
    minHeightRatio: 0.18 + t * (0.32 - 0.18),
    minAreaRatio: 0.025 + t * (0.06 - 0.025),
  };
}

export function evaluateFilterPass(
  person: Pick<DetectedPerson, 'height' | 'area'>,
  thresholds: DistanceThresholds,
): boolean {
  return (
    person.height >= thresholds.minHeightRatio &&
    person.area >= thresholds.minAreaRatio
  );
}

export function isPersonActive(person: DetectedPerson): boolean {
  if (person.manualIncluded !== null) return person.manualIncluded;
  return person.passesFilter;
}

/**
 * Deduplicate heavily overlapping person detections (IoU > 0.62)
 */
function nonMaxSuppress(items: DetectedPerson[], iouThreshold = 0.62): DetectedPerson[] {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const kept: DetectedPerson[] = [];

  for (const candidate of sorted) {
    let overlaps = false;
    for (const existing of kept) {
      const x1 = Math.max(candidate.x, existing.x);
      const y1 = Math.max(candidate.y, existing.y);
      const x2 = Math.min(
        candidate.x + candidate.width,
        existing.x + existing.width,
      );
      const y2 = Math.min(
        candidate.y + candidate.height,
        existing.y + existing.height,
      );
      const interW = Math.max(0, x2 - x1);
      const interH = Math.max(0, y2 - y1);
      const interArea = interW * interH;
      const unionArea = candidate.area + existing.area - interArea;
      if (unionArea > 0 && interArea / unionArea > iouThreshold) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      kept.push(candidate);
    }
  }
  return kept;
}

/**
 * Runs offline MediaPipe ObjectDetector on an HTMLImageElement, scaling down very large
 * phone camera photos onto an offscreen canvas so inference completes rapidly (< 250ms).
 */
export async function detectPeopleInImage(
  imgElement: HTMLImageElement,
  sensitivity = 50,
): Promise<DetectedPerson[]> {
  const detector = await getPersonDetector();

  const natW = imgElement.naturalWidth || imgElement.width;
  const natH = imgElement.naturalHeight || imgElement.height;
  if (!natW || !natH) {
    throw new Error('Ảnh không hợp lệ hoặc chưa nạp xong.');
  }

  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const targetW = Math.max(1, Math.round(natW * scale));
  const targetH = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không khởi tạo được bộ đệm xử lý ảnh.');
  }
  ctx.drawImage(imgElement, 0, 0, targetW, targetH);

  const result = detector.detect(canvas);
  const thresholds = sensitivityToThresholds(sensitivity);

  const rawPeople: DetectedPerson[] = [];

  for (let i = 0; i < result.detections.length; i++) {
    const det = result.detections[i];
    const box = det.boundingBox;
    const category = det.categories?.[0];
    if (!box) continue;

    // Ensure only 'person' category is retained
    const label = category?.categoryName?.toLowerCase();
    if (label && label !== 'person') continue;

    const x = Math.max(0, Math.min(1, box.originX / targetW));
    const y = Math.max(0, Math.min(1, box.originY / targetH));
    const width = Math.max(0.01, Math.min(1 - x, box.width / targetW));
    const height = Math.max(0.01, Math.min(1 - y, box.height / targetH));
    const area = width * height;
    const score = category?.score ?? 0.5;

    const passesFilter = evaluateFilterPass({height, area}, thresholds);

    rawPeople.push({
      id: `person-${i}-${Math.round(x * 1000)}-${Math.round(y * 1000)}`,
      order: 0,
      x,
      y,
      width,
      height,
      area,
      score,
      passesFilter,
      manualIncluded: null,
    });
  }

  const deduped = nonMaxSuppress(rawPeople);

  // Sort left-to-right so #1, #2, #3... match natural visual reading order
  deduped.sort((a, b) => a.x + a.width / 2 - (b.x + b.width / 2));

  return deduped.map((person, index) => ({
    ...person,
    order: index + 1,
  }));
}
