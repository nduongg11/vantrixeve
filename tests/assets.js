const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
exports.asset=function asset(name){
 const source=read(name==='33-vantri-reels.js'?'assets/js/25-peakzone-community.js':'index.html');
 const file='assets/'+(name.endsWith('.css')?'css/':'js/')+name;
 const links=source.split('/'+file+'?').slice(1).map(x=>x.split(/['"]/)[0]);
 assert.equal(links.length,1,'single versioned reference to '+name);
 const digest=require('node:crypto').createHash('sha256').update(read(file)).digest('hex').slice(0,12);
 assert.equal(new URLSearchParams(links[0]).get('hash'),digest,name+' content version');
};
exports.community=function(){
 const build=read('assets/js/25-peakzone-community.js').match(/const COMMUNITY_BUILD = '([^']+)'/)[1];
 assert.match(build,/^\d{4}-\d{2}-\d{2}-community-/);
 assert.ok(read('supabase/functions/pz-community/index.ts').includes("version:'"+build+"'"));
};
