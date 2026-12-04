import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Certificate } from '../../core/models';
import { CertificateArtData, drawCertificate, loadCertificateAssets } from './certificate/certificate-art';
import { canvasToPdf } from './certificate/pdf';

@Component({
  selector: 'app-certificate',
  imports: [RouterLink],
  template: `
    @if (cert(); as c) {
      <div class="row" style="margin-bottom:6px">
        <div>
          <div class="kick">Certificado de aprobación</div>
          <h2 style="margin:0">¡Felicitaciones, {{ firstName() }}!</h2>
        </div>
        <span class="spacer"></span>
        <div class="row cert-actions">
          <button class="btn fill" (click)="downloadPdf()" [disabled]="!image() || busy()">{{ busy() === 'pdf' ? 'Generando PDF…' : 'Descargar PDF' }}</button>
          <button class="btn" (click)="downloadPng()" [disabled]="!image() || busy()">Descargar imagen</button>
          <button class="btn" (click)="print()" [disabled]="!image() || busy()">Imprimir</button>
        </div>
      </div>
      <p class="hint" style="margin-bottom:16px">Aprobaste con {{ c.score }}/{{ c.total }} aciertos. Tu certificado se puede verificar en línea con el código QR o el código <b>{{ c.code }}</b>.</p>

      <figure class="cert-frame">
        @if (image(); as src) {
          <img [src]="src" [alt]="alt()" width="3508" height="2480" />
        } @else {
          <div class="cert-loading">Preparando tu certificado…</div>
        }
      </figure>

      <div class="cert-meta">
        <div><span>Código</span><b class="mono">{{ c.code }}</b></div>
        <div><span>Emitido</span><b>{{ issued() }}</b></div>
        <div><span>Verificación pública</span><a [routerLink]="['/verificar', c.code]">Abrir página de verificación</a></div>
      </div>
      <div class="error" role="alert">{{ error() }}</div>
    } @else {
      <p class="muted">{{ error() || 'Cargando certificado…' }}</p>
    }
  `
})
export class CertificateComponent implements OnDestroy {
  private api = inject(ApiService);
  readonly cert = signal<Certificate | null>(null);
  readonly image = signal<string | null>(null);
  readonly busy = signal<'' | 'pdf' | 'png'>('');
  readonly error = signal('');
  private canvas: HTMLCanvasElement | null = null;
  private sheet: HTMLImageElement | null = null;
  private destroyed = false;

  readonly firstName = computed(() => this.cert()?.fullName.split(/\s+/)[0] ?? '');
  readonly issued = computed(() => {
    const c = this.cert();
    return c ? new Intl.DateTimeFormat('es-EC', { dateStyle: 'long' }).format(new Date(c.issuedAt)) : '';
  });
  readonly alt = computed(() => {
    const c = this.cert();
    return c ? `Certificado de aprobación otorgado a ${c.fullName} por la capacitación ${c.courseTitle}, ` +
      `calificación ${c.score}/${c.total}, emitido el ${this.issued()}, código de verificación ${c.code}.` : '';
  });

  constructor() {
    this.load();
  }

  private async load() {
    let c: Certificate;
    try {
      c = await this.api.certificate();
    } catch {
      this.error.set('Aún no tienes un certificado. Aprueba la evaluación para obtenerlo.');
      return;
    }
    this.cert.set(c);
    try {
      const data: CertificateArtData = {
        fullName: c.fullName,
        courseHeadline: c.courseHeadline ?? '',
        courseTitle: c.courseTitle,
        organization: c.organization ?? '',
        agency: c.agency ?? null,
        score: c.score,
        total: c.total,
        code: c.code,
        issuedAt: c.issuedAt,
        verifyUrl: `${location.origin}${location.pathname}#/verificar/${c.code}`
      };
      const logo = await loadCertificateAssets('assets/course/logo.png');
      const canvas = document.createElement('canvas');
      drawCertificate(canvas, data, logo);
      this.canvas = canvas;
      const src = canvas.toDataURL('image/png');
      this.image.set(src);
      this.mountPrintSheet(src);
    } catch {
      this.error.set('No se pudo generar la imagen del certificado. Actualiza la página e inténtalo de nuevo.');
    }
  }

  private fileName(ext: string) {
    const c = this.cert()!;
    const name = c.fullName.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `Certificado-${name}-${c.code}.${ext}`;
  }

  private save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async downloadPdf() {
    if (!this.canvas) return;
    this.busy.set('pdf');
    this.error.set('');
    try {
      const c = this.cert()!;
      this.save(await canvasToPdf(this.canvas, `Certificado de aprobación · ${c.fullName}`), this.fileName('pdf'));
    } catch {
      this.error.set('No se pudo generar el PDF. Prueba con «Descargar imagen» o «Imprimir».');
    } finally {
      this.busy.set('');
    }
  }

  async downloadPng() {
    if (!this.canvas) return;
    this.busy.set('png');
    try {
      const blob = await new Promise<Blob | null>(ok => this.canvas!.toBlob(ok, 'image/png'));
      if (blob) this.save(blob, this.fileName('png'));
    } finally {
      this.busy.set('');
    }
  }

  /**
   * Mientras esta pantalla está abierta, la impresión (botón o Ctrl+P) muestra solo el certificado:
   * una hoja A4 horizontal, sin menús ni el resto de la página. La hoja está oculta en pantalla.
   */
  private mountPrintSheet(src: string) {
    if (this.destroyed) return; // la persona salió de la pantalla antes de terminar de generar
    const img = document.createElement('img');
    img.className = 'print-sheet';
    img.alt = this.alt();
    img.src = src;
    document.body.appendChild(img);
    document.body.classList.add('printing');
    this.sheet = img;
  }

  print() {
    window.print();
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.sheet?.remove();
    document.body.classList.remove('printing');
  }
}
