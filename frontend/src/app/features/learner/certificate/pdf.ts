/**
 * Crea un PDF de una página (A4 horizontal) con la imagen del lienzo, sin librerías externas.
 * Usa compresión sin pérdida (FlateDecode vía CompressionStream) para que el texto quede nítido;
 * si el navegador no la admite, recurre a JPEG de alta calidad.
 */
const A4_W = 841.89; // puntos (297 mm)
const A4_H = 595.28; // puntos (210 mm)

export async function canvasToPdf(canvas: HTMLCanvasElement, title: string): Promise<Blob> {
  const image = await encodeImage(canvas);
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const add = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const obj = (n: number, body: string | Uint8Array[]) => {
    offsets[n] = length;
    add(`${n} 0 obj\n`);
    if (typeof body === 'string') add(body);
    else body.forEach(add);
    add('\nendobj\n');
  };
  const content = `q ${A4_W} 0 0 ${A4_H} 0 0 cm /Im0 Do Q`;

  add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, [
    enc.encode(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB ` +
      `/BitsPerComponent 8 /Filter /${image.filter} /Length ${image.bytes.length} >>\nstream\n`),
    image.bytes,
    enc.encode('\nendstream')
  ]);
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  obj(6, `<< /Title ${pdfText(title)} /Creator ${pdfText('Plataforma de Capacitación')} /CreationDate (D:${pdfDate()}) >>`);

  const xref = length;
  add(`xref\n0 7\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  add(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

async function encodeImage(canvas: HTMLCanvasElement): Promise<{ filter: string; bytes: Uint8Array }> {
  if (typeof CompressionStream !== 'undefined') {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const rgb = new Uint8Array((data.length / 4) * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      rgb[j] = data[i]; rgb[j + 1] = data[i + 1]; rgb[j + 2] = data[i + 2];
    }
    // 'deflate' produce el formato zlib que espera FlateDecode.
    const stream = new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'));
    return { filter: 'FlateDecode', bytes: new Uint8Array(await new Response(stream).arrayBuffer()) };
  }
  const jpeg = await new Promise<Blob>((ok, ko) => canvas.toBlob(b => (b ? ok(b) : ko(new Error('JPEG'))), 'image/jpeg', 0.95));
  return { filter: 'DCTDecode', bytes: new Uint8Array(await jpeg.arrayBuffer()) };
}

/** Cadena de texto PDF en UTF-16BE (admite tildes y ñ). */
function pdfText(s: string): string {
  let hex = 'FEFF';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const units = c > 0xffff ? [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)] : [c];
    units.forEach(u => (hex += u.toString(16).padStart(4, '0').toUpperCase()));
  }
  return `<${hex}>`;
}

function pdfDate(): string {
  const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
