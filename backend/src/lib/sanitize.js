import sanitizeHtml from 'sanitize-html';

// Lista blanca estricta para el contenido que editan los administradores.
// Se eliminan <script>, manejadores on*, iframes, formularios, javascript:, data: y url() en estilos.
const SAFE_VALUE = /^(?!.*(url\s*\(|expression|javascript:|@import|\\|behavior)).{0,200}$/i;
const STYLE_PROPS = [
  'color', 'background', 'background-color', 'font', 'font-size', 'font-weight', 'font-style', 'line-height',
  'letter-spacing', 'text-align', 'text-decoration', 'margin', 'margin-top', 'margin-bottom', 'margin-left',
  'margin-right', 'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right', 'width', 'max-width',
  'min-width', 'height', 'max-height', 'min-height', 'display', 'gap', 'grid-template-columns', 'grid-column',
  'align-items', 'justify-content', 'flex', 'flex-wrap', 'object-fit', 'object-position', 'border', 'border-radius',
  'opacity', 'white-space', 'vertical-align', 'list-style'
];

const OPTIONS = {
  allowedTags: [
    'div', 'span', 'p', 'h2', 'h3', 'h4', 'b', 'strong', 'i', 'em', 'u', 'small', 'sup', 'sub', 'br', 'hr',
    'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'button', 'a'
  ],
  allowedAttributes: {
    '*': ['class', 'style', 'aria-label', 'title'],
    img: ['src', 'alt', 'width', 'height', 'loading'],
    button: ['data-go', 'type'],
    a: ['href', 'target', 'rel'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan']
  },
  allowedSchemes: ['https', 'mailto'],
  allowedSchemesByTag: { img: ['https'] },
  allowProtocolRelative: false,
  allowedStyles: { '*': Object.fromEntries(STYLE_PROPS.map(p => [p, [SAFE_VALUE]])) },
  allowedClasses: { '*': [/^[a-z][a-z0-9-]{0,30}$/] },
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }),
    button: sanitizeHtml.simpleTransform('button', { type: 'button' })
  },
  exclusiveFilter: frame => frame.tag === 'button' && frame.attribs['data-go'] && !/^\d{1,3}$/.test(frame.attribs['data-go'])
};

export const sanitizeContent = html => sanitizeHtml(String(html ?? ''), OPTIONS);
