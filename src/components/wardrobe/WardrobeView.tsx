import { useMemo, useState } from 'react';
import { Check, Filter, Plus, Search, Sparkles } from 'lucide-react';
import {
  COLOR_SWATCHES,
  GARMENT_CATEGORIES,
  SEASONS,
  STYLES,
  getGarmentStatus,
  isGarmentActive,
  type CustomColorItem,
  type Garment,
} from '../../types/domain';
import { formatCurrency } from '../../utils/format';
import { getUsesLast30Days } from '../../utils/stats';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';

interface WardrobeViewProps {
  garments: Garment[];
  customStyles?: string[];
  customColors?: CustomColorItem[];
  initialCategory?: string;
  onAddClick: () => void;
  onEditGarment: (garment: Garment) => void;
  onLogWear: (id: string) => void;
  onLoadDemo: () => void;
}

type FrequencyFilter = '' | 'nunca' | 'poco' | 'frecuentes' | 'sin30';

export function WardrobeView({
  garments,
  customStyles = [],
  customColors = [],
  initialCategory = 'Todo',
  onAddClick,
  onEditGarment,
  onLogWear,
  onLoadDemo,
}: WardrobeViewProps) {
  const [categoryTab, setCategoryTab] = useState<string>(initialCategory);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [colorFilter, setColorFilter] = useState('');
  const [styleFilter, setStyleFilter] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('');
  const [freqFilter, setFreqFilter] = useState<FrequencyFilter>('');

  const activeCount = useMemo(
    () => garments.filter((g) => isGarmentActive(g)).length,
    [garments],
  );
  const archivedCount = useMemo(
    () => garments.filter((g) => getGarmentStatus(g) === 'archivada').length,
    [garments],
  );
  const secondLifeCount = useMemo(
    () =>
      garments.filter((g) => {
        const st = getGarmentStatus(g);
        return st === 'vendida' || st === 'donada' || st === 'intercambiada';
      }).length,
    [garments],
  );

  const uncategorizedCount = useMemo(
    () => garments.filter((g) => isGarmentActive(g) && !g.categoria).length,
    [garments],
  );

  const activeFiltersCount = [colorFilter, styleFilter, seasonFilter, freqFilter].filter(
    Boolean,
  ).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return garments.filter((g) => {
      const status = getGarmentStatus(g);
      if (categoryTab === 'Archivadas') {
        if (status !== 'archivada') return false;
      } else if (categoryTab === 'Segunda vida') {
        if (status !== 'vendida' && status !== 'donada' && status !== 'intercambiada') return false;
      } else if (categoryTab === 'Sin categoría') {
        if (status !== 'activa' || g.categoria) return false;
      } else {
        if (status !== 'activa') return false;
        if (categoryTab !== 'Todo' && g.categoria !== categoryTab) return false;
      }

      if (q) {
        const haystack = `${g.nombre} ${g.tipoPrenda} ${g.color} ${g.estilo} ${g.marca}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (colorFilter && g.color !== colorFilter && !g.colores.includes(colorFilter)) {
        return false;
      }
      if (styleFilter && g.estilo !== styleFilter) return false;
      if (seasonFilter && !g.temporadas.includes(seasonFilter as (typeof SEASONS)[number])) {
        return false;
      }
      if (freqFilter) {
        const u30 = getUsesLast30Days(g);
        if (freqFilter === 'nunca' && g.log.length > 0) return false;
        if (freqFilter === 'poco' && u30 > 1) return false;
        if (freqFilter === 'frecuentes' && u30 < 4) return false;
        if (freqFilter === 'sin30' && u30 !== 0) return false;
      }
      return true;
    });
  }, [garments, categoryTab, search, colorFilter, styleFilter, seasonFilter, freqFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
            Armario digital
          </h1>
          <p className="text-[13px] text-[var(--cl-mute)]">
            <span className="tabular-nums">{activeCount}</span>{' '}
            {activeCount === 1 ? 'prenda activa' : 'prendas activas'}
            {archivedCount > 0 ? ` · ${archivedCount} archivadas` : ''}
            {secondLifeCount > 0 ? ` · ${secondLifeCount} en segunda vida` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={onAddClick}
          className="cl-grad flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-4 py-2 text-[13px] font-bold text-white whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Agregar prenda</span>
        </button>
      </div>

      {garments.length === 0 ? (
        <div className="cl-card flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-[16px] font-bold text-[var(--cl-ink)]">Tu armario está vacío</p>
          <p className="max-w-md text-[13px] text-[var(--cl-mute)]">
            Registra tus prendas con fotografía para analizarlas con Gemini o agrégalas
            manualmente. Todos tus registros comienzan en cero y se guardan solo en tu dispositivo.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={onAddClick}
              className="cl-grad flex min-h-[44px] items-center gap-1.5 rounded-[14px] px-5 py-2.5 text-[13px] font-bold text-white"
            >
              <Plus className="h-4 w-4" />
              <span>Registrar primera prenda</span>
            </button>
            <button
              type="button"
              onClick={onLoadDemo}
              className="cl-btn-sec flex min-h-[44px] items-center gap-1.5 rounded-[14px] px-4 py-2.5 text-[13px] font-bold"
            >
              <Sparkles className="h-4 w-4" />
              <span>Probar modo demostración</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--cl-mute)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, tipo, color o estilo…"
              aria-label="Buscar prendas en el armario"
              className="w-full rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-card)] py-2.5 pr-4 pl-10 text-[13.5px]"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              'Todo',
              ...GARMENT_CATEGORIES,
              ...(uncategorizedCount > 0 ? ['Sin categoría'] : []),
              ...(archivedCount > 0 ? ['Archivadas'] : []),
              ...(secondLifeCount > 0 ? ['Segunda vida'] : []),
            ].map(
              (cat) => {
                const active = categoryTab === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategoryTab(cat)}
                    className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'border-[var(--cl-blue)] bg-[var(--cl-blue)] text-white'
                        : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              },
            )}

            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((o) => !o)}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold whitespace-nowrap ${
                filtersOpen || activeFiltersCount > 0
                  ? 'cl-btn-sec border-[var(--cl-pur-ink)]/50'
                  : 'border-[var(--cl-line)] bg-[var(--cl-card)] text-[var(--cl-ink)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Filtros{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
            </button>
          </div>

          {filtersOpen && (
            <div className="cl-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="flt-color"
                  className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                >
                  Color
                </label>
                <select
                  id="flt-color"
                  value={colorFilter}
                  onChange={(e) => setColorFilter(e.target.value)}
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                >
                  <option value="">Todos</option>
                  {Array.from(
                    new Set([
                      ...Object.keys(COLOR_SWATCHES),
                      ...customColors.map((c) => c.nombre),
                    ]),
                  ).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="flt-style"
                  className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                >
                  Estilo
                </label>
                <select
                  id="flt-style"
                  value={styleFilter}
                  onChange={(e) => setStyleFilter(e.target.value)}
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                >
                  <option value="">Todos</option>
                  {Array.from(new Set([...STYLES, ...customStyles])).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="flt-season"
                  className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                >
                  Temporada
                </label>
                <select
                  id="flt-season"
                  value={seasonFilter}
                  onChange={(e) => setSeasonFilter(e.target.value)}
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                >
                  <option value="">Todas</option>
                  {SEASONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="flt-freq"
                  className="mb-1 block text-[12px] font-semibold text-[var(--cl-mute)]"
                >
                  Frecuencia de uso
                </label>
                <select
                  id="flt-freq"
                  value={freqFilter}
                  onChange={(e) => setFreqFilter(e.target.value as FrequencyFilter)}
                  className="w-full rounded-[12px] border border-[var(--cl-line)] bg-[var(--cl-bg)] px-3 py-2 text-[13px]"
                >
                  <option value="">Todas</option>
                  <option value="nunca">Nunca usadas</option>
                  <option value="poco">Poco usadas (0–1 en 30 d)</option>
                  <option value="sin30">Sin uso en 30 días</option>
                  <option value="frecuentes">Frecuentes (4+ en 30 d)</option>
                </select>
              </div>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="cl-card flex flex-col items-center gap-2.5 p-7 text-center">
              <p className="font-bold text-[var(--cl-ink)]">Ninguna prenda coincide</p>
              <p className="text-[13px] text-[var(--cl-mute)]">
                Ajusta la búsqueda o limpia los filtros activos.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCategoryTab('Todo');
                  setSearch('');
                  setColorFilter('');
                  setStyleFilter('');
                  setSeasonFilter('');
                  setFreqFilter('');
                }}
                className="cl-btn-sec min-h-[40px] rounded-[12px] px-4 py-2 text-[12.5px] font-bold"
              >
                Limpiar filtros
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filtered.map((item) => {
                const u30 = getUsesLast30Days(item);
                const metaParts = [
                  item.tipoPrenda || item.categoria || 'Sin categoría',
                  item.color,
                  item.estilo,
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div
                    key={item.id}
                    className="cl-card flex flex-col justify-between p-2.5 transition-transform"
                  >
                    <button
                      type="button"
                      onClick={() => onEditGarment(item)}
                      aria-label={`Editar ${item.nombre}`}
                      className="block w-full text-left"
                    >
                      <GarmentThumbnail
                        nombre={item.nombre}
                        categoria={item.categoria}
                        color={item.color}
                        thumb={item.thumb}
                        img={item.img}
                      />
                      <p className="mt-2 line-clamp-1 text-[13.5px] font-bold text-[var(--cl-ink)]">
                        {item.nombre}
                      </p>
                      <p className="line-clamp-1 text-[11.5px] text-[var(--cl-mute)]">
                        {metaParts}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-[var(--cl-mute)] tabular-nums">
                        {u30} {u30 === 1 ? 'uso' : 'usos'} en 30 d
                        {item.precio != null ? ` · ${formatCurrency(item.precio)}` : ''}
                      </p>
                      {getGarmentStatus(item) !== 'activa' && (
                        <span className="mt-1 inline-block rounded-full bg-[var(--cl-soft)] px-2 py-0.5 text-[10.5px] font-bold uppercase text-[var(--cl-pur-ink)]">
                          {getGarmentStatus(item)}
                        </span>
                      )}
                    </button>

                    {isGarmentActive(item) && (
                      <button
                        type="button"
                        onClick={() => onLogWear(item.id)}
                        className="cl-btn-sec mt-2 flex min-h-[36px] w-full items-center justify-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[12px] font-bold"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Registrar uso</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
