import { useState } from 'react';
import { SILHOUETTES } from '../../constants/brand';
import { COLOR_SWATCHES, type GarmentCategory } from '../../types/domain';

interface GarmentThumbnailProps {
  nombre: string;
  categoria: GarmentCategory | '';
  color: string;
  img?: string | null;
  thumb?: string | null;
  fit?: 'cover' | 'contain';
  className?: string;
}

const UNKNOWN_SILHOUETTE =
  'M32 14a5 5 0 0 1 4.5 7.2L32 25l19 13a3 3 0 0 1-1.7 5.5H14.7A3 3 0 0 1 13 38l19-13v-3a2 2 0 1 0-2-2h-3a5 5 0 0 1 5-6Z';

export function GarmentThumbnail({
  nombre,
  categoria,
  color,
  img,
  thumb,
  fit = 'cover',
  className = 'w-full aspect-square rounded-[14px]',
}: GarmentThumbnailProps) {
  const [imgError, setImgError] = useState(false);
  const src = thumb || img || null;
  const fillColor = (color && COLOR_SWATCHES[color]) || '#A3A8BC';
  const path = (categoria && SILHOUETTES[categoria]) || UNKNOWN_SILHOUETTE;
  const label = nombre || categoria || 'Prenda';

  return (
    <div className={`cl-pic grid place-items-center overflow-hidden ${className}`}>
      {src && !imgError ? (
        <img
          key={src}
          src={src}
          alt={label}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={
            fit === 'contain'
              ? 'h-full w-full object-contain object-center p-1.5'
              : 'h-full w-full object-cover'
          }
        />
      ) : (
        <svg
          viewBox="0 0 64 64"
          role="img"
          aria-label={label}
          className="h-[68%] w-[68%] drop-shadow-[0_3px_4px_rgba(0,0,0,0.2)]"
        >
          <path
            d={path}
            fill={fillColor}
            stroke="rgba(0,0,0,0.22)"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        </svg>
      )}
    </div>
  );
}
