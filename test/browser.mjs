import { chromium } from 'playwright';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createMirro} from '../server/index.mjs';
const dir=mkdtempSync(join(tmpdir(),'mirro-browser-'));
const service=createMirro({dataDir:dir,evalEnabled:true});
service.server.listen(0,'127.0.0.1');await once(service.server,'listening');const base='http://127.0.0.1:'+service.server.address().port;
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
const errors=[];const screenshots=process.env.SCREENSHOT_DIR;if(screenshots)mkdirSync(screenshots,{recursive:true});
const api=async(path,token,method='GET',body)=>{const r=await fetch(base+'/api'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body!==undefined?JSON.stringify(body):undefined});const d=await r.json();assert.ok(r.ok,JSON.stringify(d));return d};
const shot=async(page,name)=>{if(screenshots)await page.screenshot({path:join(screenshots,name+'.png'),fullPage:true})};
const pageFor=async(options={})=>{const ctx=await browser.newContext(options);const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));return {ctx,p}};
try{
 const {p:home}=await pageFor({viewport:{width:1440,height:900}});await home.goto(base);await home.getByRole('button',{name:'Try the live whiteboard'}).waitFor();await shot(home,'welcome');await home.getByRole('button',{name:'Try the live whiteboard'}).click();await home.getByText('Product discovery',{exact:true}).waitFor();await home.getByText('All changes saved').waitFor();await home.locator('[data-object-id]').first().waitFor();await home.waitForTimeout(350);await shot(home,'desktop-board');
 // Real toolbar insertion + text edit + undo/redo.
 await home.getByRole('button',{name:'Sticky note (N)',exact:true}).click();await home.locator('.world').click({position:{x:700,y:620}});const editor=home.getByRole('textbox',{name:'Edit object text'});await editor.waitFor();await editor.fill('Browser-created sticky');await editor.press('Control+Enter');await home.getByText('Browser-created sticky',{exact:true}).waitFor();await home.getByRole('button',{name:'Undo (Ctrl+Z)',exact:true}).click();await home.getByText('Browser-created sticky',{exact:true}).waitFor({state:'detached'});await home.getByRole('button',{name:'Redo (Ctrl+Shift+Z)',exact:true}).click();await home.getByText('Browser-created sticky',{exact:true}).waitFor();
 // AI job appears on canvas and user can undo and redo the AI edit.
 await home.getByRole('button',{name:'Mirro AI',exact:true}).click();await home.getByRole('textbox',{name:'Describe your diagram'}).fill('draw the architecture of a URL shortener');await home.getByRole('button',{name:'Generate diagram'}).click();await home.getByText('Client / Browser',{exact:true}).waitFor({timeout:15000});await home.waitForTimeout(500);await shot(home,'ai-diagram');await home.getByRole('button',{name:'Undo (Ctrl+Z)',exact:true}).click();await home.getByText('Client / Browser',{exact:true}).waitFor({state:'detached'});await home.getByRole('button',{name:'Redo (Ctrl+Shift+Z)',exact:true}).click();await home.getByText('Client / Browser',{exact:true}).waitFor();
 console.log('Canvas creation, edit, undo/redo and worker-generated CRDT edit undo/redo passed.');
 // Six separate browser contexts with shared board; all see concurrent API and browser writes.
 const s=await api('/eval/session',null,'POST',{}),bid=s.board_id,board='/boards/'+bid;const tabs=await Promise.all(Array.from({length:6},(_,i)=>pageFor({viewport:{width:1100,height:750}})));await Promise.all(tabs.map(({p},i)=>p.goto(base+'/board/'+bid+'?token='+(i===0?s.owner_token:s.editor_token))));await Promise.all(tabs.map(({p})=>p.getByText('All changes saved').waitFor()));
 await Promise.all(tabs.map(({p},i)=>p.getByRole('button',{name:'Sticky note (N)',exact:true}).click().then(()=>p.locator('.world').click({position:{x:190+i*130,y:170}}))));
 await Promise.all(tabs.map(({p},i)=>p.getByRole('textbox',{name:'Edit object text'}).fill('Browser '+i).then(()=>p.getByRole('textbox',{name:'Edit object text'}).press('Control+Enter'))));
 const created=await api(board+'/objects',s.owner_token);assert.equal(created.objects.length,6);await Promise.all(tabs.map(({p})=>p.getByText('Browser 5',{exact:true}).waitFor()));
 await api(board+'/objects',s.owner_token,'POST',{type:'rect',x:200,y:350,w:170,h:100,text:'API live object'});await Promise.all(tabs.map(({p})=>p.getByText('API live object',{exact:true}).waitFor()));
 console.log('Six isolated Chromium contexts edited simultaneously and observed API changes.');
 // Disconnect one tab, make a local CRDT edit, modify another field on the server, reconnect.
 const offline=tabs[1].p;await offline.getByRole('button',{name:'More actions'}).click();await offline.getByRole('button',{name:'Work offline'}).click();await offline.getByText('Offline · edits cached').waitFor();await offline.getByRole('button',{name:'Sticky note (N)',exact:true}).click();await offline.locator('.world').click({position:{x:600,y:350}});await offline.getByRole('textbox',{name:'Edit object text'}).fill('Offline browser note');await offline.getByRole('textbox',{name:'Edit object text'}).press('Control+Enter');assert.ok(!(await api(board+'/objects',s.owner_token)).objects.some(o=>o.text==='Offline browser note'));
 await offline.getByRole('button',{name:'More actions'}).click();await offline.getByRole('button',{name:'Reconnect'}).click();await tabs[0].p.getByText('Offline browser note',{exact:true}).waitFor();console.log('Offline browser-created note merged on reconnect.');
 const {p:mobile}=await pageFor({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:2,hasTouch:true});await mobile.goto(base+'/board/'+bid+'?token='+s.viewer_token);await mobile.getByText('Viewer · Shared board').waitFor();await mobile.locator('[data-object-id]').first().waitFor();await mobile.waitForTimeout(250);await shot(mobile,'mobile-board');assert.equal(await mobile.getByRole('button',{name:'Sticky note (N)',exact:true}).isDisabled(),true);assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 // Test browser load for a full 2,000-object board. Use same REST hook as evaluators.
 const load=await api('/eval/session',null,'POST',{}),path='/boards/'+load.board_id+'/objects';for(let i=0;i<2000;i+=100)await Promise.all(Array.from({length:100},(_,j)=>api(path,load.owner_token,'POST',{type:'rect',x:((i+j)%50)*160,y:Math.floor((i+j)/50)*105,w:145,h:90,text:'Item '+(i+j)})));
 const {p:large}=await pageFor({viewport:{width:1440,height:900}});const start=performance.now();await large.goto(base+'/board/'+load.board_id+'?token='+load.owner_token,{waitUntil:'domcontentloaded'});await large.getByText('2,000 objects',{exact:false}).waitFor({timeout:10000});const elapsed=performance.now()-start;await shot(large,'large-board');console.log('2,000-object browser initial load: '+Math.round(elapsed)+' ms');assert.ok(elapsed<2000,'Browser board load exceeded target: '+elapsed);
 assert.deepEqual(errors,[]);console.log('All browser checks passed.');
}finally{await browser.close();await service.close();rmSync(dir,{recursive:true,force:true})}
