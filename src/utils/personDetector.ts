import {
  Detection,
  FaceDetector,
  FilesetResolver,
} from '@mediapipe/tasks-vision';

export interface DetectedPerson {
  id: string;
  order: number;
  /** Normalized [0..1] coordinates relative to image width & height */
  x: number;
  y: number;
  width: number;
  height: number;
  area: number;
  score: number;
  source: 'face' | 'manual';
}

export type AIModelStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ScanProgress {
  completed: number;
  total: number;
  percent: number;
}

export interface DetectOptions {
  /** Confidence threshold in [0.25 .. 0.65], default 0.38 */
  minConfidence?: number;
  onProgress?: (progress: ScanProgress) => void;
}

const DEFAULT_CONFIDENCE = 0.38;
const MIN_CONFIDENCE_BOUND = 0.25;
const MAX_CONFIDENCE_BOUND = 0.65;
const NMS_IOU_THRESHOLD = 0.32;
const MAX_RESULTS_LIMIT = 60;

let visionPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null =
  null;
let faceDetectorPromise: Promise<FaceDetector> | null = null;
let cachedFaceDetector: FaceDetector | null = null;
let lastAppliedConfidence: number | null = null;

async function getVisionFileset() {
  if (!visionPromise) {
    visionPromise = FilesetResolver.forVisionTasks('/wasm').catch((err) => {
      visionPromise = null;
      throw err;
    });
  }
  return visionPromise;
}

async function createFaceDetector(
  minConfidence: number,
): Promise<FaceDetector> {
  const vision = await getVisionFileset();
  const modelCandidates = [
    '/models/blaze_face_full_range.tflite',
    '/models/blaze_face_short_range.tflite',
  ];
  const delegates: Array<'GPU' | 'CPU'> = ['GPU', 'CPU'];

  let lastError: unknown = null;
  for (const modelAssetPath of modelCandidates) {
    for (const delegate of delegates) {
      try {
        const detector = await FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath,
            delegate,
          },
          runningMode: 'IMAGE',
          minDetectionConfidence: minConfidence,
          minSuppressionThreshold: NMS_IOU_THRESHOLD,
        });
        lastAppliedConfidence = minConfidence;
        return detector;
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError ?? new Error('Không thể khởi tạo bộ nhận diện khuôn mặt.');
}

async function getFaceDetector(minConfidence: number): Promise<FaceDetector> {
  if (cachedFaceDetector) {
    if (lastAppliedConfidence !== minConfidence) {
      await cachedFaceDetector.setOptions({
        minDetectionConfidence: minConfidence,
        minSuppressionThreshold: NMS_IOU_THRESHOLD,
      });
      lastAppliedConfidence = minConfidence;
    }
    return cachedFaceDetector;
  }
  if (!faceDetectorPromise) {
    faceDetectorPromise = createFaceDetector(minConfidence)
      .then((detector) => {
        cachedFaceDetector = detector;
        return detector;
      })
      .catch((err) => {
        faceDetectorPromise = null;
        throw err;
      });
  }
  const detector = await faceDetectorPromise;
  if (lastAppliedConfidence !== minConfidence) {
    await detector.setOptions({
      minDetectionConfidence: minConfidence,
      minSuppressionThreshold: NMS_IOU_THRESHOLD,
    });
    lastAppliedConfidence = minConfidence;
  }
  return detector;
}

export async function preloadAIModels(): Promise<void> {
  await getFaceDetector(DEFAULT_CONFIDENCE);
}

function yieldToUI(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function hasVisualDetailFast(
  probeCanvas: HTMLCanvasElement,
  probeCtx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
): boolean {
  probeCtx.drawImage(sourceCanvas, 0, 0, probeCanvas.width, probeCanvas.height);
  const data = probeCtx.getImageData(
    0,
    0,
    probeCanvas.width,
    probeCanvas.height,
  ).data;

  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
    if (maxLum - minLum >= 16) return true;
  }
  return maxLum - minLum >= 16;
}

/**
 * Validates BlazeFace 6-point facial landmarks (right eye, left eye, nose, mouth)
 * to filter out false detections on clothes, signs, and foliage while allowing slight head tilt.
 */
