"use client";

import Image, { type ImageProps } from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ImageOutcome } from "@/lib/image-sequence";
import { getVehicleImageLoader } from "@/lib/vehicle-images";

// Une image en échec (502 passager de l'origine, réseau mobile coupé) est
// redemandée deux fois, pas davantage : une panne durable ne doit pas être
// aggravée par les navigateurs.
const RETRY_DELAYS_MS = [1500, 5000];

type Props = Omit<ImageProps, "src" | "loader" | "onLoad" | "onError"> & {
  src: string;
  onSettled?: (src: string, outcome: ImageOutcome) => void;
};

/** `next/image` d'un véhicule : loader adapté à la source et nouvelle tentative en cas d'échec. */
export default function VehicleImage({ src, alt, onSettled, ...props }: Props) {
  const [attempt, setAttempt] = useState(0);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
  }, []);

  return (
    <Image
      {...props}
      // Remonter l'élément est ce qui relance la requête : l'URL doit rester
      // canonique (`?w=` seul), sans paramètre anti-cache.
      key={attempt}
      src={src}
      alt={alt}
      loader={getVehicleImageLoader(src)}
      onLoad={() => onSettled?.(src, "loaded")}
      onError={() => {
        if (attempt >= RETRY_DELAYS_MS.length) {
          onSettled?.(src, "failed");
          return;
        }
        if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = window.setTimeout(() => setAttempt(attempt + 1), RETRY_DELAYS_MS[attempt]);
      }}
    />
  );
}
