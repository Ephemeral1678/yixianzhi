// Run in a separate process, never boot the AI worker during backup or recovery.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync, backup } = require('node:sqlite');
const name = 'yixianzhi.sqlite';
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const isDir = dir => fs.existsSync(dir) && fs.statSync(dir).isDirectory();
function verify(dir, copyTo) {
  const file=path.join(dir,name);
  const db=new DatabaseSync(file,{readOnly:true});
  let count=0;
  try {
    if (db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok' ||
        db.prepare('PRAGMA foreign_key_check').get()) throw Error('Database integrity check failed');
    for (const row of db.prepare('SELECT path,id,size FROM media').iterate()) {
      if (!/^media\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(row.path) || path.basename(row.path)!==row.id) throw Error('Unsafe media path');
      let source=path.join(dir,row.path);
      if(copyTo) {
        const target=path.join(copyTo,row.path);
        fs.mkdirSync(path.dirname(target),{recursive:true});
        fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);
        source=target;
      }
      if (fs.lstatSync(source).isSymbolicLink()||fs.statSync(source).size!==row.size||digest(source)!==row.id) throw Error('Media check failed');
      count++;
    }
    return {count,version:db.prepare('PRAGMA user_version').get().user_version};
  } finally { db.close(); }
}
async function snapshot(data,dest) {
  const src=path.join(data,name);
  if(!fs.existsSync(src)) throw Error('Data directory not initialized');
  fs.mkdirSync(dest,{recursive:true,mode:0o700});
  const id='yxz-'+new Date().toISOString().replaceAll(':','-');
  const stage=fs.mkdtempSync(path.join(dest,'.partial-'));
  const target=path.join(stage,name);
  const db=new DatabaseSync(src,{readOnly:true});
  try { await backup(db,target); } finally { db.close(); }
  // Files are content addressed. Only publish if every file referenced by this snapshot is intact.
  const snap=new DatabaseSync(target);
  try {
    snap.exec('PRAGMA journal_mode=DELETE');
    for(const r of snap.prepare('SELECT path FROM media').iterate()){
      if(!/^media\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(r.path))throw Error('Unsafe media path');
      const to=path.join(stage,r.path);
      fs.mkdirSync(path.dirname(to),{recursive:true});
      fs.copyFileSync(path.join(data,r.path),to,fs.constants.COPYFILE_EXCL);
    }
  } finally {snap.close();}
  const stats=verify(stage);
  fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify({...stats,sha256:digest(target)}));
  const result=path.join(dest,id);
  fs.renameSync(stage,result);
  return result;
}
function restore(dir,dest) {
  if(fs.existsSync(dest)&&(!isDir(dest)||fs.readdirSync(dest).length))throw Error('Restore requires an empty destination');
  const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')));
  const src=path.join(dir,name);
  if(digest(src)!==manifest.sha256)throw Error('Database checksum mismatch');
  const stats=verify(dir);
  if(stats.count!==manifest.count||stats.version!==manifest.version)throw Error('Invalid snapshot');
  fs.mkdirSync(dest,{recursive:true,mode:0o700});
  verify(dir,dest);
  fs.copyFileSync(src,path.join(dest,name),fs.constants.COPYFILE_EXCL);
  if(digest(path.join(dest,name))!==manifest.sha256)throw Error('Restore checksum mismatch');
}
async function main(){
  const [mode,src,dest]=process.argv.slice(2);
  if(mode==='restore'&&src&&dest)return restore(path.resolve(src),path.resolve(dest));
  if(!['create','schedule'].includes(mode))throw Error('Usage: backup.cjs create | schedule | restore <snapshot> <empty-dir>');
  const data=path.resolve(process.env.DATA_DIR||'server/data'),out=path.resolve(process.env.BACKUP_DIR||'backups');
  const run=async()=>console.log('Snapshot verified',await snapshot(data,out));
  if(mode==='create')return run();
  const hours=Number(process.env.BACKUP_HOURS||24);
  if(!Number.isInteger(hours)||hours<1||hours>168)throw Error('Invalid backup interval');
  for(;;){
    let wait=hours*3600000;
    try{await run();}catch(e){console.error('Backup failed',e.message);wait=900000;}
    await new Promise(resolve=>setTimeout(resolve,wait));
  }
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={snapshot,verify,restore};
