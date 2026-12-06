import React from 'react';
import {RefreshCw, Zap} from 'lucide-react';
import {DetectedPerson, isPersonActive} from '../utils/personDetector';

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
  highlightedId: string | null;
  winnerIds: string[];
  pickCount: number;
  onImageLoad: () => void;
  onTogglePerson: (id: string) => void;
  onChangePhoto: () => void;
}

export const PhotoStage: React.FC<PhotoStageProps> = ({
  imageUrl,
  imageRef,
  phase,
  people,
  highlightedId,
  winnerIds,
  pickCount,
  onImageLoad,
  onTogglePerson,
  onChangePhoto,
}) => {
  const showBoxes =
    phase === 'selecting' || phase === 'spinning' || phase === 'result';

  const winnerOrderMap = new Map<string, number>();
  winnerIds.forEach((id, idx) => winnerOrderMap.set(id, idx + 1));

  return (
    <div className="comic-card relative flex w-full items-center justify-center overflow-hidden rounded-3xl bg-slate-900 p-2 sm:p-3">
      {/* Top-right compact Change Photo button */}
      {phase !== 'scanning' && phase !== 'spinning' && (
        <button
          type="button"
          onClick={onChangePhoto}
          className="comic-btn-sm absolute right-4 top-4 z-30 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#FFFDF7] px-3 py-1.5 text-xs font-extrabold text-slate-900 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.5} />
          <span>Đổi ảnh</span>
        </button>
      )}

      {/* Tight wrapper matching exact rendered image pixel dimensions for 100% accurate % boxes */}
      <div className="relative inline-block max-w-full overflow-hidden rounded-2xl">
        <img
          ref={imageRef}
          src={imageUrl}
          alt="Ảnh nhóm tham gia Random"
          onLoad={onImageLoad}
          className="block max-h-[56vh] lg:max-h-[68vh] w-auto max-w-full h-auto select-none"
          draggable={false}
        />

        {/* Radar Scan Animation Overlay */}
        {phase === 'scanning' && (
          <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden bg-slate-950/35">
            {/* Subtle comic radar grid */}
            <div
              className="absolute inset-0 opacity-30"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,214,10,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,214,10,0.45) 1px, transparent 1px)',
                backgroundSize: '28px 28px',
              }}
            />
            {/* Sweeping radar beam */}
            <div className="animate-radar-sweep absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-transparent via-[#FFD60A]/65 to-[#FFD60A]">
              <div className="absolute inset-x-0 bottom-0 h-1 bg-white shadow-[0_0_16px_#FFD60A]" />
            </div>
            {/* Center status callout */}
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <div className="comic-card rounded-2xl bg-[#FFD60A] px-4 py-2.5 text-center text-sm font-extrabold text-slate-900">
                Đang quét người trong ảnh...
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
                      rx="1.8"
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
              fill="rgba(15, 23, 42, 0.58)"
              mask="url(#snappick-winner-mask)"
            />
          </svg>
        )}

        {/* Person Bounding Boxes */}
        {showBoxes &&
          people.map((person) => {
            const active = isPersonActive(person);
            const isHighlighted =
              phase === 'spinning' && highlightedId === person.id;
            const winRank = winnerOrderMap.get(person.id);
            const isWinner = phase === 'result' && winRank !== undefined;

            // Hide excluded boxes during spinning/result so stage stays super clean
            if (!active && (phase === 'spinning' || phase === 'result')) {
              return null;
            }

            const badgeInsideTop = person.y < 0.1;

            return (
              <button
                key={person.id}
                type="button"
                disabled={phase !== 'selecting'}
                onClick={() => {
                  if (phase === 'selecting') {
                    onTogglePerson(person.id);
                  }
                }}
                aria-label={
                  active
                    ? `Người số ${person.order}, đang chọn. Chạm để bỏ qua.`
                    : `Người số ${person.order}, bị lọc. Chạm để thêm lại.`
                }
                style={{
                  left: `${person.x * 100}%`,
                  top: `${person.y * 100}%`,
                  width: `${person.width * 100}%`,
                  height: `${person.height * 100}%`,
                }}
                className={[
                  'absolute rounded-xl transition-transform duration-150 focus-visible:outline-none',
                  phase === 'selecting' ? 'cursor-pointer' : 'cursor-default',
                  // Selecting phase styles
                  phase === 'selecting' && active
                    ? 'z-20 border-[3px] border-slate-900 bg-transparent shadow-[3px_3px_0_#111827] ring-2 ring-[#FFFDF7] active:scale-95'
                    : '',
                  phase === 'selecting' && !active
                    ? 'z-10 border-[2.5px] border-dashed border-white/85 bg-slate-950/35 opacity-80 hover:opacity-100 active:scale-95'
                    : '',
                  // Spinning phase styles
                  phase === 'spinning' && !isHighlighted
                    ? 'z-10 border-[3px] border-slate-900 shadow-[3px_3px_0_#111827] ring-2 ring-white/80'
                    : '',
                  phase === 'spinning' && isHighlighted
                    ? 'z-30 scale-[1.05] border-[4px] border-[#FFD60A] ring-[3px] ring-slate-900 shadow-[0_0_24px_rgba(255,214,10,0.95),4px_4px_0_#111827]'
                    : '',
                  // Result phase styles
                  phase === 'result' && !isWinner
                    ? 'z-10 border-2 border-white/30 opacity-65'
                    : '',
                  phase === 'result' && isWinner
                    ? 'animate-winner-bounce z-30 border-[4px] border-[#FFD60A] ring-[3px] ring-slate-900 shadow-[0_0_28px_rgba(255,90,54,0.9),5px_5px_0_#111827]'
                    : '',
                ].join(' ')}
              >
                {/* Selecting phase index badge or filtered hint */}
                {phase === 'selecting' && active && (
                  <span className="absolute -left-1.5 -top-2.5 flex h-6 min-w-[24px] items-center justify-center rounded-lg border-2 border-slate-900 bg-[#FFD60A] px-1.5 text-[11px] font-black text-slate-900 shadow-[2px_2px_0_#111827] tabular-nums">
                    #{person.order}
                  </span>
                )}

                {phase === 'selecting' && !active && (
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 border-slate-900 bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-slate-900 whitespace-nowrap shadow-[2px_2px_0_#111827]">
                    {person.manualIncluded === false ? 'Đã bỏ' : 'Ở xa · +'}
                  </span>
                )}

                {/* Spinning phase bouncing comic cursor above highlighted person */}
                {phase === 'spinning' && isHighlighted && (
                  <div
                    className={[
                      'animate-pointer-hop pointer-events-none absolute left-1/2 z-40 flex items-center gap-1 rounded-xl border-2 border-slate-900 bg-[#FF5A36] px-2.5 py-1 text-xs font-black text-white whitespace-nowrap shadow-[2px_2px_0_#111827]',
                      badgeInsideTop ? 'top-1.5' : '-top-9',
                    ].join(' ')}
                  >
                    <Zap className="h-3.5 w-3.5 fill-[#FFD60A] text-[#FFD60A]" />
                    <span>CHỌN?</span>
                  </div>
                )}

                {/* Result phase winner badge */}
                {phase === 'result' && isWinner && (
                  <div
                    className={[
                      'pointer-events-none absolute left-1/2 z-40 -translate-x-1/2 rounded-xl border-[2.5px] border-slate-900 bg-[#FF5A36] px-2.5 py-1 text-xs sm:text-sm font-black text-white whitespace-nowrap shadow-[3px_3px_0_#111827]',
                      badgeInsideTop ? 'top-1.5' : '-top-10',
                    ].join(' ')}
                  >
                    {pickCount === 1 ? '🎯 DÍNH RỒI!' : `🎯 #${winRank}`}
                  </div>
                )}
              </button>
            );
          })}
      </div>
    </div>
  );
};
