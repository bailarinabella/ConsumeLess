import { Camera } from 'lucide-react';
import { COLOR_SWATCHES, type CustomColorItem, type Garment } from '../../types/domain';
import { GarmentThumbnail } from './GarmentThumbnail';

export type CollageViewMode = 'flatlay' | 'layered' | 'grid';

interface OutfitCollageProps {
  items: Garment[];
  mode?: CollageViewMode;
  customColors?: CustomColorItem[];
  subtitle?: string;
  compact?: boolean;
}

const LAYER_ORDER: Record<string, number> = {
  Abrigos: 1,
  Superiores: 2,
  Vestidos: 2,
  Inferiores: 3,
  Calzado: 4,
  Accesorios: 5,
};

const ROLE_LABELS: Record<string, string> = {
  Abrigos: 'Capa exterior',
  Superiores: 'Prenda superior',
  Vestidos: 'Pieza principal',
  Inferiores: 'Prenda inferior',
  Calzado: 'Calzado',
  Accesorios: 'Complemento',
};

function resolveColorHex(colorName: string, customColorMap: Map<string, string>): string {
  return (
    COLOR_SWATCHES[colorName] ||
    customColorMap.get(colorName.toLowerCase()) ||
    '#8F96AB'
  );
}

function collectOutfitPalette(items: Garment[]): string[] {
  return Array.from(
    new Set(items.flatMap((g) => [g.color, ...(g.colores || [])]).filter(Boolean)),
  );
}

interface FlatLaySlotCardProps {
  item: Garment;
  heightClass: string;
}

function FlatLaySlotCard({ item, heightClass }: FlatLaySlotCardProps) {
  const role = ROLE_LABELS[item.categoria] || item.categoria || 'Prenda';
  const meta = [item.color, item.ajuste, item.estampado && item.estampado !== 'Liso' ? item.estampado : '']
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[16px] border border-[var(--cl-line)] bg-[var(--cl-card)] shadow-xs">
      <div className={`relative flex w-full items-center justify-center bg-[var(--cl-bg)]/55 p-2.5 ${heightClass}`}>
        <GarmentThumbnail
          nombre={item.nombre}
          categoria={item.categoria}
          color={item.color}
          thumb={item.thumb}
          img={item.img}
          fit="contain"
          className="h-full w-full rounded-[10px] bg-transparent"
        />
      </div>
      <div className="flex flex-col gap-0.5 border-t border-[var(--cl-line)] bg-[var(--cl-card)] px-3 py-2">
        <span className="text-[10.5px] font-bold tracking-wide text-[var(--cl-pur-ink)]">
          {role}
        </span>
        <p className="truncate text-[12.5px] font-bold text-[var(--cl-ink)]">
          {item.nombre}
        </p>
        {meta && (
          <p className="truncate text-[11px] text-[var(--cl-mute)]">
            {meta}
          </p>
        )}
      </div>
    </div>
  );
}

