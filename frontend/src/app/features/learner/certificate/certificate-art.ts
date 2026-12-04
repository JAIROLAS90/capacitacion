/**
 * Diseño del certificado (A4 horizontal, 297 × 210 mm) dibujado en un lienzo a 300 ppp.
 * Una sola fuente de verdad: la misma imagen se muestra en pantalla, se imprime y se descarga en PDF/PNG,
 * así lo que ve el colaborador es exactamente lo que obtiene.
 *
 * Composición: marco institucional rojo con banda de guilloché dorado (motivo de seguridad de los títulos
 * y valores), roseta de marca de agua, jerarquía tipográfica Poppins/Montserrat, sello de aprobación con
 * cintas y bloque de verificación con código QR.
 */
import { qrMatrix } from './qr';

export interface CertificateArtData {
  fullName: string;
  courseHeadline: string;
  courseTitle: string;
  organization: string;
  agency: string | null;
  score: number;
  total: number;
  code: string;
  issuedAt: string;
  verifyUrl: string;
}

const W = 297, H = 210;
const C = {
  red: '#AB1F21', redDark: '#7E1517', org: '#ED7218', gold: '#C9A227', goldLight: '#E8CF7A', goldDark: '#9C7A12',
  ink: '#2B2B2B', text: '#4A4A4A', muted: '#7A7A7A', paper: '#FFFDF9'
};
const POP = 'Poppins, "Segoe UI", Arial, sans-serif';
const MON = 'Montserrat, "Segoe UI", Arial, sans-serif';
const MONO = 'ui-monospace, Consolas, "Courier New", monospace';

