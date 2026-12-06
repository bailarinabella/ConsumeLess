import {
  createDefaultProfile,
  createDemoWorkspace,
  createEmptyVisualSummary,
  createEmptyWorkspace,
} from '../constants/brand';
import {
  CIRCULAR_LISTING_STATUSES,
  CIRCULAR_LISTING_TYPES,
  CLIMATE_PREFERENCES,
  DRESSING_PRIORITIES,
  FIT_OPTIONS,
  GARMENT_CATEGORIES,
  GARMENT_STATUSES,
  OCCASIONS,
  SEASONS,
  STYLES,
  type CircularListing,
  type CircularListingStatus,
  type CircularListingType,
  type CircularTransactionAction,
  type CircularTransactionRecord,
  type ClimatePreference,
  type ConsumeLessData,
  type CustomColorItem,
  type DressingPriority,
  type FitOption,
  type Garment,
  type GarmentStatus,
  type Outfit,
  type PurchaseEvaluation,
  type VisualReferenceImage,
  type VisualStyleSummary,
  type WaitlistItem,
} from '../types/domain';
import {
  createThumbnailFromDataUrl,
  isSafeDisplayImageUrl,
  isSafeImageDataUrl,
  resolveImageAsDataUrl,
} from '../utils/image';

const DB_NAME = 'consumeless_db';
const DB_VERSION = 2;
const STORE_NAME = 'app_state';
const IMAGE_STORE_NAME = 'garment_images';

const LEGACY_RECORD_KEY = 'current';
const REAL_RECORD_KEY = 'real';
const DEMO_RECORD_KEY = 'demo';
const MODE_RECORD_KEY = 'active_mode';
const DEMO_IMG_PREFIX = 'demo-img::';

export type WorkspaceMode = 'real' | 'demo';

export function refImageStorageKey(id: string): string {
  return `ref-${id}`;
}

export function outfitVisStorageKey(id: string): string {
  return `vis-${id}`;
}

export function circularImgStorageKey(id: string): string {
  return `sl-${id}`;
}

function scopedImageKey(id: string, mode: WorkspaceMode = 'real'): string {
  return mode === 'demo' ? `${DEMO_IMG_PREFIX}${id}` : id;
}

function isDemoImageKey(key: string): boolean {
  return key.startsWith(DEMO_IMG_PREFIX);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        db.createObjectStore(IMAGE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('No se pudo abrir la base de datos local.'));
  });
}

function stripImagesForState(data: ConsumeLessData): ConsumeLessData {
  return {
    ...data,
    garments: data.garments.map((g) => (g.img ? { ...g, img: null } : g)),
    visualReferences: data.visualReferences.map((r) => (r.img ? { ...r, img: null } : r)),
    outfits: data.outfits.map((o) =>
      o.visualizacion?.img
        ? { ...o, visualizacion: { ...o.visualizacion, img: null } }
        : o,
    ),
    circularListings: (data.circularListings || []).map((l) => (l.img ? { ...l, img: null } : l)),
  };
}

export async function saveGarmentImageToDB(
  id: string,
  dataUrl: string | null,
  mode: WorkspaceMode = 'real',
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const key = scopedImageKey(id, mode);
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(IMAGE_STORE_NAME);
    if (dataUrl && isSafeImageDataUrl(dataUrl)) {
      store.put(dataUrl, key);
    } else {
      store.delete(key);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('No se pudo guardar la fotografía en IndexedDB.'));
    };
  });
}

export async function loadGarmentImageFromDB(
  id: string,
  mode: WorkspaceMode = 'real',
): Promise<string | null> {
  if (typeof indexedDB === 'undefined') return null;
  const key = scopedImageKey(id, mode);
  try {
    const db = await openDatabase();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readonly');
      const store = tx.objectStore(IMAGE_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val =
          typeof req.result === 'string' && isSafeImageDataUrl(req.result) ? req.result : null;
        resolve(val);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function deleteGarmentImageFromDB(
  id: string,
  mode: WorkspaceMode = 'real',
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const key = scopedImageKey(id, mode);
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      tx.objectStore(IMAGE_STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Silencioso en caso de que IndexedDB no esté disponible
  }
}

async function clearScopedImagesDB(mode: WorkspaceMode): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IMAGE_STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          if (typeof cursor.key === 'string') {
            const belongsToDemo = isDemoImageKey(cursor.key);
            if ((mode === 'demo' && belongsToDemo) || (mode === 'real' && !belongsToDemo)) {
              cursor.delete();
            }
          }
          cursor.continue();
        }
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignorar si no está disponible
  }
}

async function loadAllGarmentImagesMap(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (typeof indexedDB === 'undefined') return map;
  try {
    const db = await openDatabase();
    return await new Promise<Map<string, string>>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readonly');
      const store = tx.objectStore(IMAGE_STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            map.set(cursor.key, cursor.value);
          }
          cursor.continue();
        }
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => {
        db.close();
        resolve(map);
      };
    });
  } catch {
    return map;
  }
}

