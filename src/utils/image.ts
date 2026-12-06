const ALLOWED_MIME_RE = /^image\/(jpeg|jpg|png|webp|gif|bmp|avif|heic|heif)$/i;
const ALLOWED_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
const MAX_INPUT_BYTES = 12 * 1024 * 1024; // 12 MB
export const MAX_IMAGE_DIMENSION = 1024;
export const THUMBNAIL_DIMENSION = 256;
const TARGET_ADAPTIVE_BYTES = 180 * 1024; // ~180 KB binario (~240 KB base64)
const ADAPTIVE_QUALITIES = [0.82, 0.74, 0.66, 0.58] as const;

export interface PreparedGarmentPhoto {
  dataUrl: string;
  thumbDataUrl: string;
  hash: string;
  width: number;
  height: number;
  byteLength: number;
  qualityUsed: number;
  processingMs: number;
}

export function isSafeImageDataUrl(url: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(url.trim());
}

export function isSafeStaticAssetUrl(url: string): boolean {
  return /^\/demo-wardrobe\/[a-z0-9_-]+\.(jpe?g|png|webp)$/i.test(url.trim());
}

export function isSafeDisplayImageUrl(url: string): boolean {
  return isSafeImageDataUrl(url) || isSafeStaticAssetUrl(url);
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && isSafeImageDataUrl(reader.result)) {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo convertir la imagen optimizada a formato seguro.'));
      }
    };
    reader.onerror = () => reject(new Error('No se pudo serializar la imagen procesada.'));
    reader.readAsDataURL(blob);
  });
}

