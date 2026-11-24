// Planta enviada pelo shopping: PNG/JPEG/WebP vão direto; PDF (o formato mais comum que os shoppings mandam)
// é desenhado aqui no navegador em alta resolução e enviado como imagem. O servidor nunca abre PDF.
// pdf.js só é baixado quando a equipe escolhe um PDF no editor.

const TARGET_LONG_SIDE = 4096; // desenha grande; o servidor reduz para o tamanho final com boa nitidez
const MAX_UPLOAD = 9.5 * 1024 * 1024;

export function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

async function loadPdf(file: File) {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

export async function pdfPageCount(file: File): Promise<number> {
  const doc = await loadPdf(file);
  const n = doc.numPages;
  void doc.destroy();
  return n;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Desenha uma página do PDF (1 = primeira) e devolve uma imagem pronta para o upload. */
export async function renderPdfPage(file: File, page: number): Promise<File> {
  const doc = await loadPdf(file);
  try {
    const p = await doc.getPage(page);
    const base = p.getViewport({ scale: 1 });
    const scale = TARGET_LONG_SIDE / Math.max(base.width, base.height);
    const viewport = p.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Este navegador não conseguiu desenhar o PDF.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await p.render({ canvasContext: ctx, viewport }).promise;

    // WebP quase sem perda mantém nomes de lojas legíveis; se ficar grande demais, JPEG.
    let blob = await toBlob(canvas, 'image/webp', 0.95);
    let ext = 'webp';
    if (!blob || blob.type !== 'image/webp' || blob.size > MAX_UPLOAD) {
      blob = await toBlob(canvas, 'image/jpeg', 0.9);
      ext = 'jpg';
    }
    if (!blob) throw new Error('Falha ao converter o PDF em imagem.');
    const name = file.name.replace(/\.pdf$/i, '') + `-p${page}.${ext}`;
    return new File([blob], name, { type: blob.type });
  } finally {
    void doc.destroy();
  }
}
