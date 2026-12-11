import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {config,titleKey} from './config.mjs';
export class Store{
 constructor(path){mkdirSync(dirname(path),{recursive:true});this.db=new DatabaseSync(path);this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS candidates(edition TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued',judgment TEXT,method TEXT,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,last_error TEXT,PRIMARY KEY(edition,id));
 CREATE TABLE IF NOT EXISTS health(source_id TEXT PRIMARY KEY,code TEXT NOT NULL,count INTEGER NOT NULL,failures INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,checked_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS leases(name TEXT PRIMARY KEY,owner TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS budgets(edition TEXT PRIMARY KEY,ai_ms INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS receipts(edition TEXT PRIMARY KEY,generated_at TEXT NOT NULL,payload TEXT NOT NULL);
 `);
 // Migrate existing installations under a write lock, without replacing any
 // old payload or judgment. Each prior accepted row is lazily preserved when
 // its first revision arrives; older databases need no destructive rewrite.
 this.db.exec('BEGIN IMMEDIATE');try{
  const columns=new Set(this.db.prepare('PRAGMA table_info(candidates)').all().map(column=>column.name));
  for(const column of ['verified_payload','verified_judgment','verified_method'])if(!columns.has(column))this.db.exec(`ALTER TABLE candidates ADD COLUMN ${column} TEXT`);
  this.db.exec('COMMIT');
 }catch(error){this.db.exec('ROLLBACK');this.db.close();throw error;}}
 addCandidates(date,values){const insert=this.db.prepare(`INSERT INTO candidates(edition,id,payload) VALUES(?,?,?)
 ON CONFLICT(edition,id) DO UPDATE SET
 verified_payload=CASE WHEN candidates.status='accepted' THEN COALESCE(candidates.verified_payload,candidates.payload) ELSE candidates.verified_payload END,
 verified_judgment=CASE WHEN candidates.status='accepted' THEN COALESCE(candidates.verified_judgment,candidates.judgment) ELSE candidates.verified_judgment END,
 verified_method=CASE WHEN candidates.status='accepted' THEN COALESCE(candidates.verified_method,candidates.method) ELSE candidates.verified_method END,
 payload=excluded.payload,status='queued',judgment=NULL,method=NULL,attempts=0,next_attempt=0,last_error='SOURCE_REVISION_CHANGED'
 WHERE candidates.payload<>excluded.payload`);this.db.exec('BEGIN IMMEDIATE');try{
 const exists=this.db.prepare('SELECT 1 FROM candidates WHERE edition=? AND id=?');
 let count=this.db.prepare('SELECT count(*) AS count FROM candidates WHERE edition=?').get(date).count;
 let deferred=0;
 for(const value of values){const found=exists.get(date,value.id);if(!found&&count>=config.maxStoredCandidates){deferred++;continue;}insert.run(date,value.id,JSON.stringify(value));if(!found)count++;}
 this.db.exec('COMMIT');return {stored:count,deferred};}catch(error){this.db.exec('ROLLBACK');throw error;}}
 pending(date,now=Date.now()){return this.db.prepare("SELECT payload FROM candidates WHERE edition=? AND status IN ('queued','deferred') AND next_attempt<=? ORDER BY rowid").all(date,now).map(x=>JSON.parse(x.payload));}
 accepted(date){return this.db.prepare("SELECT COALESCE(verified_payload,payload) AS payload,COALESCE(verified_judgment,judgment) AS judgment,CASE WHEN verified_payload IS NOT NULL THEN verified_method ELSE method END AS method FROM candidates WHERE edition=? AND (status='accepted' OR verified_payload IS NOT NULL) ORDER BY rowid").all(date).map(x=>({...JSON.parse(x.payload),...JSON.parse(x.judgment),method:x.method}));}
 staleModel(date,version,now=Date.now()){return this.db.prepare("SELECT payload FROM candidates WHERE edition=? AND status IN ('accepted','rejected') AND next_attempt<=? AND ((method LIKE 'local-model%' AND method<>?) OR (status='accepted' AND method='degraded-explicit-rules')) ORDER BY rowid").all(date,now,`local-model:${version}`).map(x=>JSON.parse(x.payload));}
 revisitOrphanedDuplicates(date,validRepresentativeIds){
  if(!(validRepresentativeIds instanceof Map))throw Error('INVALID_REPRESENTATIVE_SET');
  const rows=this.db.prepare("SELECT id,payload,method,json_extract(judgment,'$.duplicateOf') AS target,json_extract(judgment,'$.duplicateTargetHash') AS target_hash FROM candidates WHERE edition=? AND status='rejected' AND json_valid(judgment) AND json_type(judgment,'$.duplicateOf')='text'").all(date);
  const update=this.db.prepare("UPDATE candidates SET status='queued',judgment=NULL,method=NULL,next_attempt=0,last_error='DUPLICATE_TARGET_MISSING' WHERE edition=? AND id=? AND status='rejected'");
  this.db.exec('BEGIN IMMEDIATE');try{let count=0;for(const row of rows){const target=validRepresentativeIds.get(row.target);const changed=!target||(row.target_hash&&target.hash!==row.target_hash)||(row.method==='exact-dedup'&&titleKey(JSON.parse(row.payload).title)!==target.titleKey);if(changed)count+=update.run(date,row.id).changes;}this.db.exec('COMMIT');return count;}catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 saveJudgment(date,value,method){const decision=JSON.stringify(value);this.db.prepare('UPDATE candidates SET status=?,judgment=?,method=?,verified_payload=CASE WHEN ? THEN payload ELSE NULL END,verified_judgment=CASE WHEN ? THEN ? ELSE NULL END,verified_method=CASE WHEN ? THEN ? ELSE NULL END,attempts=attempts+1,next_attempt=0,last_error=NULL WHERE edition=? AND id=?').run(value.accepted?'accepted':'rejected',decision,method,value.accepted?1:0,value.accepted?1:0,decision,value.accepted?1:0,method,date,value.id);}
 defer(date,id,code,nextAttempt){this.db.prepare("UPDATE candidates SET status=CASE WHEN status='accepted' THEN 'accepted' ELSE 'deferred' END,attempts=attempts+1,next_attempt=?,last_error=? WHERE edition=? AND id=?").run(nextAttempt,code,date,id);}
 sourceHealth(value,now=Date.now()){const old=this.db.prepare('SELECT failures FROM health WHERE source_id=?').get(value.sourceId);const failures=['OK','EMPTY'].includes(value.code)?0:(old?.failures??0)+1;this.db.prepare('INSERT INTO health VALUES(?,?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET code=excluded.code,count=excluded.count,failures=excluded.failures,next_attempt=excluded.next_attempt,checked_at=excluded.checked_at').run(value.sourceId,value.code,value.count??0,failures,failures?now+Math.min(60*60_000,2**Math.min(failures,6)*60_000):0,now);}
 shouldTrySource(id,now=Date.now()){return (this.db.prepare('SELECT next_attempt FROM health WHERE source_id=?').get(id)?.next_attempt??0)<=now;}
 health(){return this.db.prepare('SELECT source_id AS sourceId,code,count,failures,next_attempt AS nextAttempt,checked_at AS checkedAt FROM health').all();}
 acquireLease(name,owner,now=Date.now(),ttl=60*60_000){const result=this.db.prepare('INSERT INTO leases VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE leases.expires<=? OR leases.owner=?').run(name,owner,now+ttl,now,owner);return result.changes===1;}
 releaseLease(name,owner){this.db.prepare('DELETE FROM leases WHERE name=? AND owner=?').run(name,owner);}
 aiUsed(date){return this.db.prepare('SELECT ai_ms AS used FROM budgets WHERE edition=?').get(date)?.used??0;}
 addAiUsage(date,ms){if(!Number.isFinite(ms)||ms<0)throw Error('INVALID_BUDGET');this.db.prepare('INSERT INTO budgets VALUES(?,?) ON CONFLICT(edition) DO UPDATE SET ai_ms=ai_ms+excluded.ai_ms').run(date,Math.ceil(ms));}
 saveReceipt(date,value){const result=this.db.prepare('INSERT INTO receipts VALUES(?,?,?) ON CONFLICT(edition) DO UPDATE SET generated_at=excluded.generated_at,payload=excluded.payload WHERE excluded.generated_at>=receipts.generated_at').run(date,value.generatedAt,JSON.stringify(value));return result.changes===1;}
 receipt(date){const row=this.db.prepare('SELECT payload FROM receipts WHERE edition=?').get(date);return row?JSON.parse(row.payload):null;}
 status(date){return {date,counts:this.db.prepare('SELECT status,count(*) AS count FROM candidates WHERE edition=? GROUP BY status').all(date),aiMs:this.aiUsed(date),health:this.health(),receipt:this.receipt(date)};}
 prune(beforeDate){this.db.prepare('DELETE FROM candidates WHERE edition<?').run(beforeDate);this.db.prepare('DELETE FROM budgets WHERE edition<?').run(beforeDate);this.db.prepare('DELETE FROM receipts WHERE edition<?').run(beforeDate);}
 close(){this.db.close();}
}