export async function resolveImageAsDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (isSafeImageDataUrl(url)) return url;
  if (!isSafeStaticAssetUrl(url) || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

export async function computeTextHash(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    try {
      const encoded = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    } catch {
      // Fallback determinista abajo
    }
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i += Math.max(1, Math.floor(input.length / 4096))) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}-${input.length}`;
}

async function computeBlobHash(blob: Blob): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const buf = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    } catch {
      // Fallback abajo
    }
  }
  return `sz-${blob.size}`;
}

async function encodeSurfaceToJpegBlob(
  source: ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas,
  width: number,
  height: number,
  quality: number,
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const offscreen = new OffscreenCanvas(width, height);
    const ctx = offscreen.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
      return await offscreen.convertToBlob({ type: 'image/jpeg', quality });
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el procesador gráfico del navegador.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('No se pudo codificar la fotografía optimizada.'));
        }
      },
      'image/jpeg',
      quality,
    );
  });
}

async function decodeImageSource(
  blob: Blob,
  fileName = '',
): Promise<{
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Intentar fallback con HTMLImageElement + ObjectURL
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        if (!el.width || !el.height) {
          reject(new Error('La imagen seleccionada no tiene dimensiones válidas.'));
          return;
        }
        resolve(el);
      };
      el.onerror = () => {
        const isHeic = /heic|heif/i.test(blob.type) || /\.(heic|heif)$/i.test(fileName);
        reject(
          new Error(
            isHeic
              ? 'Tu navegador no pudo abrir imágenes HEIC/HEIF. Convierte la foto a JPG/PNG o tómala directamente con la cámara.'
              : 'No se pudo decodificar la fotografía seleccionada. Prueba con un archivo JPG, PNG o WEBP.',
          ),
        );
      };
      el.src = objectUrl;
    });

    return {
      source: img,
      width: img.width,
      height: img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function encodeAdaptiveAndThumb(
  source: ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  thumbDimension: number,
  initialQuality?: number,
): Promise<Omit<PreparedGarmentPhoto, 'processingMs'>> {
  const longest = Math.max(srcWidth, srcHeight) || 1;
  const scale = Math.min(1, maxDimension / longest);
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  // Paso 1: pre-escalar una sola vez al tamaño final (máx. 1024px) para que
  // cualquier ajuste adaptativo de calidad o la miniatura no vuelvan a leer la imagen original gigante.
  let stageCanvas: HTMLCanvasElement | OffscreenCanvas;
  if (typeof OffscreenCanvas !== 'undefined') {
    const off = new OffscreenCanvas(width, height);
    const ctx = off.getContext('2d');
    if (!ctx) throw new Error('No se pudo inicializar el procesador gráfico.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
    stageCanvas = off;
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo inicializar el procesador gráfico.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
    stageCanvas = canvas;
  }

  await yieldToMainThread();

  // Paso 2: compresión adaptativa dentro del presupuesto de tamaño
  const qualities =
    typeof initialQuality === 'number'
      ? [initialQuality, ...ADAPTIVE_QUALITIES.filter((q) => q < initialQuality)]
      : [...ADAPTIVE_QUALITIES];

  let chosenBlob: Blob | null = null;
  let chosenQuality = qualities[0];
  for (const q of qualities) {
    const blob = await encodeSurfaceToJpegBlob(stageCanvas, width, height, q);
    chosenBlob = blob;
    chosenQuality = q;
    if (blob.size <= TARGET_ADAPTIVE_BYTES) {
      break;
    }
    await yieldToMainThread();
  }

  if (!chosenBlob) {
    throw new Error('No se pudo comprimir la fotografía.');
  }

  // Paso 3: miniatura ligera (<= 256px) para listas del armario
  const thumbScale = Math.min(1, thumbDimension / Math.max(width, height));
  const thumbW = Math.max(1, Math.round(width * thumbScale));
  const thumbH = Math.max(1, Math.round(height * thumbScale));
  const thumbBlob = await encodeSurfaceToJpegBlob(stageCanvas, thumbW, thumbH, 0.66);

  const [dataUrl, thumbDataUrl, hash] = await Promise.all([
    blobToDataUrl(chosenBlob),
    blobToDataUrl(thumbBlob),
    computeBlobHash(chosenBlob),
  ]);

  return {
    dataUrl,
    thumbDataUrl,
    hash,
    width,
    height,
    byteLength: chosenBlob.size,
    qualityUsed: chosenQuality,
  };
}

function validateInputFile(file: File) {
  if (!file || file.size <= 0) {
    throw new Error('El archivo seleccionado está vacío o no es válido.');
  }
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) {
    throw new Error('Los archivos SVG no están permitidos. Usa una fotografía JPG, PNG o WEBP.');
  }
  const hasAllowedMime = file.type ? ALLOWED_MIME_RE.test(file.type) : false;
  const hasAllowedExt = file.name ? ALLOWED_EXT_RE.test(file.name) : false;
  if (file.type && !hasAllowedMime && !hasAllowedExt) {
    throw new Error('Selecciona una fotografía válida en formato JPG, PNG o WEBP.');
  }
  if (!file.type && file.name && !hasAllowedExt) {
    throw new Error('Selecciona una fotografía válida en formato JPG, PNG o WEBP.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('La fotografía supera los 12 MB permitidos.');
  }
}

/**
 * Procesa una fotografía de forma asíncrona fuera del flujo bloqueante de UI:
 * - Decodifica mediante createImageBitmap (o ObjectURL sin inflar base64 completo en RAM)
 * - Redimensiona a máximo 1024px con compresión JPEG adaptativa (eliminando metadatos EXIF/GPS)
 * - Genera miniatura ligera (máx. 256px) y hash SHA-256 para evitar duplicados
 */
export async function prepareGarmentPhoto(
  file: File,
  maxDimension = MAX_IMAGE_DIMENSION,
  thumbDimension = THUMBNAIL_DIMENSION,
): Promise<PreparedGarmentPhoto> {
  const start = performance.now();
  validateInputFile(file);
  await yieldToMainThread();

  const decoded = await decodeImageSource(file, file.name);
  try {
    const encoded = await encodeAdaptiveAndThumb(
      decoded.source,
      decoded.width,
      decoded.height,
      maxDimension,
      thumbDimension,
    );
    return {
      ...encoded,
      processingMs: Math.round(performance.now() - start),
    };
  } finally {
    decoded.cleanup();
  }
}

export async function optimizeAndStripImage(
  file: File,
  maxDimension = MAX_IMAGE_DIMENSION,
): Promise<string> {
  const prepared = await prepareGarmentPhoto(file, maxDimension);
  return prepared.dataUrl;
}

export async function preparePhotoFromSourceElement(
  source: HTMLVideoElement | HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  maxDimension = MAX_IMAGE_DIMENSION,
): Promise<PreparedGarmentPhoto> {
  const start = performance.now();
  const longest = Math.max(srcWidth, srcHeight) || 1;
  const scale = Math.min(1, maxDimension / longest);
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el procesador gráfico.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);

  const encoded = await encodeAdaptiveAndThumb(
    canvas,
    width,
    height,
    maxDimension,
    THUMBNAIL_DIMENSION,
  );
  return {
    ...encoded,
    processingMs: Math.round(performance.now() - start),
  };
}

export async function createThumbnailFromDataUrl(
  dataUrl: string,
  thumbDimension = THUMBNAIL_DIMENSION,
): Promise<string> {
  if (!isSafeImageDataUrl(dataUrl)) return '';
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const decoded = await decodeImageSource(blob);
  try {
    const scale = Math.min(1, thumbDimension / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const thumbBlob = await encodeSurfaceToJpegBlob(decoded.source, width, height, 0.66);
    return await blobToDataUrl(thumbBlob);
  } finally {
    decoded.cleanup();
  }
}

export async function reencodeCanvas(
  sourceDataUrl: string,
  maxDimension = MAX_IMAGE_DIMENSION,
  quality?: number,
): Promise<string> {
  const res = await fetch(sourceDataUrl);
  const blob = await res.blob();
  const decoded = await decodeImageSource(blob);
  try {
    const encoded = await encodeAdaptiveAndThumb(
      decoded.source,
      decoded.width,
      decoded.height,
      maxDimension,
      THUMBNAIL_DIMENSION,
      quality,
    );
    return encoded.dataUrl;
  } finally {
    decoded.cleanup();
  }
}