function PaletteStrip({
  colors,
  customColorMap,
}: {
  colors: string[];
  customColorMap: Map<string, string>;
}) {
  if (colors.length === 0) return null;

  return (
    <div className="space-y-2 border-t border-[var(--cl-line)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] font-bold text-[var(--cl-ink)]">
          Paleta cromática del conjunto
        </span>
        <span className="text-[11px] text-[var(--cl-mute)] tabular-nums">
          {colors.length} {colors.length === 1 ? 'tono detectado' : 'tonos combinados'}
        </span>
      </div>

      {/* Barra continua de armonía cromática */}
      <div
        className="flex h-3 w-full overflow-hidden rounded-full border border-[var(--cl-line)]"
        aria-hidden="true"
      >
        {colors.map((col) => (
          <div
            key={col}
            className="h-full flex-1"
            style={{ backgroundColor: resolveColorHex(col, customColorMap) }}
            title={col}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {colors.map((col) => {
          const hex = resolveColorHex(col, customColorMap);
          return (
            <div
              key={col}
              className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--cl-ink)]"
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full border border-black/20 dark:border-white/25"
                style={{ backgroundColor: hex }}
              />
              <span>{col}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function OutfitCollage({
  items,
  mode = 'flatlay',
  customColors = [],
  subtitle,
  compact = false,
}: OutfitCollageProps) {
  if (items.length === 0) return null;

  const customColorMap = new Map(
    customColors.map((c) => [c.nombre.toLowerCase(), c.hex]),
  );
  const ordered = [...items].sort(
    (a, b) => (LAYER_ORDER[a.categoria] ?? 9) - (LAYER_ORDER[b.categoria] ?? 9),
  );
  const paletteColors = collectOutfitPalette(ordered);

  if (mode === 'flatlay') {
    const coats = ordered.filter((g) => g.categoria === 'Abrigos');
    const dresses = ordered.filter((g) => g.categoria === 'Vestidos');
    const tops = ordered.filter((g) => g.categoria === 'Superiores');
    const bottoms = ordered.filter((g) => g.categoria === 'Inferiores');
    const footwear = ordered.filter((g) => g.categoria === 'Calzado');
    const accessories = ordered.filter((g) => g.categoria === 'Accesorios');
    const others = ordered.filter(
      (g) =>
        !['Abrigos', 'Vestidos', 'Superiores', 'Inferiores', 'Calzado', 'Accesorios'].includes(
          g.categoria,
        ),
    );

    const hasDressLayout = dresses.length > 0 && tops.length === 0;
    const hasSeparatesLayout = !hasDressLayout && (tops.length > 0 || bottoms.length > 0);

    const upperHeight = compact ? 'h-[145px]' : 'h-[190px] sm:h-[215px]';
    const lowerHeight = compact ? 'h-[145px]' : 'h-[185px] sm:h-[210px]';
    const dressHeight = compact ? 'h-[215px]' : 'h-[260px] sm:h-[320px]';
    const sideHeight = compact ? 'h-[125px]' : 'h-[155px] sm:h-[175px]';

    return (
      <div className="cl-flatlay-board space-y-3.5 rounded-[18px] border border-[var(--cl-line)] p-3.5 sm:p-4">
        {/* Cabecera transparente del tablero de fotografías reales */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cl-line)] pb-2.5">
          <div className="flex items-center gap-2 text-[12px] font-bold text-[var(--cl-ink)]">
            <Camera className="h-3.5 w-3.5 shrink-0 text-[var(--cl-blue-ink)]" />
            <span>Composición con fotografías originales · Tablero flat lay</span>
          </div>
          <span className="text-[11px] font-semibold text-[var(--cl-mute)] tabular-nums">
            {subtitle
              ? `${subtitle} · ${ordered.length} piezas`
              : `${ordered.length} prendas completas`}
          </span>
        </div>

        {hasDressLayout ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            {/* Columna principal: Vestido + Abrigo opcional */}
            <div
              className={`grid gap-3 md:col-span-7 ${
                coats.length > 0 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {dresses.map((item) => (
                <FlatLaySlotCard key={item.id} item={item} heightClass={dressHeight} />
              ))}
              {coats.map((item) => (
                <FlatLaySlotCard key={item.id} item={item} heightClass={dressHeight} />
              ))}
            </div>

            {/* Columna derecha: Calzado y complementos */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:col-span-5 md:grid-cols-1">
              {[...footwear, ...accessories, ...others].map((item) => (
                <FlatLaySlotCard key={item.id} item={item} heightClass={sideHeight} />
              ))}
            </div>
          </div>
        ) : hasSeparatesLayout ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            {/* Columna principal (silueta superior + inferior) */}
            <div className="space-y-3 md:col-span-7">
              {(tops.length > 0 || coats.length > 0) && (
                <div
                  className={`grid gap-3 ${
                    tops.length + coats.length >= 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {coats.map((item) => (
                    <FlatLaySlotCard key={item.id} item={item} heightClass={upperHeight} />
                  ))}
                  {tops.map((item) => (
                    <FlatLaySlotCard key={item.id} item={item} heightClass={upperHeight} />
                  ))}
                </div>
              )}

              {bottoms.length > 0 && (
                <div
                  className={`grid gap-3 ${
                    bottoms.length >= 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {bottoms.map((item) => (
                    <FlatLaySlotCard key={item.id} item={item} heightClass={lowerHeight} />
                  ))}
                </div>
              )}
            </div>

            {/* Columna lateral (calzado + accesorios) */}
            {(footwear.length > 0 || accessories.length > 0 || others.length > 0) && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:col-span-5 md:grid-cols-1 md:content-start">
                {[...footwear, ...accessories, ...others].map((item) => (
                  <FlatLaySlotCard key={item.id} item={item} heightClass={sideHeight} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ordered.map((item) => (
              <FlatLaySlotCard key={item.id} item={item} heightClass={upperHeight} />
            ))}
          </div>
        )}

        <PaletteStrip colors={paletteColors} customColorMap={customColorMap} />
      </div>
    );
  }

  if (mode === 'layered') {
    const topLayer = ordered.filter(
      (g) => g.categoria === 'Abrigos' || g.categoria === 'Superiores' || g.categoria === 'Vestidos',
    );
    const midLayer = ordered.filter((g) => g.categoria === 'Inferiores');
    const baseLayer = ordered.filter(
      (g) =>
        g.categoria === 'Calzado' ||
        g.categoria === 'Accesorios' ||
        !['Abrigos', 'Superiores', 'Vestidos', 'Inferiores'].includes(g.categoria),
    );

    const rows = [
      { key: 'top', label: 'Capa superior', items: topLayer },
      { key: 'mid', label: 'Capa inferior', items: midLayer },
      { key: 'base', label: 'Calzado y complementos', items: baseLayer },
    ].filter((r) => r.items.length > 0);

    return (
      <div className="space-y-3 rounded-[16px] border border-[var(--cl-line)] bg-[var(--cl-soft)]/55 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cl-line)] pb-2">
          <div className="flex items-center gap-2 text-[12px] font-bold text-[var(--cl-ink)]">
            <Camera className="h-3.5 w-3.5 shrink-0 text-[var(--cl-blue-ink)]" />
            <span>Composición por capas con fotografías originales</span>
          </div>
          <span className="text-[11px] font-semibold text-[var(--cl-mute)] tabular-nums">
            {ordered.length} prendas
          </span>
        </div>

        {rows.map((row) => (
          <div key={row.key} className="space-y-1.5">
            <span className="block text-[11px] font-bold tracking-wide text-[var(--cl-mute)]">
              {row.label}
            </span>
            <div
              className={`grid gap-2.5 ${
                row.items.length === 1
                  ? 'grid-cols-1 sm:max-w-[300px]'
                  : row.items.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {row.items.map((item) => (
                <FlatLaySlotCard key={item.id} item={item} heightClass="h-[160px]" />
              ))}
            </div>
          </div>
        ))}

        <PaletteStrip colors={paletteColors} customColorMap={customColorMap} />
      </div>
    );
  }

  const gridVariant =
    ordered.length === 2
      ? 'cl-collage cl-collage-two'
      : ordered.length === 3
        ? 'cl-collage cl-collage-three'
        : 'cl-collage';

  return (
    <div className="space-y-2.5">
      <div className={gridVariant}>
        {ordered.map((item, idx) => (
          <div
            key={item.id}
            className={`cl-pic flex flex-col overflow-hidden rounded-[14px] border border-[var(--cl-line)] ${
              idx === 0 && ordered.length >= 3 ? 'cl-collage-big' : ''
            }`}
          >
            <div className="min-h-0 flex-1 p-1.5">
              <GarmentThumbnail
                nombre={item.nombre}
                categoria={item.categoria}
                color={item.color}
                thumb={item.thumb}
                img={item.img}
                fit="contain"
                className="h-full w-full rounded-none bg-transparent"
              />
            </div>
            <span className="shrink-0 truncate border-t border-[var(--cl-line)] bg-[var(--cl-card)]/95 px-2.5 py-1 text-center text-[11px] font-semibold text-[var(--cl-ink)]">
              {item.nombre}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
