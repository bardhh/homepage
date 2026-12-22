import { copyFile, readFile } from 'node:fs/promises';
import bibtex from 'bibtex-parse-js';
import ts from 'typescript';

// Google Scholar requires citation_pdf_url to sit in the same directory as the
// abstract page. The original /papers/ addresses keep working.
const source = await readFile('src/lib/publication-utils.ts', 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } });
const { publicationHostedPdf } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const pdfs = bibtex.toJSON(await readFile('public/publications.bib', 'utf8')).map(publicationHostedPdf).filter(Boolean);
await Promise.all(pdfs.map(({ source, path }) => copyFile(`public/${source}`, `out${path}`)));
console.log(`Copied ${pdfs.length} PDFs beside their paper pages.`);
