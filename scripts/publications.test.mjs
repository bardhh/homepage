import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
// Exercise the same pure helpers as the UI, without adding a browser test dependency.
const source = readFileSync(new URL('../src/lib/publication-utils.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } });
const { matchesPublicationSearch, getPublicationType, publicationLinks, readPublicationState, writePublicationState, publicationAuthors, publicationRecord, publicationJsonLd, publicationsMarkdown, serializeJsonLd, publicationHostedPdf, publicationBibtex } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const entry = (entryType, entryTags) => ({ entryType, entryTags, citationKey: 'test' });
test('preprint venues are not promoted to conferences', () => {
  for (const type of ['article','inproceedings','misc']) assert.equal(getPublicationType(entry(type,{booktitle:'arXiv preprint, 2026'})), 'preprint');
  assert.equal(getPublicationType(entry('misc',{url:'https://arxiv.org/abs/1234.56789'})), 'preprint');
  assert.equal(getPublicationType(entry('inproceedings',{booktitle:'Under review at ICLR, 2027'})), 'preprint');
});
test('accepted papers keep their venue classification even when hosted on arXiv', () => {
  assert.equal(getPublicationType(entry('inproceedings',{booktitle:'IROS 2026',url:'https://arxiv.org/abs/1234.56789'})), 'conference');
  assert.equal(getPublicationType(entry('article',{journal:'Nonlinear Analysis: Hybrid Systems'})), 'journal');
  assert.equal(getPublicationType(entry('inproceedings',{booktitle:'NeurIPS Workshop'})), 'workshop');
});
test('paper pages and PDFs have distinct destinations', () => {
  assert.deepEqual(publicationLinks(entry('article',{url:'https://arxiv.org/abs/2404.07158v2'})), {paper:'https://arxiv.org/abs/2404.07158v2',pdf:'https://arxiv.org/pdf/2404.07158v2'});
  assert.deepEqual(publicationLinks(entry('article',{url:'https://arxiv.org/pdf/2404.07158.pdf'})), {paper:'https://arxiv.org/abs/2404.07158',pdf:'https://arxiv.org/pdf/2404.07158'});
  assert.deepEqual(publicationLinks(entry('article',{url:'papers/example.pdf'})), {paper:undefined,pdf:'papers/example.pdf'});
  assert.deepEqual(publicationLinks(entry('article',{url:'https://doi.org/example'})), {paper:'https://doi.org/example',pdf:undefined});
});
test('shareable state round-trips Unicode queries, themes and pagination', () => {
  const state={type:'preprint',themes:['learning','risk'],search:'Hoxha & Schön',count:30};
  const query=writePublicationState('?utm_source=profile',state);
  assert.deepEqual(readPublicationState(query),state);
  assert.equal(new URLSearchParams(query).get('utm_source'),'profile');
});
test('risk or monitoring links retain their match mode until only one theme remains', () => {
  const state = readPublicationState('?themes=risk,monitoring&match=any');
  assert.equal(state.matchAny, true);
  assert.deepEqual(readPublicationState(writePublicationState('', state)), state);
  const single = writePublicationState('?match=any', { ...state, themes: ['risk'] });
  assert.equal(single, 'themes=risk');
  assert.equal(readPublicationState('?themes=risk,monitoring').matchAny, undefined);
});
test('invalid URL state falls back safely and clear removes only owned parameters', () => {
  assert.deepEqual(readPublicationState('?type=bogus&themes=risk,risk,bogus&count=Infinity'),{type:'all',themes:['risk'],search:'',count:5});
  assert.equal(readPublicationState('?count=-20').count,5);
  assert.equal(writePublicationState('?type=journal&q=old&count=30&utm_source=x',{type:'all',themes:[],search:'',count:5}), 'utm_source=x');
});

test('author identities handle both BibTeX name orders and existing legacy lists', () => {
  assert.deepEqual(publicationAuthors('Hoxha, Bardh and Oliver Schön'), ['Bardh Hoxha', 'Oliver Schön']);
  assert.deepEqual(publicationAuthors('Avishree Khare, Hideki Okamoto, Bardh Hoxha'), ['Avishree Khare', 'Hideki Okamoto', 'Bardh Hoxha']);
  assert.deepEqual(publicationAuthors('Hoxha, Bardh'), ['Bardh Hoxha']);
  assert.deepEqual(publicationAuthors('Smith, Jr, John and Bardh Hoxha'), ['John Smith, Jr', 'Bardh Hoxha']);
});

test('publication search combines fields, linked software names and normalized authors', () => {
  const paper = entry('article', {
    title: 'Querying Perception Streams', author: 'Yiqi Zhao and Oliver Schön and Sung Woo Choi',
    year: '2024', journal: 'STTT', keywords: 'runtime verification',
  });
  for (const query of ['STREM', '2024 StReM', 'Zhao, STTT 2024', 'Schon verification', 'Sungwoo Choi', 'Yiqi (Nick) Zhao']) {
    assert.equal(matchesPublicationSearch(paper, query, 'STREM'), true, query);
  }
  assert.equal(matchesPublicationSearch(paper, 'STREM 2025', 'STREM'), false);
  assert.equal(matchesPublicationSearch(paper, 'STREM'), false);
});

test('exports resolve local assets at the site root and keep paper status consistent', () => {
  const pub = entry('inproceedings', { title: 'A paper', author: 'Hoxha, Bardh', booktitle: 'ACC 2026', year: '2026', url: 'papers/example.pdf', code: 'https://example.com/code', website: 'https://example.github.io/project/' });
  const record = publicationRecord(pub);
  assert.equal(record.links.website, 'https://example.github.io/project/');
  assert.ok(publicationsMarkdown([pub]).includes('- website: https://example.github.io/project/'));
  assert.equal(record.links.pdf, 'https://www.bhoxha.com/papers/example.pdf');
  assert.equal(record.links.paper, undefined);
  assert.equal(record.url, 'https://www.bhoxha.com/publications/test/');
  assert.equal(record.type, 'conference');
  assert.equal(publicationJsonLd(pub).creativeWorkStatus, undefined);
  assert.equal(publicationJsonLd(pub).author[0]['@id'], 'https://www.bhoxha.com/#person');
  assert.throws(() => publicationRecord(entry('misc', { url: 'javascript:alert(1)' })), /Unsupported publication URL/);
});

test('optional abstracts flow from BibTeX into both exports and structured data', () => {
  const pub = entry('misc', { title: 'A paper', author: 'Bardh Hoxha', booktitle: 'arXiv preprint', abstract: 'An abstract with Schön & examples.', year: '2026' });
  assert.equal(publicationRecord(pub).abstract, pub.entryTags.abstract);
  assert.equal(publicationJsonLd(pub).description, pub.entryTags.abstract);
  assert.equal(publicationJsonLd(pub).creativeWorkStatus, 'Preprint');
  assert.ok(publicationsMarkdown([pub]).includes(pub.entryTags.abstract));
  assert.equal(publicationJsonLd(entry('misc', {})).datePublished, undefined);
});

test('JSON-LD safely embeds bibliography text without closing its script tag', () => {
  const data = publicationJsonLd(entry('misc', { title: '</script><script>alert(1)</script>' }));
  const serialized = serializeJsonLd(data);
  assert.ok(!serialized.includes('<'));
  assert.deepEqual(JSON.parse(serialized), JSON.parse(JSON.stringify(data)));
});

test('DOIs and arXiv IDs identify papers whose main link is a hosted PDF', () => {
  const pub = entry('inproceedings', { url: 'papers/example.pdf', doi: '10.1000/xyz', eprint: '2311.17201', abstract: 'Long text.' });
  assert.equal(publicationLinks(pub).paper, 'https://doi.org/10.1000/xyz');
  assert.equal(publicationLinks(pub).pdf, 'papers/example.pdf');
  assert.equal(publicationLinks(entry('article', { url: 'papers/a.pdf', eprint: '2311.17201' })).paper, 'https://arxiv.org/abs/2311.17201');
  assert.equal(publicationLinks(entry('article', { url: 'https://dl.acm.org/doi/x', eprint: '2311.17201' })).pdf, 'https://arxiv.org/pdf/2311.17201');
  assert.deepEqual(publicationLinks(entry('article', { eprint: '2311.17201' })), { paper: 'https://arxiv.org/abs/2311.17201', pdf: 'https://arxiv.org/pdf/2311.17201' });
  assert.deepEqual(publicationJsonLd(pub).sameAs, ['https://doi.org/10.1000/xyz', 'https://arxiv.org/abs/2311.17201']);
  assert.ok(!publicationBibtex(pub).includes('Long text.'));
});

test('only hosted PDFs get an address beside the abstract page', () => {
  assert.deepEqual(publicationHostedPdf(entry('article', { url: 'papers/a.pdf' })), { source: 'papers/a.pdf', path: '/publications/test/test.pdf' });
  assert.equal(publicationHostedPdf(entry('article', { url: 'https://arxiv.org/abs/2311.17201' })), undefined);
});
