import {cpSync,copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
const out = 'cloud/dist/';
mkdirSync(out+'pdf-renderer',{recursive:true});
cpSync('public',out,{recursive:true});
for(const f of ['pdf.min.mjs','pdf.worker.min.mjs'])
  copyFileSync('node_modules/pdfjs-dist/legacy/build/'+f,out+'pdf-renderer/'+f);
for(const [src,dest] of [['pdfjs-dist/standard_fonts','pdf-renderer/fonts'],['pdfjs-dist/cmaps','pdf-renderer/cmaps'],['@fontsource/inter/files','inter']])
  cpSync('node_modules/'+src,out+dest,{recursive:true});
copyFileSync('public/brand.png',out+'logo.png');
for(const f of ['viewer.html','index.html']){
  const html=readFileSync(out+f,'utf8').replaceAll('FREE DEMO','RAINY QR').replaceAll('src="/logo"','src="/logo.png"');
  writeFileSync(out+f,html);
}
