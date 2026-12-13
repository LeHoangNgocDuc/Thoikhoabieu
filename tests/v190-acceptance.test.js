import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {
 vietnamDate,schoolWeek,currentSchoolWeekMonday,resolveStartupWeek,
 monday,addDays,eventsForWeek,tutoringForWeek,progressAt,ppctSequence,
 effectiveBaseline,normalizeSheetData,suggestNextPpct,detectMissingLessons,
 detectMissingLessonsForDraft,findTeachingChange,activeVersion
} from '../src/core.js';
import {createCookie} from '../api/_auth.js';
import tkbHandler from '../api/tkb.js';

const seed=JSON.parse(fs.readFileSync(new URL('./fixtures/seed-v4.json',import.meta.url),'utf8'));
const gasSource=fs.readFileSync(new URL('../gas/Code.gs',import.meta.url),'utf8');
const rootGasSource=fs.readFileSync(new URL('../Code.gs',import.meta.url),'utf8');
const mainJsSource=fs.readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const styleCssSource=fs.readFileSync(new URL('../src/style.css',import.meta.url),'utf8');

function createGasHarness(){
 const tabs={
  classes:structuredClone(seed.classes),
  versions:structuredClone(seed.versions),
  slots:structuredClone(seed.slots),
  ppct:structuredClone(seed.ppct),
  baselines:structuredClone(seed.baselines),
  baseline_revisions:[],
  lesson_edits:[],
  changes:[],
  extra_sessions:[],
  extra_patterns:[],
  extra_requests:[],
  ppct_overrides:[],
  audit_log:[]
 };
 let seq=0;
 const ctx={
  JSON,Date,String,Number,Array,Math,RegExp,Object,Set,
  Utilities:{
   DigestAlgorithm:{SHA_256:'SHA_256'},
   computeDigest:(_alg,text)=>[...crypto.createHash('sha256').update(text).digest()].map(x=>x>127?x-256:x),
   getUuid:()=>'v190-'+String(++seq).padStart(6,'0'),
   formatDate:(d,tz)=>tz==='Asia/Ho_Chi_Minh'?vietnamDate(d):d.toISOString().slice(0,10)
  },
  SpreadsheetApp:{
   getActiveSpreadsheet:()=>({
    getName:()=>'SmartTKB_Prod_Test',
    getId:()=>'SHEET_ID_190',
    getSheetByName:name=>({
     getLastRow:()=>tabs[name].length+1,
     getRange:(start,col,h,w)=>({
      setNumberFormat:()=>({}),
      setValues:vals=>{
       const cols=ctx.TABLES[name];
       for(let i=0;i<vals.length;i++){
        tabs[name][start-2+i]=Object.fromEntries(cols.map((k,j)=>[k,vals[i][j]]));
       }
      }
     }),
     deleteRow:row=>tabs[name].splice(row-2,1),
     deleteRows:(row,n)=>tabs[name].splice(row-2,n)
    })
   }),
   flush:()=>{}
  }
 };
 vm.createContext(ctx);
 vm.runInContext(
  gasSource+'\nthis.TABLES=TABLES;this.saveOfficialChange_=saveOfficialChange_;this.mutateMainSchedule_=mutateMainSchedule_;this.mutateExtra_=mutateExtra_;this.saveBaselineRevision_=saveBaselineRevision_;',
  ctx
 );
 ctx.read_=name=>structuredClone(tabs[name]||[]).map(x=>{
  if(name==='baselines')return {...x,confirmed:x.confirmed===true||String(x.confirmed)==='true',nextIndex:Number(x.nextIndex)};
  if(name==='baseline_revisions')return {...x,nextIndex:Number(x.nextIndex)};
  if(name==='extra_patterns')return {...x,day:Number(x.day),period:Number(x.period),startLesson:Number(x.startLesson),active:x.active!==false&&String(x.active)!=='false'};
  if(name==='extra_sessions')return {...x,period:Number(x.period),lessonNumber:Number(x.lessonNumber||1),completed:x.completed===true||String(x.completed)==='true'};
  if(name==='changes')return {...x,period:Number(x.period),movePeriod:Number(x.movePeriod||0),completed:x.completed===true||String(x.completed)==='true'};
  return x;
 });
 ctx.appendBatch_=(name,rows)=>{tabs[name]??=[];tabs[name].push(...structuredClone(rows));};
 ctx.audit_=record=>tabs.audit_log.push(structuredClone(record));
 vm.runInContext('read_=this.read_;appendBatch_=this.appendBatch_;audit_=this.audit_;',ctx);
 const state=()=>normalizeSheetData(structuredClone(tabs));
 return {tabs,ctx,state};
}

