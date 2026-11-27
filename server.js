const express = require('express');
const path = require('path');
const LANGS = require('./languages');

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GOOGLE_API_KEY; // optional: official Cloud Translation v2
const MAX_CHARS = 5000;

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Google API uses slightly different codes than the web translator
const toV2 = (c) => ({ iw: 'he', jw: 'jv' }[c] || c);
const decode = (s) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
   .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
   .replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Official Cloud Translation API (needs GOOGLE_API_KEY; ~130 languages)
async function viaCloudApi(text, source, target) {
  const body = { q: text, target: toV2(target), format: 'text' };
  if (source !== 'auto') body.source = toV2(source);
  const r = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error?.message || 'Google API error');
  const t = d.data.translations[0];
  return { translation: decode(t.translatedText), detected: t.detectedSourceLanguage || null };
}

// Google Translate web endpoint (no key; all ~240 languages + transliteration)
async function viaWebEndpoint(text, source, target) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&dt=rm' +
    `&sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(target)}&q=${encodeURIComponent(text)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Translate service returned ${r.status}`);
  const d = await r.json();
  let translation = '', srcTranslit = '', tgtTranslit = '';
  for (const seg of d[0] || []) {
    if (seg[0]) translation += seg[0];
    else { tgtTranslit += seg[2] || ''; srcTranslit += seg[3] || ''; }
  }
  return { translation, detected: d[2] || null, srcTranslit, tgtTranslit };
}

app.get('/api/languages', (_req, res) => res.json(LANGS));

app.post('/api/translate', async (req, res) => {
  const { text, source = 'auto', target } = req.body || {};
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Text is required.' });
  if (text.length > MAX_CHARS) return res.status(400).json({ error: `Limit is ${MAX_CHARS} characters.` });
  if (!LANGS[target] || (source !== 'auto' && !LANGS[source])) return res.status(400).json({ error: 'Unsupported language.' });
  try {
    let out;
    if (API_KEY) {
      try { out = await viaCloudApi(text, source, target); }
      catch { out = await viaWebEndpoint(text, source, target); } // language not in v2
    } else out = await viaWebEndpoint(text, source, target);
    res.json(out);
  } catch (e) {
    res.status(502).json({ error: e.message || 'Translation failed.' });
  }
});

app.listen(PORT, () => console.log(`Linguo running at http://localhost:${PORT}`));
