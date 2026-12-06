import { useMemo } from 'react';
import { Check, Clock, Recycle, Sparkles } from 'lucide-react';
import { isGarmentActive, type Garment } from '../../types/domain';
import { formatShortDate } from '../../utils/format';
import { computeForgottenGarments } from '../../utils/stats';
import { GarmentThumbnail } from '../ui/GarmentThumbnail';

interface ForgottenViewProps {
  garments: Garment[];
  onGenerateWithGarment: (garmentId: string) => void;
  onLogWear: (garmentId: string) => void;
  onAddGarment: () => void;
  onGoToSecondLife?: (garmentId?: string) => void;
}

export function ForgottenView({
  garments,
  onGenerateWithGarment,
  onLogWear,
  onAddGarment,
  onGoToSecondLife,
}: ForgottenViewProps) {
  const { neverUsed, longAgoUsed } = useMemo(
    () => computeForgottenGarments(garments, 30),
    [garments],
  );

  const activeCount = garments.filter((g) => isGarmentActive(g)).length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
          Prendas olvidadas
        </h1>
        <p className="text-[13px] text-[var(--cl-mute)]">
          Descubre posibilidades con lo que ya tienes, sin presión ni obligaciones.
        </p>
      </div>

      {activeCount === 0 ? (
        <div className="cl-card flex flex-col items-center gap-3 p-8 text-center">
          <p className="font-bold text-[var(--cl-ink)]">Tu armario aún no tiene prendas activas</p>
          <p className="max-w-md text-[13px] text-[var(--cl-mute)]">
            Cuando registres prendas y su historial de uso, aquí distinguirás cuáles nunca has
            usado y cuáles llevan tiempo descansando.
          </p>
          <button
            type="button"
            onClick={onAddGarment}
            className="cl-grad min-h-[44px] rounded-[14px] px-5 py-2.5 text-[13px] font-bold text-white"
          >
            Agregar prenda
          </button>
        </div>
      ) : neverUsed.length === 0 && longAgoUsed.length === 0 ? (
        <div className="cl-card flex flex-col items-center gap-2 p-7 text-center">
          <p className="font-bold text-[var(--cl-ink)]">Tu armario está bien aprovechado</p>
          <p className="max-w-md text-[13px] text-[var(--cl-mute)]">
            Todas tus prendas activas tienen usos recientes registrados en los últimos 30 días.
          </p>
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
                Nunca registradas como usadas ({neverUsed.length})
              </h2>
            </div>

            {neverUsed.length === 0 ? (
              <div className="cl-card p-4 text-[13px] text-[var(--cl-mute)]">
                Todas tus prendas activas se han utilizado al menos una vez.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {neverUsed.map((item) => (
                  <div key={item.id} className="cl-card flex gap-3 p-3.5">
                    <GarmentThumbnail
                      nombre={item.nombre}
                      categoria={item.categoria}
                      color={item.color}
                      thumb={item.thumb}
                      img={item.img}
                      className="h-[80px] w-[80px] shrink-0 rounded-[14px]"
                    />
                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div>
                        <p className="truncate text-[14px] font-bold text-[var(--cl-ink)]">
                          {item.nombre}
                        </p>
                        <p className="text-[12px] text-[var(--cl-mute)]">
                          {[item.categoria || 'Sin categoría', item.color, item.estilo]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        <p className="mt-0.5 text-[11.5px] font-semibold text-[var(--cl-pur-ink)]">
                          Sin usos registrados todavía
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onGenerateWithGarment(item.id)}
                          className="cl-btn-sec flex min-h-[36px] items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12px] font-bold"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Explorar outfit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onLogWear(item.id)}
                          className="cl-btn-outline flex min-h-[36px] items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>La usé hoy</span>
                        </button>
                        {onGoToSecondLife && (
                          <button
                            type="button"
                            onClick={() => onGoToSecondLife(item.id)}
                            className="cl-btn-outline flex min-h-[36px] items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
                          >
                            <Recycle className="h-3.5 w-3.5 text-[var(--cl-pur-ink)]" />
                            <span>Segunda vida</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
              Usadas hace tiempo o con poca frecuencia ({longAgoUsed.length})
            </h2>

            {longAgoUsed.length === 0 ? (
              <div className="cl-card p-4 text-[13px] text-[var(--cl-mute)]">
                No hay prendas con historial antiguo pendiente de rotación.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {longAgoUsed.map(({ garment, lastUsedAt, daysSinceLastUse }) => (
                  <div key={garment.id} className="cl-card flex gap-3 p-3.5">
                    <GarmentThumbnail
                      nombre={garment.nombre}
                      categoria={garment.categoria}
                      color={garment.color}
                      thumb={garment.thumb}
                      img={garment.img}
                      className="h-[80px] w-[80px] shrink-0 rounded-[14px]"
                    />
                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div>
                        <p className="truncate text-[14px] font-bold text-[var(--cl-ink)]">
                          {garment.nombre}
                        </p>
                        <p className="text-[12px] text-[var(--cl-mute)]">
                          {[garment.categoria || 'Sin categoría', garment.color, garment.estilo]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11.5px] font-semibold text-[var(--cl-blue-ink)] tabular-nums">
                          <Clock className="h-3.5 w-3.5" />
                          <span>
                            Último uso: {formatShortDate(lastUsedAt)} (hace {daysSinceLastUse}{' '}
                            {daysSinceLastUse === 1 ? 'día' : 'días'}) · {garment.log.length} total
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onGenerateWithGarment(garment.id)}
                          className="cl-btn-sec flex min-h-[36px] items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12px] font-bold"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Probar combinación</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onLogWear(garment.id)}
                          className="cl-btn-outline flex min-h-[36px] items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>La usé hoy</span>
                        </button>
                        {onGoToSecondLife && (
                          <button
                            type="button"
                            onClick={() => onGoToSecondLife(garment.id)}
                            className="cl-btn-outline flex min-h-[36px] items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
                          >
                            <Recycle className="h-3.5 w-3.5 text-[var(--cl-pur-ink)]" />
                            <span>Segunda vida</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
