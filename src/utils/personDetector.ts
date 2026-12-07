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

const DEFAULT_CONFIDENCE = 0.45;
const MIN_CONFIDENCE_BOUND = 0.25;
const MAX_CONFIDENCE_BOUND = 0.65;
const MAX_RESULTS_LIMIT = 60;

/**
 * The detector always runs with a LOW internal threshold so that one scan
 * yields a reusable candidate pool. The user-facing "Độ nhạy" slider is applied
 * afterwards on the fused scores, which makes re-scanning with a different
 * sensitivity instant (no model re-run).
 */
const CANDIDATE_CONFIDENCE = 0.2;
const MODEL_NMS_IOU = 0.3;

/** BlazeFace resizes its input to 128/192px, so faces must fill ~6-14% of a tile. */
const TARGET_FACE_TO_TILE = 0.09;
const TILE_CANVAS_PX = 384;
const GLOBAL_CANVAS_PX = 768;
const TILE_OVERLAP = 0.3;
const MAX_TOTAL_TILES = 80;
const SOFT_DEADLINE_MS = 9000;
const CONFIDENT_SCORE = 0.55;

let visionPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null =
  null;
let faceDetectorPromise: Promise<FaceDetector> | null = null;

async function getVisionFileset() {
  if (!visionPromise) {
    visionPromise = FilesetResolver.forVisionTasks('/wasm').catch((err) => {
      visionPromise = null;
      throw err;
    });
  }
  return visionPromise;
}

async function createFaceDetector(): Promise<FaceDetector> {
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
        return await FaceDetector.createFromOptions(vision, {
          baseOptions: {modelAssetPath, delegate},
          runningMode: 'IMAGE',
          minDetectionConfidence: CANDIDATE_CONFIDENCE,
          minSuppressionThreshold: MODEL_NMS_IOU,
        });
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError ?? new Error('Không thể khởi tạo bộ nhận diện khuôn mặt.');
}

function getFaceDetector(): Promise<FaceDetector> {
  if (!faceDetectorPromise) {
    faceDetectorPromise = createFaceDetector().catch((err) => {
      faceDetectorPromise = null;
      throw err;
    });
  }
  return faceDetectorPromise;
}

export async function preloadAIModels(): Promise<void> {
  await getFaceDetector();
}

