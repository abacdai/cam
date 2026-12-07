import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {
  Camera as CapCamera,
  CameraDirection,
  CameraResultType,
  CameraSource,
} from '@capacitor/camera';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Dices,
  Image as ImageIcon,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanFace,
  SlidersHorizontal,
  Sparkles,
  Target,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import sampleGroupImg from './assets/images/sample_friends_group_1796633658508.jpg';
import {ComicConfetti} from './components/ComicConfetti';
import {AppPhase, PhotoStage} from './components/PhotoStage';
import {PWAInstallButton} from './components/PWAInstallButton';
import {usePWA} from './hooks/usePWA';
import {
  AIModelStatus,
  createManualPerson,
  DetectedPerson,
  detectPeopleInImage,
  preloadAIModels,
  ScanProgress,
  sortPeopleNaturalOrder,
} from './utils/personDetector';
import {soundEngine} from './utils/soundEffects';

function pickRandomWinners(ids: string[], count: number): string[] {
  const pool = [...ids];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export default function App() {
  const {isInstallable, isInstalled, isIOS, swReady, isOnline, install} =
    usePWA();

  const [aiStatus, setAiStatus] = useState<AIModelStatus>('loading');
  const [muted, setMuted] = useState(false);

  const [phase, setPhase] = useState<AppPhase>('home');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [people, setPeople] = useState<DetectedPerson[]>([]);
  const [minConfidence, setMinConfidence] = useState(0.38);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [pickCount, setPickCount] = useState(1);

  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [winnerIds, setWinnerIds] = useState<string[]>([]);
  const [confettiTrigger, setConfettiTrigger] = useState(0);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  const initAI = useCallback(() => {
    setAiStatus('loading');
    preloadAIModels()
      .then(() => {
        setAiStatus('ready');
      })
      .catch(() => {
        setAiStatus('error');
      });
  }, []);

  useEffect(() => {
    initAI();
  }, [initAI]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
      }
    };
  }, []);

  const maxPick = Math.max(1, people.length - 1);

  useEffect(() => {
    if (people.length >= 2) {
      setPickCount((prev) => Math.min(Math.max(1, prev), people.length - 1));
    } else {
      setPickCount(1);
    }
  }, [people.length]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
    if (!next) {
      soundEngine.unlock();
    }
  };

  const loadNewImageSource = (src: string, isObjectUrl: boolean) => {
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
      spinTimerRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (isObjectUrl) {
      objectUrlRef.current = src;
    }
    setImageReady(false);
    setImageUrl(src);
    setPeople([]);
    setScanProgress(null);
    setWinnerIds([]);
    setHighlightedId(null);
    setErrorMessage(null);
    setPhase('loaded');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    soundEngine.unlock();
    const url = URL.createObjectURL(file);
    loadNewImageSource(url, true);
  };

  const handleCapturePhoto = async () => {
    soundEngine.unlock();
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapCamera.getPhoto({
          quality: 92,
          allowEditing: false,
          resultType: CameraResultType.Uri,
          source: CameraSource.Camera,
          direction: CameraDirection.Rear,
          correctOrientation: true,
        });
        if (photo.webPath) {
          loadNewImageSource(photo.webPath, false);
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('cancel') || msg.includes('user')) {
          return;
        }
      }
    }
    cameraInputRef.current?.click();
  };

  const handlePickFromGallery = async () => {
    soundEngine.unlock();
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapCamera.getPhoto({
          quality: 92,
          allowEditing: false,
          resultType: CameraResultType.Uri,
          source: CameraSource.Photos,
          correctOrientation: true,
        });
        if (photo.webPath) {
          loadNewImageSource(photo.webPath, false);
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('cancel') || msg.includes('user')) {
          return;
        }
      }
    }
    galleryInputRef.current?.click();
  };

  const handleLoadSample = () => {
    soundEngine.unlock();
    loadNewImageSource(sampleGroupImg, false);
  };

  const handleResetToHome = () => {
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
      spinTimerRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setImageUrl(null);
    setImageReady(false);
    setPeople([]);
    setScanProgress(null);
    setWinnerIds([]);
    setHighlightedId(null);
    setErrorMessage(null);
    setPhase('home');
  };

  const handleStartScan = async (overrideConfidence?: number) => {
    if (!imageRef.current || !imageReady) return;
    const confidence = overrideConfidence ?? minConfidence;

    soundEngine.unlock();
    soundEngine.playScanStart();
    setErrorMessage(null);
    setWinnerIds([]);
    setHighlightedId(null);
    setScanProgress({completed: 0, total: 1, percent: 20});
    setPhase('scanning');

    try {
      const detected = await detectPeopleInImage(imageRef.current, {
        minConfidence: confidence,
        onProgress: (prog) => setScanProgress(prog),
      });
      setAiStatus('ready');
      setPeople(detected);
      soundEngine.playDetectComplete(detected.length);
      setPhase('selecting');
    } catch {
      setErrorMessage('Không thể phân tích ảnh');
      setPhase('loaded');
    }
  };

  const handleRemovePerson = (id: string) => {
    soundEngine.unlock();
    soundEngine.playToggle(false);
    setPeople((prev) =>
      sortPeopleNaturalOrder(prev.filter((person) => person.id !== id)),
    );
  };

  const handleAddManualPerson = (normX: number, normY: number) => {
    soundEngine.unlock();
    soundEngine.playToggle(true);
    setPeople((prev) => {
      const newPerson = createManualPerson(normX, normY, prev);
      return sortPeopleNaturalOrder([...prev, newPerson]);
    });
  };

  const startSpinAnimation = useCallback(() => {
    if (people.length < 2) return;
    soundEngine.unlock();

    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
    }

    const candidates = people.map((p) => p.id);
    const chosenWinners = pickRandomWinners(candidates, pickCount);

    setWinnerIds([]);
    setPhase('spinning');

    const hopIntervals: number[] = [];
    let fastElapsed = 0;
    while (fastElapsed < 2000) {
      const step = 88;
      hopIntervals.push(step);
      fastElapsed += step;
    }
    hopIntervals.push(125, 165, 215, 280, 355, 440);

    const totalHops = hopIntervals.length;
    let stepIndex = 0;
    let cursorIdx = Math.floor(Math.random() * candidates.length);

    const runHop = () => {
      if (stepIndex >= totalHops) {
        setHighlightedId(null);
        setWinnerIds(chosenWinners);
        setPhase('result');
        soundEngine.playWinnerFanfare();
        setConfettiTrigger((c) => c + 1);
        return;
      }

      if (candidates.length > 1) {
        let nextIdx = Math.floor(Math.random() * candidates.length);
        if (nextIdx === cursorIdx) {
          nextIdx = (cursorIdx + 1) % candidates.length;
        }
        cursorIdx = nextIdx;
      }

      const targetId =
        stepIndex === totalHops - 1 && chosenWinners.length === 1
          ? chosenWinners[0]
          : candidates[cursorIdx];

      setHighlightedId(targetId);
      soundEngine.playTick(stepIndex / Math.max(1, totalHops - 1));

      const delay = hopIntervals[stepIndex];
      stepIndex += 1;
      spinTimerRef.current = window.setTimeout(runHop, delay);
    };

    runHop();
  }, [people, pickCount]);

  const offlineReady = swReady && aiStatus === 'ready';

  return (
    <div className="comic-paper-bg min-h-dvh w-full overflow-x-hidden flex flex-col text-slate-900">
      <ComicConfetti triggerKey={confettiTrigger} />

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Safe-area responsive top bar */}
      <header className="safe-pt sticky top-0 z-40 border-b-[3px] border-slate-900 bg-[#FFFDF7]/95 backdrop-blur-sm">
        <div className="safe-px mx-auto flex h-14 max-w-5xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleResetToHome}
            className="flex min-w-0 items-center gap-2 whitespace-nowrap cursor-pointer text-left"
          >
            <img
              src="/icon.svg"
              alt="SnapPick Random"
              className="h-8 w-8 rounded-lg border-2 border-slate-900 shrink-0"
            />
            <span className="font-comic truncate text-base sm:text-lg font-black tracking-tight text-slate-900">
              SnapPick<span className="hidden sm:inline"> Random</span>
            </span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={aiStatus === 'error' ? initAI : undefined}
              className={[
                'inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2 sm:px-2.5 text-[11px] font-extrabold whitespace-nowrap',
                aiStatus === 'error'
                  ? 'bg-rose-100 text-rose-900 cursor-pointer'
                  : offlineReady
                    ? 'bg-emerald-100 text-emerald-950 cursor-default'
                    : 'bg-amber-100 text-amber-950 cursor-default',
              ].join(' ')}
            >
              {aiStatus === 'error' ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
              ) : offlineReady ? (
                isOnline ? (
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-emerald-700"
                    strokeWidth={2.5}
                  />
                ) : (
                  <WifiOff
                    className="h-3.5 w-3.5 shrink-0 text-emerald-800"
                    strokeWidth={2.5}
                  />
                )
              ) : (
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                  strokeWidth={2.5}
                />
              )}
              <span>
                {aiStatus === 'error'
                  ? 'Lỗi AI'
                  : offlineReady
                    ? isOnline
                      ? 'Sẵn sàng Offline'
                      : 'Offline'
                    : 'Đang nạp AI'}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleMute}
              className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-slate-900 bg-white text-slate-900 hover:bg-slate-50 cursor-pointer shrink-0"
              aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
            >
              {muted ? (
                <VolumeX className="h-4 w-4" strokeWidth={2.5} />
              ) : (
                <Volume2 className="h-4 w-4" strokeWidth={2.5} />
              )}
            </button>

            <PWAInstallButton
              isInstallable={isInstallable}
              isInstalled={isInstalled}
              isIOS={isIOS}
              onInstall={install}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="safe-px safe-pb mx-auto flex w-full max-w-5xl flex-1 flex-col pt-4 sm:pt-6">
        {phase === 'home' ? (
          <div className="my-auto flex flex-col items-center justify-center gap-6 py-4">
            <h1 className="font-comic max-w-md text-center text-3xl sm:text-5xl font-black tracking-tight text-slate-900 [text-wrap:balance]">
              Chọn ảnh nhóm &amp;{' '}
              <span className="inline-block -rotate-1 rounded-xl border-[3px] border-slate-900 bg-[#FFD60A] px-2.5 py-0.5 shadow-[3px_3px_0_#111827]">
                Random
              </span>
            </h1>

            <div className="grid w-full max-w-lg grid-cols-1 gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void handleCapturePhoto()}
                className="comic-btn flex min-h-[104px] sm:min-h-[128px] items-center justify-center gap-3 sm:flex-col rounded-3xl bg-[#FF5A36] p-5 text-white cursor-pointer"
              >
                <Camera className="h-8 w-8 shrink-0" strokeWidth={2.5} />
                <span className="font-comic text-xl font-black tracking-tight">
                  Chụp ảnh
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handlePickFromGallery()}
                className="comic-btn flex min-h-[104px] sm:min-h-[128px] items-center justify-center gap-3 sm:flex-col rounded-3xl bg-[#FFD60A] p-5 text-slate-900 cursor-pointer"
              >
                <ImageIcon className="h-8 w-8 shrink-0" strokeWidth={2.5} />
                <span className="font-comic text-xl font-black tracking-tight">
                  Thư viện ảnh
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleLoadSample}
              className="comic-btn-sm inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-900 cursor-pointer"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-[#FF5A36]" strokeWidth={2.5} />
              <span>Ảnh mẫu</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
            {/* Photo Stage Column */}
            <div className="lg:col-span-7">
              {imageUrl && (
                <PhotoStage
                  imageUrl={imageUrl}
                  imageRef={imageRef}
                  phase={phase}
                  people={people}
                  scanProgress={scanProgress}
                  highlightedId={highlightedId}
                  winnerIds={winnerIds}
                  pickCount={pickCount}
                  onImageLoad={() => setImageReady(true)}
                  onRemovePerson={handleRemovePerson}
                  onAddManualPerson={handleAddManualPerson}
                  onChangePhoto={handleResetToHome}
                />
              )}

              {errorMessage && (
                <div className="mt-3 flex items-center gap-2 rounded-2xl border-[3px] border-slate-900 bg-rose-100 p-3 text-sm font-bold text-rose-950 shadow-[3px_3px_0_#111827]">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}
            </div>

            {/* Controls Column */}
            <div className="flex flex-col gap-3.5 lg:col-span-5">
              {/* Phase: LOADED */}
              {phase === 'loaded' && (
                <div className="comic-card rounded-3xl bg-white p-4 sm:p-5">
                  <button
                    type="button"
                    disabled={!imageReady}
                    onClick={() => void handleStartScan()}
                    className="comic-btn flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#FF5A36] px-5 py-3 font-comic text-lg font-black text-white disabled:opacity-50 cursor-pointer"
                  >
                    <ScanFace className="h-6 w-6 shrink-0" strokeWidth={2.5} />
                    <span>Quét &amp; Random</span>
                  </button>
                </div>
              )}

              {/* Phase: SCANNING */}
              {phase === 'scanning' && (
                <div className="comic-card rounded-3xl bg-[#FFD60A] p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Loader2
                        className="h-5 w-5 shrink-0 animate-spin text-slate-900"
                        strokeWidth={2.5}
                      />
                      <span className="font-comic text-base sm:text-lg font-black text-slate-900">
                        Đang quét đa vùng
                      </span>
                    </div>
                    <span className="font-comic text-sm font-black text-slate-900 tabular-nums">
                      {scanProgress
                        ? `${scanProgress.completed}/${scanProgress.total}`
                        : '0/1'}
                    </span>
                  </div>
                  <div className="mt-3 h-3 w-full overflow-hidden rounded-full border-2 border-slate-900 bg-white">
                    <div
                      className="h-full bg-[#FF5A36] transition-all duration-150"
                      style={{width: `${scanProgress?.percent ?? 5}%`}}
                    />
                  </div>
                </div>
              )}

              {/* Phase: SELECTING */}
              {phase === 'selecting' && (
                <>
                  {/* Detected Count + Manual Edit Hint + Sensitivity + Rescan */}
                  <div className="comic-card rounded-3xl bg-white p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-slate-900 bg-[#10B981] text-white">
                          <Users className="h-5 w-5" strokeWidth={2.5} />
                        </span>
                        <div className="min-w-0">
                          <p className="font-comic truncate text-base sm:text-lg font-black text-slate-900 tabular-nums">
                            Đã nhận diện: {people.length} người
                          </p>
                          <p className="truncate text-[11px] font-semibold text-slate-500">
                            Chạm khung để xóa · Chạm ảnh để thêm
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Detection Sensitivity Slider + Re-scan */}
                    <div className="mt-3.5 rounded-2xl border-2 border-slate-900 bg-[#FFFDF7] p-3">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                        <span className="inline-flex items-center gap-1.5">
                          <SlidersHorizontal
                            className="h-3.5 w-3.5 shrink-0"
                            strokeWidth={2.5}
                          />
                          <span>Độ nhạy</span>
                        </span>
                        <span className="tabular-nums text-slate-700">
                          {minConfidence.toFixed(2)}
                        </span>
                      </div>

                      <input
                        type="range"
                        min={0.25}
                        max={0.65}
                        step={0.01}
                        value={minConfidence}
                        onChange={(e) =>
                          setMinConfidence(Number(e.target.value))
                        }
                        className="mt-2 h-2.5 w-full cursor-pointer accent-[#FF5A36]"
                        aria-label="Độ nhạy nhận diện"
                      />

                      <div className="mt-1 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                        <span>0.25 (Bắt nhiều)</span>
                        <span>0.65 (Ít nhầm)</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleStartScan(minConfidence)}
                        className="comic-btn-sm mt-3 flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs sm:text-sm font-extrabold text-slate-900 cursor-pointer"
                      >
                        <RefreshCw className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                        <span>Quét lại</span>
                      </button>
                    </div>
                  </div>

                  {/* Pick Count & Launch CTA */}
                  {people.length >= 2 ? (
                    <div className="comic-card rounded-3xl bg-white p-4 sm:p-5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-comic text-base font-black text-slate-900">
                          Số người chọn
                        </span>
                        <span className="text-xs font-bold text-slate-500 tabular-nums">
                          Tối đa {maxPick}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2">
                          {[1, 2, 3].map((val) => {
                            const disabled = val > maxPick;
                            const selected = pickCount === val;
                            return (
                              <button
                                key={val}
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                  soundEngine.unlock();
                                  soundEngine.playToggle(true);
                                  setPickCount(val);
                                }}
                                className={[
                                  'comic-btn-sm min-h-[44px] min-w-[46px] rounded-xl px-3 font-comic text-base font-black tabular-nums cursor-pointer disabled:cursor-not-allowed disabled:opacity-40',
                                  selected
                                    ? 'bg-[#FFD60A] text-slate-900'
                                    : 'bg-white text-slate-900 hover:bg-slate-50',
                                ].join(' ')}
                              >
                                {val}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={pickCount <= 1}
                            onClick={() => {
                              soundEngine.unlock();
                              soundEngine.playToggle(false);
                              setPickCount((c) => Math.max(1, c - 1));
                            }}
                            aria-label="Giảm"
                            className="comic-btn-sm flex h-11 w-11 items-center justify-center rounded-xl bg-white text-slate-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Minus className="h-5 w-5" strokeWidth={2.5} />
                          </button>

                          <span className="min-w-[32px] text-center font-comic text-xl font-black text-slate-900 tabular-nums">
                            {pickCount}
                          </span>

                          <button
                            type="button"
                            disabled={pickCount >= maxPick}
                            onClick={() => {
                              soundEngine.unlock();
                              soundEngine.playToggle(true);
                              setPickCount((c) => Math.min(maxPick, c + 1));
                            }}
                            aria-label="Tăng"
                            className="comic-btn-sm flex h-11 w-11 items-center justify-center rounded-xl bg-white text-slate-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Plus className="h-5 w-5" strokeWidth={2.5} />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={startSpinAnimation}
                        className="comic-btn mt-4 flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#FF5A36] px-5 py-3 font-comic text-lg font-black text-white cursor-pointer"
                      >
                        <Dices className="h-6 w-6 shrink-0" strokeWidth={2.5} />
                        <span>Bắt đầu Random</span>
                      </button>
                    </div>
                  ) : (
                    <div className="comic-card rounded-3xl bg-amber-100 p-4 sm:p-5 text-slate-900">
                      <p className="font-comic text-base font-black">
                        {people.length === 0
                          ? 'Chưa có người nào'
                          : 'Cần ít nhất 2 người'}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-slate-700">
                        Chạm trực tiếp vào ảnh để thêm thủ công hoặc giảm độ nhạy
                        rồi quét lại.
                      </p>
                    </div>
                  )}
                </>
              )}

              {/* Phase: SPINNING */}
              {phase === 'spinning' && (
                <div className="comic-card flex items-center justify-center gap-2.5 rounded-3xl bg-[#FFD60A] p-5">
                  <Dices
                    className="h-6 w-6 shrink-0 animate-spin text-slate-900"
                    strokeWidth={2.5}
                  />
                  <span className="font-comic text-xl font-black text-slate-900 tabular-nums">
                    Đang chọn {pickCount} người...
                  </span>
                </div>
              )}

              {/* Phase: RESULT */}
              {phase === 'result' && (
                <div className="comic-card rounded-3xl bg-white p-4 sm:p-5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-slate-900 bg-[#FFD60A] text-slate-900">
                      <CheckCircle2 className="h-5 w-5" strokeWidth={2.5} />
                    </span>
                    <h2 className="font-comic text-lg sm:text-xl font-black text-slate-900 tabular-nums">
                      Kết quả ({winnerIds.length}/{people.length})
                    </h2>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {winnerIds.map((wId, idx) => {
                      const person = people.find((p) => p.id === wId);
                      if (!person) return null;
                      return (
                        <span
                          key={wId}
                          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-[#FF5A36] px-3 py-1 font-comic text-sm font-black text-white shadow-[2px_2px_0_#111827] tabular-nums"
                        >
                          <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
                          <span>
                            {winnerIds.length === 1
                              ? `Người #${person.order}`
                              : `#${idx + 1} · Người #${person.order}`}
                          </span>
                        </span>
                      );
                    })}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={startSpinAnimation}
                      className="comic-btn flex min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] px-3 py-2.5 font-comic text-sm sm:text-base font-black text-slate-900 cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                      <span>Random lại</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleResetToHome}
                      className="comic-btn flex min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-white px-3 py-2.5 font-comic text-sm sm:text-base font-black text-slate-900 cursor-pointer"
                    >
                      <Camera className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                      <span>Ảnh mới</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setWinnerIds([]);
                      setPhase('selecting');
                    }}
                    className="mt-3 w-full py-1.5 text-center text-xs font-bold text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline cursor-pointer"
                  >
                    Chỉnh danh sách
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
