import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import DOMPurify from 'dompurify';

// Segunda capa de defensa: el servidor ya sanea al guardar; aquí se vuelve a sanear antes de pintar.
// Se conservan estilos en línea (el sanitizador de Angular los eliminaría y rompería el diseño del curso).
const CONFIG = {
  ALLOWED_TAGS: ['div', 'span', 'p', 'h2', 'h3', 'h4', 'b', 'strong', 'i', 'em', 'u', 'small', 'sup', 'sub', 'br', 'hr',
    'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'button', 'a'],
  ALLOWED_ATTR: ['class', 'style', 'aria-label', 'title', 'src', 'alt', 'width', 'height', 'loading', 'data-go', 'type',
    'href', 'target', 'rel', 'colspan', 'rowspan'],
  ALLOWED_URI_REGEXP: /^(?:https:|mailto:|assets\/|[^a-z]|[a-z0-9.\-/]+(?:[^a-z+.\-:]|$))/i
};

let hooked = false;
function ensureHooks() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node.tagName === 'IMG') {
      node.setAttribute('loading', 'lazy');
      node.setAttribute('decoding', 'async');
    }
    if (node.tagName === 'A') node.setAttribute('rel', 'noopener noreferrer');
    if (node.hasAttribute('style') && /url\s*\(|expression/i.test(node.getAttribute('style') || '')) node.removeAttribute('style');
  });
}

export function purify(html: string): string {
  ensureHooks();
  return DOMPurify.sanitize(html, CONFIG) as string;
}

@Pipe({ name: 'safeHtml' })
export class SafeHtmlPipe implements PipeTransform {
  private sanitizer = inject(DomSanitizer);
  transform(html: string | null | undefined): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(purify(html ?? ''));
  }
}
