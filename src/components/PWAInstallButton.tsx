import React, {useState} from 'react';
import {Download, Share, PlusSquare, X} from 'lucide-react';

interface PWAInstallButtonProps {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstall: () => Promise<boolean>;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  isInstallable,
  isInstalled,
  isIOS,
  onInstall,
}) => {
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void onInstall()}
        className="comic-btn-sm inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FFD60A] px-3 py-1.5 text-xs font-bold text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        aria-label="Cài đặt ứng dụng về màn hình chính"
      >
        <Download className="h-4 w-4 shrink-0" strokeWidth={2.5} />
        <span>Cài App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="comic-btn-sm inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FFD60A] px-3 py-1.5 text-xs font-bold text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          aria-label="Hướng dẫn cài đặt trên iPhone hoặc iPad"
        >
          <Download className="h-4 w-4 shrink-0" strokeWidth={2.5} />
          <span>Cài App</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="comic-card w-full max-w-sm rounded-3xl bg-[#FFFDF7] p-5 text-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-comic text-lg font-extrabold text-slate-900">
                  Cài SnapPick lên iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-slate-900 bg-white text-slate-900"
                  aria-label="Đóng hướng dẫn"
                >
                  <X className="h-4 w-4" strokeWidth={2.5} />
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-700 leading-relaxed">
                Cài ra màn hình chính để mở app tức thì và dùng AI 100% không
                cần mạng:
              </p>
              <ol className="mt-4 space-y-3 text-sm font-medium text-slate-900">
                <li className="flex items-center gap-3 rounded-xl border-2 border-slate-900 bg-white p-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFD60A] font-bold border-2 border-slate-900">
                    1
                  </span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    Nhấn nút <Share className="inline h-4 w-4 text-sky-600" />{' '}
                    <strong>Chia sẻ (Share)</strong> ở thanh Safari.
                  </span>
                </li>
                <li className="flex items-center gap-3 rounded-xl border-2 border-slate-900 bg-white p-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#10B981] text-white font-bold border-2 border-slate-900">
                    2
                  </span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    Cuộn xuống và chọn{' '}
                    <PlusSquare className="inline h-4 w-4 text-slate-800" />{' '}
                    <strong>Thêm vào MH chính</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="comic-btn mt-5 w-full rounded-2xl bg-[#FF5A36] py-3 text-sm font-extrabold text-white cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
