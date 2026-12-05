const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {normalizeSource}=require('../../vela-rpk-template/scripts/source-content.cjs');
const templateRoot=path.resolve(__dirname,'../../vela-rpk-template');
execFileSync(process.execPath,[path.join(templateRoot,'scripts/sync-runtime.cjs'),'--check'],{cwd:templateRoot,stdio:'inherit'});
const assetRoot=path.resolve(__dirname,'../rpk-template');
const workspace=path.resolve(__dirname,'../..');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const contract=JSON.parse(fs.readFileSync(path.join(workspace,'types/runtime-contract.json'),'utf8')).identity;
for(const device of ['bandpro','redmi-watch5']) {
  const asset=device==='bandpro' ? assetRoot : path.join(assetRoot,device);
  for(const suffix of ['', '-system-font']) {
    const metadata=JSON.parse(fs.readFileSync(path.join(asset,'metadata'+suffix+'.json'),'utf8'));
    if(hash(fs.readFileSync(path.join(asset,'template'+suffix+'.zip')))!==metadata.sha256 || metadata.device!==device || (suffix && metadata.font!=='system'))throw new Error('RPK template mismatch: '+device+suffix);
    for(const [name,expected] of Object.entries(metadata.sources)) {
      const buffer=fs.readFileSync(path.join(templateRoot,'src',name));
      const data=normalizeSource(name,buffer);
      if(hash(data)!==expected)throw new Error('Rebuild RPK template sources: '+name);
    }
    for(const [name,expected] of Object.entries(metadata.targetSources || {})) {
      if(!name.startsWith('vela-quickapp/targets/redmi-watch5/') && !name.startsWith('vela-rpk-template/targets/redmi-watch5/'))throw new Error('Invalid target source path');
      const file=path.resolve(workspace,name);
      if(!file.startsWith(workspace+path.sep))throw new Error('Invalid target source path');
      if(hash(normalizeSource(name,fs.readFileSync(file)))!==expected)throw new Error('Rebuild '+device+' template: '+name);
    }
    if(metadata.runtimeContract!==contract)throw new Error('RPK runtime contract is stale');
  }
}
console.log('Bundled and system font templates for both devices match their sources and runtime contract');
