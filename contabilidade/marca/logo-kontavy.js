// Logo Kontavy: balão de conversa com check, com volume (3D) e animação leve.
// Gera o mesmo desenho para o site (animado), favicon e ícones (parados).
// Sem aspas simples no SVG: ele vai dentro de strings JS com aspas simples.

const BALAO = 'M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z';
const CHECK = 'M15.2 22.4l6 6 12.4-12.4';

const ESTILO = '<style>'
  + '.kv-flutua{transform-box:fill-box;transform-origin:center;animation:kvFlutua 4.5s ease-in-out infinite}'
  + '.kv-check{stroke-dasharray:27;stroke-dashoffset:0;animation:kvCheck 1.1s cubic-bezier(.6,0,.2,1) both}'
  + '.kv-reflexo{animation:kvReflexo 6s 1.4s ease-in-out infinite}'
  + '@keyframes kvFlutua{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-1.3px) rotate(-2deg)}}'
  + '@keyframes kvCheck{0%,30%{stroke-dashoffset:27}100%{stroke-dashoffset:0}}'
  + '@keyframes kvReflexo{0%{transform:translateX(0)}30%,100%{transform:translateX(78px)}}'
  + '@media (prefers-reduced-motion:reduce){.kv-flutua,.kv-reflexo{animation:none}.kv-check{animation:none;stroke-dashoffset:0}}'
  + '</style>';

function svg({ classe = 'monograma', animado = true, tamanho } = {}) {
  const dim = tamanho ? ` width="${tamanho}" height="${tamanho}"` : '';
  const ns = tamanho ? ' xmlns="http://www.w3.org/2000/svg"' : '';
  return `<svg${ns} class="${classe}" viewBox="0 0 48 48"${dim} aria-hidden="true">`
    + '<defs>'
    + '<linearGradient id="kv-corpo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22a0b0"/><stop offset=".5" stop-color="#0f5562"/><stop offset="1" stop-color="#072830"/></linearGradient>'
    + '<linearGradient id="kv-lado" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a3a43"/><stop offset="1" stop-color="#03161a"/></linearGradient>'
    + '<linearGradient id="kv-verde" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8dffd2"/><stop offset="1" stop-color="#18b47e"/></linearGradient>'
    + '<linearGradient id="kv-luz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
    + `<clipPath id="kv-recorte"><path d="${BALAO}"/></clipPath>`
    + '</defs>'
    + '<g class="kv-flutua">'
    // lateral (profundidade)
    + `<path d="${BALAO}" fill="url(#kv-lado)" transform="translate(1.6 2.2)"/>`
    // frente
    + `<path class="kv-corpo" d="${BALAO}" fill="url(#kv-corpo)"/>`
    + '<g clip-path="url(#kv-recorte)">'
    + '<ellipse cx="19" cy="9" rx="17" ry="8" fill="url(#kv-luz)"/>'
    + (animado ? '<g transform="rotate(22)"><rect class="kv-reflexo" x="-30" y="-12" width="7" height="72" fill="#fff" opacity=".22"/></g>' : '')
    + '</g>'
    + `<path d="${BALAO}" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".8"/>`
    // sombra do check e check
    + `<path d="${CHECK}" stroke="#032920" stroke-opacity=".55" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round" transform="translate(.9 1.3)"/>`
    + `<path class="${animado ? 'kv-check' : ''}" d="${CHECK}" stroke="url(#kv-verde)" stroke-width="4.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    + '</g>'
    + (animado ? ESTILO : '')
    + '</svg>';
}

module.exports = { svg, BALAO, CHECK };
