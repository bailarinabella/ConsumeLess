import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Clock,
  FlaskConical,
  Home,
  Loader2,
  Menu,
  Moon,
  Recycle,
  SearchCheck,
  Shirt,
  Sparkles,
  Sun,
  User,
  Wand2,
} from 'lucide-react';
import { BRAND_ICON_SRC } from './constants/brand';
import {
  circularImgStorageKey,
  clearRealWorkspaceDB,
  deleteDemoAndReturnToRealInDB,
  deleteGarmentImageFromDB,
  importWorkspaceWithImagesToDB,
  loadGarmentImageFromDB,
  loadWorkspaceFromDB,
  outfitVisStorageKey,
  resetDemoWorkspaceInDB,
  saveGarmentImageToDB,
  saveWorkspaceToDB,
  switchToDemoWorkspaceInDB,
} from './db/indexedDb';
import { checkAIHealth } from './services/aiClient';
import {
  buildAcquiredGarmentFromListing,
  buildListingFromGarment,
  listingStatusToActionGoal,
  listingStatusToGarmentStatus,
  type PublishGarmentInput,
} from './services/circularMarketplace';
import {
  isGarmentActive,
  type AIConsentState,
  type CircularListing,
  type CircularListingStatus,
  type CircularTransactionRecord,
  type ConsumeLessData,
  type Garment,
  type Outfit,
  type PurchaseEvaluation,
  type UserProfile,
  type VisualReferenceImage,
  type VisualStyleSummary,
  type WaitlistDecision,
  type WaitlistItem,
} from './types/domain';
import { EvaluatorView } from './components/evaluator/EvaluatorView';
import { HomeView } from './components/home/HomeView';
import { OutfitsView } from './components/outfits/OutfitsView';
import { ProfileView } from './components/profile/ProfileView';
import { SecondLifeView } from './components/secondlife/SecondLifeView';
import { StatsView } from './components/stats/StatsView';
import { ConsentModal } from './components/ui/ConsentModal';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { ModalShell } from './components/ui/ModalShell';
import { WaitlistView } from './components/waitlist/WaitlistView';
import { ForgottenView } from './components/wardrobe/ForgottenView';
import { GarmentFormModal } from './components/wardrobe/GarmentFormModal';
import { WardrobeView } from './components/wardrobe/WardrobeView';

type ViewId =
  | 'home'
  | 'wardrobe'
  | 'forgotten'
  | 'secondlife'
  | 'outfits'
  | 'evaluate'
  | 'waitlist'
  | 'stats'
  | 'profile'
  | 'more';

interface ToastState {
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

const DESKTOP_NAV: Array<{ id: Exclude<ViewId, 'more'>; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'wardrobe', label: 'Armario', icon: Shirt },
  { id: 'forgotten', label: 'Prendas olvidadas', icon: Sparkles },
  { id: 'secondlife', label: 'Segunda vida', icon: Recycle },
  { id: 'outfits', label: 'Outfits', icon: Wand2 },
  { id: 'evaluate', label: 'Evaluar compra', icon: SearchCheck },
  { id: 'waitlist', label: 'Lista de espera', icon: Clock },
  { id: 'stats', label: 'Estadísticas', icon: BarChart3 },
  { id: 'profile', label: 'Perfil', icon: User },
];

