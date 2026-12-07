import React, {useRef} from 'react';
import {RefreshCw, ScanFace, Target, X, Zap} from 'lucide-react';
import {DetectedPerson, ScanProgress} from '../utils/personDetector';

export type AppPhase =
  | 'home'
  | 'loaded'
  | 'scanning'
  | 'selecting'
  | 'spinning'
  | 'result';

interface PhotoStageProps {
  imageUrl: string;
  imageRef: React.RefObject<HTMLImageElement | null>;
  phase: AppPhase;
  people: DetectedPerson[];
  scanProgress: ScanProgress | null;
  highlightedId: string | null;
  winnerIds: string[];
  pickCount: number;
  onImageLoad: () => void;
  onRemovePerson: (id: string) => void;
  onAddManualPerson: (normX: number, normY: number) => void;
  onChangePhoto: () => void;
}

export const PhotoStage: React.FC<PhotoStageProps> = ({
  imageUrl,
  imageRef,
  phase,
  people,
  scanProgress,
  highlightedId,
  winnerIds,
  pickCount,
  onImageLoad,
  onRemovePerson,
  onAddManualPerson,
  onChangePhoto,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const showBoxes =
    phase === 'selecting' || phase === 'spinning' || phase === 'result';
  const denseCrowd = people.length > 14;

  const winnerOrderMap = new Map<string, number>();
  winnerIds.forEach((id, idx) => winnerOrderMap.set(id, idx + 1));

  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (phase !== 'selecting' || !wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onAddManualPerson(normX, normY);
  };

  return (
    <div className="comic-card relative flex w-full items-center justify-center overflow-hidden rounded-3xl bg-slate-900 p-1.5 sm:p-2.5">
      {/* Top-right compact Change Photo button */}
      {phase !== 'scanning' && phase !== 'spinning' && (
        <button
          type="button"
          onClick={onChangePhoto}
          className="comic-btn-sm absolute right-3 top-3 z-30 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#FFFDF7] px-2.5 py-1 text-xs font-extrabold text-slate-900 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
          <span>Đổi ảnh</span>
        </button>
      )}

      {/* Tight wrapper matching exact rendered image pixel dimensions for 100% accurate % boxes */}
      <div
        ref={wrapperRef}
        onClick={handleStageTap}
        className={[
          'relative inline-block max-w-full overflow-hidden rounded-2xl',
          phase === 'selecting' ? 'cursor-crosshair' : '',
        ].join(' ')}
      >
        <img
          ref={imageRef}
          src={imageUrl}
          alt="Ảnh nhóm"
          onLoad={onImageLoad}
          className="block max-h-[54dvh] lg:max-h-[68dvh] w-auto max-w-full h-auto select-none"
          draggable={false}
        />

        {/* Radar Scan Animation Overlay */}
        {phase === 'scanning' && (
          <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden bg-slate-950/40">
            <div
              className="absolute inset-0 opacity-30"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,214,10,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,214,10,0.45) 1px, transparent 1px)',
                backgroundSize: '28px 28px',
              }}
            />
            <div className="animate-radar-sweep absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-transparent via-[#FFD60A]/65 to-[#FFD60A]">
              <div className="absolute inset-x-0 bottom-0 h-1 bg-white shadow-[0_0_16px_#FFD60A]" />
            </div>
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <div className="comic-card flex items-center gap-2 rounded-2xl bg-[#FFD60A] px-3.5 py-2 text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums">
                <ScanFace className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                <span>
                  Đang quét {scanProgress ? `${scanProgress.percent}%` : '...'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Spotlight SVG Mask during Result phase — dims everything EXCEPT winners */}
        {phase === 'result' && winnerIds.length > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 z-10 h-full w-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <mask id="snappick-winner-mask">
                <rect x="0" y="0" width="100" height="100" fill="white" />
                {people
                  .filter((p) => winnerOrderMap.has(p.id))
                  .map((winner) => (
                    <rect
                      key={winner.id}
                      x={winner.x * 100}
                      y={winner.y * 100}
                      width={winner.width * 100}
                      height={winner.height * 100}
                      rx="1.6"
                      fill="black"
                    />
                  ))}
              </mask>
            </defs>
            <rect
              x="0"
              y="0"
              width="100"
              height="100"
              fill="rgba(15, 23, 42, 0.62)"
              mask="url(#snappick-winner-mask)"
            />
          </svg>
        )}

        {/* Person / Face Bounding Boxes */}
        {showBoxes &&
          people.map((person) => {
            const isHighlighted =
              phase === 'spinning' && highlightedId === person.id;
            const winRank = winnerOrderMap.get(person.id);
            const isWinner = phase === 'result' && winRank !== undefined;
            const badgeInsideTop = person.y < 0.1;

            return (
              <button
                key={person.id}
                type="button"
                disabled={phase !== 'selecting'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (phase === 'selecting') {
                    onRemovePerson(person.id);
                  }
                }}
                aria-label={`Người số ${person.order}. Chạm để xóa.`}
                style={{
                  left: `${person.x * 100}%`,
                  top: `${person.y * 100}%`,
                  width: `${person.width * 100}%`,
                  height: `${person.height * 100}%`,
                }}
                className={[
                  'group/box absolute rounded-lg transition-transform duration-150 focus-visible:outline-none',
                  phase === 'selecting' ? 'cursor-pointer' : 'cursor-default',
                  // Selecting phase styles
                  phase === 'selecting' && person.source === 'manual'
                    ? 'z-20 border-[2.5px] border-[#10B981] bg-[#10B981]/10 ring-1 ring-slate-900 active:scale-95'
                    : '',
                  phase === 'selecting' && person.source !== 'manual'
                    ? denseCrowd
                      ? 'z-20 border-2 border-[#FFD60A] bg-transparent ring-1 ring-slate-900 active:scale-95'
                      : 'z-20 border-[2.5px] border-slate-900 bg-transparent shadow-[2px_2px_0_#111827] ring-2 ring-[#FFFDF7] active:scale-95'
                    : '',
                  // Spinning phase styles
                  phase === 'spinning' && !isHighlighted
                    ? denseCrowd
                      ? 'z-10 border-2 border-white/75'
                      : 'z-10 border-[2.5px] border-slate-900 ring-1 ring-white/85'
                    : '',
                  phase === 'spinning' && isHighlighted
                    ? 'z-30 scale-[1.08] border-[3.5px] border-[#FFD60A] ring-2 ring-slate-900 shadow-[0_0_22px_rgba(255,214,10,0.95),3px_3px_0_#111827]'
                    : '',
                  // Result phase styles
                  phase === 'result' && !isWinner
                    ? 'z-10 border border-white/25 opacity-60'
                    : '',
                  phase === 'result' && isWinner
                    ? 'animate-winner-bounce z-30 border-[3.5px] border-[#FFD60A] ring-2 ring-slate-900 shadow-[0_0_26px_rgba(255,90,54,0.95),4px_4px_0_#111827]'
                    : '',
                ].join(' ')}
              >
                {/* Compact index tag in selecting mode */}
                {phase === 'selecting' && (
                  <span
                    className={[
                      'absolute flex items-center justify-center rounded-md border border-slate-900 font-black text-slate-900 tabular-nums',
                      person.source === 'manual'
                        ? 'bg-[#10B981] text-white'
                        : 'bg-[#FFD60A]',
                      denseCrowd
                        ? '-left-1 -top-2 h-4 min-w-[16px] px-1 text-[9px] leading-none'
                        : '-left-1.5 -top-2.5 h-5 min-w-[20px] px-1 text-[10px] shadow-[1px_1px_0_#111827]',
                    ].join(' ')}
                  >
                    {person.order}
                  </span>
                )}

                {/* Subtle delete hint on hover/desktop */}
                {phase === 'selecting' && !denseCrowd && (
                  <span className="pointer-events-none absolute -right-1.5 -top-2 hidden h-4 w-4 items-center justify-center rounded-full border border-slate-900 bg-[#FF5A36] text-white group-hover/box:flex">
                    <X className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}

                {/* Spinning phase bouncing comic cursor */}
                {phase === 'spinning' && isHighlighted && (
                  <div
                    className={[
                      'animate-pointer-hop pointer-events-none absolute left-1/2 z-40 flex items-center gap-1 rounded-xl border-2 border-slate-900 bg-[#FF5A36] px-2 py-0.5 text-[11px] font-black text-white whitespace-nowrap shadow-[2px_2px_0_#111827]',
                      badgeInsideTop ? 'top-1' : '-top-8',
                    ].join(' ')}
                  >
                    <Zap className="h-3 w-3 shrink-0 fill-[#FFD60A] text-[#FFD60A]" />
                    <span>#{person.order}</span>
                  </div>
                )}

                {/* Result phase winner badge */}
                {phase === 'result' && isWinner && (
                  <div
                    className={[
                      'pointer-events-none absolute left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl border-2 border-slate-900 bg-[#FF5A36] px-2 py-0.5 text-[11px] sm:text-xs font-black text-white whitespace-nowrap shadow-[2px_2px_0_#111827]',
                      badgeInsideTop ? 'top-1' : '-top-8',
                    ].join(' ')}
                  >
                    <Target className="h-3 w-3 shrink-0" strokeWidth={2.5} />
                    <span>
                      {pickCount === 1 ? 'Trúng rồi' : `#${winRank}`}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
      </div>
    </div>
  );
};
