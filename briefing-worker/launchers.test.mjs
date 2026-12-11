import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const pwsh=fileURLToPath(new URL('../runtime/powershell/pwsh.exe',import.meta.url));
const launcher=new URL('./run-task.ps1',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1');
test('real PowerShell launcher runs the configured Node executable and saves a readback receipt',async()=>{
 const evidence=await mkdtemp(join(tmpdir(),'briefing-launcher-'));
 const run=spawnSync(pwsh,['-NoProfile','-NonInteractive','-File',decodeURIComponent(launcher),'-Mode','probe','-NodePath',process.execPath,'-EvidenceDirectory',evidence],{encoding:'utf8',windowsHide:true});
 assert.equal(run.status,0,run.stderr);
 const receipt=JSON.parse(await readFile(join(evidence,'probe.latest.json'),'utf8'));
 assert.equal(receipt.ok,true);assert.equal(receipt.mode,'probe');assert.equal(receipt.nodeVersion,process.version);
});
test('launcher refuses an invalid mode without reporting successful execution',()=>{
 const run=spawnSync(pwsh,['-NoProfile','-NonInteractive','-File',decodeURIComponent(launcher),'-Mode','legacy','-NodePath',process.execPath],{encoding:'utf8',windowsHide:true});
 assert.notEqual(run.status,0);
});
