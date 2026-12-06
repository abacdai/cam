import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {
  Camera as CapCamera,
  CameraDirection,
  CameraResultType,
  CameraSource,
} from '@capacitor/camera';
import {
  Camera,
  Image as ImageIcon,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  Dices,
  Rocket,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import sampleGroupImg from './assets/images/sample_friends_group_1796633658508.jpg';
import {ComicConfetti} from './components/ComicConfetti';
import {AppPhase, PhotoStage} from './components/PhotoStage';
import {PWAInstallButton} from './components/PWAInstallButton';
import {usePWA} from './hooks/usePWA';
import {
  AIModelStatus,
  DetectedPerson,
  detectPeopleInImage,
  evaluateFilterPass,
  getPersonDetector,
  isPersonActive,
  sensitivityToThresholds,
} from './utils/personDetector';
import {soundEngine} from './utils/soundEffects';

function pickRandomWinners(activeIds: string[], count: number): string[] {
  const pool = [...activeIds];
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
  const [sensitivity, setSensitivity] = useState(50); // default: 18% height, 2.5% area
  const [pickCount, setPickCount] = useState(1);

  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [winnerIds, setWinnerIds] = useState<string[]>([]);
  const [confettiTrigger, setConfettiTrigger] = useState(0);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  // Preload offline AI model & WASM on mount
  const initAI = useCallback(() => {
    setAiStatus('loading');
    getPersonDetector()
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

  // Cleanup object URLs & spin timers on unmount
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

  const activePeople = useMemo(
    () => people.filter((p) => isPersonActive(p)),
    [people],
  );
  const filteredOutCount = people.length - activePeople.length;
  const maxPick = Math.max(1, activePeople.length - 1);

  // Keep pickCount clamped between 1 and N - 1 whenever active count changes
  useEffect(() => {
    if (activePeople.length >= 2) {
      setPickCount((prev) => Math.min(Math.max(1, prev), activePeople.length - 1));
    } else {
      setPickCount(1);
    }
  }, [activePeople.length]);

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
          quality: 90,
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
        // Fallback to standard WebView file input if native camera plugin fails
      }
    }
    cameraInputRef.current?.click();
  };

  const handlePickFromGallery = async () => {
    soundEngine.unlock();
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapCamera.getPhoto({
          quality: 90,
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
    setWinnerIds([]);
    setHighlightedId(null);
    setErrorMessage(null);
    setPhase('home');
  };

  // Step 2: Scan image with offline MediaPipe AI
  const handleStartScan = async () => {
    if (!imageRef.current || !imageReady) return;
    soundEngine.unlock();
    soundEngine.playScanStart();
    setErrorMessage(null);
    setPhase('scanning');

    const minScanDelay = new Promise((resolve) => setTimeout(resolve, 900));

    try {
      const [detected] = await Promise.all([
        detectPeopleInImage(imageRef.current, sensitivity),
        minScanDelay,
      ]);
      setAiStatus('ready');
      setPeople(detected);
      const activeCount = detected.filter((p) => isPersonActive(p)).length;
      soundEngine.playDetectComplete(activeCount);
      setPhase('selecting');
    } catch {
      setErrorMessage(
        'Không thể phân tích ảnh lúc này. Hãy thử chọn lại ảnh khác.',
      );
      setPhase('loaded');
    }
  };

  const handleSensitivityChange = (nextSensitivity: number) => {
    setSensitivity(nextSensitivity);
    const thresholds = sensitivityToThresholds(nextSensitivity);
    setPeople((prev) =>
      prev.map((person) => ({
        ...person,
        passesFilter: evaluateFilterPass(person, thresholds),
      })),
    );
  };

  const handleTogglePerson = (id: string) => {
    soundEngine.unlock();
    setPeople((prev) =>
      prev.map((person) => {
        if (person.id !== id) return person;
        const currentlyActive = isPersonActive(person);
        const nextIncluded = !currentlyActive;
        soundEngine.playToggle(nextIncluded);
        return {
          ...person,
          manualIncluded: nextIncluded,
        };
      }),
    );
  };

  // Step 4: Animated Cartoon Roulette (2s fast + 1.5s decelerating = 3.5s)
  const startSpinAnimation = useCallback(() => {
    if (activePeople.length < 2) return;
    soundEngine.unlock();

    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
    }

    const candidates = activePeople.map((p) => p.id);
    const chosenWinners = pickRandomWinners(candidates, pickCount);

    setWinnerIds([]);
    setPhase('spinning');

    // Build hop schedule: ~2000ms fast hops (~90ms), then ~1500ms slowing down
    const hopIntervals: number[] = [];
    let fastElapsed = 0;
    while (fastElapsed < 2000) {
      const step = 88;
      hopIntervals.push(step);
      fastElapsed += step;
    }
    const slowSteps = [125, 165, 215, 280, 355, 440];
    hopIntervals.push(...slowSteps);

    const totalHops = hopIntervals.length;
    let stepIndex = 0;
    let cursorIdx = Math.floor(Math.random() * candidates.length);

    const runHop = () => {
      if (stepIndex >= totalHops) {
        // Reveal final winners!
        setHighlightedId(null);
        setWinnerIds(chosenWinners);
        setPhase('result');
        soundEngine.playWinnerFanfare();
        setConfettiTrigger((c) => c + 1);
        return;
      }

      // Advance cursor without landing on the exact same person twice in a row
      if (candidates.length > 1) {
        let nextIdx = Math.floor(Math.random() * candidates.length);
        if (nextIdx === cursorIdx) {
          nextIdx = (cursorIdx + 1) % candidates.length;
        }
        cursorIdx = nextIdx;
      }

      // On the final hop before reveal when picking 1 winner, ensure visual continuity onto the winner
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
  }, [activePeople, pickCount]);

  // Offline readiness badge label
  const offlineReady = swReady && aiStatus === 'ready';
  const statusBadge = (() => {
    if (aiStatus === 'error') {
      return {
        label: 'Lỗi nạp AI',
        tone: 'bg-rose-100 text-rose-900 border-slate-900',
        dot: 'bg-rose-500',
      };
    }
    if (offlineReady) {
      return {
        label: isOnline ? '🟢 Sẵn sàng Offline' : '🟢 Đang chạy Offline',
        tone: 'bg-emerald-100 text-emerald-950 border-slate-900',
        dot: null,
      };
    }
    return {
      label: '⏳ Đang nạp AI Offline...',
      tone: 'bg-amber-100 text-amber-950 border-slate-900',
      dot: null,
    };
  })();

  const thresholds = sensitivityToThresholds(sensitivity);

  return (
    <div className="comic-paper-bg min-h-dvh flex flex-col text-slate-900">
      <ComicConfetti triggerKey={confettiTrigger} />

      {/* Hidden File Inputs */}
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

      {/* Compact Sticky Top Header (< 15% mobile viewport cap) */}
      <header className="sticky top-0 z-40 border-b-[3px] border-slate-900 bg-[#FFFDF7]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:px-5">
          {/* Brand */}
          <button
            type="button"
            onClick={handleResetToHome}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer text-left"
          >
            <img
              src="/icon.svg"
              alt=""
              className="h-8 w-8 rounded-lg border-2 border-slate-900 shrink-0"
            />
            <span className="font-comic text-base sm:text-lg font-black tracking-tight text-slate-900">
              SnapPick Random
            </span>
          </button>

          {/* Right Controls: Offline Status + Sound + Install */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={aiStatus === 'error' ? initAI : undefined}
              title={
                offlineReady
                  ? 'Service Worker và Model AI đã lưu cục bộ trên máy'
                  : 'Đang chuẩn bị model AI offline'
              }
              className={`inline-flex items-center rounded-lg border-2 px-2 py-1 text-[11px] font-bold whitespace-nowrap ${statusBadge.tone} ${aiStatus === 'error' ? 'cursor-pointer' : 'cursor-default'}`}
            >
              {statusBadge.label}
            </button>

            <button
              type="button"
              onClick={toggleMute}
              className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-slate-900 bg-white text-slate-900 hover:bg-slate-50 cursor-pointer shrink-0"
              aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
              title={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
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
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5 sm:px-6 sm:py-8">
        {phase === 'home' ? (
          /* STEP 1: HOME SCREEN WITH 2 BIG CARTOON BUTTONS */
          <div className="my-auto flex flex-col items-center justify-center gap-6 py-4">
            <div className="w-full max-w-xl text-center">
              <h1 className="font-comic text-3xl sm:text-5xl font-black tracking-tight text-slate-900 [text-wrap:balance]">
                Chụp ảnh nhóm &amp; Quay số{' '}
                <span className="inline-block -rotate-1 rounded-xl border-[3px] border-slate-900 bg-[#FFD60A] px-2.5 py-0.5 shadow-[3px_3px_0_#111827]">
                  chọn người!
                </span>
              </h1>
              <p className="mx-auto mt-3 max-w-md text-sm sm:text-base font-medium text-slate-700 leading-relaxed">
                AI tự động nhận diện người trong ảnh, lọc người đứng xa và quay
                số cực vui — chạy 100% ngay trên thiết bị, không cần Internet.
              </p>
            </div>

            {/* 2 Primary Cartoon Action Buttons */}
            <div className="grid w-full max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void handleCapturePhoto()}
                className="comic-btn group flex min-h-[112px] sm:min-h-[140px] flex-col items-center justify-center gap-2.5 rounded-3xl bg-[#FF5A36] p-6 text-white cursor-pointer"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-slate-900 bg-[#FFD60A] text-slate-900 shadow-[3px_3px_0_#111827] transition-transform group-hover:scale-105">
                  <Camera className="h-7 w-7" strokeWidth={2.5} />
                </span>
                <span className="font-comic text-xl font-black tracking-tight">
                  📸 Chụp ảnh
                </span>
                <span className="text-xs font-semibold text-white/90">
                  Mở camera sau trên điện thoại
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handlePickFromGallery()}
                className="comic-btn group flex min-h-[112px] sm:min-h-[140px] flex-col items-center justify-center gap-2.5 rounded-3xl bg-[#FFD60A] p-6 text-slate-900 cursor-pointer"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl border-[3px] border-slate-900 bg-white text-slate-900 shadow-[3px_3px_0_#111827] transition-transform group-hover:scale-105">
                  <ImageIcon className="h-7 w-7" strokeWidth={2.5} />
                </span>
                <span className="font-comic text-xl font-black tracking-tight">
                  🖼️ Chọn từ thư viện
                </span>
                <span className="text-xs font-semibold text-slate-800">
                  Chọn ảnh nhóm có sẵn
                </span>
              </button>
            </div>

            {/* Quick Sample Photo Option */}
            <div className="flex flex-col items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-900 shadow-[2px_2px_0_#111827] hover:bg-slate-50 active:translate-x-[1px] active:translate-y-[1px] cursor-pointer"
              >
                <Sparkles className="h-4 w-4 text-[#FF5A36]" strokeWidth={2.5} />
                <span>Thử nhanh với ảnh nhóm mẫu</span>
              </button>
            </div>
          </div>
        ) : (
          /* ACTIVE WORKSPACE (Responsive: Stacked on Mobile, 2-Column on Desktop) */
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* Photo Stage Column */}
            <div className="lg:col-span-7">
              {imageUrl && (
                <PhotoStage
                  imageUrl={imageUrl}
                  imageRef={imageRef}
                  phase={phase}
                  people={people}
                  highlightedId={highlightedId}
                  winnerIds={winnerIds}
                  pickCount={pickCount}
                  onImageLoad={() => setImageReady(true)}
                  onTogglePerson={handleTogglePerson}
                  onChangePhoto={handleResetToHome}
                />
              )}

              {errorMessage && (
                <div className="mt-3 flex items-center gap-2.5 rounded-2xl border-[3px] border-slate-900 bg-rose-100 p-3.5 text-sm font-bold text-rose-950 shadow-[3px_3px_0_#111827]">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}
            </div>

            {/* Controls Column */}
            <div className="flex flex-col gap-4 lg:col-span-5">
              {/* Phase: LOADED (Step 1.5 -> Press "🎲 Random" to scan) */}
              {phase === 'loaded' && (
                <div className="comic-card rounded-3xl bg-white p-5">
                  <h2 className="font-comic text-xl font-black text-slate-900">
                    Ảnh đã sẵn sàng!
                  </h2>
                  <p className="mt-1.5 text-sm font-medium text-slate-600 leading-relaxed">
                    Nhấn nút bên dưới để AI tự động quét, nhận diện từng người
                    và lọc bỏ người đứng xa ở hậu cảnh.
                  </p>
                  <button
                    type="button"
                    disabled={!imageReady}
                    onClick={() => void handleStartScan()}
                    className="comic-btn mt-5 flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#FF5A36] px-6 py-3.5 font-comic text-lg font-black text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Dices className="h-6 w-6" strokeWidth={2.5} />
                    <span>🎲 Random</span>
                  </button>
                </div>
              )}

              {/* Phase: SCANNING */}
              {phase === 'scanning' && (
                <div className="comic-card rounded-3xl bg-[#FFD60A] p-5">
                  <h2 className="font-comic text-xl font-black text-slate-900">
                    Đang phân tích ảnh...
                  </h2>
                  <p className="mt-1.5 text-sm font-semibold text-slate-900/85">
                    Model AI cục bộ đang khoanh vùng mọi người và tính toán
                    khoảng cách khung hình.
                  </p>
                </div>
              )}

              {/* Phase: SELECTING (Steps 2 & 3: Adjust filter + tap boxes + pick count + launch) */}
              {phase === 'selecting' && (
                <>
                  {/* Detection Summary & Distance Sensitivity */}
                  <div className="comic-card rounded-3xl bg-white p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-slate-900 bg-[#10B981] text-white">
                          <Users className="h-5 w-5" strokeWidth={2.5} />
                        </span>
                        <div>
                          <p className="font-comic text-base sm:text-lg font-black text-slate-900 tabular-nums">
                            Đã chọn {activePeople.length} người trong khu vực
                          </p>
                          <p className="text-xs font-medium text-slate-600">
                            {filteredOutCount > 0
                              ? `Đã lọc ${filteredOutCount} người ở xa · Chạm vào khung trên ảnh để bật/tắt`
                              : 'Chạm trực tiếp vào từng khung người trên ảnh để bật/tắt'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Distance Sensitivity Slider */}
                    <div className="mt-4 rounded-2xl border-2 border-slate-900 bg-[#FFFDF7] p-3.5">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                        <span className="inline-flex items-center gap-1.5">
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          Độ nhạy lọc khoảng cách
                        </span>
                        <span className="tabular-nums text-slate-600">
                          Cao ≥ {Math.round(thresholds.minHeightRatio * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={sensitivity}
                        onChange={(e) =>
                          handleSensitivityChange(Number(e.target.value))
                        }
                        className="mt-2.5 h-2.5 w-full cursor-pointer accent-[#FF5A36]"
                        aria-label="Độ nhạy lọc khoảng cách"
                      />
                      <div className="mt-1 flex justify-between text-[11px] font-semibold text-slate-500">
                        <span>Lấy cả người xa</span>
                        <span>Chỉ người gần</span>
                      </div>
                    </div>
                  </div>

                  {/* Pick Count & Launch CTA */}
                  {activePeople.length >= 2 ? (
                    <div className="comic-card rounded-3xl bg-white p-5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-comic text-base font-black text-slate-900">
                          Số người muốn Random
                        </span>
                        <span className="text-xs font-bold text-slate-500 tabular-nums">
                          Tối đa {maxPick} người
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        {/* Quick pick buttons: 1, 2, 3 */}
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
                                  'comic-btn-sm min-h-[44px] min-w-[48px] rounded-xl px-3.5 font-comic text-base font-black tabular-nums cursor-pointer disabled:cursor-not-allowed disabled:opacity-40',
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

                        {/* Minus / Value / Plus Stepper */}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={pickCount <= 1}
                            onClick={() => {
                              soundEngine.unlock();
                              soundEngine.playToggle(false);
                              setPickCount((c) => Math.max(1, c - 1));
                            }}
                            aria-label="Giảm số người"
                            className="comic-btn-sm flex h-11 w-11 items-center justify-center rounded-xl bg-white text-slate-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Minus className="h-5 w-5" strokeWidth={2.5} />
                          </button>

                          <span className="min-w-[36px] text-center font-comic text-xl font-black text-slate-900 tabular-nums">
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
                            aria-label="Tăng số người"
                            className="comic-btn-sm flex h-11 w-11 items-center justify-center rounded-xl bg-white text-slate-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Plus className="h-5 w-5" strokeWidth={2.5} />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={startSpinAnimation}
                        className="comic-btn mt-5 flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#FF5A36] px-6 py-3.5 font-comic text-lg font-black text-white cursor-pointer"
                      >
                        <Rocket className="h-6 w-6" strokeWidth={2.5} />
                        <span>🚀 Bắt đầu Random!</span>
                      </button>
                    </div>
                  ) : (
                    <div className="comic-card rounded-3xl bg-amber-100 p-5 text-slate-900">
                      <p className="font-comic text-base font-black">
                        {people.length === 0
                          ? 'Không tìm thấy ai trong ảnh'
                          : 'Cần ít nhất 2 người để Random'}
                      </p>
                      <p className="mt-1 text-sm font-medium text-slate-800">
                        {people.length === 0
                          ? 'Hãy thử chọn ảnh khác rõ mặt/dáng người hơn nhé.'
                          : 'Kéo thanh lọc khoảng cách sang trái hoặc chạm vào người đang bị mờ trên ảnh để thêm vào danh sách.'}
                      </p>
                      <button
                        type="button"
                        onClick={handleResetToHome}
                        className="comic-btn mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-extrabold text-slate-900 cursor-pointer"
                      >
                        <Camera className="h-4 w-4" strokeWidth={2.5} />
                        <span>Chọn ảnh khác</span>
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Phase: SPINNING */}
              {phase === 'spinning' && (
                <div className="comic-card rounded-3xl bg-[#FFD60A] p-5 text-center">
                  <p className="font-comic text-2xl font-black text-slate-900">
                    Đang quay chọn {pickCount} người...
                  </p>
                  <p className="mt-1.5 text-sm font-bold text-slate-900/80">
                    Ai sẽ là người may mắn đây?!
                  </p>
                </div>
              )}

              {/* Phase: RESULT */}
              {phase === 'result' && (
                <div className="comic-card rounded-3xl bg-white p-5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-slate-900 bg-[#FFD60A] text-slate-900">
                      <CheckCircle2 className="h-6 w-6" strokeWidth={2.5} />
                    </span>
                    <div>
                      <h2 className="font-comic text-xl font-black text-slate-900">
                        Chốt kết quả!
                      </h2>
                      <p className="text-xs font-semibold text-slate-600 tabular-nums">
                        Đã chọn ngẫu nhiên {winnerIds.length} /{' '}
                        {activePeople.length} người tham gia
                      </p>
                    </div>
                  </div>

                  {/* Winner Summary List */}
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    {winnerIds.map((wId, idx) => {
                      const person = people.find((p) => p.id === wId);
                      if (!person) return null;
                      return (
                        <span
                          key={wId}
                          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-[#FF5A36] px-3 py-1.5 font-comic text-sm font-black text-white shadow-[2px_2px_0_#111827] tabular-nums"
                        >
                          <span>
                            {winnerIds.length === 1
                              ? `🎯 Người #${person.order}`
                              : `🎯 Hạng #${idx + 1} · Người #${person.order}`}
                          </span>
                        </span>
                      );
                    })}
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={startSpinAnimation}
                      className="comic-btn flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] px-4 py-3 font-comic text-base font-black text-slate-900 cursor-pointer"
                    >
                      <RotateCcw className="h-5 w-5" strokeWidth={2.5} />
                      <span>🔄 Random lại</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleResetToHome}
                      className="comic-btn flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 font-comic text-base font-black text-slate-900 cursor-pointer"
                    >
                      <Camera className="h-5 w-5" strokeWidth={2.5} />
                      <span>📷 Ảnh mới</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setWinnerIds([]);
                      setPhase('selecting');
                    }}
                    className="mt-3 w-full py-2 text-center text-xs font-bold text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline cursor-pointer"
                  >
                    Chỉnh lại danh sách người hoặc số lượng chọn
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
