"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import VehicleImage from "@/components/VehicleImage";
import { nextPlayableIndex, type ImageOutcome } from "@/lib/image-sequence";
import { useMediaQuery } from "@/lib/use-media-query";
import type { Car } from "@/lib/types";
import { formatCarPrice, formatMileage, formatPower } from "@/lib/format";
import { getVehicleStatusInfo } from "@/lib/vehicle-status";
import { getVehicleImageAlt, getVehicleImageUrl } from "@/lib/vehicle-images";

const ROTATE_MS = 2500;
// Une carte seulement survolée pendant un défilement rapide ne demande rien de
// plus que sa première photo ; il reste ensuite ~1,7 s pour charger la suivante.
const PRELOAD_DELAY_MS = 800;

interface Props {
  car: Car;
  isFavorite: boolean;
  onToggleFavorite: (slug: string) => void;
  priority?: boolean;
  imageSizes?: string;
}

export default function VehicleCard({ car, isFavorite, onToggleFavorite, priority = false, imageSizes = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" }: Props) {
  const images = useMemo(
    () =>
      (car.images ?? []).map((image) => ({
        src: getVehicleImageUrl(image, 800, 600),
        alt: getVehicleImageAlt(image, car.name),
      })),
    [car.images, car.name]
  );

  const isMobile = useMediaQuery("(max-width: 767px) and (prefers-reduced-motion: no-preference)");
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const [inViewport, setInViewport] = useState(false);
  // Images montées : la première, puis une de plus à la fois, juste avant son tour.
  const [mountedCount, setMountedCount] = useState(1);
  const [outcomes, setOutcomes] = useState<Record<string, ImageOutcome>>({});
  // Index de l'image dont la durée d'affichage est écoulée.
  const [elapsedIndex, setElapsedIndex] = useState<number | null>(null);
  const statusInfo = getVehicleStatusInfo(car.status);
  const hasMultipleImages = images.length > 1;
  const formattedPrice = formatCarPrice(car.numericPrice, car.price);
  const formattedMileage = formatMileage(car.mileage);
  const formattedPower = formatPower(car.power);

  useEffect(() => {
    const element = cardRef.current;
    if (!isMobile || !element) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setInViewport(true), 0);
      return () => window.clearTimeout(timer);
    }
    // Reste branché : une carte sortie de l'écran arrête de défiler et de charger.
    const observer = new IntersectionObserver((entries) => {
      setInViewport(entries[entries.length - 1].isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [isMobile]);

  function markVehicleNavigation() {
    try {
      sessionStorage.setItem("autologgia-returning-from-vehicle", "1");
    } catch {}
  }

  // Reset during render when the input changes, before painting stale media.
  const identity = `${car.slug}:${images.length}`;
  const [previousIdentity, setPreviousIdentity] = useState(identity);
  if (previousIdentity !== identity) {
    setPreviousIdentity(identity);
    setCurrentImageIndex(0);
    setMountedCount(1);
    setElapsedIndex(null);
  }

  const handleSettled = useCallback((src: string, outcome: ImageOutcome) => {
    setOutcomes((current) => (current[src] === outcome ? current : { ...current, [src]: outcome }));
  }, []);

  // Rotation automatique mobile — 2 500 ms, transition identique à VehicleGallery.
  // L'image suivante n'est demandée que carte visible et image courante arrivée,
  // et n'est affichée qu'une fois chargée : jamais de cadre vide.
  const sources = useMemo(() => images.map((image) => image.src), [images]);
  const isRotating = isMobile && hasMultipleImages && inViewport;
  const nextIndex = nextPlayableIndex(currentImageIndex, sources, outcomes);
  const currentSettled = outcomes[sources[currentImageIndex]] !== undefined;

  useEffect(() => {
    if (!isRotating || !currentSettled) return;
    const timer = window.setTimeout(
      () => setMountedCount((count) => Math.max(count, nextIndex + 1)),
      PRELOAD_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [currentSettled, isRotating, nextIndex]);

  useEffect(() => {
    if (!isRotating) return;
    const timer = window.setTimeout(() => setElapsedIndex(currentImageIndex), ROTATE_MS);
    return () => window.clearTimeout(timer);
  }, [currentImageIndex, isRotating]);

  if (
    isRotating &&
    elapsedIndex === currentImageIndex &&
    nextIndex !== currentImageIndex &&
    outcomes[sources[nextIndex]] === "loaded"
  ) {
    setElapsedIndex(null);
    setCurrentImageIndex(nextIndex);
  }

  return (
    <div ref={cardRef} className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/5 bg-navy-light transition-all duration-500 hover:-translate-y-1.5 hover:border-[#C9A84C]/30 hover:shadow-[0_16px_48px_rgba(201,168,76,0.12)]">

      {/* ── Image ── */}
      <div className="relative h-56 overflow-hidden bg-navy-mid">
        {images.length > 0 ? (
          isMobile && hasMultipleImages ? (
            // Mobile : images empilées au fil de la rotation, pur cross-fade opacity — identique à VehicleGallery
            images.slice(0, mountedCount).map((image, index) => (
              <VehicleImage
                key={`${image.src}-${index}`}
                src={image.src}
                onSettled={handleSettled}
                alt={image.alt}
                fill
                className={`object-cover transition-opacity duration-700 ease-in-out ${
                  index === currentImageIndex ? "opacity-100" : "opacity-0"
                }`}
                sizes={imageSizes}
                priority={index === 0 && priority}
              />
            ))
          ) : (
            // Desktop : image statique avec hover scale
            <VehicleImage
              key={images[0].src}
              src={images[0].src}
              onSettled={handleSettled}
              alt={images[0].alt}
              fill
              className="object-cover transition duration-700 group-hover:scale-105"
              sizes={imageSizes}
              priority={priority}
            />
          )
        ) : (
          <div className="flex h-full items-center justify-center text-white/20">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
              <rect x="1" y="3" width="15" height="13" rx="1" />
              <path d="M16 8h4l3 4v4H16V8z" />
              <circle cx="5.5" cy="18.5" r="2.5" />
              <circle cx="18.5" cy="18.5" r="2.5" />
            </svg>
          </div>
        )}

        {/* Status badge */}
        {statusInfo && (
          <div className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold text-white shadow-sm ${statusInfo.badgeBg}`}>
            {statusInfo.label}
          </div>
        )}

        {/* Favorite button */}
        <button
          onClick={() => onToggleFavorite(car.slug)}
          aria-label={isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          className="absolute right-3 top-3 rounded-full bg-black/50 p-2 backdrop-blur-sm transition hover:bg-black/70"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill={isFavorite ? "#C9A84C" : "none"}
            stroke={isFavorite ? "#C9A84C" : "white"}
            strokeWidth="2"
          >
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        </button>
      </div>

      {/* ── Body ── */}
      <div className="flex flex-1 flex-col p-5">
        <h3 className="font-heading text-xl font-medium text-white leading-snug">{car.name}</h3>
        <p className="mt-1 text-sm text-gray-400">
          {car.year}{formattedMileage ? ` · ${formattedMileage}` : ''}
        </p>
        {formattedPrice && (
          <p className="mt-2 font-heading text-lg font-semibold text-white">{formattedPrice}</p>
        )}

        {/* Specs */}
        <div className="mt-3 flex flex-wrap gap-2">
          {car.transmission && (
            <span className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-gray-400">
              {car.transmission}
            </span>
          )}
          {car.fuel && (
            <span className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-gray-400">
              {car.fuel}
            </span>
          )}
          {formattedPower && (
            <span className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-gray-400">
              {formattedPower}
            </span>
          )}
        </div>

        {/* CTAs */}
        <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
          <Link
            href={`/vehicules/${car.slug}`}
            onClick={markVehicleNavigation}
            className="rounded-full border border-white/20 px-3 py-2.5 text-center text-sm font-medium text-white transition hover:border-white/50 hover:bg-white/5"
          >
            Voir
          </Link>
          <Link
            href={`/contact?vehicule=${encodeURIComponent(car.name)}`}
            className="rounded-full bg-[#C9A84C] px-3 py-2.5 text-center text-sm font-semibold text-white transition hover:bg-[#b8962e]"
          >
            Contacter
          </Link>
        </div>
      </div>
    </div>
  );
}
