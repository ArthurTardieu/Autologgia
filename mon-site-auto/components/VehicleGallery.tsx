"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import VehicleImage from "@/components/VehicleImage";
import { nextPlayableIndex, type ImageOutcome } from "@/lib/image-sequence";

const AUTOPLAY_MS = 4000;
const PRELOAD_DELAY_MS = 300;
const MOBILE_THUMB_COUNT = 4;
const DESKTOP_THUMB_COUNT = 6;
const THUMB_DRAG_INTENT_PX = 6;

export type GalleryImage = { src: string; alt: string };

function getThumbnailStart(index: number, visibleCount: number, total: number) {
  return Math.min(Math.max(index - (visibleCount - 1), 0), Math.max(total - visibleCount, 0));
}

export default function VehicleGallery({ images }: { images: GalleryImage[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [timerKey, setTimerKey] = useState(0);
  const [mainTouchStartX, setMainTouchStartX] = useState<number | null>(null);
  const [mobileThumbStart, setMobileThumbStart] = useState(0);
  const [desktopThumbStart, setDesktopThumbStart] = useState(0);
  const [showAllImages, setShowAllImages] = useState(false);
  const [isRailInteracting, setIsRailInteracting] = useState(false);
  // Image réellement affichée : rejoint `activeIndex` dès que celle-ci est chargée.
  const [shownIndex, setShownIndex] = useState(0);
  // Images déjà demandées : l'active et ses voisines, puis celles déjà vues.
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => new Set([0]));
  const [outcomes, setOutcomes] = useState<Record<string, ImageOutcome>>({});
  const [elapsedKey, setElapsedKey] = useState<string | null>(null);

  const total = images?.length ?? 0;
  const sources = useMemo(() => (images ?? []).map((image) => image.src), [images]);
  const nextIndex = nextPlayableIndex(activeIndex, sources, outcomes);
  const activeSettled = outcomes[sources[activeIndex]] !== undefined;

  const handleSettled = useCallback((src: string, outcome: ImageOutcome) => {
    setOutcomes((current) => (current[src] === outcome ? current : { ...current, [src]: outcome }));
  }, []);

  // Précharge les voisines une fois l'image active arrivée : flèches, balayage et
  // défilement automatique restent immédiats sans demander toute la galerie d'un coup.
  useEffect(() => {
    if (total <= 1 || !activeSettled) return;
    const timer = window.setTimeout(() => {
      const wanted = [activeIndex, nextIndex, (activeIndex - 1 + total) % total];
      setMounted((current) =>
        wanted.every((index) => current.has(index)) ? current : new Set([...current, ...wanted]),
      );
    }, PRELOAD_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [activeIndex, activeSettled, nextIndex, total]);

  // Autoplay — redémarre proprement à chaque interaction manuelle (timerKey)
  // ou changement de hover
  const isPlaying = total > 1 && !isHovered && !isRailInteracting && !showAllImages;
  const slideKey = `${activeIndex}:${timerKey}`;
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setTimeout(() => setElapsedKey(slideKey), AUTOPLAY_MS);
    return () => {
      window.clearTimeout(timer);
      setElapsedKey(null);
    };
  }, [isPlaying, slideKey]);

  // Avance une fois la durée écoulée ET l'image suivante chargée.
  if (
    isPlaying &&
    elapsedKey === slideKey &&
    nextIndex !== activeIndex &&
    outcomes[sources[nextIndex]] === "loaded"
  ) {
    setElapsedKey(null);
    setActiveIndex(nextIndex);
    setMobileThumbStart(getThumbnailStart(nextIndex, MOBILE_THUMB_COUNT, total));
    setDesktopThumbStart(getThumbnailStart(nextIndex, DESKTOP_THUMB_COUNT, total));
  }

  const [previousImages, setPreviousImages] = useState(images);
  if (previousImages !== images) {
    setPreviousImages(images);
    setActiveIndex(0);
    setMobileThumbStart(0);
    setDesktopThumbStart(0);
    setShowAllImages(false);
    setShownIndex(0);
    setMounted(new Set([0]));
    setElapsedKey(null);
  } else if (shownIndex !== activeIndex && activeSettled) {
    setShownIndex(activeIndex);
  }

  if (total === 0) return null;

  // Navigation manuelle : reset le timer à 0
  const navigate = (newIndex: number) => {
    setActiveIndex(newIndex);
    setMobileThumbStart(getThumbnailStart(newIndex, MOBILE_THUMB_COUNT, total));
    setDesktopThumbStart(getThumbnailStart(newIndex, DESKTOP_THUMB_COUNT, total));
    setTimerKey((k) => k + 1);
  };

  const goPrev = () => navigate((activeIndex - 1 + total) % total);
  const goNext = () => navigate((activeIndex + 1) % total);

  const handleMainTouchEnd = (x: number) => {
    if (mainTouchStartX === null) return;
    const diff = mainTouchStartX - x;
    setMainTouchStartX(null);
    if (Math.abs(diff) < 40) return;
    if (diff > 0) goNext();
    else goPrev();
  };

  return (
    <div className="space-y-3">
      {/* ── Image principale ── */}
      <div
        className="relative h-[260px] w-full overflow-hidden rounded-2xl bg-navy-mid sm:h-[380px] md:h-[480px]"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onTouchStart={(event) => setMainTouchStartX(event.touches[0]?.clientX ?? null)}
        onTouchEnd={(event) => handleMainTouchEnd(event.changedTouches[0]?.clientX ?? 0)}
      >
        {images.map((image, i) =>
          i === activeIndex || mounted.has(i) ? (
            <VehicleImage
              key={`${image.src}-${i}`}
              src={image.src}
              onSettled={handleSettled}
              alt={image.alt}
              fill
              className={`object-cover transition-opacity duration-700 ease-in-out ${
                i === shownIndex ? "opacity-100" : "opacity-0"
              }`}
              priority={i === 0}
              sizes="(max-width: 1024px) 100vw, 60vw"
            />
          ) : null,
        )}

        {/* Flèches */}
        {total > 1 && (
          <>
            <button
              onClick={goPrev}
              aria-label="Image précédente"
              className="absolute left-3 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition hover:bg-[#C9A84C]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A84C]"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <button
              onClick={goNext}
              aria-label="Image suivante"
              className="absolute right-3 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition hover:bg-[#C9A84C]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A84C]"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </>
        )}

        {/* Compteur d'images (toujours visible si > 1) */}
        {total > 1 && (
          <div className="absolute bottom-3 right-3 rounded-full bg-black/50 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm">
            {activeIndex + 1} / {total}
          </div>
        )}

        {/* Indicateurs dots (jusqu'à 8 images) */}
        {total > 1 && total <= 8 && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
            {images.map((_, i) => (
              <button
                key={i}
                onClick={() => navigate(i)}
                aria-label={`Aller à l'image ${i + 1}`}
                className={`h-1.5 rounded-full transition-all duration-300 focus-visible:outline-none ${
                  i === activeIndex
                    ? "w-6 bg-[#C9A84C]"
                    : "w-1.5 bg-white/50 hover:bg-white/80"
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* ── Miniatures ── */}
      {total > 1 && (
        <>
          <div className="space-y-2 md:hidden">
            <ThumbnailRail
              images={images}
              activeIndex={activeIndex}
              startIndex={mobileThumbStart}
              visibleCount={MOBILE_THUMB_COUNT}
              onNavigate={navigate}
              onStartIndexChange={setMobileThumbStart}
              onInteractionStart={() => setIsRailInteracting(true)}
              onInteractionEnd={() => setIsRailInteracting(false)}
            />
            {total > MOBILE_THUMB_COUNT && (
              <ViewAllButton onClick={() => setShowAllImages(true)} />
            )}
          </div>

          <div className="hidden space-y-2 md:block">
            <ThumbnailRail
              images={images}
              activeIndex={activeIndex}
              startIndex={desktopThumbStart}
              visibleCount={DESKTOP_THUMB_COUNT}
              onNavigate={navigate}
              onStartIndexChange={setDesktopThumbStart}
              onInteractionStart={() => setIsRailInteracting(true)}
              onInteractionEnd={() => setIsRailInteracting(false)}
            />
            {total > DESKTOP_THUMB_COUNT && (
              <ViewAllButton onClick={() => setShowAllImages(true)} />
            )}
          </div>
        </>
      )}

      {showAllImages && (
        <AllImagesOverlay
          images={images}
          activeIndex={activeIndex}
          onClose={() => setShowAllImages(false)}
          onSelect={(index) => {
            navigate(index);
            setShowAllImages(false);
          }}
        />
      )}
    </div>
  );
}

function ViewAllButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex rounded-full bg-navy px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-navy-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A84C]"
    >
      Voir toutes les images
    </button>
  );
}

function AllImagesOverlay({
  images,
  activeIndex,
  onClose,
  onSelect,
}: {
  images: GalleryImage[];
  activeIndex: number;
  onClose: () => void;
  onSelect: (index: number) => void;
}) {
  return (
    <div className="fixed inset-0 z-[80] bg-navy/95 px-4 py-5 text-white backdrop-blur-md md:px-8 md:py-8">
      <div className="mx-auto flex h-full max-w-6xl flex-col">
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.35em] text-[#C9A84C]">
              Galerie
            </p>
            <h2 className="mt-1 font-heading text-3xl font-light">
              Toutes les images
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Fermer la galerie"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-gray-300 transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A84C]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-3 pb-3 sm:grid-cols-3 lg:grid-cols-4">
            {images.map((image, index) => (
              <button
                key={`${image.src}-full-${index}`}
                onClick={() => onSelect(index)}
                aria-label={`Afficher l'image ${index + 1}`}
                className={`group relative aspect-[4/3] overflow-hidden rounded-xl border-2 bg-navy-mid transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A84C] ${
                  index === activeIndex
                    ? "border-[#C9A84C]"
                    : "border-white/10 hover:border-white/30"
                }`}
              >
                <VehicleImage
                  src={image.src}
                  alt={image.alt}
                  fill
                  className="object-cover transition duration-500 group-hover:scale-105"
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                />
                <span className="absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-1 text-xs font-medium backdrop-blur-sm">
                  {index + 1}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ThumbnailRail({
  images,
  activeIndex,
  startIndex,
  visibleCount,
  onNavigate,
  onStartIndexChange,
  onInteractionStart,
  onInteractionEnd,
  className = "",
}: {
  images: GalleryImage[];
  activeIndex: number;
  startIndex: number;
  visibleCount: number;
  onNavigate: (index: number) => void;
  onStartIndexChange?: (index: number) => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartXRef = useRef<number | null>(null);
  const didDragRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const gapPx = 8;
  const itemBasis = `calc((100% - ${(visibleCount - 1) * gapPx}px) / ${visibleCount})`;
  const maxStartIndex = Math.max(images.length - visibleCount, 0);
  const itemWidth = containerWidth > 0
    ? (containerWidth - (visibleCount - 1) * gapPx) / visibleCount
    : 0;
  const itemStep = itemWidth + gapPx;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateWidth = () => setContainerWidth(container.clientWidth);
    updateWidth();

    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const clampStartIndex = (index: number) => Math.min(Math.max(index, 0), maxStartIndex);

  const pauseRailAutoplay = () => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    onInteractionStart?.();
  };

  const resumeRailAutoplay = (delay = 1200) => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      onInteractionEnd?.();
      resumeTimerRef.current = null;
    }, delay);
  };

  const finishDrag = (event?: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== null && event?.currentTarget.hasPointerCapture(activePointerIdRef.current)) {
      event.currentTarget.releasePointerCapture(activePointerIdRef.current);
    }

    if (dragStartXRef.current === null || !onStartIndexChange) {
      activePointerIdRef.current = null;
      return;
    }

    const movedSlots = itemStep > 0
      ? (Math.abs(dragOffset) > 18 ? Math.sign(-dragOffset) * Math.max(1, Math.round(Math.abs(dragOffset) / itemStep)) : 0)
      : 0;
    const nextStart = itemStep > 0
      ? clampStartIndex(startIndex + movedSlots)
      : startIndex;

    if (didDragRef.current) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }

    onStartIndexChange(nextStart);
    dragStartXRef.current = null;
    didDragRef.current = false;
    activePointerIdRef.current = null;
    setDragOffset(0);
    setIsDragging(false);
    resumeRailAutoplay();
  };

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`overflow-hidden select-none ${className}`}
      onMouseEnter={pauseRailAutoplay}
      onMouseLeave={() => {
        if (!isDragging) resumeRailAutoplay(600);
      }}
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (!onStartIndexChange || maxStartIndex === 0) return;
        pauseRailAutoplay();
        dragStartXRef.current = event.clientX;
        activePointerIdRef.current = event.pointerId;
        didDragRef.current = false;
      }}
      onPointerMove={(event) => {
        if (dragStartXRef.current === null || activePointerIdRef.current !== event.pointerId) return;
        const nextOffset = event.clientX - dragStartXRef.current;

        if (!didDragRef.current && Math.abs(nextOffset) < THUMB_DRAG_INTENT_PX) return;

        if (!didDragRef.current) {
          didDragRef.current = true;
          setIsDragging(true);
          event.currentTarget.setPointerCapture(event.pointerId);
        }

        event.preventDefault();
        const minOffset = -maxStartIndex * itemStep - -startIndex * itemStep;
        const maxOffset = startIndex * itemStep;
        setDragOffset(Math.min(Math.max(nextOffset, minOffset), maxOffset));
      }}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      <div
        className={`flex gap-2 ${isDragging ? "cursor-grabbing" : "cursor-grab"} ${
          isDragging ? "" : "transition-transform duration-500 ease-out"
        }`}
        style={{
          transform: itemStep > 0
            ? `translateX(${-startIndex * itemStep + dragOffset}px)`
            : `translateX(calc(-${startIndex} * (${itemBasis} + ${gapPx}px)))`,
          touchAction: "pan-y",
        }}
      >
        {images.map((image, i) => (
          <button
            key={`${image.src}-${i}`}
            onClick={() => {
              if (suppressClickRef.current) return;
              onNavigate(i);
            }}
            type="button"
            aria-label={`Voir l'image ${i + 1}`}
            className={`relative h-14 shrink-0 overflow-hidden rounded-xl border-2 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A84C] sm:h-20 ${
              i === activeIndex
                ? "border-[#C9A84C] opacity-100 shadow-[0_0_0_1px_#C9A84C]"
                : "border-transparent opacity-50 hover:opacity-80"
            }`}
            style={{ flexBasis: itemBasis }}
          >
            <VehicleImage
              src={image.src}
              alt={image.alt}
              fill
              draggable={false}
              className="object-cover"
              sizes="120px"
            />
          </button>
        ))}
      </div>
    </div>
  );
}
