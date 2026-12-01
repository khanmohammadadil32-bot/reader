/* Background word tagger. Receives a chapter's paragraphs as plain text, returns for each
   paragraph a flat Int32Array of [start, length, kinds] per word. "kinds" is a bit set:
   1 verb · 2 past form · 4 -ing form · 8 adjective · 16 adverb · 32 be-form (was, is…)
   64 would-type (would, could, will…) · 128 name · 256 other helper (had, did…)
   Tagging: an averaged-perceptron tagger trained on Universal Dependencies English treebanks
   (tagger.js, tagger-model.js; see tagger-LICENSE.txt). About 95% of words get the right kind (test parts of the treebanks),
   against about 90% for the general-purpose library used before v1.16. */
importScripts('tagger.js', 'tagger-model.js');
Tagger.load(self.TAGGER_MODEL);
onmessage = e => {
  const { id, paras } = e.data;
  try {
    const ann = Tagger.tagParas(paras).map(a => Int32Array.from(a));
    postMessage({ id, ann }, ann.map(a => a.buffer));
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};