function verifyFaceKeypoints(
  keypoints: Detection['keypoints'] | undefined,
  boxNormX: number,
  boxNormY: number,
  boxNormW: number,
  boxNormH: number,
): boolean {
  if (!keypoints || keypoints.length < 4) return true;

  const minX = boxNormX - boxNormW * 0.25;
  const maxX = boxNormX + boxNormW * 1.25;
  const minY = boxNormY - boxNormH * 0.25;
  const maxY = boxNormY + boxNormH * 1.25;

  let insideCoreCount = 0;
  for (let k = 0; k < 4; k++) {
    const kp = keypoints[k];
    if (kp.x >= minX && kp.x <= maxX && kp.y >= minY && kp.y <= maxY) {
      insideCoreCount += 1;
    }
  }
  if (insideCoreCount < 3) return false;

  const rightEye = keypoints[0];
  const leftEye = keypoints[1];
  const mouth = keypoints[3];

  const eyeDist = Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y);
  if (eyeDist < boxNormW * 0.08 || eyeDist > boxNormW * 0.98) {
    return false;
  }

  const eyesMidX = (rightEye.x + leftEye.x) * 0.5;
  const eyesMidY = (rightEye.y + leftEye.y) * 0.5;
  if (mouth.y < eyesMidY - boxNormH * 0.14) {
    return false;
  }

  const eyeToMouthDist = Math.hypot(mouth.x - eyesMidX, mouth.y - eyesMidY);
  if (eyeToMouthDist < boxNormH * 0.1) {
    return false;
  }

  return true;
}

function computeOverlapMetrics(
  a: Pick<DetectedPerson, 'x' | 'y' | 'width' | 'height' | 'area'>,
  b: Pick<DetectedPerson, 'x' | 'y' | 'width' | 'height' | 'area'>,
): {iou: number; containment: number; areaRatio: number} {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) {
    return {iou: 0, containment: 0, areaRatio: 1};
  }

  const unionArea = a.area + b.area - interArea;
  const minArea = Math.min(a.area, b.area);
  const maxArea = Math.max(a.area, b.area);

  return {
    iou: unionArea > 0 ? interArea / unionArea : 0,
    containment: minArea > 0 ? interArea / minArea : 0,
    areaRatio: minArea > 0 ? maxArea / minArea : 1,
  };
}

function nonMaxSuppress(
  items: DetectedPerson[],
  iouThreshold = NMS_IOU_THRESHOLD,
): DetectedPerson[] {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const kept: DetectedPerson[] = [];

  for (const candidate of sorted) {
    let duplicate = false;
    for (const existing of kept) {
      const {iou, containment, areaRatio} = computeOverlapMetrics(
        candidate,
        existing,
      );
      if (iou > iouThreshold) {
        duplicate = true;
        break;
      }
      if (containment > 0.6 && areaRatio < 2.8) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) {
      kept.push(candidate);
    }
  }
  return kept;
}

function pruneCrowdScaleOutliers(
  items: DetectedPerson[],
  minConfidence: number,
): DetectedPerson[] {
  if (items.length < 5) return items;

  const heights = [...items].map((p) => p.height).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)];

  return items.filter((person) => {
    if (person.height > medianH * 3.8 && person.score < 0.72) {
      return false;
    }
    if (person.height < medianH * 0.32 && person.score < minConfidence + 0.08) {
      return false;
    }
    return true;
  });
}

interface TileRegion {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  clipLeft: boolean;
  clipRight: boolean;
  clipTop: boolean;
  clipBottom: boolean;
}

/**
 * Builds a lightweight 2x2 grid with ~10% overlap between adjacent tiles:
 * tileFrac = 1 / 1.9 ≈ 0.5263, stepFrac = 1 - tileFrac ≈ 0.4737.
 */
function build2x2LightTiles(srcW: number, srcH: number): TileRegion[] {
  const tileFrac = 1 / 1.9;
  const stepFrac = 1 - tileFrac;
  const tiles: TileRegion[] = [];

  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const fx = c === 0 ? 0 : stepFrac;
      const fy = r === 0 ? 0 : stepFrac;
      const sx = Math.round(fx * srcW);
      const sy = Math.round(fy * srcH);
      const sw = Math.min(srcW - sx, Math.round(tileFrac * srcW));
      const sh = Math.min(srcH - sy, Math.round(tileFrac * srcH));
      tiles.push({
        sx,
        sy,
        sw,
        sh,
        clipLeft: c > 0,
        clipRight: c === 0,
        clipTop: r > 0,
        clipBottom: r === 0,
      });
    }
  }
  return tiles;
}

/**
 * Offline MediaPipe FaceDetector (blaze_face_full_range.tflite / blaze_face_short_range.tflite)
 * tuned for 20-30 person groups:
 * - Global Pass at 1440px max edge
 * - Conditional lightweight 2x2 pass (~10% overlap) only when Global Pass finds < 18 faces
 *   and faces are small enough to suggest missed back-row faces
 * - IoU = 0.32 NMS + facial keypoint geometry check + natural pixel rendering
 */
