/**
 * Compresses an uploaded raster image (PNG, JPG, WebP) into a compact data URL
 * strictly under 295 KB so it safely fits Firestore document limits.
 * SVG files are rejected for security.
 */
export async function resizeImageFileToDataUrl(
  file: File,
  options?: { maxDim?: number; label?: string }
): Promise<string> {
  const maxDim = options?.maxDim ?? 480;
  const label = options?.label ?? 'Image';

  if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
    throw new Error(`Upload a PNG, JPG, or WebP ${label.toLowerCase()} (SVG is not allowed).`);
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error(`${label} file must be under 6 MB before compression.`);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not read the selected ${label.toLowerCase()} file.`));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is unavailable in this browser.');
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/webp', 0.84);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 260_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    }
    if (dataUrl.length > 280_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
    }
    if (dataUrl.length > 295_000) {
      throw new Error(`${label} is too large even after compression. Try a smaller image or use a Google Drive link.`);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
