import {build} from 'vite';
import {writeFile} from 'node:fs/promises';
const result=await build({configFile:false,define:{'process.env.NODE_ENV':'"production"'},build:{write:false,lib:{entry:'public-entry.js',formats:['iife'],name:'ArchivaDemo'}}});
const {output}=Array.isArray(result)?result[0]:result;
const js=output.find(v=>v.type==='chunk').code;
const css=output.find(v=>v.fileName.endsWith('.css')).source;
await writeFile('../Archiva-Demo.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Archiva | Public demo</title><style>body{margin:0}*{box-sizing:border-box}'+css+'</style><div id="root"></div><script>'+js+'</script></html>');