/** Carga las fuentes y el logo antes de dibujar (si no hay red, se usan fuentes del sistema). */
export async function loadCertificateAssets(logoUrl: string): Promise<HTMLImageElement | null> {
  try {
    await Promise.all(['700', '600'].map(w => document.fonts.load(`${w} 40px Poppins`))
      .concat(['400', '500', '600'].map(w => document.fonts.load(`${w} 40px Montserrat`))));
  } catch { /* fuentes de respaldo */ }
  const img = new Image();
  img.src = logoUrl;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

export function drawCertificate(canvas: HTMLCanvasElement, d: CertificateArtData, logo: HTMLImageElement | null, dpi = 300) {
  const s = dpi / 25.4; // píxeles por milímetro
  canvas.width = Math.round(W * s);
  canvas.height = Math.round(H * s);
  const ctx = canvas.getContext('2d')!;
  const u = (mm: number) => mm * s;
  const font = (weight: number, sizeMm: number, family = POP) => (ctx.font = `${weight} ${u(sizeMm)}px ${family}`);
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ---- papel y marco
  ctx.fillStyle = C.red;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = C.paper;
  ctx.fillRect(u(6), u(6), u(W - 12), u(H - 12));
  const paper = ctx.createRadialGradient(u(W / 2), u(H / 2), u(20), u(W / 2), u(H / 2), u(170));
  paper.addColorStop(0, 'rgba(255,255,255,0.9)');
  paper.addColorStop(1, 'rgba(253,241,235,0.9)');
  ctx.fillStyle = paper;
  ctx.fillRect(u(6), u(6), u(W - 12), u(H - 12));

  strokeRect(7.6, 0.5, C.gold);
  guillocheBand();
  strokeRect(16.4, 0.35, C.gold);
  strokeRect(17.4, 0.12, C.red);
  [[12.3, 12.3], [W - 12.3, 12.3], [12.3, H - 12.3], [W - 12.3, H - 12.3]].forEach(([x, y]) => cornerOrnament(x, y));

  // ---- marca de agua
  rosette(W / 2, 106, 52, 7, 16, 22, 'rgba(201,162,39,0.10)', 0.16);
  rosette(W / 2, 106, 30, 4, 12, 16, 'rgba(237,114,24,0.07)', 0.14);

  // ---- encabezado
  if (logo) {
    const lw = 56, lh = (lw * logo.naturalHeight) / logo.naturalWidth;
    ctx.drawImage(logo, u(W / 2 - lw / 2), u(24), u(lw), u(lh));
  } else {
    font(700, 7);
    ctx.fillStyle = C.red;
    ctx.textAlign = 'center';
    ctx.fillText(d.organization, u(W / 2), u(34));
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = C.red;
  font(700, 15);
  spaced('CERTIFICADO', W / 2, 59, 2.2);

  ctx.fillStyle = C.org;
  font(600, 4.6);
  const subW = spaced('DE APROBACIÓN', W / 2, 67.5, 1.5);
  [-1, 1].forEach(dir => {
    const x0 = W / 2 + dir * (subW / 2 + 5), x1 = x0 + dir * 34;
    line(x0, 66, x1, 66, 0.35, C.gold);
    diamond(x1 + dir * 1.6, 66, 1.3, C.gold);
  });

  ctx.fillStyle = C.text;
  font(500, 4.4, MON);
  ctx.fillText('Se otorga el presente certificado a', u(W / 2), u(82));

  // ---- nombre (se reduce hasta caber)
  ctx.fillStyle = C.ink;
  let size = 14.5;
  do { font(700, size); size -= 0.25; } while (ctx.measureText(d.fullName).width > u(206) && size > 7);
  ctx.fillText(d.fullName, u(W / 2), u(99));
  const nameW = Math.max(120, Math.min(210, ctx.measureText(d.fullName).width / s + 24));
  line(W / 2 - nameW / 2, 104.5, W / 2 - 4, 104.5, 0.45, C.gold);
  line(W / 2 + 4, 104.5, W / 2 + nameW / 2, 104.5, 0.45, C.gold);
  diamond(W / 2, 104.5, 1.8, C.org);

  // ---- motivo
  ctx.fillStyle = C.text;
  font(400, 4.2, MON);
  ctx.fillText('por haber completado y aprobado satisfactoriamente la capacitación', u(W / 2), u(115));
  ctx.fillStyle = C.red;
  const course = d.courseHeadline && d.courseHeadline !== d.courseTitle ? `«${d.courseHeadline}» · ${d.courseTitle}` : `«${d.courseTitle}»`;
  size = 5.6;
  do { font(600, size); size -= 0.2; } while (ctx.measureText(course).width > u(220) && size > 3);
  ctx.fillText(course, u(W / 2), u(124));
  const pct = d.total ? Math.round((d.score / d.total) * 100) : 0;
  rich([
    { t: 'con una calificación de ', w: 400, f: MON, c: C.text },
    { t: `${d.score}/${d.total} aciertos (${pct} %)`, w: 700, f: MON, c: C.ink }
  ], W / 2, 132.5, 4.2);

  // ---- pie: fecha y entidad (izquierda)
  const leftX = 72;
  const date = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d.issuedAt));
  ctx.fillStyle = C.ink;
  font(600, 5);
  ctx.fillText(date, u(leftX), u(165));
  line(leftX - 34, 168.5, leftX + 34, 168.5, 0.3, C.gold);
  ctx.fillStyle = C.org;
  font(600, 2.7);
  spaced('FECHA DE EMISIÓN', leftX, 173.5, 0.8);
  ctx.fillStyle = C.muted;
  fit(d.organization, leftX, 180.5, 72, 3, 500, MON);
  if (d.agency) fit(`Agencia ${d.agency}`, leftX, 185, 72, 3, 500, MON);

  // ---- sello (centro)
  seal(W / 2, 160, pct);

  // ---- verificación (derecha)
  const qx = 199, qy = 145, qs = 27;
  ctx.fillStyle = '#fff';
  roundRect(qx - 1.6, qy - 1.6, qs + 3.2, qs + 3.2, 1.6);
  ctx.fill();
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = u(0.3);
  ctx.stroke();
  drawQr(d.verifyUrl, qx, qy, qs);

  const tx = 233;
  ctx.textAlign = 'left';
  ctx.fillStyle = C.org;
  font(600, 2.7);
  spacedLeft('VERIFICACIÓN', tx, 150, 0.8);
  ctx.fillStyle = C.muted;
  font(500, 2.7, MON);
  ctx.fillText('Código del certificado', u(tx), u(156));
  ctx.fillStyle = C.ink;
  font(700, 4.6, MONO);
  ctx.fillText(d.code, u(tx), u(162.5));
  ctx.fillStyle = C.muted;
  font(500, 2.5, MON);
  ctx.fillText('Escanee el código QR o ingrese a:', u(tx), u(168.5));
  const [base, hash] = splitUrl(d.verifyUrl);
  ctx.fillStyle = C.text;
  fitLeft(base, tx, 172.5, 44, 2.4);
  fitLeft(hash, tx, 176.5, 44, 2.4);

  // ---- helpers de dibujo (en milímetros)
  function strokeRect(inset: number, width: number, color: string) {
    ctx.strokeStyle = color;
    ctx.lineWidth = u(width);
    ctx.strokeRect(u(inset), u(inset), u(W - inset * 2), u(H - inset * 2));
  }

  function line(x0: number, y0: number, x1: number, y1: number, width: number, color: string) {
    ctx.beginPath();
    ctx.moveTo(u(x0), u(y0));
    ctx.lineTo(u(x1), u(y1));
    ctx.strokeStyle = color;
    ctx.lineWidth = u(width);
    ctx.stroke();
  }

  function diamond(x: number, y: number, r: number, color: string) {
    ctx.beginPath();
    ctx.moveTo(u(x), u(y - r));
    ctx.lineTo(u(x + r), u(y));
    ctx.lineTo(u(x), u(y + r));
    ctx.lineTo(u(x - r), u(y));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function roundRect(x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(u(x + r), u(y));
    ctx.arcTo(u(x + w), u(y), u(x + w), u(y + h), u(r));
    ctx.arcTo(u(x + w), u(y + h), u(x), u(y + h), u(r));
    ctx.arcTo(u(x), u(y + h), u(x), u(y), u(r));
    ctx.arcTo(u(x), u(y), u(x + w), u(y), u(r));
    ctx.closePath();
  }

  /** Banda de guilloché: ondas entrelazadas a lo largo de los cuatro lados. */
  function guillocheBand() {
    const mid = 12.3, amp = 2.5, period = 7.2, start = 16.4, endX = W - 16.4, endY = H - 16.4;
    ctx.lineWidth = u(0.17);
    for (let k = 0; k < 6; k++) {
      const phase = (k * Math.PI) / 3;
      ctx.strokeStyle = k % 2 ? C.goldDark : C.gold;
      const wave = (t: number) => amp * Math.sin((t / period) * 2 * Math.PI + phase);
      const side = (from: number, to: number, pt: (t: number) => [number, number]) => {
        ctx.beginPath();
        for (let t = from; t <= to; t += 0.25) {
          const [x, y] = pt(t);
          if (t === from) ctx.moveTo(u(x), u(y)); else ctx.lineTo(u(x), u(y));
        }
        ctx.stroke();
      };
      side(start, endX, t => [t, mid + wave(t)]);
      side(start, endX, t => [t, H - mid + wave(t)]);
      side(start, endY, t => [mid + wave(t), t]);
      side(start, endY, t => [W - mid + wave(t), t]);
    }
  }

  function cornerOrnament(x: number, y: number) {
    ctx.fillStyle = C.paper;
    ctx.fillRect(u(x - 4.1), u(y - 4.1), u(8.2), u(8.2));
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = u(0.35);
    ctx.strokeRect(u(x - 4.1), u(y - 4.1), u(8.2), u(8.2));
    diamond(x, y, 3.3, C.red);
    diamond(x, y, 1.5, C.gold);
  }

  /** Roseta tipo espirógrafo: curvas desfasadas r(θ) = R + A·sen(nθ + φ). */
  function rosette(cx: number, cy: number, R: number, A: number, n: number, curves: number, color: string, width: number) {
    ctx.strokeStyle = color;
    ctx.lineWidth = u(width);
    for (let k = 0; k < curves; k++) {
      const phase = (k / curves) * 2 * Math.PI;
      ctx.beginPath();
      for (let i = 0; i <= 720; i++) {
        const th = (i / 720) * 2 * Math.PI, r = R + A * Math.sin(n * th + phase);
        const x = cx + r * Math.cos(th), y = cy + r * Math.sin(th);
        if (i === 0) ctx.moveTo(u(x), u(y)); else ctx.lineTo(u(x), u(y));
      }
      ctx.stroke();
    }
  }

  function seal(cx: number, cy: number, percent: number) {
    // cintas
    ([[-1, C.red], [1, C.redDark]] as const).forEach(([dir, color]) => {
      ctx.beginPath();
      ctx.moveTo(u(cx + dir * 3), u(cy + 6));
      ctx.lineTo(u(cx + dir * 12), u(cy + 27));
      ctx.lineTo(u(cx + dir * 8.2), u(cy + 24.2));
      ctx.lineTo(u(cx + dir * 5.4), u(cy + 29));
      ctx.lineTo(u(cx + dir * -2.4), u(cy + 8));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    });
    // borde festoneado dorado
    const g = ctx.createRadialGradient(u(cx - 5), u(cy - 6), u(2), u(cx), u(cy), u(18));
    g.addColorStop(0, C.goldLight);
    g.addColorStop(0.6, C.gold);
    g.addColorStop(1, C.goldDark);
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const th = (i / 96) * 2 * Math.PI, r = i % 2 ? 15.6 : 17;
      if (i === 0) ctx.moveTo(u(cx + r * Math.cos(th)), u(cy + r * Math.sin(th)));
      else ctx.lineTo(u(cx + r * Math.cos(th)), u(cy + r * Math.sin(th)));
    }
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    // disco rojo con anillos
    ctx.beginPath();
    ctx.arc(u(cx), u(cy), u(13.6), 0, 2 * Math.PI);
    ctx.fillStyle = C.red;
    ctx.fill();
    [12.6, 8.1].forEach(r => {
      ctx.beginPath();
      ctx.arc(u(cx), u(cy), u(r), 0, 2 * Math.PI);
      ctx.strokeStyle = C.goldLight;
      ctx.lineWidth = u(0.3);
      ctx.stroke();
    });
    // texto circular
    ctx.fillStyle = C.goldLight;
    font(600, 2.15);
    ctx.textAlign = 'center';
    const ring = `CERTIFICADO DE APROBACIÓN • ${new Date(d.issuedAt).getFullYear()} • `;
    const chars = [...ring], step = (2 * Math.PI) / chars.length;
    chars.forEach((ch, i) => {
      const th = -Math.PI / 2 + i * step;
      ctx.save();
      ctx.translate(u(cx + 10.35 * Math.cos(th)), u(cy + 10.35 * Math.sin(th)));
      ctx.rotate(th + Math.PI / 2);
      ctx.fillText(ch, 0, u(0.75));
      ctx.restore();
    });
    // centro: visto y porcentaje
    ctx.beginPath();
    ctx.moveTo(u(cx - 3.2), u(cy - 1.4));
    ctx.lineTo(u(cx - 0.9), u(cy + 0.9));
    ctx.lineTo(u(cx + 3.4), u(cy - 3.6));
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = u(1.1);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    font(700, 3);
    ctx.fillText(`${percent} %`, u(cx), u(cy + 5.2));
  }

  function drawQr(text: string, x: number, y: number, size: number) {
    const m = qrMatrix(text), n = m.length, cell = size / n;
    ctx.fillStyle = C.ink;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        // +0.02 mm evita líneas finas entre módulos por el suavizado
        if (m[r][c]) ctx.fillRect(u(x + c * cell), u(y + r * cell), u(cell + 0.02), u(cell + 0.02));
  }

  /** Texto centrado con espaciado entre letras (compatible con todos los navegadores). Devuelve el ancho en mm. */
  function spaced(text: string, cx: number, y: number, gap: number): number {
    const chars = [...text], widths = chars.map(ch => ctx.measureText(ch).width / s);
    const total = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
    spacedFrom(chars, widths, cx - total / 2, y, gap);
    return total;
  }

  function spacedLeft(text: string, x: number, y: number, gap: number) {
    const chars = [...text];
    spacedFrom(chars, chars.map(ch => ctx.measureText(ch).width / s), x, y, gap);
  }

  function spacedFrom(chars: string[], widths: number[], x: number, y: number, gap: number) {
    const align = ctx.textAlign;
    ctx.textAlign = 'left';
    chars.forEach((ch, i) => {
      ctx.fillText(ch, u(x), u(y));
      x += widths[i] + gap;
    });
    ctx.textAlign = align;
  }

  function rich(parts: { t: string; w: number; f: string; c: string }[], cx: number, y: number, size: number) {
    const widths = parts.map(p => { font(p.w, size, p.f); return ctx.measureText(p.t).width / s; });
    let x = cx - widths.reduce((a, b) => a + b, 0) / 2;
    const align = ctx.textAlign;
    ctx.textAlign = 'left';
    parts.forEach((p, i) => {
      font(p.w, size, p.f);
      ctx.fillStyle = p.c;
      ctx.fillText(p.t, u(x), u(y));
      x += widths[i];
    });
    ctx.textAlign = align;
  }

  function fit(text: string, cx: number, y: number, maxW: number, size: number, weight: number, family: string) {
    do { font(weight, size, family); size -= 0.1; } while (ctx.measureText(text).width > u(maxW) && size > 1.6);
    ctx.textAlign = 'center';
    ctx.fillText(text, u(cx), u(y));
  }

  function fitLeft(text: string, x: number, y: number, maxW: number, size: number) {
    do { font(500, size, MON); size -= 0.1; } while (ctx.measureText(text).width > u(maxW) && size > 1.4);
    ctx.fillText(text, u(x), u(y));
  }
}

/** Separa la URL de verificación en dos líneas: la dirección base y la ruta #/verificar/… */
function splitUrl(url: string): [string, string] {
  const i = url.indexOf('#');
  return i > 0 ? [url.slice(0, i).replace(/^https?:\/\//, ''), url.slice(i)] : [url.replace(/^https?:\/\//, ''), ''];
}