// NHÓM 1 – Tuần thực tế
test('Nhóm 1: Real week detection in Asia/Ho_Chi_Minh, midnight rollover, and no Week-10 hardcode',()=>{
 assert.equal(vietnamDate(new Date('2026-12-05T10:00:00+07:00')),'2026-12-05');
 assert.equal(schoolWeek('2026-12-05'),13);
 assert.equal(currentSchoolWeekMonday(new Date('2026-12-05T10:00:00+07:00')),'2026-11-30');
 // 2026-12-06T17:30:00Z is already 2026-12-07 00:30 in Vietnam -> Week 14
 const mondayRollover=resolveStartupWeek(seed,new Date('2026-12-06T17:30:00Z'));
 assert.equal(mondayRollover.today,'2026-12-07');
 assert.equal(mondayRollover.weekStart,'2026-12-07');
 assert.equal(mondayRollover.weekNumber,14);
 assert.equal(mondayRollover.version?.id,'v4-2026');
 // School calendar override takes precedence over continuous addition
 const customState={...seed,school_weeks:[{week:15,fromDate:'2026-12-07',toDate:'2026-12-13'}]};
 assert.equal(schoolWeek('2026-12-08',customState.school_weeks),15);
 assert.equal(resolveStartupWeek(customState,new Date('2026-12-08T08:00:00+07:00')).weekNumber,15);
 // Startup never hardcodes Week 10 (2026-11-09) and uses currentSchoolWeekMonday
 assert.doesNotMatch(mainJsSource,/week:monday\('2026-11-09'\)/);
 assert.match(mainJsSource,/currentSchoolWeekMonday\(/);
});

// NHÓM 2 – PPCT tự động
test('Nhóm 2: Week-13 PPCT anchor auto-increments future weeks, keeps Week 12 intact, and supports Week-16 anchor',()=>{
 const {ctx,state}=createGasHarness();
 const b=state().baselines.find(x=>x.classId==='9F43'&&x.subject==='Toán'&&x.stream==='ĐS');
 const seq=ppctSequence(state(),9,'Toán','ĐS','9F43');
 const wk12Before=eventsForWeek(state(),'2026-11-23').filter(e=>e.classId==='9F43'&&e.stream==='ĐS').map(e=>e.ppct?.period);
 // Anchor Week 13 (2026-11-30) at PPCT period 31 (index 30)
 const p31Index=seq.findIndex(x=>Number(x.period)===31);
 assert.ok(p31Index>=0);
 const r13=ctx.saveBaselineRevision_({baselineId:b.id,fromDate:'2026-11-30',nextIndex:p31Index,ppctId:seq[p31Index].id,expectedBaselineIndex:b.nextIndex,expectedUpdatedAt:''});
 assert.equal(r13.verified,true);
 // Week 12 stays completely unchanged
 assert.deepEqual(eventsForWeek(state(),'2026-11-23').filter(e=>e.classId==='9F43'&&e.stream==='ĐS').map(e=>e.ppct?.period),wk12Before);
 // Week 13 starts at 31, 32; Week 14 continues 33, 34; Week 15 continues 35, 36
 const wk13=eventsForWeek(state(),'2026-11-30').filter(e=>e.classId==='9F43'&&e.stream==='ĐS').map(e=>e.ppct?.period);
 const wk14=eventsForWeek(state(),'2026-12-07').filter(e=>e.classId==='9F43'&&e.stream==='ĐS').map(e=>e.ppct?.period);
 assert.deepEqual(wk13,[31,32]);
 assert.deepEqual(wk14,[33,34,35]);
 // New anchor at Week 16 (2026-12-21) keeps Weeks 13-15 intact
 const p40Index=seq.findIndex(x=>Number(x.period)===40);
 const r16=ctx.saveBaselineRevision_({baselineId:b.id,fromDate:'2026-12-21',nextIndex:p40Index,ppctId:seq[p40Index].id,expectedBaselineIndex:b.nextIndex,expectedUpdatedAt:''});
 assert.equal(r16.verified,true);
 assert.deepEqual(eventsForWeek(state(),'2026-11-30').filter(e=>e.classId==='9F43'&&e.stream==='ĐS').map(e=>e.ppct?.period),[31,32]);
 assert.equal(eventsForWeek(state(),'2026-12-21').filter(e=>e.classId==='9F43'&&e.stream==='ĐS')[0]?.ppct?.period,40);
 assert.equal(effectiveBaseline(state(),'9F43','Toán','ĐS','2026-12-05').nextIndex,p31Index);
});

// NHÓM 3 – Nghỉ dạy
test('Nhóm 3: OFF never consumes PPCT, moves lesson to next valid slot, protects confirmed DONE, and cancels cleanly',()=>{
 const {ctx,state}=createGasHarness();
 const b=state().baselines.find(x=>x.classId==='9F43'&&x.subject==='Toán'&&x.stream==='ĐS');
 const seq=ppctSequence(state(),9,'Toán','ĐS','9F43');
 const p31=seq.findIndex(x=>Number(x.period)===31);
 ctx.saveBaselineRevision_({baselineId:b.id,fromDate:'2026-11-30',nextIndex:p31,ppctId:seq[p31].id,expectedBaselineIndex:b.nextIndex,expectedUpdatedAt:''});
 const wk13Slots=eventsForWeek(state(),'2026-11-30').filter(e=>e.classId==='9F43'&&e.stream==='ĐS');
 const slot1=wk13Slots[0],slot2=wk13Slots[1];
 // Confirm slot 1 DONE -> PPCT 31
 const done1=ctx.saveOfficialChange_({row:{id:`C-${slot1.date}-${slot1.shift}${slot1.period}`,date:slot1.date,shift:slot1.shift,period:slot1.period,action:'DONE',classId:'9F43',subject:'Toán',stream:'ĐS',kind:'MAIN',notes:'',ppctId:seq[p31].id,completed:true,updatedAt:'',scope:'following',titleOverride:'',sourceSlotId:slot1.id},expectedUpdatedAt:'',requestId:'req-done-1'});
 assert.equal(done1.verified,true);
 // Mark slot 2 OFF -> PPCT 32 is NOT consumed and moves to Week 14 slot 1
 const off2=ctx.saveOfficialChange_({row:{id:`C-${slot2.date}-${slot2.shift}${slot2.period}`,date:slot2.date,shift:slot2.shift,period:slot2.period,action:'OFF',classId:'9F43',subject:'Toán',stream:'ĐS',kind:'MAIN',notes:'Họp chuyên môn',ppctId:'',completed:false,updatedAt:'',scope:'following',titleOverride:'',sourceSlotId:slot2.id},expectedUpdatedAt:'',requestId:'req-off-2'});
 assert.equal(off2.verified,true);
 const wk14AfterOff=eventsForWeek(state(),'2026-12-07').filter(e=>e.classId==='9F43'&&e.stream==='ĐS');
 assert.equal(wk14AfterOff[0].ppct?.period,32);
 assert.equal(wk14AfterOff[1].ppct?.period,33);
 // Week 14 slot 2 is NOT marked OFF
 assert.equal(wk14AfterOff[1].status,'PLANNED');
 // OFF does not add to actual taught count
 const progWithOff=progressAt(state(),'9F43','Toán','ĐS','2026-12-06');
 assert.equal(progWithOff.actual,31);
 assert.equal(progWithOff.off,1);
 // Confirm Week 14 slot 1 DONE with PPCT 32, then cancel Week 13 slot 2 OFF: confirmed PPCT 32 stays protected!
 ctx.saveOfficialChange_({row:{id:`C-${wk14AfterOff[0].date}-${wk14AfterOff[0].shift}${wk14AfterOff[0].period}`,date:wk14AfterOff[0].date,shift:wk14AfterOff[0].shift,period:wk14AfterOff[0].period,action:'DONE',classId:'9F43',subject:'Toán',stream:'ĐS',kind:'MAIN',notes:'',ppctId:seq[p31+1].id,completed:true,updatedAt:'',scope:'following',titleOverride:'',sourceSlotId:wk14AfterOff[0].id},expectedUpdatedAt:'',requestId:'req-done-14-1'});
 ctx.saveOfficialChange_({row:{id:off2.changeId,date:slot2.date,shift:slot2.shift,period:slot2.period,action:'CLEAR',classId:'9F43',subject:'Toán',stream:'ĐS',kind:'MAIN',notes:'Hủy nghỉ',ppctId:'',completed:false,updatedAt:off2.updatedAt,scope:'one',titleOverride:'',sourceSlotId:slot2.id},expectedUpdatedAt:off2.updatedAt,requestId:'req-clear-off-2'});
 const wk13Recomputed=eventsForWeek(state(),'2026-11-30').filter(e=>e.classId==='9F43'&&e.stream==='ĐS');
 const wk14Recomputed=eventsForWeek(state(),'2026-12-07').filter(e=>e.classId==='9F43'&&e.stream==='ĐS');
 assert.equal(wk13Recomputed[0].ppct?.period,31);
 assert.equal(wk13Recomputed[1].ppct?.period,33); // skips confirmed PPCT 32
 assert.equal(wk14Recomputed[0].ppct?.period,32); // confirmed PPCT 32 untouched!
});

// NHÓM 4 – Tăng vượt và dạy bù
test('Nhóm 4: Makeup/extra official lesson auto-suggests next uncompleted PPCT, increments once, and blocks duplicate completion',()=>{
 const {ctx,state}=createGasHarness();
 const b=state().baselines.find(x=>x.classId==='9F43'&&x.subject==='Toán'&&x.stream==='ĐS');
 const seq=ppctSequence(state(),9,'Toán','ĐS','9F43');
 const p31=seq.findIndex(x=>Number(x.period)===31);
 ctx.saveBaselineRevision_({baselineId:b.id,fromDate:'2026-11-30',nextIndex:p31,ppctId:seq[p31].id,expectedBaselineIndex:b.nextIndex,expectedUpdatedAt:''});
 const sug=suggestNextPpct(state(),'9F43','Toán','ĐS','2026-12-05');
 assert.equal(sug.lesson?.period,31);
 // Add a makeup lesson on Sunday 2026-12-06 and confirm DONE
 const res=ctx.saveOfficialChange_({row:{id:'C-2026-12-06-C1',date:'2026-12-06',shift:'C',period:1,action:'ADD',classId:'9F43',subject:'Toán',stream:'ĐS',kind:'MAKEUP',notes:'Dạy bù',ppctId:sug.lesson.id,completed:true,updatedAt:'',scope:'following',titleOverride:''},expectedUpdatedAt:'',requestId:'req-makeup-1'});
 assert.equal(res.verified,true);
 assert.equal(progressAt(state(),'9F43','Toán','ĐS','2026-12-06').actual,31);
 // Server rejects confirming the exact same PPCT lesson twice on a different slot
 assert.throws(()=>ctx.saveOfficialChange_({row:{id:'C-2026-12-07-S1',date:'2026-12-07',shift:'S',period:1,action:'ADD',classId:'9F43',subject:'Toán',stream:'ĐS',kind:'MAKEUP',notes:'Trùng',ppctId:sug.lesson.id,completed:true,updatedAt:'',scope:'following',titleOverride:''},expectedUpdatedAt:'',requestId:'req-makeup-dup'}),/Không thể xác nhận trùng hai lần/);
});

// NHÓM 5 – Cảnh báo thiếu tiết
test('Nhóm 5: Missing lesson detector distinguishes missing TKB slots vs OFF vs behind PPCT and clears when restored',()=>{
 const {tabs,ctx,state}=createGasHarness();
 const target=tabs.slots.find(s=>s.classId==='9F43'&&s.subject==='Toán');
 // Delete 1 Toán 9/1 slot for Week 13 only
 ctx.mutateMainSchedule_({action:'DELETE',scope:'one',fromDate:'2026-11-30',expectedVersionId:'v4-2026',sourceSlotId:target.id,patch:{},requestId:'req-del-missing-1'});
 const report=detectMissingLessons(state(),'2026-11-30');
 assert.equal(report.totalMissing,1);
 assert.equal(report.missing.length,1);
 assert.equal(report.missing[0].message,'Tuần 13 thiếu 1 tiết Toán lớp 9/1.');
 assert.equal(report.missing[0].missingPositions.length,1);
 assert.equal(report.missing[0].missingPositions[0].day,Number(target.day));
 // Restore the missing slot -> alert clears
 ctx.mutateMainSchedule_({action:'ADD',scope:'one',fromDate:'2026-11-30',expectedVersionId:'v4-2026',sourceSlotId:'',patch:{day:target.day,shift:target.shift,period:target.period,classId:'9F43',subject:'Toán',stream:''},requestId:'req-add-restore-1'});
 assert.equal(detectMissingLessons(state(),'2026-11-30').totalMissing,0);
 // Marking a slot OFF is NOT counted as a missing TKB slot
 const wk13Tin=eventsForWeek(state(),'2026-11-30').find(e=>e.classId==='7F39'&&e.subject==='Tin');
 ctx.saveOfficialChange_({row:{id:`C-${wk13Tin.date}-${wk13Tin.shift}${wk13Tin.period}`,date:wk13Tin.date,shift:wk13Tin.shift,period:wk13Tin.period,action:'OFF',classId:'7F39',subject:'Tin',stream:'TIN',kind:'MAIN',notes:'Nghỉ',ppctId:'',completed:false,updatedAt:'',scope:'following',titleOverride:'',sourceSlotId:wk13Tin.id},expectedUpdatedAt:'',requestId:'req-off-tin-1'});
 const afterOff=detectMissingLessons(state(),'2026-11-30');
 assert.equal(afterOff.totalMissing,0);
 assert.equal(afterOff.offLessons.length,1);
 // Draft missing-slot check during Excel import
 assert.equal(detectMissingLessonsForDraft(state(),tabs.slots.filter(s=>s.id!==target.id),'2026-12-14').length,1);
});

// NHÓM 6 – Dạy thêm độc lập
test('Nhóm 6: Weekly tutoring auto-recurs, moving 9A_NC Saturday -> Sunday from Week 15 preserves Weeks 13-14, zero PPCT impact',()=>{
 const {ctx,state}=createGasHarness();
 const beforePpct=progressAt(state(),'9F43','Toán','ĐS','2026-12-27');
 // Create Saturday morning 9A_NC starting Week 13 (2026-12-05)
 const created=ctx.mutateExtra_({op:'mutateExtra',action:'CREATE',requestId:'extra-sat-create-01',row:{date:'2026-12-05',shift:'S',period:1,subject:'Toán',groups:['9A_NC'],classIds:[],customGroups:['9A_NC'],lessonNumber:1,repeatRule:'weekly',teachingStatus:'PLANNED'}});
 assert.equal(created.verified,true);
 // Weeks 13, 14, 15 automatically show Saturday session
 assert.equal(tutoringForWeek(state(),'2026-11-30')[0].date,'2026-12-05');
 assert.equal(tutoringForWeek(state(),'2026-12-07')[0].date,'2026-12-12');
 assert.equal(tutoringForWeek(state(),'2026-12-14')[0].date,'2026-12-19');
 // Move 9A_NC from Saturday 2026-12-19 (Week 15) to Sunday 2026-12-20 from Week 15 onward
 const moved=ctx.mutateExtra_({op:'mutateExtra',action:'EDIT_FUTURE',requestId:'extra-sun-move-02',entityId:created.entityId,date:'2026-12-19',expectedRevision:1,row:{date:'2026-12-20',shift:'C',period:1,subject:'Toán',groups:['9A_NC'],classIds:[],customGroups:['9A_NC'],lessonNumber:3,repeatRule:'weekly',teachingStatus:'PLANNED'}});
 assert.equal(moved.verified,true);
 // Weeks 13 and 14 stay on Saturday morning!
 assert.equal(tutoringForWeek(state(),'2026-11-30').length,1);
 assert.equal(tutoringForWeek(state(),'2026-11-30')[0].date,'2026-12-05');
 assert.equal(tutoringForWeek(state(),'2026-12-07').length,1);
 assert.equal(tutoringForWeek(state(),'2026-12-07')[0].date,'2026-12-12');
 // Weeks 15 and 16 show Sunday afternoon!
 assert.equal(tutoringForWeek(state(),'2026-12-14').length,1);
 assert.equal(tutoringForWeek(state(),'2026-12-14')[0].date,'2026-12-20');
 assert.equal(tutoringForWeek(state(),'2026-12-14')[0].shift,'C');
 assert.equal(tutoringForWeek(state(),'2026-12-21')[0].date,'2026-12-27');
 // Official PPCT progress is completely untouched
 const afterPpct=progressAt(state(),'9F43','Toán','ĐS','2026-12-27');
 assert.deepEqual({actual:afterPpct.actual,planned:afterPpct.planned,delta:afterPpct.delta},{actual:beforePpct.actual,planned:beforePpct.planned,delta:beforePpct.delta});
});

// NHÓM 7 – Mobile & Bottom Sheet
test('Nhóm 7: Mobile 8x13 grid, status classes, Bottom Sheet actions, and 320-430px rules',()=>{
 assert.match(styleCssSource,/grid-template-columns:28px repeat\(7,minmax\(0,1fr\)\)/);
 assert.match(styleCssSource,/grid-template-rows:26px repeat\(12,minmax\(0,1fr\)\)/);
 assert.match(styleCssSource,/\.mw-lesson\.mw-off/);
 assert.match(styleCssSource,/\.official-sheet/);
 assert.match(mainJsSource,/data-action="quick-official-done"/);
 assert.match(mainJsSource,/data-action="toggle-quick-off"/);
 assert.match(mainJsSource,/data-action="start-replace-main"/);
 assert.match(mainJsSource,/data-action="start-makeup-official"/);
 assert.match(mainJsSource,/class="slot-history"/);
});

// NHÓM 8 – Độ tin cậy lưu dữ liệu & đồng bộ
test('Nhóm 8: Atomic replace retry/chaining, OFF on replaced slot, concurrent stale rejection, Vercel verification, and GAS parity',async()=>{
 assert.equal(gasSource,rootGasSource,'Code.gs and gas/Code.gs must stay byte-for-byte identical');
 const {tabs,ctx,state}=createGasHarness();
 const src=tabs.slots.find(x=>x.classId==='9F43'&&x.day===6&&x.period===3);
 // 1-week replace moved to another slot + idempotent retry with same requestId
 const rep1=ctx.mutateMainSchedule_({action:'REPLACE',scope:'one',fromDate:'2026-11-30',expectedVersionId:'v4-2026',sourceSlotId:src.id,patch:{day:2,shift:'S',period:1,classId:'7F39',subject:'Tin',stream:'TIN'},requestId:'replace-retry-001'});
 assert.equal(rep1.verified,true);
 const repRetry=ctx.mutateMainSchedule_({action:'REPLACE',scope:'one',fromDate:'2026-11-30',expectedVersionId:'v4-2026',sourceSlotId:src.id,patch:{day:2,shift:'S',period:1,classId:'7F39',subject:'Tin',stream:'TIN'},requestId:'replace-retry-001'});
 assert.equal(repRetry.alreadySaved,true);
 // Mark the replaced slot OFF without peer collision error
 const replacedEvent=eventsForWeek(state(),'2026-11-30').find(e=>e.id===rep1.changeId);
 assert.ok(replacedEvent);
 const offReplaced=ctx.saveOfficialChange_({row:{id:`C-${replacedEvent.date}-${replacedEvent.shift}${replacedEvent.period}`,date:replacedEvent.date,shift:replacedEvent.shift,period:replacedEvent.period,action:'OFF',classId:'7F39',subject:'Tin',stream:'TIN',kind:'MAIN',notes:'Nghỉ tiết đã thay',ppctId:'',completed:false,updatedAt:'',scope:'following',titleOverride:'',sourceSlotId:replacedEvent.id},expectedUpdatedAt:'',requestId:'off-replaced-001'});
 assert.equal(offReplaced.verified,true);
 assert.equal(eventsForWeek(state(),'2026-11-30').find(e=>e.id===rep1.changeId)?.status,'OFF');
 // Chained 1-week replace replaces the previous 1-week replaced slot cleanly
 const rep2=ctx.mutateMainSchedule_({action:'REPLACE',scope:'one',fromDate:'2026-11-30',expectedVersionId:'v4-2026',sourceSlotId:rep1.changeId,patch:{day:2,shift:'S',period:2,classId:'9F44',subject:'Tin',stream:'TIN'},requestId:'replace-chain-002'});
 assert.equal(rep2.verified,true);
 assert.equal(eventsForWeek(state(),'2026-11-30').some(e=>e.id===rep1.changeId),false);
 assert.equal(eventsForWeek(state(),'2026-11-30').some(e=>e.id===rep2.changeId&&e.classId==='9F44'),true);
 // Find teaching change excludes structural MAIN_*_ONCE rows
 assert.equal(findTeachingChange(state().changes,replacedEvent.date,replacedEvent.shift,replacedEvent.period,rep1.changeId)?.action,'OFF');
 // Stale concurrent write rejection
 const tin7PpctId=ppctSequence(state(),7,'Tin','TIN')[0].id;
 assert.throws(()=>ctx.saveOfficialChange_({row:{id:offReplaced.changeId,date:replacedEvent.date,shift:replacedEvent.shift,period:replacedEvent.period,action:'DONE',classId:'7F39',subject:'Tin',stream:'TIN',kind:'MAIN',notes:'',ppctId:tin7PpctId,completed:true,updatedAt:'',scope:'following',titleOverride:''},expectedUpdatedAt:''}),/phiên khác/);
 // Vercel API enforces verified:true on saveOfficialChange
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async()=>({ok:true,status:200,text:async()=>JSON.stringify({ok:true,verified:false})});
 process.env.APP_PASSWORD='pass';process.env.SESSION_SECRET='secret-with-at-least-64-characters-random-enough-for-test-12345678900';
 process.env.GAS_URL='https://script.google.com/macros/s/test/exec';process.env.GAS_API_KEY='hidden';
 const req={method:'POST',headers:{host:'localhost',origin:'http://localhost',cookie:createCookie().split(';')[0]},body:{op:'saveOfficialChange',row:{}}};
 const res={statusCode:200,headers:{},status(n){this.statusCode=n;return this;},setHeader(k,v){this.headers[k]=v;return this;},end(s){this.body=JSON.parse(s);}};
 try{
  await tkbHandler(req,res);
  assert.equal(res.statusCode,409);
  assert.equal(res.body.code,'OFFICIAL_WRITE_NOT_VERIFIED');
 }finally{globalThis.fetch=oldFetch;}
});