export default function App() {
  const [data, setData] = useState<ConsumeLessData | null>(null);
  const [view, setView] = useState<ViewId>('home');
  const [wardrobeInitialCategory, setWardrobeInitialCategory] = useState<string>('Todo');
  const [preselectedOutfitGarmentId, setPreselectedOutfitGarmentId] = useState<string>('');
  const [preselectedSecondLifeId, setPreselectedSecondLifeId] = useState<string>('');
  const [garmentModalState, setGarmentModalState] = useState<{
    open: boolean;
    garment: Garment | null;
  }>({ open: false, garment: null });
  const [aiAvailable, setAiAvailable] = useState<boolean>(true);
  const [imageGenerationAvailable, setImageGenerationAvailable] = useState<boolean>(false);
  const [imageGenerationReason, setImageGenerationReason] = useState<string>('');
  const [consentPrompt, setConsentPrompt] = useState<{
    reason: string;
    onGranted: () => void;
  } | null>(null);
  const [confirmClearDemoModal, setConfirmClearDemoModal] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const lastLogTapRef = useRef<Record<string, number>>({});
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, undo?: { label: string; action: () => void }) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({
      message,
      undoLabel: undo?.label,
      onUndo: undo?.action,
    });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5200);
  }, []);

  // Cargar datos iniciales desde IndexedDB y comprobar salud del servidor Gemini
  useEffect(() => {
    let active = true;
    loadWorkspaceFromDB().then((loaded) => {
      if (active) setData(loaded);
    });
    checkAIHealth().then((status) => {
      if (!active) return;
      setAiAvailable(status.aiAvailable);
      setImageGenerationAvailable(Boolean(status.imageGenerationAvailable));
      setImageGenerationReason(status.imageGenerationReason || '');
    });
    return () => {
      active = false;
    };
  }, []);

  // Sincronizar tema claro/oscuro en html.dark
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  const currentTheme = data?.profile.tema ?? 'auto';
  const isDarkActive =
    currentTheme === 'dark' || (currentTheme === 'auto' && systemPrefersDark);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkActive);
  }, [isDarkActive]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Persistir automáticamente cada actualización en IndexedDB
  const updateData = useCallback((updater: (prev: ConsumeLessData) => ConsumeLessData) => {
    setData((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      void saveWorkspaceToDB(next);
      return next;
    });
  }, []);

  const handleToggleThemeQuick = useCallback(() => {
    updateData((prev) => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const currentlyDark =
        prev.profile.tema === 'dark' || (prev.profile.tema === 'auto' && prefersDark);
      const nextTheme: UserProfile['tema'] = currentlyDark ? 'light' : 'dark';
      return {
        ...prev,
        profile: { ...prev.profile, tema: nextTheme },
      };
    });
  }, [updateData]);

  const handleRequestConsent = useCallback((reason: string, onGranted: () => void) => {
    setConsentPrompt({ reason, onGranted });
  }, []);

  const handleConsentAccept = useCallback(
    (includeProfileInAI: boolean) => {
      const callback = consentPrompt?.onGranted;
      setConsentPrompt(null);
      updateData((prev) => ({
        ...prev,
        aiConsent: {
          consented: true,
          includeProfileInAI,
          consentedAt: Date.now(),
        },
      }));
      if (callback) {
        callback();
      }
    },
    [consentPrompt, updateData],
  );

  const handleSaveGarment = useCallback(
    (garment: Garment, isEdit: boolean) => {
      const mode = data?.mode ?? 'real';
      if (garment.img) {
        void saveGarmentImageToDB(garment.id, garment.img, mode);
      } else if (isEdit && !garment.thumb) {
        void deleteGarmentImageFromDB(garment.id, mode);
      }
      const lightweightGarment: Garment = {
        ...garment,
        thumb: garment.thumb ?? garment.img ?? null,
        img: null,
      };
      updateData((prev) => ({
        ...prev,
        garments: isEdit
          ? prev.garments.map((g) => (g.id === lightweightGarment.id ? lightweightGarment : g))
          : [lightweightGarment, ...prev.garments],
      }));
      setGarmentModalState({ open: false, garment: null });
      showToast(isEdit ? 'Prenda actualizada.' : 'Prenda guardada en tu armario.');
    },
    [data?.mode, updateData, showToast],
  );

  const handleUpdateGarmentSecondLife = useCallback(
    (updated: Garment, toastMsg?: string) => {
      updateData((prev) => ({
        ...prev,
        garments: prev.garments.map((g) => (g.id === updated.id ? { ...updated, img: null } : g)),
      }));
      if (toastMsg) showToast(toastMsg);
    },
    [updateData, showToast],
  );

  const handlePublishCircularListing = useCallback(
    async (input: PublishGarmentInput) => {
      const mode = data?.mode ?? 'real';
      const listing = buildListingFromGarment(input);
      const sourceImg =
        input.garment.img ||
        (await loadGarmentImageFromDB(input.garment.id, mode)) ||
        null;
      if (sourceImg) {
        await saveGarmentImageToDB(circularImgStorageKey(listing.id), sourceImg, mode);
      }
      const lightweightListing: CircularListing = {
        ...listing,
        thumb: listing.thumb || sourceImg || null,
        img: null,
      };
      updateData((prev) => ({
        ...prev,
        circularListings: [lightweightListing, ...(prev.circularListings || [])],
      }));
      showToast('Prenda publicada en el espacio circular de Segunda vida.');
    },
    [data?.mode, updateData, showToast],
  );

  const handleUpdateCircularListing = useCallback(
    (updated: CircularListing) => {
      const stamped: CircularListing = {
        ...updated,
        img: null,
        actualizadoEn: Date.now(),
      };
      updateData((prev) => ({
        ...prev,
        circularListings: (prev.circularListings || []).map((l) =>
          l.id === stamped.id ? stamped : l,
        ),
      }));
      showToast('Publicación actualizada.');
    },
    [updateData, showToast],
  );

  const handleChangeCircularListingStatus = useCallback(
    (listingId: string, newStatus: CircularListingStatus) => {
      const now = Date.now();
      let toastMessage = 'Estado de publicación actualizado.';

      updateData((prev) => {
        const target = (prev.circularListings || []).find((l) => l.id === listingId);
        if (!target) return prev;

        const nextListings = (prev.circularListings || []).map((l) =>
          l.id === listingId
            ? {
                ...l,
                estadoPublicacion: newStatus,
                reservadaPor:
                  newStatus === 'reservada' && !target.isOwnListing
                    ? prev.profile.nombre.trim() || 'Tú (Simulado)'
                    : newStatus === 'disponible'
                      ? ''
                      : l.reservadaPor,
                actualizadoEn: now,
              }
            : l,
        );

        const exitGarmentStatus = target.isOwnListing
          ? listingStatusToGarmentStatus(newStatus)
          : null;

        const nextGarments =
          exitGarmentStatus && target.sourceGarmentId
            ? prev.garments.map((g) =>
                g.id === target.sourceGarmentId
                  ? {
                      ...g,
                      archivada: true,
                      estado: exitGarmentStatus,
                      segundaVida: {
                        ...g.segundaVida,
                        accionObjetivo: listingStatusToActionGoal(target.tipoPublicacion),
                        estadoConservacion: target.estadoConservacion,
                        precioSugeridoUsuario: target.precioMXN,
                        descripcionPublicacion: target.descripcion,
                        fechaEstado: now,
                      },
                    }
                  : g,
              )
            : prev.garments;

        const nextTransactions = [...(prev.circularTransactions || [])];
        if (exitGarmentStatus) {
          const txAction =
            exitGarmentStatus === 'vendida'
              ? 'venta_confirmada'
              : exitGarmentStatus === 'intercambiada'
                ? 'intercambio_confirmado'
                : 'donacion_confirmada';
          nextTransactions.unshift({
            id: `sl-tx-${now}-${Math.random().toString(36).slice(2, 6)}`,
            listingId: target.id,
            tituloPrenda: target.titulo,
            accion: txAction,
            montoMXN: target.tipoPublicacion === 'venta' ? target.precioMXN : null,
            contraparte: target.reservadaPor || 'Acuerdo local',
            addedToWardrobe: false,
            simulada: target.isSimulated,
            fecha: now,
          });
          toastMessage = `Publicación confirmada como ${newStatus}. La prenda salió del armario activo conservando su historial.`;
        } else if (!target.isOwnListing && newStatus === 'reservada') {
          nextTransactions.unshift({
            id: `sl-tx-${now}-${Math.random().toString(36).slice(2, 6)}`,
            listingId: target.id,
            tituloPrenda: target.titulo,
            accion: 'reserva_simulada',
            montoMXN: target.tipoPublicacion === 'venta' ? target.precioMXN : null,
            contraparte: target.publicadoPor,
            addedToWardrobe: false,
            simulada: true,
            fecha: now,
          });
          toastMessage = 'Prenda reservada de forma simulada.';
        } else if (newStatus === 'retirada') {
          toastMessage = 'Publicación retirada del catálogo.';
        } else if (newStatus === 'disponible') {
          toastMessage = 'Publicación marcada como disponible.';
        }

        return {
          ...prev,
          garments: nextGarments,
          circularListings: nextListings,
          circularTransactions: nextTransactions,
        };
      });

      showToast(toastMessage);
    },
    [updateData, showToast],
  );

  const handleDeleteCircularListing = useCallback(
    (listingId: string) => {
      const mode = data?.mode ?? 'real';
      void deleteGarmentImageFromDB(circularImgStorageKey(listingId), mode);
      updateData((prev) => ({
        ...prev,
        circularListings: (prev.circularListings || []).filter((l) => l.id !== listingId),
      }));
      showToast('Publicación eliminada.');
    },
    [data?.mode, updateData, showToast],
  );

  const handleSimulateCircularAcquire = useCallback(
    async ({
      listing,
      addToWardrobe,
      offeredGarment,
    }: {
      listing: CircularListing;
      addToWardrobe: boolean;
      offeredGarment: Garment | null;
    }) => {
      const mode = data?.mode ?? 'real';
      const now = Date.now();
      const acquiredStatus: CircularListingStatus =
        listing.tipoPublicacion === 'venta'
          ? 'vendida'
          : listing.tipoPublicacion === 'intercambio'
            ? 'intercambiada'
            : 'donada';
      const txAction: CircularTransactionRecord['accion'] =
        listing.tipoPublicacion === 'venta'
          ? 'compra_simulada'
          : listing.tipoPublicacion === 'intercambio'
            ? 'intercambio_simulado'
            : 'donacion_recibida_simulada';

      const acquiredGarment = addToWardrobe ? buildAcquiredGarmentFromListing(listing) : null;
      if (acquiredGarment) {
        const storedImg =
          listing.img ||
          (await loadGarmentImageFromDB(circularImgStorageKey(listing.id), mode)) ||
          null;
        if (storedImg) {
          await saveGarmentImageToDB(acquiredGarment.id, storedImg, mode);
        }
        acquiredGarment.img = null;
      }

      updateData((prev) => {
        const buyerName = prev.profile.nombre.trim() || 'Tú';
        const tx: CircularTransactionRecord = {
          id: `sl-tx-${now}-${Math.random().toString(36).slice(2, 6)}`,
          listingId: listing.id,
          tituloPrenda: listing.titulo,
          accion: txAction,
          montoMXN: listing.tipoPublicacion === 'venta' ? listing.precioMXN : null,
          contraparte: listing.publicadoPor,
          offeredGarmentId: offeredGarment?.id ?? null,
          acquiredGarmentId: acquiredGarment?.id ?? null,
          addedToWardrobe: Boolean(acquiredGarment),
          simulada: true,
          fecha: now,
          notas: offeredGarment
            ? `Intercambio simulado con «${offeredGarment.nombre}»`
            : undefined,
        };

        const nextListings = (prev.circularListings || []).map((l) => {
          if (l.id === listing.id) {
            return {
              ...l,
              estadoPublicacion: acquiredStatus,
              reservadaPor: buyerName,
              actualizadoEn: now,
            };
          }
          if (
            offeredGarment &&
            l.isOwnListing &&
            l.sourceGarmentId === offeredGarment.id &&
            (l.estadoPublicacion === 'disponible' || l.estadoPublicacion === 'reservada')
          ) {
            return {
              ...l,
              estadoPublicacion: 'intercambiada' as const,
              actualizadoEn: now,
            };
          }
          return l;
        });

        let nextGarments = prev.garments.map((g) => {
          if (offeredGarment && g.id === offeredGarment.id && isGarmentActive(g)) {
            return {
              ...g,
              archivada: true,
              estado: 'intercambiada' as const,
              segundaVida: {
                ...g.segundaVida,
                accionObjetivo: 'intercambiar' as const,
                fechaEstado: now,
                descripcionPublicacion:
                  g.segundaVida?.descripcionPublicacion ||
                  `Intercambiada por «${listing.titulo}» (Simulado)`,
              },
            };
          }
          return g;
        });

        if (acquiredGarment) {
          nextGarments = [acquiredGarment, ...nextGarments];
        }

        return {
          ...prev,
          garments: nextGarments,
          circularListings: nextListings,
          circularTransactions: [tx, ...(prev.circularTransactions || [])],
        };
      });

      const baseMsg =
        listing.tipoPublicacion === 'intercambio'
          ? 'Intercambio simulado registrado.'
          : listing.tipoPublicacion === 'donacion'
            ? 'Donación simulada registrada.'
            : 'Adquisición simulada registrada.';
      showToast(
        addToWardrobe
          ? `${baseMsg} La prenda se incorporó a tu armario activo.`
          : baseMsg,
      );
    },
    [data?.mode, updateData, showToast],
  );

  const handleDeleteGarment = useCallback(
    (id: string) => {
      const mode = data?.mode ?? 'real';
      void deleteGarmentImageFromDB(id, mode);
      updateData((prev) => ({
        ...prev,
        garments: prev.garments.filter((g) => g.id !== id),
        outfits: prev.outfits.filter((o) => !o.itemIds.includes(id)),
      }));
      setGarmentModalState({ open: false, garment: null });
      showToast('Prenda eliminada de tu armario.');
    },
    [data?.mode, updateData, showToast],
  );

  const handleLogGarmentWear = useCallback(
    (garmentId: string) => {
      const now = Date.now();
      const lastTap = lastLogTapRef.current[garmentId] || 0;
      if (now - lastTap < 3000) {
        showToast('Ya registraste este uso hace un momento.');
        return;
      }
      lastLogTapRef.current[garmentId] = now;

      updateData((prev) => ({
        ...prev,
        garments: prev.garments.map((g) =>
          g.id === garmentId ? { ...g, log: [...g.log, now] } : g,
        ),
      }));

      showToast('Uso confirmado en tu historial.', {
        label: 'Deshacer',
        action: () => {
          updateData((prev) => ({
            ...prev,
            garments: prev.garments.map((g) =>
              g.id === garmentId ? { ...g, log: g.log.filter((ts) => ts !== now) } : g,
            ),
          }));
          setToast(null);
        },
      });
    },
    [updateData, showToast],
  );

  const handleUndoLastGarmentWear = useCallback(
    (garmentId: string) => {
      updateData((prev) => ({
        ...prev,
        garments: prev.garments.map((g) =>
          g.id === garmentId && g.log.length > 0 ? { ...g, log: g.log.slice(0, -1) } : g,
        ),
      }));
      showToast('Último uso retirado.');
    },
    [updateData, showToast],
  );

  const handleSaveOutfit = useCallback(
    (outfit: Outfit) => {
      updateData((prev) => {
        const exists = prev.outfits.some((o) => o.id === outfit.id);
        return {
          ...prev,
          outfits: exists
            ? prev.outfits.map((o) => (o.id === outfit.id ? outfit : o))
            : [outfit, ...prev.outfits],
        };
      });
      showToast(outfit.favorito ? 'Outfit guardado en favoritos.' : 'Outfit registrado.');
    },
    [updateData, showToast],
  );

  const handleToggleOutfitFavorite = useCallback(
    (outfitId: string) => {
      updateData((prev) => ({
        ...prev,
        outfits: prev.outfits.map((o) =>
          o.id === outfitId ? { ...o, favorito: !o.favorito } : o,
        ),
      }));
    },
    [updateData],
  );

  const handleLogOutfitWear = useCallback(
    (outfit: Outfit, wearTimestamp: number) => {
      const key = `out-${outfit.id}`;
      const now = Date.now();
      if (now - (lastLogTapRef.current[key] || 0) < 3000) {
        showToast('Uso de outfit registrado hace un instante.');
        return;
      }
      lastLogTapRef.current[key] = now;
      const stamped = wearTimestamp || now;
      const itemIdSet = new Set(outfit.itemIds);

      updateData((prev) => {
        const activeIds = new Set(
          prev.garments.filter((g) => isGarmentActive(g)).map((g) => g.id),
        );
        if (!outfit.itemIds.every((id) => activeIds.has(id))) {
          return prev;
        }
        const hasOutfit = prev.outfits.some((o) => o.id === outfit.id);
        const nextOutfits = hasOutfit
          ? prev.outfits.map((o) =>
              o.id === outfit.id ? { ...o, usadoEn: [...o.usadoEn, stamped] } : o,
            )
          : [{ ...outfit, usadoEn: [...outfit.usadoEn, stamped] }, ...prev.outfits];

        return {
          ...prev,
          outfits: nextOutfits,
          garments: prev.garments.map((g) =>
            itemIdSet.has(g.id) ? { ...g, log: [...g.log, stamped] } : g,
          ),
        };
      });

      showToast('Uso del outfit y sus prendas registrado.', {
        label: 'Deshacer',
        action: () => {
          updateData((prev) => ({
            ...prev,
            outfits: prev.outfits.map((o) =>
              o.id === outfit.id
                ? { ...o, usadoEn: o.usadoEn.filter((ts) => ts !== stamped) }
                : o,
            ),
            garments: prev.garments.map((g) =>
              itemIdSet.has(g.id)
                ? { ...g, log: g.log.filter((ts) => ts !== stamped) }
                : g,
            ),
          }));
          setToast(null);
        },
      });
    },
    [updateData, showToast],
  );

  const handleDeleteOutfit = useCallback(
    (outfitId: string) => {
      const mode = data?.mode ?? 'real';
      void deleteGarmentImageFromDB(outfitVisStorageKey(outfitId), mode);
      updateData((prev) => ({
        ...prev,
        outfits: prev.outfits.filter((o) => o.id !== outfitId),
      }));
      showToast('Outfit eliminado de favoritos.');
    },
    [data?.mode, updateData, showToast],
  );

  const handleSaveEvaluation = useCallback(
    (evaluation: PurchaseEvaluation) => {
      updateData((prev) => ({
        ...prev,
        evaluations: [evaluation, ...prev.evaluations].slice(0, 50),
      }));
    },
    [updateData],
  );

  const handleAddToWaitlist = useCallback(
    (item: WaitlistItem) => {
      updateData((prev) => ({
        ...prev,
        waitlist: [item, ...prev.waitlist],
      }));
      setView('waitlist');
      showToast('Artículo guardado en tu lista de espera consciente.');
    },
    [updateData, showToast],
  );

  const handleUpdateWaitlistItem = useCallback(
    (item: WaitlistItem) => {
      updateData((prev) => ({
        ...prev,
        waitlist: prev.waitlist.map((w) => (w.id === item.id ? item : w)),
      }));
    },
    [updateData],
  );

  const handleWaitlistDecision = useCallback(
    (id: string, decision: WaitlistDecision) => {
      updateData((prev) => ({
        ...prev,
        waitlist: prev.waitlist.map((w) =>
          w.id === id
            ? {
                ...w,
                decision,
                decididoEn: decision === 'pendiente' ? null : Date.now(),
              }
            : w,
        ),
      }));
      if (decision === 'evitado') {
        showToast('Decisión confirmada: compra evitada registrada.');
      } else if (decision === 'comprado') {
        showToast('Decisión actualizada: artículo marcado como comprado.');
      } else {
        showToast('El artículo volvió a lista de espera pendiente.');
      }
    },
    [updateData, showToast],
  );

  const handleSwitchToDemo = useCallback(async () => {
    const demo = await switchToDemoWorkspaceInDB();
    setData(demo);
    showToast('Modo demostración activado (Sofía Martínez). Tus datos reales siguen intactos.');
  }, [showToast]);

  const handleResetDemo = useCallback(async () => {
    const freshDemo = await resetDemoWorkspaceInDB();
    setData(freshDemo);
    showToast('Datos de demostración restablecidos al estado inicial de Sofía.');
  }, [showToast]);

  const handleDeleteDemoAndReturnToReal = useCallback(async () => {
    const realWorkspace = await deleteDemoAndReturnToRealInDB();
    setData(realWorkspace);
    setConfirmClearDemoModal(false);
    setView('home');
    showToast('Datos de demostración eliminados. Regresaste a tu espacio real intacto.');
  }, [showToast]);

  const handleDeleteAll = useCallback(async () => {
    const emptyReal = await clearRealWorkspaceDB();
    setData(emptyReal);
    setView('home');
    showToast('Todos los datos de tu espacio real fueron eliminados.');
  }, [showToast]);

  const handleImportData = useCallback(
    async (imported: ConsumeLessData) => {
      const sanitizedImport: ConsumeLessData = {
        ...imported,
        mode: 'real',
        aiConsent: {
          consented: false,
          includeProfileInAI: false,
          consentedAt: null,
        },
      };
      const lightweight = await importWorkspaceWithImagesToDB(sanitizedImport);
      setData(lightweight);
      showToast('Respaldo importado en tu espacio real. Se solicitará nuevamente tu consentimiento para usar Gemini.');
    },
    [showToast],
  );

  const pendingWaitlistCount = useMemo(
    () => (data ? data.waitlist.filter((w) => w.decision === 'pendiente').length : 0),
    [data],
  );

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--cl-bg)] p-6">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 text-center"
        >
          <img src={BRAND_ICON_SRC} alt="ConsumeLess" className="h-14 w-14 rounded-[16px]" />
          <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--cl-ink)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--cl-pur-ink)]" />
            <span>Cargando ConsumeLess…</span>
          </div>
          <p className="text-[12.5px] text-[var(--cl-mute)]">
            Preparando tu armario e historial guardado localmente…
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--cl-bg)] text-[var(--cl-ink)] md:flex">
      {/* Barra lateral escritorio */}
      <aside className="hidden w-[256px] shrink-0 flex-col justify-between border-r border-[var(--cl-line)] bg-[var(--cl-card)] p-4 md:sticky md:top-0 md:flex md:h-screen">
        <div className="space-y-5 overflow-y-auto">
          <div className="flex items-center gap-2.5 px-1">
            <img
              src={BRAND_ICON_SRC}
              alt="ConsumeLess"
              className="h-10 w-10 shrink-0 rounded-[12px]"
            />
            <div className="min-w-0">
              <p className="truncate text-[16px] font-extrabold text-[var(--cl-ink)]">
                ConsumeLess
              </p>
              <p className="truncate text-[11px] text-[var(--cl-mute)]">
                Menos consumo, más posibilidades
              </p>
            </div>
          </div>

          <nav aria-label="Navegación principal" className="space-y-1">
            {DESKTOP_NAV.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'wardrobe') setWardrobeInitialCategory('Todo');
                    setView(item.id);
                  }}
                  className={`flex min-h-[42px] w-full items-center justify-between gap-2.5 rounded-[12px] px-3 py-2 text-[13px] font-bold transition-colors ${
                    active
                      ? 'cl-grad text-white'
                      : 'text-[var(--cl-mute)] hover:bg-[var(--cl-soft)] hover:text-[var(--cl-ink)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'waitlist' && pendingWaitlistCount > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                        active
                          ? 'bg-white/25 text-white'
                          : 'bg-[var(--cl-soft)] text-[var(--cl-pur-ink)]'
                      }`}
                    >
                      {pendingWaitlistCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[var(--cl-line)] pt-3">
          <button
            type="button"
            onClick={handleToggleThemeQuick}
            className="cl-btn-sec flex min-h-[40px] w-full items-center justify-between rounded-[12px] px-3 py-2 text-[12.5px] font-bold"
          >
            <span>Cambiar apariencia</span>
            {isDarkActive ? (
              <Sun className="h-4 w-4 text-[var(--cl-pur-ink)]" />
            ) : (
              <Moon className="h-4 w-4 text-[var(--cl-pur-ink)]" />
            )}
          </button>
        </div>
      </aside>

      {/* Cabecera móvil compacta */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[var(--cl-line)] bg-[var(--cl-card)]/95 px-4 py-2.5 backdrop-blur-xs md:hidden">
        <button
          type="button"
          onClick={() => setView('home')}
          className="flex items-center gap-2 text-left"
        >
          <img
            src={BRAND_ICON_SRC}
            alt="ConsumeLess"
            className="h-8 w-8 rounded-[10px]"
          />
          <div>
            <p className="text-[14.5px] font-extrabold leading-tight text-[var(--cl-ink)]">
              ConsumeLess
            </p>
            <p className="text-[10.5px] leading-tight text-[var(--cl-mute)]">
              Menos consumo, más posibilidades
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={handleToggleThemeQuick}
          aria-label="Cambiar tema claro u oscuro"
          className="cl-btn-sec flex h-10 w-10 items-center justify-center rounded-[12px]"
        >
          {isDarkActive ? (
            <Sun className="h-4 w-4" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </button>
      </header>

      {/* Contenido principal */}
      <main className="flex-1 pb-[calc(76px+env(safe-area-inset-bottom,0px))] md:pb-8">
        <div className="mx-auto w-full max-w-[1060px] px-4 py-5 sm:px-6">
          {data.mode === 'demo' && view !== 'home' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--cl-pur)]/35 bg-[var(--cl-soft)] px-3.5 py-2 text-[12px]">
              <div className="flex items-center gap-2 font-semibold text-[var(--cl-ink)]">
                <FlaskConical className="h-4 w-4 shrink-0 text-[var(--cl-pur-ink)]" />
                <span>
                  Modo demostración · <strong>Sofía Martínez</strong> (tus datos reales están
                  protegidos aparte)
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setView('profile')}
                  className="font-bold text-[var(--cl-blue-ink)] hover:underline"
                >
                  Configuración demo
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearDemoModal(true)}
                  className="font-bold text-[var(--cl-pur-ink)] hover:underline"
                >
                  Salir al espacio real
                </button>
              </div>
            </div>
          )}

          <ErrorBoundary
            key={view}
            fallbackTitle="Ocurrió un problema en esta sección"
            resetLabel="Volver al inicio"
            onReset={() => setView('home')}
          >
          {view === 'home' && (
            <HomeView
              data={data}
              onGoToWardrobe={() => {
                setWardrobeInitialCategory('Todo');
                setView('wardrobe');
              }}
              onGoToOutfits={() => setView('outfits')}
              onGoToEvaluator={() => setView('evaluate')}
              onGoToWaitlist={() => setView('waitlist')}
              onGoToForgotten={() => setView('forgotten')}
              onGoToSecondLife={(garmentId) => {
                setPreselectedSecondLifeId(garmentId || '');
                setView('secondlife');
              }}
              onGoToStats={() => setView('stats')}
              onGoToProfile={() => setView('profile')}
              onAddGarment={() => setGarmentModalState({ open: true, garment: null })}
              onGenerateWithGarment={(id) => {
                setPreselectedOutfitGarmentId(id);
                setView('outfits');
              }}
              onLogOutfitWear={(outfit) => handleLogOutfitWear(outfit, Date.now())}
              onSwitchToDemo={() => void handleSwitchToDemo()}
              onStartEmptyReal={() => setConfirmClearDemoModal(true)}
            />
          )}

          {view === 'wardrobe' && (
            <WardrobeView
              key={wardrobeInitialCategory}
              garments={data.garments}
              customStyles={data.profile.estilosPersonalizados}
              customColors={data.profile.coloresPersonalizados}
              initialCategory={wardrobeInitialCategory}
              onAddClick={() => setGarmentModalState({ open: true, garment: null })}
              onEditGarment={(garment) => setGarmentModalState({ open: true, garment })}
              onLogWear={handleLogGarmentWear}
              onLoadDemo={() => void handleSwitchToDemo()}
            />
          )}

          {view === 'forgotten' && (
            <ForgottenView
              garments={data.garments}
              onGenerateWithGarment={(id) => {
                setPreselectedOutfitGarmentId(id);
                setView('outfits');
              }}
              onLogWear={handleLogGarmentWear}
              onAddGarment={() => setGarmentModalState({ open: true, garment: null })}
              onGoToSecondLife={(garmentId) => {
                setPreselectedSecondLifeId(garmentId || '');
                setView('secondlife');
              }}
            />
          )}

          {view === 'secondlife' && (
            <SecondLifeView
              garments={data.garments}
              profile={data.profile}
              circularListings={data.circularListings || []}
              circularTransactions={data.circularTransactions || []}
              workspaceMode={data.mode}
              aiAvailable={aiAvailable}
              aiConsented={data.aiConsent.consented}
              includeProfileInAI={data.aiConsent.includeProfileInAI}
              preselectedGarmentId={preselectedSecondLifeId}
              onRequestConsent={handleRequestConsent}
              onUpdateGarment={handleUpdateGarmentSecondLife}
              onPublishListing={(input) => void handlePublishCircularListing(input)}
              onUpdateListing={handleUpdateCircularListing}
              onChangeListingStatus={handleChangeCircularListingStatus}
              onDeleteListing={handleDeleteCircularListing}
              onSimulateAcquire={(params) => void handleSimulateCircularAcquire(params)}
              onAddToWaitlist={handleAddToWaitlist}
              onGenerateOutfitWithGarment={(id) => {
                setPreselectedOutfitGarmentId(id);
                setView('outfits');
              }}
              onLogWear={handleLogGarmentWear}
              onGoToWardrobe={() => setView('wardrobe')}
              onGoToProfile={() => setView('profile')}
              onToast={(msg) => showToast(msg)}
            />
          )}

          {view === 'outfits' && (
            <OutfitsView
              garments={data.garments}
              outfits={data.outfits}
              profile={data.profile}
              workspaceMode={data.mode}
              visualSummary={data.visualSummary}
              aiAvailable={aiAvailable}
              imageGenerationAvailable={imageGenerationAvailable}
              imageGenerationReason={imageGenerationReason}
              onImageGenerationBlocked={(reason) => {
                setImageGenerationAvailable(false);
                setImageGenerationReason(reason);
              }}
              aiConsented={data.aiConsent.consented}
              includeProfileInAI={data.aiConsent.includeProfileInAI}
              preselectedGarmentId={preselectedOutfitGarmentId}
              onRequestConsent={handleRequestConsent}
              onSaveOutfit={handleSaveOutfit}
              onToggleFavorite={handleToggleOutfitFavorite}
              onLogOutfitWear={handleLogOutfitWear}
              onDeleteOutfit={handleDeleteOutfit}
              onGoToWardrobe={() => setView('wardrobe')}
              onGoToForgotten={() => setView('forgotten')}
              onToast={(msg) => showToast(msg)}
            />
          )}

          {view === 'evaluate' && (
            <EvaluatorView
              garments={data.garments}
              profile={data.profile}
              aiAvailable={aiAvailable}
              aiConsented={data.aiConsent.consented}
              includeProfileInAI={data.aiConsent.includeProfileInAI}
              onRequestConsent={handleRequestConsent}
              onGenerateWithGarment={(id) => {
                setPreselectedOutfitGarmentId(id);
                setView('outfits');
              }}
              onSaveEvaluation={handleSaveEvaluation}
              onAddToWaitlist={handleAddToWaitlist}
            />
          )}

          {view === 'waitlist' && (
            <WaitlistView
              waitlist={data.waitlist}
              garments={data.garments}
              profile={data.profile}
              aiAvailable={aiAvailable}
              aiConsented={data.aiConsent.consented}
              includeProfileInAI={data.aiConsent.includeProfileInAI}
              onRequestConsent={handleRequestConsent}
              onUpdateWaitlistItem={handleUpdateWaitlistItem}
              onDecisionChange={handleWaitlistDecision}
              onGoToEvaluator={() => setView('evaluate')}
              onGoToWardrobeCategory={(category) => {
                setWardrobeInitialCategory(category);
                setView('wardrobe');
              }}
              onGoToOutfitsRare={() => {
                setPreselectedOutfitGarmentId('rare');
                setView('outfits');
              }}
            />
          )}

          {view === 'stats' && (
            <StatsView
              data={data}
              onGoToWardrobe={() => setView('wardrobe')}
              onGoToWaitlist={() => setView('waitlist')}
            />
          )}

          {view === 'profile' && (
            <ProfileView
              data={data}
              aiAvailable={aiAvailable}
              onRequestConsent={handleRequestConsent}
              onUpdateProfile={(profile: UserProfile) =>
                updateData((prev) => ({ ...prev, profile }))
              }
              onUpdateConsent={(aiConsent: AIConsentState) =>
                updateData((prev) => ({ ...prev, aiConsent }))
              }
              onUpdateVisualReferences={(visualReferences: VisualReferenceImage[]) =>
                updateData((prev) => ({ ...prev, visualReferences }))
              }
              onUpdateVisualSummary={(visualSummary: VisualStyleSummary) =>
                updateData((prev) => ({ ...prev, visualSummary }))
              }
              onImportData={handleImportData}
              onSwitchToDemo={() => void handleSwitchToDemo()}
              onResetDemo={() => void handleResetDemo()}
              onDeleteDemo={() => void handleDeleteDemoAndReturnToReal()}
              onDeleteAll={() => void handleDeleteAll()}
              onToast={(msg) => showToast(msg)}
            />
          )}

          {view === 'more' && (
            <div className="space-y-3">
              <div>
                <h1 className="text-[24px] font-extrabold tracking-tight text-[var(--cl-ink)]">
                  Más herramientas
                </h1>
                <p className="text-[13px] text-[var(--cl-mute)]">
                  Accede a segunda vida, recuperación, lista de espera, estadísticas y configuración.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[
                  {
                    id: 'secondlife' as const,
                    title: 'Segunda vida',
                    desc: 'Publica prendas, explora opciones de segunda mano y evalúa antes de adquirir.',
                    icon: Recycle,
                  },
                  {
                    id: 'forgotten' as const,
                    title: 'Prendas olvidadas',
                    desc: 'Redescubre lo que nunca usas o dejaste guardado.',
                    icon: Sparkles,
                  },
                  {
                    id: 'waitlist' as const,
                    title: `Lista de espera (${pendingWaitlistCount})`,
                    desc: 'Tiempos de reflexión y decisiones conscientes.',
                    icon: Clock,
                  },
                  {
                    id: 'stats' as const,
                    title: 'Estadísticas reales',
                    desc: 'Aprovechamiento, costo por uso y cambios de urgencia.',
                    icon: BarChart3,
                  },
                  {
                    id: 'profile' as const,
                    title: 'Perfil, inspiración y respaldos',
                    desc: 'Estilos, referencias visuales, prioridades, privacidad y JSON.',
                    icon: User,
                  },
                ].map((entry) => {
                  const Icon = entry.icon;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setView(entry.id)}
                      className="cl-card flex items-center gap-3 p-4 text-left"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[var(--cl-soft)] text-[var(--cl-pur-ink)]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-[14.5px] font-bold text-[var(--cl-ink)]">
                          {entry.title}
                        </p>
                        <p className="text-[12px] text-[var(--cl-mute)]">{entry.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          </ErrorBoundary>
        </div>
      </main>

      {/* Navegación inferior fija para móvil */}
      <nav
        aria-label="Navegación móvil"
        className="fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-[var(--cl-line)] bg-[var(--cl-card)]/95 px-1 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom,0px))] backdrop-blur-xs md:hidden"
      >
        {(
          [
            { id: 'home', label: 'Inicio', icon: Home },
            { id: 'wardrobe', label: 'Armario', icon: Shirt },
            { id: 'outfits', label: 'Outfits', icon: Wand2 },
            { id: 'evaluate', label: 'Evaluar', icon: SearchCheck },
            { id: 'more', label: 'Más', icon: Menu },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isMoreSub =
            tab.id === 'more' &&
            (view === 'more' ||
              view === 'secondlife' ||
              view === 'forgotten' ||
              view === 'waitlist' ||
              view === 'stats' ||
              view === 'profile');
          const active = view === tab.id || isMoreSub;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === 'wardrobe') setWardrobeInitialCategory('Todo');
                setView(tab.id);
              }}
              className={`flex min-h-[46px] min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-[12px] px-2 py-1 text-[11px] font-bold ${
                active ? 'text-[var(--cl-pur-ink)]' : 'text-[var(--cl-mute)]'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modal de creación/edición de prenda */}
      {garmentModalState.open && (
        <ErrorBoundary
          fallbackTitle="No se pudo mostrar el formulario de prenda"
          resetLabel="Cerrar formulario"
          onReset={() => setGarmentModalState({ open: false, garment: null })}
        >
          <GarmentFormModal
            existing={
              garmentModalState.garment
                ? data.garments.find((g) => g.id === garmentModalState.garment?.id) ??
                  garmentModalState.garment
                : null
            }
            workspaceMode={data.mode}
            customStyles={data.profile.estilosPersonalizados}
            customColors={data.profile.coloresPersonalizados}
            aiAvailable={aiAvailable}
            aiConsented={data.aiConsent.consented}
            onRequestConsent={handleRequestConsent}
            onSave={handleSaveGarment}
            onDelete={handleDeleteGarment}
            onLogWear={handleLogGarmentWear}
            onUndoLastWear={handleUndoLastGarmentWear}
            onClose={() => setGarmentModalState({ open: false, garment: null })}
            onToast={(msg) => showToast(msg)}
          />
        </ErrorBoundary>
      )}

      {/* Modal de consentimiento explícito para Gemini */}
      {consentPrompt && (
        <ConsentModal
          initialIncludeProfile={data.aiConsent.includeProfileInAI}
          actionDescription={consentPrompt.reason}
          onAccept={handleConsentAccept}
          onCancel={() => setConsentPrompt(null)}
        />
      )}

      {/* Modal para salir de Modo Demostración */}
      {confirmClearDemoModal && (
        <ModalShell
          title="Salir del modo demostración"
          onClose={() => setConfirmClearDemoModal(false)}
        >
          <div className="space-y-3 text-[13px]">
            <p className="text-[var(--cl-ink)]">
              Se eliminarán los datos ficticios de demostración de <strong>Sofía Martínez</strong> y
              regresarás inmediatamente a tu <strong>espacio real</strong>. Tus prendas y estadísticas
              reales guardadas se conservan intactas.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearDemoModal(false)}
                className="cl-btn-sec min-h-[44px] rounded-[14px] font-bold"
              >
                Seguir en demo
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteDemoAndReturnToReal()}
                className="cl-grad min-h-[44px] rounded-[14px] font-bold text-white"
              >
                Volver a mi espacio real
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Notificación tipo Toast con deshacer */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-[calc(80px+env(safe-area-inset-bottom,0px))] left-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-[16px] bg-[var(--cl-navy)] px-4 py-3 text-[13px] font-semibold text-white shadow-lg md:bottom-6"
        >
          <span>{toast.message}</span>
          {toast.undoLabel && toast.onUndo && (
            <button
              type="button"
              onClick={toast.onUndo}
              className="shrink-0 rounded-[10px] bg-white/20 px-3 py-1 text-[12px] font-bold text-white hover:bg-white/30"
            >
              {toast.undoLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
