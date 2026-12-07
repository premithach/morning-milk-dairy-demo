import {readFile,mkdir,writeFile} from 'node:fs/promises';
const paths={'/':['index.html','text/html'], '/app.js':['app.js','text/javascript'], '/style.css':['style.css','text/css'], '/sw.js':['sw.js','text/javascript'], '/mark.svg':['mark.svg','image/svg+xml'], '/manifest.webmanifest':['manifest.webmanifest','application/manifest+json']};
const assets={};
for(const [route,[path,type]] of Object.entries(paths)){
  assets[route]=[type+'; charset=utf-8',await readFile('public/'+path,'utf8')];
}
const source=await Promise.all(['rules.mjs','domain.mjs','server.mjs'].map(path=>readFile(path,'utf8')));
await mkdir('dist/server',{recursive:true});
await writeFile('dist/server/index.js','const assets = '+JSON.stringify(assets)+';\n'+source.map(s=>s.replace(/^import .*;\r?\n/gm,'').replace(/^export (?!default)/gm,'')).join('\n'));