async function offloadInlineImages(data: ConsumeLessData): Promise<ConsumeLessData> {
  const hasInlineGarmentImages = data.garments.some((g) => Boolean(g.img));
  const hasInlineRefImages = data.visualReferences.some((r) => Boolean(r.img));
  const hasInlineVisImages = data.outfits.some((o) => Boolean(o.visualizacion?.img));
  const hasInlineCircularImages = (data.circularListings || []).some((l) => Boolean(l.img));
  if (
    !hasInlineGarmentImages &&
    !hasInlineRefImages &&
    !hasInlineVisImages &&
    !hasInlineCircularImages
  ) {
    return data;
  }

  const migratedGarments: Garment[] = await Promise.all(
    data.garments.map(async (g) => {
      if (!g.img) return g;
      try {
        await saveGarmentImageToDB(g.id, g.img, data.mode);
        const thumb = g.thumb || (await createThumbnailFromDataUrl(g.img));
        return { ...g, thumb: thumb || g.img, img: null };
      } catch {
        return g;
      }
    }),
  );

  const migratedRefs: VisualReferenceImage[] = await Promise.all(
    data.visualReferences.map(async (r) => {
      if (!r.img) return r;
      try {
        await saveGarmentImageToDB(refImageStorageKey(r.id), r.img, data.mode);
        const thumb = r.thumb || (await createThumbnailFromDataUrl(r.img));
        return { ...r, thumb: thumb || r.img, img: null };
      } catch {
        return r;
      }
    }),
  );

  const migratedOutfits: Outfit[] = await Promise.all(
    data.outfits.map(async (o) => {
      if (!o.visualizacion?.img) return o;
      try {
        await saveGarmentImageToDB(outfitVisStorageKey(o.id), o.visualizacion.img, data.mode);
        return {
          ...o,
          visualizacion: { ...o.visualizacion, img: null },
        };
      } catch {
        return o;
      }
    }),
  );

  const migratedCircular: CircularListing[] = await Promise.all(
    (data.circularListings || []).map(async (l) => {
      if (!l.img) return l;
      try {
        await saveGarmentImageToDB(circularImgStorageKey(l.id), l.img, data.mode);
        const thumb = l.thumb || (await createThumbnailFromDataUrl(l.img));
        return { ...l, thumb: thumb || l.img, img: null };
      } catch {
        return l;
      }
    }),
  );

  const lightweight: ConsumeLessData = {
    ...data,
    garments: migratedGarments,
    visualReferences: migratedRefs,
    outfits: migratedOutfits,
    circularListings: migratedCircular,
  };
  void saveWorkspaceToDB(lightweight);
  return lightweight;
}

export async function loadWorkspaceFromDB(): Promise<ConsumeLessData> {
  try {
    const db = await openDatabase();
    const state = await new Promise<{
      activeMode: unknown;
      realRaw: unknown;
      demoRaw: unknown;
      legacyRaw: unknown;
    }>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const reqMode = store.get(MODE_RECORD_KEY);
      const reqReal = store.get(REAL_RECORD_KEY);
      const reqDemo = store.get(DEMO_RECORD_KEY);
      const reqLegacy = store.get(LEGACY_RECORD_KEY);

      tx.oncomplete = () => {
        db.close();
        resolve({
          activeMode: reqMode.result,
          realRaw: reqReal.result,
          demoRaw: reqDemo.result,
          legacyRaw: reqLegacy.result,
        });
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });

    // Migración automática transparente desde esquema anterior (`current`)
    if (!state.activeMode && state.legacyRaw) {
      const legacyCheck = validateAndSanitizeWorkspace(state.legacyRaw);
      if (legacyCheck.ok) {
        const migrated = await offloadInlineImages(legacyCheck.data);
        await saveWorkspaceToDB(migrated);
        return migrated;
      }
    }

    const mode: WorkspaceMode = state.activeMode === 'demo' ? 'demo' : 'real';
    const rawTarget = mode === 'demo' ? state.demoRaw : state.realRaw;

    if (!rawTarget) {
      return mode === 'demo' ? createDemoWorkspace() : createEmptyWorkspace();
    }

    const check = validateAndSanitizeWorkspace(rawTarget);
    if (!check.ok) {
      return mode === 'demo' ? createDemoWorkspace() : createEmptyWorkspace();
    }

    const normalized: ConsumeLessData = { ...check.data, mode };
    return await offloadInlineImages(normalized);
  } catch {
    return createEmptyWorkspace();
  }
}

export async function saveWorkspaceToDB(data: ConsumeLessData): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDatabase();
  const mode: WorkspaceMode = data.mode === 'demo' ? 'demo' : 'real';
  const recordKey = mode === 'demo' ? DEMO_RECORD_KEY : REAL_RECORD_KEY;

  const inlineGarmentImages = data.garments.filter((g) => Boolean(g.img));
  const inlineRefImages = data.visualReferences.filter((r) => Boolean(r.img));
  const inlineVisImages = data.outfits.filter((o) => Boolean(o.visualizacion?.img));
  const inlineCircularImages = (data.circularListings || []).filter((l) => Boolean(l.img));
  const hasAnyImage =
    inlineGarmentImages.length > 0 ||
    inlineRefImages.length > 0 ||
    inlineVisImages.length > 0 ||
    inlineCircularImages.length > 0;
  const lightweight = stripImagesForState({ ...data, mode });

  await new Promise<void>((resolve, reject) => {
    const stores = hasAnyImage ? [STORE_NAME, IMAGE_STORE_NAME] : [STORE_NAME];
    const tx = db.transaction(stores, 'readwrite');
    const stateStore = tx.objectStore(STORE_NAME);
    stateStore.put(lightweight, recordKey);
    stateStore.put(mode, MODE_RECORD_KEY);

    if (hasAnyImage) {
      const imgStore = tx.objectStore(IMAGE_STORE_NAME);
      for (const g of inlineGarmentImages) {
        if (g.img && isSafeImageDataUrl(g.img)) {
          imgStore.put(g.img, scopedImageKey(g.id, mode));
        }
      }
      for (const r of inlineRefImages) {
        if (r.img && isSafeImageDataUrl(r.img)) {
          imgStore.put(r.img, scopedImageKey(refImageStorageKey(r.id), mode));
        }
      }
      for (const o of inlineVisImages) {
        if (o.visualizacion?.img && isSafeImageDataUrl(o.visualizacion.img)) {
          imgStore.put(o.visualizacion.img, scopedImageKey(outfitVisStorageKey(o.id), mode));
        }
      }
      for (const l of inlineCircularImages) {
        if (l.img && isSafeImageDataUrl(l.img)) {
          imgStore.put(l.img, scopedImageKey(circularImgStorageKey(l.id), mode));
        }
      }
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('No se pudo guardar en IndexedDB.'));
    };
  });
}

