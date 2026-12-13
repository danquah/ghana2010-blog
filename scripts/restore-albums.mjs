// Only albums matched to the original public Blogger links.
const albums = new Map([
  ['MamasBegravelseBlogBilleder', '8HVjBcFaZd1h1sLm8'],
  ['VandIGhana', 'aegA7qZETESuNzL98'],
  ['EnGaturISunyani', '6RJJS7BxdZTb1azk8'],
  ['AkropongFeb', 'e4QfAkVw51fbMwQW6'],
  ['Ghana2010CUCGGraduation', 'ahSgjNkuEr4gtuLA9'],
  ['Ghana2010EnUgesMad', 'qQs4t1NXD4uq3PuL7'],
  ['PaskeferiePaEllisHideout', 'PV3o8bm9QmSmsCwG7'],
  ['IdasDataindsamling', 'Xjr9pSPMdexnGP2L9'],
]);

const sunyani = new Map([
  ['SunyaniWebalbum1', 'YzHR6kb29vwu3ch36'],
  ['SunyaniWebalbum2', 'aEvxToAvGF9rcbhd8'],
  ['SunyaniWebalbum3', 'MLxHza9RsQ6GL1KY9'],
  ['SunyaniWebalbum4', 'ayXYmbYuKdCXhbgMA'],
  ['5SunyaniWebalbum', '5c3VHXB9oKdu2VcdA'],
  ['SunyaniWebalbum6', 'ZqNCvDZ8Cbb9C1kG6'],
]);

export function restoreAlbums(body) {
  const prefix = 'http://picasaweb.google.com/mads.danquah/';
  for (const [slug, id] of albums) {
    const old = prefix + slug;
    const url = `https://photos.app.goo.gl/${id}`;
    body = body.replaceAll(`album="${old}"`, `album="${url}"`);
    // The gallery index repeats the URL as the label, sometimes with a typo.
    const link = new RegExp(`<a href="${old.replaceAll('.', '\\.')}">([^<]*)</a>`, 'g');
    body = body.replace(link, (_, label) => {
      const text = label.startsWith(prefix) ? 'Se billeder på Google Fotos' : label.replace(/Picasa(?:web)?/, 'Google Fotos');
      return `<a href="${url}">${text}</a>`;
    });
  }
  const idaUrl = slug => `http://picasaweb.google.com/idahoegstedt/${slug}?feat=directlink`;
  const idaLink = slug => `<a href="${idaUrl(slug)}">${idaUrl(slug)}</a>`;
  // Only one album 5 has been located. Don't publish a second, dead link.
  body = body.replace('Albummet blev klippet op i to, derfor to link:', 'Sunyani webalbum 5.')
    .replace(`og ${idaLink('5SunyaniWebalbum02')}<br>\n`, '');
  for (const [slug, id] of sunyani) {
    // Album 6 was pasted as plain text in the original gallery.
    const old = slug === 'SunyaniWebalbum6' ? idaUrl(slug) : idaLink(slug);
    body = body.replaceAll(old, `<a href="https://photos.app.goo.gl/${id}">Se billeder på Google Fotos</a>`);
  }
  return body;
}
