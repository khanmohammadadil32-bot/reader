/* Word-type tagger: an averaged perceptron (trained on the Universal Dependencies English EWT and GUM
   treebanks, see tagger-LICENSE.txt) over Penn Treebank tags, then folded into the app's word kinds.
   tagParas(paras) -> for each paragraph a flat array of [start, length, kinds] per word. */
(function (G) {
  const Q = { '‘': "'", '’': "'", '“': '"', '”': '"', '—': '--', '–': '-', '…': '...' };
  const norm = w => w.replace(/[‘’“”—–…]/g, c => Q[c]);
  const BE = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', "'s", "'re", "'m", 'ai']);
  const ABBR = /^(mr|mrs|ms|dr|st|mt|messrs|mme|mlle|prof|rev|capt|col|gen|lt|sgt|jr|sr|vs|etc|no|vol|ch|fig|e\.g|i\.e)$/i;
  function kindOf(lab, w) {
    w = w.toLowerCase();
    if (lab === 'MD' || lab === 'AMD') return 64;
    if (lab[0] === 'A' && lab.length > 1 && lab !== 'ADD' && lab !== 'AFX') return BE.has(w) ? 32 : 256;
    let k = 0;
    if (lab.startsWith('VB')) { k = 1; if (lab === 'VBD' || lab === 'VBN') k |= 2; if (lab === 'VBG') k |= 4; }
    else if (lab.startsWith('JJ')) k = 8; else if (lab.startsWith('RB')) k = 16; else if (lab.startsWith('NNP')) k = 128;
    return k;
  }
  // tokens as the treebanks have them: clitics apart (do|n't, he|'s), punctuation apart, "Mr." whole
  const TOK = /(\d+(?:[.,:]\d+)*(?:st|nd|rd|th|s)?)|([\p{L}\p{M}\p{N}]+(?:[-'’.][\p{L}\p{M}\p{N}]+)*)|(\.{2,}|-{2,}|[—–…]|[^\s])/gu;
  const CLITIC = /^(.+?)(n['’]t|['’](?:s|re|ve|ll|d|m))$/i;
  function tokenize(text) {
    const out = [];
    for (const m of text.matchAll(TOK)) {
      let w = m[0], at = m.index;
      if (m[2]) {
        const c = w.match(CLITIC);
        if (c && c[1].length) {
          let a = c[1], b = c[2];
          if (/^(ca|wo|sha)$/i.test(a) && /^n/i.test(b)) {}       // can't -> ca n't, as the treebanks do
          out.push({ w: a, at, len: a.length, word: true }); out.push({ w: b, at: at + a.length, len: b.length, word: true });
          continue;
        }
        // an abbreviation keeps its full stop
        if (text[at + w.length] === '.' && ABBR.test(w)) { w += '.'; }
        out.push({ w, at, len: w.length, word: true });
      } else if (m[1]) out.push({ w, at, len: w.length, word: true });
      else {
        const prev = out[out.length - 1];
        if (w === '.' && prev && prev.at + prev.len === at && prev.w.endsWith('.')) continue;     // the stop already taken by "Mr."
        out.push({ w, at, len: w.length, word: false });
      }
    }
    return out;
  }
  // sentences: after . ! ? (and any closing quotes), when what follows starts a sentence
  function sentences(toks) {
    const out = []; let cur = [];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i]; cur.push(t);
      if (/^[.!?]+$|^\.\.\.$/.test(t.w)) {
        let j = i + 1; while (j < toks.length && /^["'’”)\]]$/.test(toks[j].w)) { cur.push(toks[j]); j++; }
        const nx = toks[j];
        if (!nx || /^[\p{Lu}"'‘“(\[\d]/u.test(nx.w)) { out.push(cur); cur = []; }
        i = j - 1;
      }
    }
    if (cur.length) out.push(cur);
    return out;
  }
  const shape = w => /^\d+([.,]\d+)*$/.test(w) ? '!NUM' : w.toLowerCase();
  let M = null, CL = null;
  function load(model) { M = model; CL = model.classes; }
  function tagSent(words) {
    const ctx = ['-S-', '-S2-', ...words.map(shape), '-E-', '-E2-'];
    let p1 = '-S-', p2 = '-S2-'; const out = [], sc = new Float64Array(CL.length);
    for (let i = 0; i < words.length; i++) {
      const w = words[i]; let t;
      const td = M.tagdict[w];
      if (td !== undefined) t = CL[td];
      else {
        const j = i + 2, lw = w.toLowerCase();
        const f = ['b', 's3 ' + lw.slice(-3), 's2 ' + lw.slice(-2), 'p1 ' + w[0], 'pr3 ' + lw.slice(0, 3), 'w ' + ctx[j], 't1 ' + p1, 't2 ' + p2, 't12 ' + p1 + ' ' + p2, 't1w ' + p1 + ' ' + ctx[j],
          'w-1 ' + ctx[j - 1], 's-1 ' + ctx[j - 1].slice(-3), 'w-2 ' + ctx[j - 2], 'w+1 ' + ctx[j + 1], 's+1 ' + ctx[j + 1].slice(-3), 'w+2 ' + ctx[j + 2],
          'cap ' + (w[0] !== w[0].toLowerCase() && w[0] === w[0].toUpperCase() ? 'True' : 'False') + ' ' + (j === 2 ? 'True' : 'False'),
          'hy ' + (w.includes('-') ? 'True' : 'False'), 'dig ' + (/\d/.test(w) ? 'True' : 'False')];
        if (M.v2) f.push('s4 ' + lw.slice(-4), 'w-1w ' + ctx[j - 1] + ' ' + ctx[j], 'ww+1 ' + ctx[j] + ' ' + ctx[j + 1], 't1s3 ' + p1 + ' ' + lw.slice(-3), 'w+1s ' + ctx[j + 1].slice(-2) + ' ' + ctx[j].slice(-3));
        sc.fill(0);
        for (const x of f) { const a = M.w[x]; if (a) for (let k = 0; k < a.length; k += 2) sc[a[k]] += a[k + 1]; }
        let best = 0; for (let k = 1; k < CL.length; k++) if (sc[k] > sc[best] || (sc[k] === sc[best] && CL[k] > CL[best])) best = k;
        t = CL[best];
      }
      out.push(t); p2 = p1; p1 = t;
    }
    return out;
  }
  function tagParas(paras) {
    const res = [], all = [];
    for (const text of paras) {
      const toks = tokenize(text);
      for (const s of sentences(toks)) {
        const words = s.map(t => norm(t.w)), tags = tagSent(words);
        s.forEach((t, i) => { t.tag = tags[i]; t.first = i === 0 || (i === 1 && !s[0].word); });
      }
      res.push(toks); all.push(...toks);
    }
    // the chapter agrees with itself on names: a capitalised word that is a name nearly everywhere it isn't
    // starting a sentence is a name at a sentence's start too, and one that almost never is, isn't
    const cnt = new Map();
    for (const t of all) if (t.word && /^\p{Lu}/u.test(t.w) && !t.first) { const c = cnt.get(t.w) || [0, 0]; c[0]++; if (t.tag.startsWith('NNP')) c[1]++; cnt.set(t.w, c); }
    for (const t of all) {
      if (!t.word || !/^\p{Lu}/u.test(t.w)) continue;
      const c = cnt.get(t.w); if (!c) continue;
      if (c[0] >= 2 && c[1] / c[0] >= .8 && !t.tag.startsWith('NNP')) t.tag = 'NNP';
      else if (c[0] >= 3 && c[1] / c[0] <= .2 && t.tag.startsWith('NNP') && !t.first) t.tag = 'NN';
    }
    return res.map(toks => { const a = []; for (const t of toks) { if (!t.word) continue; const k = kindOf(t.tag, t.w); a.push(t.at, t.len, k); } return a; });
  }
  G.Tagger = { load, tagParas, tokenize, sentences, kindOf };
})(typeof self !== 'undefined' ? self : globalThis);