export async function switchToDemoWorkspaceInDB(): Promise<ConsumeLessData> {
  try {
    const db = await openDatabase();
    const existingDemoRaw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DEMO_RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });

    if (existingDemoRaw) {
      const check = validateAndSanitizeWorkspace(existingDemoRaw);
      if (check.ok) {
        const demoData: ConsumeLessData = { ...check.data, mode: 'demo' };
        await saveWorkspaceToDB(demoData);
        return demoData;
      }
    }
  } catch {
    // Continuar con creación limpia de demo
  }

  const freshDemo = createDemoWorkspace();
  await saveWorkspaceToDB(freshDemo);
  return freshDemo;
}

export async function resetDemoWorkspaceInDB(): Promise<ConsumeLessData> {
  await clearScopedImagesDB('demo');
  const freshDemo = createDemoWorkspace();
  await saveWorkspaceToDB(freshDemo);
  return freshDemo;
}

export async function deleteDemoAndReturnToRealInDB(): Promise<ConsumeLessData> {
  await clearScopedImagesDB('demo');

  try {
    const db = await openDatabase();
    const realRaw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(DEMO_RECORD_KEY);
      store.put('real', MODE_RECORD_KEY);
      const reqReal = store.get(REAL_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(reqReal.result);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });

    if (realRaw) {
      const check = validateAndSanitizeWorkspace(realRaw);
      if (check.ok) {
        return { ...check.data, mode: 'real' };
      }
    }
  } catch {
    // Regresar espacio real en cero si falla lectura
  }

  const emptyReal = createEmptyWorkspace();
  await saveWorkspaceToDB(emptyReal);
  return emptyReal;
}

export async function clearRealWorkspaceDB(): Promise<ConsumeLessData> {
  await clearScopedImagesDB('real');
  const emptyReal = createEmptyWorkspace();
  if (typeof indexedDB !== 'undefined') {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(LEGACY_RECORD_KEY);
      store.put(emptyReal, REAL_RECORD_KEY);
      store.put('real', MODE_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('No se pudo eliminar el espacio real local.'));
      };
    });
  }
  return emptyReal;
}