function yieldToUI(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

/**
 * Validates BlazeFace 6-point facial landmarks (right eye, left eye, nose, mouth)
 * to filter out false detections on clothes, signs, hands and foliage while
 * allowing slight head tilt. Coordinates are normalized to the scanned canvas.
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

/** One raw face hit from a single tile, in normalized source-image coordinates. */
interface Candidate {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
  /** True when the box touches an interior tile cut (likely a half face). */
  clipped: boolean;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlapMetrics(a: Box, b: Box): {iou: number; containment: number; areaRatio: number} {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  if (inter <= 0) return {iou: 0, containment: 0, areaRatio: 1};
  const minArea = Math.min(areaA, areaB);
  return {
    iou: inter / (areaA + areaB - inter),
    containment: minArea > 0 ? inter / minArea : 0,
    areaRatio: minArea > 0 ? Math.max(areaA, areaB) / minArea : 1,
  };
}

function isSameFace(a: Box, b: Box, aspect: number): boolean {
  const {iou, containment, areaRatio} = overlapMetrics(a, b);
  if (iou > 0.3) return true;
  if (containment > 0.6 && areaRatio < 2.8) return true;
  // Center distance in real (aspect-corrected) space, relative to face size.
  const dx = (a.x + a.width / 2 - (b.x + b.width / 2)) * aspect;
  const dy = a.y + a.height / 2 - (b.y + b.height / 2);
  const ref = Math.max(a.width * aspect, b.width * aspect);
  return Math.hypot(dx, dy) < ref * 0.35;
}

interface FusedFace extends Box {
  score: number;
  votes: number;
}

/**
 * Cluster-and-merge (weighted box fusion): hits that land on the same face from
 * different tiles/scales are merged into ONE box whose coordinates are the
 * score-weighted average (clipped half-faces are excluded when a whole-face hit
 * exists). Agreement between several scans raises the score, so real faces beat
 * one-off noise.
 */
function fuseCandidates(candidates: Candidate[], aspect: number): FusedFace[] {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const clusters: Candidate[][] = [];

  for (const cand of sorted) {
    let target: Candidate[] | null = null;
    for (const cluster of clusters) {
      if (isSameFace(cand, cluster[0], aspect)) {
        target = cluster;
        break;
      }
    }
    if (target) target.push(cand);
    else clusters.push([cand]);
  }

  return clusters.map((cluster) => {
    const whole = cluster.filter((c) => !c.clipped);
    const basis = whole.length > 0 ? whole : cluster;
    let wSum = 0;
    let x = 0;
    let y = 0;
    let w = 0;
    let h = 0;
    for (const c of basis) {
      const weight = c.score * c.score;
      wSum += weight;
      x += c.x * weight;
      y += c.y * weight;
      w += c.width * weight;
      h += c.height * weight;
    }
    const votes = cluster.length;
    const best = cluster[0].score;
    return {
      x: x / wSum,
      y: y / wSum,
      width: w / wSum,
      height: h / wSum,
      score: Math.min(1, best + Math.min(0.12, 0.04 * (votes - 1))),
      votes,
    };
  });
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Crowd-level sanity filter: in a 20-30 person photo faces share a similar scale.
 * Boxes that are far larger/smaller than the median AND not strongly confident
 * are almost always hands, logos, clothing or background texture.
 */
function pruneScaleOutliers(
  faces: FusedFace[],
  minConfidence: number,
): FusedFace[] {
  const confident = faces.filter((f) => f.score >= CONFIDENT_SCORE);
  if (confident.length < 5) return faces;
  const medW = median(confident.map((f) => f.width));

  return faces.filter((f) => {
    if (f.width > medW * 2.4 && f.score < 0.8) return false;
    if (f.width < medW * 0.35 && f.score < minConfidence + 0.18) return false;
    return true;
  });
}

/**
 * Hands, chins, necks and collars sometimes look "face-like". They sit directly
 * under a clearly stronger face at roughly one face-height distance, which is
 * closer than any genuine second person standing/sitting below (a torso apart).
 * Only weak boxes are removed, so real front-row faces are never affected.
 */
function suppressBodyPartsBelowFaces(
  faces: FusedFace[],
  aspect: number,
): FusedFace[] {
  return faces.filter((f) => {
    if (f.score >= 0.62) return true;
    const fcx = f.x + f.width / 2;
    const fcy = f.y + f.height / 2;
    for (const g of faces) {
      if (g === f || g.score < f.score + 0.25) continue;
      const gcx = g.x + g.width / 2;
      const gcy = g.y + g.height / 2;
      const dx = Math.abs(fcx - gcx) * aspect;
      const dy = fcy - gcy;
      if (dx < g.height * 1.0 && dy > g.height * 0.6 && dy < g.height * 1.6) {
        return false;
      }
    }
    return true;
  });
}

interface ScanWindow {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

function axisPositions(length: number, tile: number): number[] {
  if (tile >= length) return [0];
  const step = Math.max(1, Math.round(tile * (1 - TILE_OVERLAP)));
  const positions: number[] = [];
  for (let p = 0; ; p += step) {
    if (p + tile >= length) {
      positions.push(length - tile);
      break;
    }
    positions.push(p);
  }
  return positions;
}

function buildTileGrid(srcW: number, srcH: number, tile: number): ScanWindow[] {
  const sw = Math.min(tile, srcW);
  const sh = Math.min(tile, srcH);
  const windows: ScanWindow[] = [];
  for (const sy of axisPositions(srcH, sh)) {
    for (const sx of axisPositions(srcW, sw)) {
      windows.push({sx, sy, sw, sh});
    }
  }
  return windows;
}

interface ScanCache {
  candidates: Candidate[];
  aspect: number;
}

const scanCache = new WeakMap<HTMLImageElement, ScanCache>();

/**
 * Offline MediaPipe BlazeFace detector tuned for 20-30 person group photos.
 *
 * Why tiles: the model squeezes its input to 128/192px, so a whole 12MP photo
 * turns a 50px face into ~5px and nothing is found. Instead the photo is scanned
 * with square windows sized so that a face fills ~9% of the window:
 *   1. one cheap global pass (large faces),
 *   2. a first tile pass at 0.32 x long side (~30% overlap),
 *   3. the median face width from confident hits picks the ideal tile size for
 *      this specific photo; a second pass runs only if it differs notably.
 * Hits are fused (weighted box fusion), thresholded by the sensitivity slider
 * with a "needs agreement" rule for weak singletons, and finally cleaned of
 * scale outliers. Raw candidates are cached per image, so moving the slider and
 * pressing "Quét lại" is instant.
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

  const cached = scanCache.get(imgElement);
  if (cached) {
    onProgress?.({completed: 1, total: 1, percent: 100});
    return finalizeFaces(cached.candidates, cached.aspect, minConfidence);
  }

  const faceDetector = await getFaceDetector();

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
  const longSide = Math.max(srcW, srcH);

  const workCanvas = document.createElement('canvas');
  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) {
    sourceBitmap?.close();
    throw new Error('Không khởi tạo được bộ đệm xử lý ảnh.');
  }
  workCtx.imageSmoothingEnabled = true;
  workCtx.imageSmoothingQuality = 'high';

  const candidates: Candidate[] = [];
  const startedAt = performance.now();
  let tilesDone = 0;
  let tilesPlanned = 1;
  let lastPercent = 0;

  const report = () => {
    const percent = Math.max(
      lastPercent,
      Math.min(99, Math.round((tilesDone / tilesPlanned) * 100)),
    );
    lastPercent = percent;
    onProgress?.({completed: tilesDone, total: tilesPlanned, percent});
  };

  const scanWindow = (win: ScanWindow, canvasLong: number) => {
    const scale = canvasLong / Math.max(win.sw, win.sh);
    const cW = Math.max(1, Math.round(win.sw * scale));
    const cH = Math.max(1, Math.round(win.sh * scale));
    workCanvas.width = cW;
    workCanvas.height = cH;
    workCtx.imageSmoothingEnabled = true;
    workCtx.imageSmoothingQuality = 'high';
    workCtx.drawImage(drawSource, win.sx, win.sy, win.sw, win.sh, 0, 0, cW, cH);

    const result = faceDetector.detect(workCanvas);
    const isWholeImage = win.sw >= srcW && win.sh >= srcH;
    const cutLeft = win.sx > 0;
    const cutTop = win.sy > 0;
    const cutRight = win.sx + win.sw < srcW;
    const cutBottom = win.sy + win.sh < srcH;
    const margin = 0.02;

    for (const det of result.detections) {
      const box = det.boundingBox;
      if (!box) continue;
      let score = det.categories?.[0]?.score ?? 0;
      if (score < CANDIDATE_CONFIDENCE) continue;

      const nx = box.originX / cW;
      const ny = box.originY / cH;
      const nw = box.width / cW;
      const nh = box.height / cH;
      if (!verifyFaceKeypoints(det.keypoints, nx, ny, nw, nh)) continue;

      let clipped = false;
      if (!isWholeImage) {
        clipped =
          (cutLeft && nx < margin) ||
          (cutRight && nx + nw > 1 - margin) ||
          (cutTop && ny < margin) ||
          (cutBottom && ny + nh > 1 - margin);
        if (clipped) score *= 0.8;
      }

      const rawW = (nw * win.sw) / srcW;
      const rawH = (nh * win.sh) / srcH;
      const rawX = (win.sx + nx * win.sw) / srcW;
      const rawY = (win.sy + ny * win.sh) / srcH;

      const pxW = rawW * srcW;
      const pxH = rawH * srcH;
      const aspectRatio = pxW / Math.max(1, pxH);
      if (
        pxW < 12 ||
        pxH < 12 ||
        rawW > 0.5 ||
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
      candidates.push({
        x,
        y,
        width: Math.max(0.004, Math.min(1 - x, rawW + padX * 2)),
        height: Math.max(0.004, Math.min(1 - y, rawH + padY * 2)),
        score,
        clipped,
      });
    }
  };

  const runTilePass = async (tile: number) => {
    const grid = buildTileGrid(srcW, srcH, tile);
    for (let i = 0; i < grid.length; i++) {
      if (i % 2 === 0) await yieldToUI();
      scanWindow(grid[i], TILE_CANVAS_PX);
      tilesDone += 1;
      report();
    }
  };

  const clampTile = (tile: number) =>
    Math.max(Math.min(256, longSide), Math.min(longSide, Math.round(tile)));

  try {
    // Pass 0: global view, catches large/close faces cheaply.
    tilesPlanned = 1 + buildTileGrid(srcW, srcH, clampTile(longSide * 0.32)).length;
    report();
    await yieldToUI();
    scanWindow({sx: 0, sy: 0, sw: srcW, sh: srcH}, GLOBAL_CANVAS_PX);
    tilesDone += 1;
    report();

    // Pass 1: base tile size.
    const baseTile = clampTile(longSide * 0.32);
    await runTilePass(baseTile);

    // Estimate real face size, then adapt the tile size to it.
    const aspect = srcW / srcH;
    const confident = fuseCandidates(
      candidates.filter((c) => c.score >= CONFIDENT_SCORE),
      aspect,
    ).filter((f) => f.score >= CONFIDENT_SCORE);

    const extraTiles: number[] = [];
    if (confident.length >= 2) {
      const faceWidthPx = median(confident.map((f) => f.width)) * srcW;
      const idealTile = clampTile(
        Math.max(longSide * 0.12, faceWidthPx / TARGET_FACE_TO_TILE),
      );
      const ratio = idealTile / baseTile;
      if (ratio < 0.75 || ratio > 1.33) extraTiles.push(idealTile);
    } else {
      // Too few confident faces: sweep a finer and a coarser scale.
      extraTiles.push(clampTile(longSide * 0.2), clampTile(longSide * 0.5));
    }

    for (const tile of extraTiles) {
      const count = buildTileGrid(srcW, srcH, tile).length;
      if (
        tilesDone + count > MAX_TOTAL_TILES ||
        performance.now() - startedAt > SOFT_DEADLINE_MS
      ) {
        continue;
      }
      tilesPlanned = tilesDone + count;
      report();
      await runTilePass(tile);
    }

    scanCache.set(imgElement, {candidates, aspect});
    onProgress?.({completed: tilesDone, total: tilesDone, percent: 100});
    return finalizeFaces(candidates, aspect, minConfidence);
  } finally {
    sourceBitmap?.close();
  }
}

function finalizeFaces(
  candidates: Candidate[],
  aspect: number,
  minConfidence: number,
): DetectedPerson[] {
  const fused = fuseCandidates(candidates, aspect);

  // Sensitivity: weak hits must be backed by a second, agreeing scan.
  const accepted = fused.filter(
    (f) =>
      f.score >= minConfidence &&
      (f.votes >= 2 || f.score >= minConfidence + 0.1),
  );
  const cleaned = suppressBodyPartsBelowFaces(
    pruneScaleOutliers(accepted, minConfidence),
    aspect,
  );

  const people: DetectedPerson[] = cleaned.map((f, i) => ({
    id: `mp-${i}-${Math.round(f.x * 1000)}-${Math.round(f.y * 1000)}`,
    order: 0,
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    area: f.width * f.height,
    score: f.score,
    source: 'face',
  }));

  return sortPeopleNaturalOrder(people).slice(0, MAX_RESULTS_LIMIT);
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