export async function detectPeopleInImage(
  imgElement: HTMLImageElement,
  options: DetectOptions = {},
): Promise<DetectedPerson[]> {
  const minConfidence = Math.max(
    MIN_CONFIDENCE_BOUND,
    Math.min(MAX_CONFIDENCE_BOUND, options.minConfidence ?? DEFAULT_CONFIDENCE),
  );
  const onProgress = options.onProgress;

  const natW = imgElement.naturalWidth || imgElement.width;
  const natH = imgElement.naturalHeight || imgElement.height;
  if (!natW || !natH) {
    throw new Error('Ảnh không hợp lệ hoặc chưa nạp xong.');
  }

  const faceDetector = await getFaceDetector(minConfidence);

  let sourceBitmap: ImageBitmap | null = null;
  if (typeof createImageBitmap === 'function') {
    try {
      sourceBitmap = await createImageBitmap(imgElement);
    } catch {
      sourceBitmap = null;
    }
  }

  const drawSource: CanvasImageSource = sourceBitmap ?? imgElement;
  const srcW = sourceBitmap ? sourceBitmap.width : natW;
  const srcH = sourceBitmap ? sourceBitmap.height : natH;

  const workCanvas = document.createElement('canvas');
  const workCtx = workCanvas.getContext('2d');
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = 16;
  probeCanvas.height = 16;
  const probeCtx = probeCanvas.getContext('2d', {willReadFrequently: true});

  if (!workCtx || !probeCtx) {
    sourceBitmap?.close();
    throw new Error('Không khởi tạo được bộ đệm xử lý ảnh.');
  }

  const rawDetections: DetectedPerson[] = [];

  const collectDetections = (
    detections: Detection[],
    passTag: string,
    tileSX: number,
    tileSY: number,
    tileSW: number,
    tileSH: number,
    canvasW: number,
    canvasH: number,
    tileEdges: Pick<
      TileRegion,
      'clipLeft' | 'clipRight' | 'clipTop' | 'clipBottom'
    > | null,
  ): DetectedPerson[] => {
    const collected: DetectedPerson[] = [];
    for (let i = 0; i < detections.length; i++) {
      const det = detections[i];
      const box = det.boundingBox;
      if (!box) continue;

      let score = det.categories?.[0]?.score ?? minConfidence;
      if (score < minConfidence) continue;

      const boxNormX = box.originX / canvasW;
      const boxNormY = box.originY / canvasH;
      const boxNormW = box.width / canvasW;
      const boxNormH = box.height / canvasH;

      if (
        !verifyFaceKeypoints(
          det.keypoints,
          boxNormX,
          boxNormY,
          boxNormW,
          boxNormH,
        )
      ) {
        continue;
      }

      if (tileEdges) {
        const edgeMargin = 0.015;
        const hitsInteriorCut =
          (tileEdges.clipLeft && boxNormX < edgeMargin) ||
          (tileEdges.clipRight && boxNormX + boxNormW > 1 - edgeMargin) ||
          (tileEdges.clipTop && boxNormY < edgeMargin) ||
          (tileEdges.clipBottom && boxNormY + boxNormH > 1 - edgeMargin);
        if (hitsInteriorCut) {
          score *= 0.78;
        }
      }

      const rawX = (tileSX + boxNormX * tileSW) / srcW;
      const rawY = (tileSY + boxNormY * tileSH) / srcH;
      const rawW = (boxNormW * tileSW) / srcW;
      const rawH = (boxNormH * tileSH) / srcH;

      const aspectRatio = rawW / Math.max(0.0001, rawH);
      if (
        rawW < 0.014 ||
        rawH < 0.016 ||
        rawW > 0.65 ||
        rawH > 0.75 ||
        aspectRatio < 0.55 ||
        aspectRatio > 1.65
      ) {
        continue;
      }

      const padX = rawW * 0.07;
      const padY = rawH * 0.08;
      const x = Math.max(0, Math.min(1, rawX - padX));
      const y = Math.max(0, Math.min(1, rawY - padY));
      const width = Math.max(0.014, Math.min(1 - x, rawW + padX * 2));
      const height = Math.max(0.016, Math.min(1 - y, rawH + padY * 2));

      const item: DetectedPerson = {
        id: `mp-${passTag}-${i}-${Math.round(x * 1000)}-${Math.round(y * 1000)}`,
        order: 0,
        x,
        y,
        width,
        height,
        area: width * height,
        score,
        source: 'face',
      };
      collected.push(item);
      rawDetections.push(item);
    }
    return collected;
  };

  try {
    // Pass 1: Global Pass at 1440px max edge (inside 1280px-1600px)
    onProgress?.({completed: 0, total: 1, percent: 20});
    await yieldToUI();

    const globalMax = Math.min(1440, Math.max(srcW, srcH));
    const globalScale = globalMax / Math.max(srcW, srcH);
    const gW = Math.max(1, Math.round(srcW * globalScale));
    const gH = Math.max(1, Math.round(srcH * globalScale));

    workCanvas.width = gW;
    workCanvas.height = gH;
    workCtx.imageSmoothingEnabled = true;
    workCtx.imageSmoothingQuality = 'high';
    workCtx.drawImage(drawSource, 0, 0, srcW, srcH, 0, 0, gW, gH);

    const globalResult = faceDetector.detect(workCanvas);
    const globalFaces = collectDetections(
      globalResult.detections,
      'g',
      0,
      0,
      srcW,
      srcH,
      gW,
      gH,
      null,
    );

    // Decide whether a lightweight 2x2 pass (~10% overlap) is needed for distant/back-row faces
    let medianFaceH = 0;
    if (globalFaces.length > 0) {
      const sortedH = globalFaces.map((f) => f.height).sort((a, b) => a - b);
      medianFaceH = sortedH[Math.floor(sortedH.length / 2)];
    }
    const needs2x2Fallback =
      globalFaces.length < 18 &&
      (globalFaces.length === 0 || medianFaceH < 0.14);

    if (!needs2x2Fallback) {
      onProgress?.({completed: 1, total: 1, percent: 100});
    } else {
      const tiles = build2x2LightTiles(srcW, srcH);
      const totalPasses = 1 + tiles.length;
      onProgress?.({completed: 1, total: totalPasses, percent: 20});

      for (let t = 0; t < tiles.length; t++) {
        await yieldToUI();
        const tile = tiles[t];
        const tileMax = Math.max(tile.sw, tile.sh);
        const tileTarget = Math.min(960, Math.max(640, tileMax));
        const tileScale = tileTarget / tileMax;
        const cW = Math.max(1, Math.round(tile.sw * tileScale));
        const cH = Math.max(1, Math.round(tile.sh * tileScale));

        workCanvas.width = cW;
        workCanvas.height = cH;
        workCtx.imageSmoothingEnabled = true;
        workCtx.imageSmoothingQuality = 'high';
        workCtx.drawImage(
          drawSource,
          tile.sx,
          tile.sy,
          tile.sw,
          tile.sh,
          0,
          0,
          cW,
          cH,
        );

        if (hasVisualDetailFast(probeCanvas, probeCtx, workCanvas)) {
          const tileResult = faceDetector.detect(workCanvas);
          collectDetections(
            tileResult.detections,
            `t${t}`,
            tile.sx,
            tile.sy,
            tile.sw,
            tile.sh,
            cW,
            cH,
            tile,
          );
        }

        const done = 2 + t;
        onProgress?.({
          completed: done,
          total: totalPasses,
          percent: Math.round((done / totalPasses) * 100),
        });
      }
    }
  } finally {
    sourceBitmap?.close();
  }

  const deduped = nonMaxSuppress(rawDetections, NMS_IOU_THRESHOLD);
  const scaleCleaned = pruneCrowdScaleOutliers(deduped, minConfidence);
  const ordered = sortPeopleNaturalOrder(scaleCleaned);
  return ordered.slice(0, MAX_RESULTS_LIMIT);
}