export async function hasRealWorkspaceDataInDB(): Promise<{
  exists: boolean;
  garmentCount: number;
  outfitCount: number;
  waitlistCount: number;
}> {
  if (typeof indexedDB === 'undefined') {
    return { exists: false, garmentCount: 0, outfitCount: 0, waitlistCount: 0 };
  }
  try {
    const db = await openDatabase();
    const realRaw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(REAL_RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    if (!realRaw) {
      return { exists: false, garmentCount: 0, outfitCount: 0, waitlistCount: 0 };
    }
    const check = validateAndSanitizeWorkspace(realRaw);
    if (!check.ok) {
      return { exists: false, garmentCount: 0, outfitCount: 0, waitlistCount: 0 };
    }
    const gCount = check.data.garments.length;
    const oCount = check.data.outfits.length;
    const wCount = check.data.waitlist.length;
    return {
      exists:
        gCount > 0 ||
        oCount > 0 ||
        wCount > 0 ||
        check.data.evaluations.length > 0 ||
        check.data.visualReferences.length > 0 ||
        check.data.circularListings.length > 0 ||
        check.data.circularTransactions.length > 0,
      garmentCount: gCount,
      outfitCount: oCount,
      waitlistCount: wCount,
    };
  } catch {
    return { exists: false, garmentCount: 0, outfitCount: 0, waitlistCount: 0 };
  }
}

export async function exportFullWorkspaceFromDB(
  data: ConsumeLessData,
): Promise<ConsumeLessData> {
  const imageMap = await loadAllGarmentImagesMap();
  const mode: WorkspaceMode = data.mode === 'demo' ? 'demo' : 'real';

  const garments = await Promise.all(
    data.garments.map(async (g) => {
      const stored = imageMap.get(scopedImageKey(g.id, mode)) ?? g.img ?? null;
      const resolved = stored || (await resolveImageAsDataUrl(g.thumb)) || g.thumb || null;
      return { ...g, img: resolved };
    }),
  );

  const visualReferences = await Promise.all(
    data.visualReferences.map(async (r) => {
      const stored =
        imageMap.get(scopedImageKey(refImageStorageKey(r.id), mode)) ?? r.img ?? null;
      const resolved = stored || (await resolveImageAsDataUrl(r.thumb)) || r.thumb || null;
      return { ...r, img: resolved };
    }),
  );

  const outfits = data.outfits.map((o) =>
    o.visualizacion
      ? {
          ...o,
          visualizacion: {
            ...o.visualizacion,
            img:
              imageMap.get(scopedImageKey(outfitVisStorageKey(o.id), mode)) ??
              o.visualizacion.img ??
              null,
          },
        }
      : o,
  );

  const circularListings = await Promise.all(
    (data.circularListings || []).map(async (l) => {
      const stored =
        imageMap.get(scopedImageKey(circularImgStorageKey(l.id), mode)) ?? l.img ?? null;
      const sourceGarmentImg =
        !stored && l.sourceGarmentId
          ? imageMap.get(scopedImageKey(l.sourceGarmentId, mode)) ?? null
          : null;
      const resolved =
        stored || sourceGarmentImg || (await resolveImageAsDataUrl(l.thumb)) || l.thumb || null;
      return { ...l, img: resolved };
    }),
  );

  return {
    ...data,
    garments,
    visualReferences,
    outfits,
    circularListings,
  };
}

export async function importWorkspaceWithImagesToDB(
  data: ConsumeLessData,
): Promise<ConsumeLessData> {
  // Un respaldo personal importado entra al espacio real para no mezclarse con el espacio demo
  const targetMode: WorkspaceMode = 'real';
  await clearScopedImagesDB(targetMode);

  const lightweightGarments: Garment[] = await Promise.all(
    data.garments.map(async (g) => {
      const fullImg = g.img;
      if (fullImg && isSafeImageDataUrl(fullImg)) {
        try {
          await saveGarmentImageToDB(g.id, fullImg, targetMode);
          const thumb = g.thumb || (await createThumbnailFromDataUrl(fullImg));
          return {
            ...g,
            thumb: thumb || g.thumb || null,
            img: null,
          };
        } catch {
          return g;
        }
      }
      return { ...g, img: null };
    }),
  );

  const lightweightRefs: VisualReferenceImage[] = await Promise.all(
    data.visualReferences.map(async (r) => {
      const fullImg = r.img;
      if (fullImg && isSafeImageDataUrl(fullImg)) {
        try {
          await saveGarmentImageToDB(refImageStorageKey(r.id), fullImg, targetMode);
          const thumb = r.thumb || (await createThumbnailFromDataUrl(fullImg));
          return {
            ...r,
            thumb: thumb || r.thumb || null,
            img: null,
          };
        } catch {
          return r;
        }
      }
      return { ...r, img: null };
    }),
  );

  const lightweightOutfits: Outfit[] = await Promise.all(
    data.outfits.map(async (o) => {
      const visImg = o.visualizacion?.img;
      if (o.visualizacion && visImg && isSafeImageDataUrl(visImg)) {
        try {
          await saveGarmentImageToDB(outfitVisStorageKey(o.id), visImg, targetMode);
          return {
            ...o,
            visualizacion: { ...o.visualizacion, img: null },
          };
        } catch {
          return o;
        }
      }
      return o;
    }),
  );

  const lightweightCircular: CircularListing[] = await Promise.all(
    (data.circularListings || []).map(async (l) => {
      const fullImg = l.img;
      if (fullImg && isSafeImageDataUrl(fullImg)) {
        try {
          await saveGarmentImageToDB(circularImgStorageKey(l.id), fullImg, targetMode);
          const thumb = l.thumb || (await createThumbnailFromDataUrl(fullImg));
          return {
            ...l,
            thumb: thumb || l.thumb || null,
            img: null,
          };
        } catch {
          return l;
        }
      }
      return { ...l, img: null };
    }),
  );

  const lightweight: ConsumeLessData = {
    ...data,
    mode: targetMode,
    garments: lightweightGarments,
    visualReferences: lightweightRefs,
    outfits: lightweightOutfits,
    circularListings: lightweightCircular,
  };
  await saveWorkspaceToDB(lightweight);
  return lightweight;
}

export async function clearWorkspaceDB(): Promise<void> {
  await clearRealWorkspaceDB();
}

function safeStr(val: unknown, max = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function safeImage(val: unknown): string | null {
  if (typeof val !== 'string' || !val) return null;
  return isSafeDisplayImageUrl(val) ? val : null;
}

function safeStringList(val: unknown, maxItems = 16, maxLen = 50): string[] {
  if (!Array.isArray(val)) return [];
  return Array.from(
    new Set(val.map((item) => safeStr(item, maxLen)).filter(Boolean)),
  ).slice(0, maxItems);
}

function sanitizeFits(rawProf: Record<string, unknown>): Array<FitOption | 'Sin preferencia'> {
  if (Array.isArray(rawProf.ajustesPreferidos)) {
    if (rawProf.ajustesPreferidos.includes('Sin preferencia')) {
      return ['Sin preferencia'];
    }
    const valid = Array.from(
      new Set(
        rawProf.ajustesPreferidos.filter((f): f is FitOption =>
          FIT_OPTIONS.includes(f as FitOption),
        ),
      ),
    );
    return valid.length > 0 ? valid : ['Sin preferencia'];
  }

  // Migración automática desde el campo legado `ajustePreferido`
  if (rawProf.ajustePreferido === 'Sin preferencia') {
    return ['Sin preferencia'];
  }
  if (FIT_OPTIONS.includes(rawProf.ajustePreferido as FitOption)) {
    return [rawProf.ajustePreferido as FitOption];
  }
  return ['Regular'];
}

function sanitizeDressingPriority(rawProf: Record<string, unknown>): DressingPriority {
  if (
    typeof rawProf.prioridadVestir === 'string' &&
    DRESSING_PRIORITIES.includes(rawProf.prioridadVestir as DressingPriority)
  ) {
    return rawProf.prioridadVestir as DressingPriority;
  }
  // Migración automática desde el campo legado `comodidad`
  switch (rawProf.comodidad) {
    case 'Cómodo':
      return 'Comodidad';
    case 'Arreglado':
      return 'Estética y presentación';
    case 'Equilibrado':
      return 'Equilibrio entre comodidad y estética';
    default:
      return 'Equilibrio entre comodidad y estética';
  }
}

function sanitizeCustomColors(rawVal: unknown): CustomColorItem[] {
  if (!Array.isArray(rawVal)) return [];
  const out: CustomColorItem[] = [];
  const seen = new Set<string>();
  for (const item of rawVal.slice(0, 16)) {
    if (typeof item === 'string') {
      const nombre = safeStr(item, 30);
      if (nombre && !seen.has(nombre.toLowerCase())) {
        seen.add(nombre.toLowerCase());
        out.push({ nombre, hex: '#8F96AB' });
      }
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const nombre = safeStr(obj.nombre, 30);
      const hexRaw = safeStr(obj.hex, 12);
      const hex = /^#[0-9A-Fa-f]{6}$/.test(hexRaw) ? hexRaw : '#8F96AB';
      if (nombre && !seen.has(nombre.toLowerCase())) {
        seen.add(nombre.toLowerCase());
        out.push({ nombre, hex });
      }
    }
  }
  return out;
}

export function validateAndSanitizeWorkspace(
  input: unknown,
  options: { resetConsent?: boolean } = {},
): { ok: true; data: ConsumeLessData } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'El archivo no contiene un objeto JSON válido.' };
  }

  const raw = input as Record<string, unknown>;
  if (!Array.isArray(raw.garments) || !Array.isArray(raw.waitlist) || !raw.profile) {
    return {
      ok: false,
      error:
        'La estructura del respaldo no corresponde a ConsumeLess (faltan prendas, lista de espera o perfil).',
    };
  }

  const defaults = createDefaultProfile();
  const rawProf = raw.profile as Record<string, unknown>;
  const estilosPersonalizados = safeStringList(rawProf.estilosPersonalizados, 15, 32);
  const customStyleSet = new Set(estilosPersonalizados.map((s) => s.toLowerCase()));
  const estilos = Array.isArray(rawProf.estilos)
    ? Array.from(
        new Set(
          rawProf.estilos
            .map((s) => safeStr(s, 32))
            .filter(
              (s) =>
                STYLES.includes(s as (typeof STYLES)[number]) ||
                customStyleSet.has(s.toLowerCase()),
            ),
        ),
      )
    : defaults.estilos;

  const climaPredominante = CLIMATE_PREFERENCES.includes(
    rawProf.climaPredominante as ClimatePreference,
  )
    ? (rawProf.climaPredominante as ClimatePreference)
    : defaults.climaPredominante;

  const profile = {
    nombre: safeStr(rawProf.nombre, 40),
    estatura: safeStr(rawProf.estatura, 25),
    estiloDeVida: safeStr(rawProf.estiloDeVida, 120),
    climaPredominante,
    actividadesHabituales: safeStringList(rawProf.actividadesHabituales, 16, 45),
    estilos,
    estilosPersonalizados,
    coloresFavoritos: Array.isArray(rawProf.coloresFavoritos)
      ? rawProf.coloresFavoritos.map((c) => safeStr(c, 30)).filter(Boolean).slice(0, 18)
      : defaults.coloresFavoritos,
    coloresEvitar: Array.isArray(rawProf.coloresEvitar)
      ? rawProf.coloresEvitar.map((c) => safeStr(c, 30)).filter(Boolean).slice(0, 18)
      : [],
    coloresPersonalizados: sanitizeCustomColors(rawProf.coloresPersonalizados),
    preferenciasPersonalizadas: safeStringList(rawProf.preferenciasPersonalizadas, 16, 60),
    ajustesPreferidos: sanitizeFits(rawProf),
    prioridadVestir: sanitizeDressingPriority(rawProf),
    ocasionesFrecuentes: Array.isArray(rawProf.ocasionesFrecuentes)
      ? rawProf.ocasionesFrecuentes.filter((o): o is (typeof OCCASIONS)[number] =>
          OCCASIONS.includes(o as (typeof OCCASIONS)[number]),
        )
      : defaults.ocasionesFrecuentes,
    materialesPreferidos: safeStringList(rawProf.materialesPreferidos, 16, 45),
    materialesEvitados: safeStringList(rawProf.materialesEvitados, 16, 45),
    estampadosFavoritos: safeStringList(rawProf.estampadosFavoritos, 16, 45),
    escotesPreferidos: safeStringList(rawProf.escotesPreferidos, 16, 45),
    mangasPreferidas: safeStringList(rawProf.mangasPreferidas, 16, 45),
    cortesSiluetasPreferidos: safeStringList(rawProf.cortesSiluetasPreferidos, 16, 45),
    calzadoPreferido: safeStringList(rawProf.calzadoPreferido, 16, 45),
    accesoriosPreferidos: safeStringList(rawProf.accesoriosPreferidos, 16, 45),
    detallesEsteticosFavoritos: safeStringList(rawProf.detallesEsteticosFavoritos, 16, 55),
    detallesEsteticosEvitar: safeStringList(rawProf.detallesEsteticosEvitar, 16, 55),
    descripcionGustos: safeStr(rawProf.descripcionGustos, 500),
    proporcionesNotas: safeStr(rawProf.proporcionesNotas, 300),
    tema: ['auto', 'light', 'dark'].includes(String(rawProf.tema))
      ? (rawProf.tema as 'auto' | 'light' | 'dark')
      : 'auto',
    recordatorios: typeof rawProf.recordatorios === 'boolean' ? rawProf.recordatorios : true,
  };

  const rawConsent = (raw.aiConsent as Record<string, unknown>) || {};
  const aiConsent = options.resetConsent
    ? {
        consented: false,
        includeProfileInAI: false,
        consentedAt: null,
      }
    : {
        consented: Boolean(rawConsent.consented),
        includeProfileInAI: Boolean(rawConsent.includeProfileInAI),
        consentedAt:
          typeof rawConsent.consentedAt === 'number' && Number.isFinite(rawConsent.consentedAt)
            ? rawConsent.consentedAt
            : null,
      };

  const garments: Garment[] = [];
  const seenGarmentIds = new Set<string>();

  for (const g of raw.garments) {
    if (!g || typeof g !== 'object') continue;
    const obj = g as Record<string, unknown>;
    const id = safeStr(obj.id, 64);
    const nombre = safeStr(obj.nombre, 60);
    if (!id || !nombre || seenGarmentIds.has(id)) continue;
    seenGarmentIds.add(id);

    const categoria = GARMENT_CATEGORIES.includes(
      obj.categoria as (typeof GARMENT_CATEGORIES)[number],
    )
      ? (obj.categoria as Garment['categoria'])
      : '';

    const color = safeStr(obj.color, 30);
    const colores = Array.isArray(obj.colores)
      ? obj.colores.map((c) => safeStr(c, 30)).filter(Boolean).slice(0, 5)
      : color
        ? [color]
        : [];

    const precio =
      typeof obj.precio === 'number' && Number.isFinite(obj.precio) && obj.precio >= 0
        ? obj.precio
        : null;

    const log = Array.isArray(obj.log)
      ? Array.from(
          new Set(
            obj.log.filter(
              (t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0,
            ),
          ),
        )
      : [];

    const rawEstado = safeStr(obj.estado, 20);
    const estado: GarmentStatus = GARMENT_STATUSES.includes(rawEstado as GarmentStatus)
      ? (rawEstado as GarmentStatus)
      : obj.archivada
        ? 'archivada'
        : 'activa';
    const archivada = estado !== 'activa';

    const rawSl =
      obj.segundaVida && typeof obj.segundaVida === 'object'
        ? (obj.segundaVida as Record<string, unknown>)
        : null;

    const segundaVida = rawSl
      ? {
          accionObjetivo: ['reutilizar', 'reparar', 'donar', 'intercambiar', 'vender', ''].includes(
            String(rawSl.accionObjetivo ?? ''),
          )
            ? (String(
                rawSl.accionObjetivo ?? '',
              ) as NonNullable<Garment['segundaVida']>['accionObjetivo'])
            : '',
          estadoConservacion: safeStr(rawSl.estadoConservacion, 80),
          precioSugeridoUsuario:
            typeof rawSl.precioSugeridoUsuario === 'number' &&
            Number.isFinite(rawSl.precioSugeridoUsuario) &&
            rawSl.precioSugeridoUsuario >= 0
              ? rawSl.precioSugeridoUsuario
              : null,
          descripcionPublicacion: safeStr(rawSl.descripcionPublicacion, 800),
          notasReparacion: safeStr(rawSl.notasReparacion, 300),
          fechaEstado:
            typeof rawSl.fechaEstado === 'number' && Number.isFinite(rawSl.fechaEstado)
              ? rawSl.fechaEstado
              : null,
        }
      : undefined;

    garments.push({
      id,
      domainCategory: 'ropa',
      nombre,
      categoria,
      tipoPrenda: safeStr(obj.tipoPrenda, 45),
      color,
      colores: colores.length ? colores : color ? [color] : [],
      estampado: safeStr(obj.estampado, 35),
      estilo: safeStr(obj.estilo, 32),
      ajuste: FIT_OPTIONS.includes(obj.ajuste as (typeof FIT_OPTIONS)[number])
        ? (obj.ajuste as Garment['ajuste'])
        : '',
      temporadas: Array.isArray(obj.temporadas)
        ? obj.temporadas.filter((s): s is (typeof SEASONS)[number] =>
            SEASONS.includes(s as (typeof SEASONS)[number]),
          )
        : [],
      ocasiones: Array.isArray(obj.ocasiones)
        ? obj.ocasiones.filter((o): o is (typeof OCCASIONS)[number] =>
            OCCASIONS.includes(o as (typeof OCCASIONS)[number]),
          )
        : [],
      comodidad:
        obj.comodidad === 1 || obj.comodidad === 2 || obj.comodidad === 3 ? obj.comodidad : null,
      material: safeStr(obj.material, 50),
      talla: safeStr(obj.talla, 20),
      marca: safeStr(obj.marca, 40),
      precio,
      fechaAdquisicion: safeStr(obj.fechaAdquisicion, 20),
      notas: safeStr(obj.notas, 250),
      img: safeImage(obj.img),
      thumb: safeImage(obj.thumb),
      imgHash: safeStr(obj.imgHash, 64) || null,
      archivada,
      estado,
      segundaVida,
      creadaEn: typeof obj.creadaEn === 'number' ? obj.creadaEn : Date.now(),
      log,
      aiAnalyzed: Boolean(obj.aiAnalyzed),
    });
  }

  const validGarmentIdSet = new Set(garments.map((g) => g.id));
  const outfits: Outfit[] = [];
  if (Array.isArray(raw.outfits)) {
    for (const o of raw.outfits) {
      if (!o || typeof o !== 'object') continue;
      const obj = o as Record<string, unknown>;
      const id = safeStr(obj.id, 64);
      const itemIds = Array.isArray(obj.itemIds)
        ? obj.itemIds.filter(
            (gid): gid is string => typeof gid === 'string' && validGarmentIdSet.has(gid),
          )
        : [];
      if (!id || itemIds.length < 2) continue;

      const rawVis =
        obj.visualizacion && typeof obj.visualizacion === 'object'
          ? (obj.visualizacion as Record<string, unknown>)
          : null;

      const visualizacion = rawVis
        ? {
            mode: rawVis.mode === 'ai' ? ('ai' as const) : ('enhanced' as const),
            img: safeImage(rawVis.img),
            nota: safeStr(rawVis.nota, 240),
            creadoEn: typeof rawVis.creadoEn === 'number' ? rawVis.creadoEn : Date.now(),
          }
        : null;

      outfits.push({
        id,
        sig: safeStr(obj.sig, 200) || [...itemIds].sort().join('-'),
        itemIds,
        explicacion: Array.isArray(obj.explicacion)
          ? obj.explicacion.map((s) => safeStr(s, 220)).filter(Boolean)
          : [],
        resumenEstilo: safeStr(obj.resumenEstilo, 100),
        criterios:
          obj.criterios && typeof obj.criterios === 'object'
            ? (obj.criterios as Outfit['criterios'])
            : {
                ocasion: 'Casual',
                clima: 'Templado',
                estilo: 'Minimalista',
                comodidad: 'Equilibrio entre comodidad y estética',
              },
        source: obj.source === 'gemini' ? 'gemini' : 'manual',
        creadoEn: typeof obj.creadoEn === 'number' ? obj.creadoEn : Date.now(),
        favorito: Boolean(obj.favorito),
        usadoEn: Array.isArray(obj.usadoEn)
          ? obj.usadoEn.filter((t): t is number => typeof t === 'number' && t > 0)
          : [],
        visualizacion,
      });
    }
  }

  const evaluations: PurchaseEvaluation[] = [];
  if (Array.isArray(raw.evaluations)) {
    for (const ev of raw.evaluations) {
      if (!ev || typeof ev !== 'object') continue;
      const obj = ev as Record<string, unknown>;
      const id = safeStr(obj.id, 64);
      if (!id || !obj.atributos || typeof obj.atributos !== 'object') continue;
      evaluations.push({
        id,
        descripcion: safeStr(obj.descripcion, 200),
        precio:
          typeof obj.precio === 'number' && Number.isFinite(obj.precio) && obj.precio >= 0
            ? obj.precio
            : null,
        img: safeImage(obj.img),
        atributos: obj.atributos as PurchaseEvaluation['atributos'],
        respuestas: (obj.respuestas as PurchaseEvaluation['respuestas']) || {},
        observacionesIA: Array.isArray(obj.observacionesIA)
          ? obj.observacionesIA.map((s) => safeStr(s, 260)).filter(Boolean)
          : [],
        preguntasReflexion: Array.isArray(obj.preguntasReflexion)
          ? obj.preguntasReflexion.map((s) => safeStr(s, 220)).filter(Boolean)
          : [],
        similaresIds: Array.isArray(obj.similaresIds)
          ? obj.similaresIds.filter(
              (gid): gid is string => typeof gid === 'string' && validGarmentIdSet.has(gid),
            )
          : [],
        creadoEn: typeof obj.creadoEn === 'number' ? obj.creadoEn : Date.now(),
      });
    }
  }

  const waitlist: WaitlistItem[] = [];
  for (const w of raw.waitlist) {
    if (!w || typeof w !== 'object') continue;
    const obj = w as Record<string, unknown>;
    const id = safeStr(obj.id, 64);
    const nombre = safeStr(obj.nombre, 60);
    if (!id || !nombre) continue;

    const decision =
      obj.decision === 'evitado' || obj.decision === 'comprado' ? obj.decision : 'pendiente';

    const agregadoEn = typeof obj.agregadoEn === 'number' ? obj.agregadoEn : Date.now();
    const decididoEn =
      decision === 'pendiente'
        ? null
        : typeof obj.decididoEn === 'number' && Number.isFinite(obj.decididoEn)
          ? obj.decididoEn
          : agregadoEn;

    waitlist.push({
      id,
      domainCategory: 'ropa',
      nombre,
      categoria: GARMENT_CATEGORIES.includes(
        obj.categoria as (typeof GARMENT_CATEGORIES)[number],
      )
        ? (obj.categoria as WaitlistItem['categoria'])
        : '',
      tipoPrenda: safeStr(obj.tipoPrenda, 45),
      color: safeStr(obj.color, 30),
      estilo: safeStr(obj.estilo, 32),
      funcion: safeStr(obj.funcion, 120),
      precio:
        typeof obj.precio === 'number' && Number.isFinite(obj.precio) && obj.precio >= 0
          ? obj.precio
          : null,
      img: safeImage(obj.img),
      agregadoEn,
      fechaRevision:
        typeof obj.fechaRevision === 'number' ? obj.fechaRevision : Date.now() + 7 * 86_400_000,
      notasReflexion: safeStr(obj.notasReflexion, 400),
      respuestas: obj.respuestas as WaitlistItem['respuestas'],
      urgenciaInicial:
        typeof obj.urgenciaInicial === 'number' &&
        obj.urgenciaInicial >= 1 &&
        obj.urgenciaInicial <= 5
          ? (obj.urgenciaInicial as 1 | 2 | 3 | 4 | 5)
          : null,
      urgenciaPosterior:
        typeof obj.urgenciaPosterior === 'number' &&
        obj.urgenciaPosterior >= 1 &&
        obj.urgenciaPosterior <= 5
          ? (obj.urgenciaPosterior as 1 | 2 | 3 | 4 | 5)
          : null,
      actividadReflexionIA: null,
      decision,
      decididoEn,
    });
  }

  const visualReferences: VisualReferenceImage[] = [];
  const seenRefIds = new Set<string>();
  if (Array.isArray(raw.visualReferences)) {
    for (const r of raw.visualReferences.slice(0, 12)) {
      if (!r || typeof r !== 'object') continue;
      const obj = r as Record<string, unknown>;
      const id = safeStr(obj.id, 64);
      if (!id || seenRefIds.has(id)) continue;
      const img = safeImage(obj.img);
      const thumb = safeImage(obj.thumb);
      if (!img && !thumb) continue;
      seenRefIds.add(id);
      visualReferences.push({
        id,
        titulo: safeStr(obj.titulo, 60) || 'Referencia de estilo',
        img,
        thumb,
        imgHash: safeStr(obj.imgHash, 64) || null,
        creadaEn: typeof obj.creadaEn === 'number' ? obj.creadaEn : Date.now(),
      });
    }
  }

  const rawSummary =
    raw.visualSummary && typeof raw.visualSummary === 'object'
      ? (raw.visualSummary as Record<string, unknown>)
      : null;
  const emptySummary = createEmptyVisualSummary();
  const visualSummary: VisualStyleSummary = rawSummary
    ? {
        patronesEsteticos: safeStringList(rawSummary.patronesEsteticos, 12, 50),
        colores: safeStringList(rawSummary.colores, 12, 30),
        cortesSiluetas: safeStringList(rawSummary.cortesSiluetas, 12, 50),
        accesorios: safeStringList(rawSummary.accesorios, 12, 50),
        tiposCombinaciones: safeStringList(rawSummary.tiposCombinaciones, 12, 70),
        notas: safeStr(rawSummary.notas, 350),
        confirmado: Boolean(rawSummary.confirmado),
        actualizadoEn:
          typeof rawSummary.actualizadoEn === 'number' ? rawSummary.actualizadoEn : null,
      }
    : emptySummary;

  const circularListings: CircularListing[] = [];
  const seenListingIds = new Set<string>();
  if (Array.isArray(raw.circularListings)) {
    for (const item of raw.circularListings.slice(0, 120)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = safeStr(obj.id, 64);
      const titulo = safeStr(obj.titulo, 80);
      if (!id || !titulo || seenListingIds.has(id)) continue;
      seenListingIds.add(id);

      const tipoPublicacion: CircularListingType = CIRCULAR_LISTING_TYPES.includes(
        obj.tipoPublicacion as CircularListingType,
      )
        ? (obj.tipoPublicacion as CircularListingType)
        : 'venta';

      const estadoPublicacion: CircularListingStatus = CIRCULAR_LISTING_STATUSES.includes(
        obj.estadoPublicacion as CircularListingStatus,
      )
        ? (obj.estadoPublicacion as CircularListingStatus)
        : 'disponible';

      const sourceGarmentIdRaw = safeStr(obj.sourceGarmentId, 64);
      const sourceGarmentId =
        sourceGarmentIdRaw && validGarmentIdSet.has(sourceGarmentIdRaw) ? sourceGarmentIdRaw : null;

      const color = safeStr(obj.color, 30);
      const colores = Array.isArray(obj.colores)
        ? obj.colores.map((c) => safeStr(c, 30)).filter(Boolean).slice(0, 5)
        : color
          ? [color]
          : [];

      const precioMXN =
        tipoPublicacion === 'venta' &&
        typeof obj.precioMXN === 'number' &&
        Number.isFinite(obj.precioMXN) &&
        obj.precioMXN >= 0
          ? Math.round(obj.precioMXN)
          : null;

      circularListings.push({
        id,
        isOwnListing: Boolean(obj.isOwnListing),
        isSimulated: Boolean(obj.isSimulated),
        sourceGarmentId,
        publicadoPor: safeStr(obj.publicadoPor, 60) || 'Comunidad',
        ubicacionReferencia: safeStr(obj.ubicacionReferencia, 90),
        tipoPublicacion,
        estadoPublicacion,
        titulo,
        descripcion: safeStr(obj.descripcion, 800),
        estadoConservacion: safeStr(obj.estadoConservacion, 80) || 'Buen estado',
        precioMXN,
        intercambioBusca: safeStr(obj.intercambioBusca, 140),
        categoria: GARMENT_CATEGORIES.includes(obj.categoria as (typeof GARMENT_CATEGORIES)[number])
          ? (obj.categoria as CircularListing['categoria'])
          : '',
        tipoPrenda: safeStr(obj.tipoPrenda, 45),
        color,
        colores,
        estampado: safeStr(obj.estampado, 35),
        estilo: safeStr(obj.estilo, 32),
        ajuste: FIT_OPTIONS.includes(obj.ajuste as (typeof FIT_OPTIONS)[number])
          ? (obj.ajuste as CircularListing['ajuste'])
          : '',
        temporadas: Array.isArray(obj.temporadas)
          ? obj.temporadas.filter((s): s is (typeof SEASONS)[number] =>
              SEASONS.includes(s as (typeof SEASONS)[number]),
            )
          : [],
        ocasiones: Array.isArray(obj.ocasiones)
          ? obj.ocasiones.filter((o): o is (typeof OCCASIONS)[number] =>
              OCCASIONS.includes(o as (typeof OCCASIONS)[number]),
            )
          : [],
        material: safeStr(obj.material, 50),
        talla: safeStr(obj.talla, 20),
        marca: safeStr(obj.marca, 40),
        img: safeImage(obj.img),
        thumb: safeImage(obj.thumb),
        creadoEn: typeof obj.creadoEn === 'number' ? obj.creadoEn : Date.now(),
        actualizadoEn: typeof obj.actualizadoEn === 'number' ? obj.actualizadoEn : Date.now(),
        reservadaPor: safeStr(obj.reservadaPor, 60),
        notasEstado: safeStr(obj.notasEstado, 200),
      });
    }
  }

  const VALID_TX_ACTIONS = new Set<CircularTransactionAction>([
    'venta_confirmada',
    'intercambio_confirmado',
    'donacion_confirmada',
    'compra_simulada',
    'intercambio_simulado',
    'donacion_recibida_simulada',
    'reserva_simulada',
  ]);
  const circularTransactions: CircularTransactionRecord[] = [];
  if (Array.isArray(raw.circularTransactions)) {
    for (const tx of raw.circularTransactions.slice(0, 120)) {
      if (!tx || typeof tx !== 'object') continue;
      const obj = tx as Record<string, unknown>;
      const id = safeStr(obj.id, 64);
      const listingId = safeStr(obj.listingId, 64);
      const tituloPrenda = safeStr(obj.tituloPrenda, 80);
      const accionRaw = safeStr(obj.accion, 40) as CircularTransactionAction;
      if (!id || !listingId || !tituloPrenda || !VALID_TX_ACTIONS.has(accionRaw)) continue;

      const offeredIdRaw = safeStr(obj.offeredGarmentId, 64);
      const acquiredIdRaw = safeStr(obj.acquiredGarmentId, 64);

      circularTransactions.push({
        id,
        listingId,
        tituloPrenda,
        accion: accionRaw,
        montoMXN:
          typeof obj.montoMXN === 'number' && Number.isFinite(obj.montoMXN) && obj.montoMXN >= 0
            ? Math.round(obj.montoMXN)
            : null,
        contraparte: safeStr(obj.contraparte, 60) || 'Comunidad',
        offeredGarmentId: offeredIdRaw && validGarmentIdSet.has(offeredIdRaw) ? offeredIdRaw : null,
        acquiredGarmentId:
          acquiredIdRaw && validGarmentIdSet.has(acquiredIdRaw) ? acquiredIdRaw : null,
        addedToWardrobe: Boolean(obj.addedToWardrobe),
        simulada: Boolean(obj.simulada),
        fecha: typeof obj.fecha === 'number' ? obj.fecha : Date.now(),
        notas: safeStr(obj.notas, 200),
      });
    }
  }

  return {
    ok: true,
    data: {
      version: 1,
      mode: raw.mode === 'demo' ? 'demo' : 'real',
      profile,
      aiConsent,
      garments,
      outfits,
      evaluations,
      waitlist,
      visualReferences,
      visualSummary,
      circularListings,
      circularTransactions,
    },
  };
}
