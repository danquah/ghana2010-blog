import albums from '../data/albums.json' with { type: 'json' };

export function restoreAlbums(body) {
  for (const { slug, id } of albums) {
    if (!slug) continue;
    const old = `http://picasaweb.google.com/mads.danquah/${slug}`;
    const url = `https://photos.app.goo.gl/${id}`;
    body = body.replaceAll(`album="${old}"`, `album="${url}"`);
    const link = new RegExp(`<a href="${old.replaceAll('.', '\\.')}">([^<]*)</a>`, 'g');
    body = body.replace(link, (_, label) => `<a href="${url}">${label.replace(/Picasa(?:web)?/, 'Google Fotos')}</a>`);
  }
  return body;
}