export function sortPeopleNaturalOrder(
  items: DetectedPerson[],
): DetectedPerson[] {
  const sorted = [...items].sort((a, b) => {
    const cyA = a.y + a.height * 0.5;
    const cyB = b.y + b.height * 0.5;
    const rowBandA = Math.floor(cyA / 0.12);
    const rowBandB = Math.floor(cyB / 0.12);
    if (rowBandA !== rowBandB) return rowBandA - rowBandB;
    return a.x + a.width * 0.5 - (b.x + b.width * 0.5);
  });

  return sorted.map((person, idx) => ({
    ...person,
    order: idx + 1,
  }));
}

export function createManualPerson(
  normX: number,
  normY: number,
  existing: DetectedPerson[],
): DetectedPerson {
  let boxW = 0.055;
  let boxH = 0.075;

  if (existing.length > 0) {
    const widths = [...existing].map((p) => p.width).sort((a, b) => a - b);
    const heights = [...existing].map((p) => p.height).sort((a, b) => a - b);
    const mid = Math.floor(widths.length / 2);
    boxW = Math.max(0.035, Math.min(0.18, widths[mid]));
    boxH = Math.max(0.045, Math.min(0.24, heights[mid]));
  }

  const x = Math.max(0, Math.min(1 - boxW, normX - boxW / 2));
  const y = Math.max(0, Math.min(1 - boxH, normY - boxH / 2));

  return {
    id: `manual-${Date.now()}-${Math.round(normX * 1000)}-${Math.round(normY * 1000)}`,
    order: existing.length + 1,
    x,
    y,
    width: boxW,
    height: boxH,
    area: boxW * boxH,
    score: 1,
    source: 'manual',
  };
}
