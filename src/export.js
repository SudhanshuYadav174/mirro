const escape = (s) =>
  String(s || '').replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c],
  );
export function endpoints(o, byId) {
  const from = byId.get(o.from),
    to = byId.get(o.to);
  let a = from ? { x: from.x + from.w / 2, y: from.y + from.h / 2 } : { x: o.x, y: o.y },
    b = to
      ? { x: to.x + to.w / 2, y: to.y + to.h / 2 }
      : { x: o.x2 ?? o.x + o.w, y: o.y2 ?? o.y + o.h };
  function edge(center, other, shape) {
    if (!shape) return center;
    const dx = other.x - center.x,
      dy = other.y - center.y,
      ratio = 1 / Math.max(Math.abs(dx) / (shape.w / 2), Math.abs(dy) / (shape.h / 2), 0.0001);
    return { x: center.x + dx * ratio, y: center.y + dy * ratio };
  }
  return [edge(a, b, from), edge(b, a, to)];
}
export function bounds(objects) {
  const byId = new Map(objects.map((o) => [o.id, o]));
  if (!objects.length) return { x: 0, y: 0, w: 800, h: 600 };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const o of objects) {
    const pts =
      o.type === 'connector'
        ? endpoints(o, byId)
        : [
            { x: o.x, y: o.y },
            { x: o.x + o.w, y: o.y + o.h },
          ];
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return {
    x: minX - 40,
    y: minY - 40,
    w: Math.max(200, maxX - minX + 80),
    h: Math.max(200, maxY - minY + 80),
  };
}
function wrap(text, max) {
  return String(text || '')
    .split('\n')
    .flatMap((line) => {
      let lines = [],
        part = '';
      for (const word of line.split(' ')) {
        if (part && (part + ' ' + word).length > max) {
          lines.push(part);
          part = word;
        } else part += (part ? ' ' : '') + word;
      }
      return [...lines, part];
    });
}
export function svgFor(objects) {
  const b = bounds(objects),
    byId = new Map(objects.map((o) => [o.id, o]));
  const ordered = [...objects].sort(
    (a, b) =>
      (a.type === 'frame' ? -2 : a.type === 'connector' ? -1 : 0) -
      (b.type === 'frame' ? -2 : b.type === 'connector' ? -1 : 0),
  );
  const content = ordered
    .map((o) => {
      const color = /^#[\da-f]{6}$/i.test(o.color) ? o.color : '#fff0a6';
      if (o.type === 'connector') {
        const [a, b] = endpoints(o, byId);
        return (
          '<line x1="' +
          a.x +
          '" y1="' +
          a.y +
          '" x2="' +
          b.x +
          '" y2="' +
          b.y +
          '" stroke="#777893" stroke-width="2.5" marker-end="url(#arrow)"/>'
        );
      }
      let shape = '';
      if (o.type === 'ellipse')
        shape =
          '<ellipse cx="' +
          (o.x + o.w / 2) +
          '" cy="' +
          (o.y + o.h / 2) +
          '" rx="' +
          o.w / 2 +
          '" ry="' +
          o.h / 2 +
          '" fill="' +
          color +
          '" stroke="#9297ad"/>';
      else if (o.type !== 'text')
        shape =
          '<rect x="' +
          o.x +
          '" y="' +
          o.y +
          '" width="' +
          o.w +
          '" height="' +
          o.h +
          '" rx="' +
          (o.type === 'frame' ? 12 : 5) +
          '" fill="' +
          (o.type === 'frame' ? '#ffffff' : color) +
          '" fill-opacity="' +
          (o.type === 'frame' ? '.7' : '1') +
          '" stroke="' +
          (o.type === 'frame' ? '#a6a6bc' : o.type === 'sticky' ? 'none' : '#9297ad') +
          '"/>';
      const font = o.type === 'frame' ? 19 : o.fontSize || 16;
      const lines = wrap(o.text, Math.max(4, Math.floor((o.w - 24) / (font * 0.53)))).slice(
        0,
        Math.max(1, Math.floor((o.h - 15) / (font * 1.35))),
      );
      const text = lines
        .map(
          (l, i) =>
            '<text x="' +
            (o.x + 12) +
            '" y="' +
            (o.y + font + 12 + i * font * 1.35) +
            '" font-family="Arial, sans-serif" font-size="' +
            font +
            '" fill="#28283a">' +
            escape(l) +
            '</text>',
        )
        .join('');
      return shape + text;
    })
    .join('');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    b.w +
    '" height="' +
    b.h +
    '" viewBox="' +
    b.x +
    ' ' +
    b.y +
    ' ' +
    b.w +
    ' ' +
    b.h +
    '"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#777893"/></marker></defs><rect x="' +
    b.x +
    '" y="' +
    b.y +
    '" width="' +
    b.w +
    '" height="' +
    b.h +
    '" fill="#f8f9fd"/>' +
    content +
    '</svg>'
  );
}
const download = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
export async function exportObjects(objects, format, name) {
  const svg = svgFor(objects);
  const filename = (name || 'mirro').replace(/[^a-z0-9-]+/gi, '-');
  if (format === 'svg')
    return download(new Blob([svg], { type: 'image/svg+xml' }), filename + '.svg');
  const b = bounds(objects),
    scale = Math.min(2, 4096 / Math.max(b.w, b.h)),
    img = new Image(),
    url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(b.w * scale);
  canvas.height = Math.ceil(b.h * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);
  if (format === 'png') canvas.toBlob((blob) => download(blob, filename + '.png'));
  else {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({
      orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
      unit: 'px',
      compress: true,
      format: [canvas.width, canvas.height],
    });
    pdf.addImage(
      canvas.toDataURL('image/png'),
      'PNG',
      0,
      0,
      canvas.width,
      canvas.height,
      undefined,
      'FAST',
    );
    pdf.save(filename + '.pdf');
  }
}
