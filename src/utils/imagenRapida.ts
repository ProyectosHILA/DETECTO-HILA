export interface SafeJsonResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
}

/**
 * Lee siempre el cuerpo como texto primero para evitar el error de Safari/WebKit
 * "The string did not match the expected pattern." al invocar response.json()
 * sobre respuestas HTML (502/504/413) o vacías.
 */
export async function parseJsonSafe<T = any>(
  response: Response
): Promise<SafeJsonResult<T>> {
  const rawText = await response.text();
  let data: T | null = null;
  if (rawText && rawText.trim().length > 0) {
    try {
      data = JSON.parse(rawText) as T;
    } catch {
      data = null;
    }
  }
  return {
    ok: response.ok,
    status: response.status,
    data,
    rawText,
  };
}

export function esDispositivoMovil(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent || ""
  );
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo decodificar la imagen."));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo seleccionado."));
    reader.readAsDataURL(file);
  });
}

function encodeCanvasFast(
  source: HTMLImageElement | HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  maxDim: number,
  quality: number,
  maxBase64Len: number
): { base64: string; mime: string } {
  let width = srcWidth || 1280;
  let height = srcHeight || 720;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("No se pudo inicializar el procesador gráfico del navegador.");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);

  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  let base64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;

  if (base64.length > maxBase64Len) {
    dataUrl = canvas.toDataURL("image/jpeg", Math.max(0.48, quality - 0.18));
    base64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
  }

  if (base64.length > maxBase64Len) {
    const smallCanvas = document.createElement("canvas");
    smallCanvas.width = Math.max(1, Math.round(width * 0.75));
    smallCanvas.height = Math.max(1, Math.round(height * 0.75));
    const sCtx = smallCanvas.getContext("2d");
    if (sCtx) {
      sCtx.fillStyle = "#ffffff";
      sCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
      sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
      dataUrl = smallCanvas.toDataURL("image/jpeg", 0.6);
      base64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
    }
  }

  return { base64, mime: "image/jpeg" };
}

/**
 * Comprime rápidamente cualquier foto (File o Canvas de cámara) a JPEG compacto
 * compatible con todos los navegadores (iOS Safari, Android Chrome y escritorio).
 */
export async function comprimirImagenRapida(
  input: File | HTMLCanvasElement,
  maxDim = 1080,
  quality = 0.76,
  maxBase64Len = 850000
): Promise<{ base64: string; mime: string }> {
  if (typeof HTMLCanvasElement !== "undefined" && input instanceof HTMLCanvasElement) {
    return encodeCanvasFast(
      input,
      input.width || 1280,
      input.height || 720,
      maxDim,
      quality,
      maxBase64Len
    );
  }

  const file = input as File;
  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await loadImageElement(objectUrl);
    return encodeCanvasFast(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxDim,
      quality,
      maxBase64Len
    );
  } catch {
    // Fallback por DataURL si createObjectURL falla en el dispositivo
    const dataUrl = await readFileAsDataUrl(file);
    const img = await loadImageElement(dataUrl);
    return encodeCanvasFast(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxDim,
      quality,
      maxBase64Len
    );
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
