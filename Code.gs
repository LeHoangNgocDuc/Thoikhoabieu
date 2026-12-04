/** Smart TKB backend: paste into Google Apps Script bound to the target spreadsheet.
 * Script properties: SMART_TKB_API_KEY (must match GAS_API_KEY in Vercel).
 * Deploy > New deployment > Web app > Execute as me > Anyone.
 */
const SMART_TKB_SERVER_VERSION='1.9.0';
const EXTRA_OPS=['CREATE','EDIT_ONCE','EDIT_FUTURE','EDIT_ALL','CONVERT_ONCE','CANCEL_ONCE','STOP_FUTURE','DELETE_SERIES','DELETE_ONE'];
const TABLES={
  classes:['id','name','grade','subjects'],
  versions:['id','name','fromDate','toDate','notes'],
  slots:['id','versionId','day','shift','period','classId','subject','stream','kind','notes'],
  ppct:['id','grade','subject','stream','week','period','title','note','source'],
  baselines:['id','classId','subject','stream','fromDate','nextIndex','confirmed'],
  baseline_revisions:['id','baselineId','classId','subject','stream','fromDate','nextIndex','ppctId','updatedAt'],
  lesson_edits:['id','classId','subject','stream','ppctId','title','fromDate','updatedAt'],
  changes:['id','date','shift','period','action','classId','subject','stream','kind','notes','ppctId','completed','updatedAt','scope','titleOverride','sourceSlotId','moveDate','moveShift','movePeriod'],
  extra_sessions:['id','date','shift','period','subject','groups','notes','completed','updatedAt','patternId','action','lessonNumber','classIds','customGroups','lessonTitle','startTime','endTime','repeatRule','revision','requestId','teachingStatus'],
  extra_patterns:['id','day','shift','period','subject','groups','notes','fromDate','toDate','startLesson','active','updatedAt','classIds','customGroups','lessonTitle','startTime','endTime','repeatRule','revision','requestId','teachingStatus'],
  extra_requests:['id','action','entityId','createdAt','resultJson','payloadHash'],
  ppct_overrides:['id','classId','subject','fromDate','toDate','pattern','notes','updatedAt'],
  audit_log:['id','at','actor','action','entityType','entityId','oldValue','newValue','reason']
};
const NUMERIC={classes:['grade'],slots:['day','period'],ppct:['grade','week','period'],baselines:['nextIndex'],baseline_revisions:['nextIndex'],changes:['period','movePeriod'],extra_sessions:['period','lessonNumber'],extra_patterns:['day','period','startLesson']};
function doGet(){return json_({ok:true,message:'Smart TKB Apps Script đã triển khai. Dùng API qua Vercel.',apiVersion:SMART_TKB_SERVER_VERSION});}
function doPost(e){
 try{
  if(!e.postData||!e.postData.contents)throw Error('Thiếu dữ liệu');
  if(e.postData.contents.length>1500000)throw Error('Dữ liệu quá lớn');
  const body=JSON.parse(e.postData.contents);
  const secret=PropertiesService.getScriptProperties().getProperty('SMART_TKB_API_KEY');
  if(!secret||body.apiKey!==secret)throw Error('Không có quyền truy cập API');
  const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Hệ thống bận, thử lại');
  try{
   initSheets_();
   if(body.op==='load')return json_({ok:true,data:readAll_(),apiVersion:SMART_TKB_SERVER_VERSION});
   if(body.op==='probeExtra')return json_({ok:true,apiVersion:SMART_TKB_SERVER_VERSION,extraWrites:true,
    supportedActions:EXTRA_OPS,verifiedMainWrites:true,verifiedOfficialWrites:true,verifiedBaselineRevisions:true,extraMoveSupported:true,supportedMainActions:['ADD','EDIT','COPY','DELETE','REPLACE'],mainScopes:['one','future'], tables:{extraPatterns:read_('extra_patterns').length,extraSessions:read_('extra_sessions').length,extraRequests:read_('extra_requests').length},
    sourceSheetName:SpreadsheetApp.getActiveSpreadsheet().getName(),
    sourceSheetIdTail:SpreadsheetApp.getActiveSpreadsheet().getId().slice(-6),
    capability:'mutateExtra:verified-readback:v2',
    message:'Apps Script V1.9.0 có xác minh dữ liệu, mốc PPCT, nghỉ dạy và lịch lặp',verifiedWrites:true});
   if(body.op==='mutateExtra')return json_(mutateExtra_(body));
   if(body.op==='extraStatus')return json_(extraStatus_(body.requestId));
   if(body.op==='listExtra')return json_(extraList_(body.week));
   if(body.op==='diagnoseExtra')return json_({ok:true,patternCount:read_('extra_patterns').length,sessionCount:read_('extra_sessions').length,requestCount:read_('extra_requests').length,lastSaved:read_('extra_requests').slice(-1).map(x=>({at:x.createdAt,action:x.action,entityId:x.entityId}))});
   if(body.op==='bootstrap')return json_(bootstrap_(body.seed));
   if(body.op==='saveBaselineLesson')return json_(saveBaselineLesson_(body));
   if(body.op==='saveBaselineRevision')return json_(saveBaselineRevision_(body));
   if(body.op==='save')return json_(save_(body.table,body.row));
   if(body.op==='delete')return json_(delete_(body.table,body.id));
   if(body.op==='replaceVersion')return json_(replaceVersion_(body.version,body.slots));
   if(body.op==='splitExtraPattern')return json_(splitExtraPattern_(body.oldId,body.fromDate,body.pattern));
   if(body.op==='endExtraPattern')return json_(endExtraPattern_(body.id,body.fromDate));
   if(body.op==='saveOfficialChange')return json_(saveOfficialChange_(body));
   if(body.op==='reviseMainSchedule')return json_(reviseMainSchedule_(body));
   if(body.op==='mutateMainSchedule'||body.op==='replaceSlot')return json_(mutateMainSchedule_(body.op==='replaceSlot'?Object.assign({},body,{action:'REPLACE'}):body));
   if(body.op==='undoOfficialChange')return json_(undoOfficialChange_(body));
   throw Error('UNSUPPORTED_ACTION: '+String(body.op||'không rõ'));
  }finally{lock.releaseLock();}
 }catch(err){return json_({ok:false,error:String(err.message||err)});}
}
function json_(data){return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);}
function initSheets_(){const ss=SpreadsheetApp.getActiveSpreadsheet();if(!ss)throw Error('Phải tạo Apps Script từ Google Sheets');for(const [name,cols] of Object.entries(TABLES)){let s=ss.getSheetByName(name);if(!s)s=ss.insertSheet(name);if(s.getLastRow()===0){s.appendRow(cols);s.setFrozenRows(1);s.getRange(1,1,1,cols.length).setBackground('#0e2b44').setFontColor('#ffffff').setFontWeight('bold');}
   // Upgrade existing tables in place: columns are appended, never reset or erased.
   const existing=s.getRange(1,1,1,Math.max(s.getLastColumn(),cols.length)).getDisplayValues()[0];
   cols.forEach((col,index)=>{if(existing[index]!==col){if(existing[index])throw Error('Cấu trúc bảng '+name+' khác chuẩn tại cột '+(index+1));s.getRange(1,index+1).setValue(col);}});
   // Existing class names may be stored as dates; preserve them and repair only on read.
  }}
function encode_(table,obj){return TABLES[table].map(k=>Array.isArray(obj[k])?JSON.stringify(obj[k]):typeof obj[k]==='boolean'?String(obj[k]):obj[k]??'');}
function decode_(table,values){const o={};TABLES[table].forEach((k,i)=>{let v=values[i];if(v===null||v===undefined||v==='')return;if(k==='subjects'){try{v=JSON.parse(v)}catch{v=[]}}
  if(['groups','classIds','customGroups'].includes(k)){try{v=JSON.parse(v)}catch{v=[]}}if((NUMERIC[table]||[]).includes(k))v=Number(v);if(['confirmed','completed','active'].includes(k))v=String(v).toLowerCase()==='true';if(v instanceof Date)v=Utilities.formatDate(v,'Asia/Ho_Chi_Minh','yyyy-MM-dd');o[k]=v;});return o;}
function read_(table){
 const sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table);
 const max=sheet.getLastRow();if(max<2)return [];
 const range=sheet.getRange(2,1,max-1,TABLES[table].length);
 const raw=range.getValues(),display=range.getDisplayValues();
 return raw.map((r,i)=>{
   if(table==='classes'){const names={'7F38':'7/2','7F39':'7/3','9F43':'9/1','9F44':'9/2','9F46':'9/4','9F47':'9/5','9F48':'9/6'};r[1]=r[1] instanceof Date?(names[r[0]]||display[i][1]):display[i][1];} // Fix old date-autoformat without mutating user data
   return r;
 }).filter(r=>r[0]).map(r=>decode_(table,r));
}
function readAll_(){const r={};for(const k in TABLES)if(k!=='extra_requests')r[k]=read_(k);return r;}
function appendBatch_(table,records){if(!records.length)return;const s=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table);const data=records.map(o=>encode_(table,o));const dest=s.getRange(s.getLastRow()+1,1,data.length,TABLES[table].length);if(table==='classes')s.getRange(s.getLastRow()+1,2,data.length,1).setNumberFormat('@');
 if(table==='extra_sessions')s.getRange(s.getLastRow()+1,2,data.length,1).setNumberFormat('@');
 if(table==='extra_patterns')s.getRange(s.getLastRow()+1,8,data.length,2).setNumberFormat('@');
 if(table==='changes')s.getRange(s.getLastRow()+1,17,data.length,1).setNumberFormat('@');
 dest.setValues(data);}
function bootstrap_(seed){if(!seed||!Array.isArray(seed.ppct)||!Array.isArray(seed.classes))throw Error('Dữ liệu khởi tạo không hợp lệ');const data=readAll_();if(Object.values(data).some(a=>a.length))throw Error('Google Sheets đã có dữ liệu. Không khởi tạo lại để tránh ghi đè.');for(const k in TABLES){const records=Array.isArray(seed[k])?seed[k]:[];validateBatch_(k,records);appendBatch_(k,records);}return {ok:true,message:'Đã khởi tạo dữ liệu mẫu',summary:Object.fromEntries(Object.entries(TABLES).map(([k])=>[k,(seed[k]||[]).length]))};}
function assert_(v,message){if(!v)throw Error(message)}
function validateBatch_(table,records){assert_(TABLES[table], 'Bảng không hợp lệ');assert_(records.length<1500,'Quá nhiều dòng');records.forEach(r=>{assert_(r&&typeof r.id==='string'&&r.id.length<160,'Thiếu mã ID');if(table==='slots'||table==='changes'||table==='extra_sessions'||table==='extra_patterns'){assert_(['S','C','T'].includes(r.shift),'Buổi không hợp lệ');assert_(Number(r.period)>=1&&Number(r.period)<=(r.shift==='T'?2:5),'Số tiết/suất không hợp lệ');}if(table==='slots'||table==='extra_patterns')assert_(Number(r.day)>=2&&Number(r.day)<=8,'Ngày không hợp lệ');if(table==='ppct_overrides'){assert_(r.subject==='Toán','Quy tắc mạch chỉ áp dụng môn Toán');assert_(/^\d{4}-\d{2}-\d{2}$/.test(r.fromDate),'Ngày áp dụng quy tắc không hợp lệ');assert_(typeof r.classId==='string'&&r.classId.length<80,'Lớp không hợp lệ');assert_(Array.isArray(r.pattern)&&r.pattern.length>=1&&r.pattern.length<=6&&r.pattern.every(x=>['ĐS','HH'].includes(x)),'Mẫu ĐS/HH không hợp lệ');}
 if(table==='versions')assert_(/^\d{4}-\d\d-\d\d$/.test(r.fromDate),'Ngày áp dụng không hợp lệ');if(table==='changes'||table==='extra_sessions')assert_(/^\d{4}-\d\d-\d\d$/.test(r.date),'Ngày điều chỉnh không hợp lệ');
  if(table==='extra_sessions'||table==='extra_patterns'){
   assert_(['Toán','Tin'].includes(r.subject),'Chỉ hỗ trợ Toán / Tin');
   assert_(Array.isArray(r.groups)&&r.groups.length>=1&&r.groups.length<=60,'Phải chọn từ 1 đến 60 lớp/nhóm');
   assert_(r.groups.every(x=>typeof x==='string'&&x.trim().length>0&&x.length<=100),'Tên lớp không hợp lệ');
   if(table==='extra_patterns'){
    assert_(/^\d{4}-\d\d-\d\d$/.test(r.fromDate),'Ngày bắt đầu lặp không hợp lệ');
    assert_(!r.toDate||(/^\d{4}-\d\d-\d\d$/.test(r.toDate)&&r.toDate>=r.fromDate),'Ngày kết thúc lặp không hợp lệ');
    assert_(Number(r.startLesson)>=1&&Number(r.startLesson)<=9999,'Số buổi bắt đầu không hợp lệ');
   }
   if(table==='extra_sessions'){
    assert_(!r.patternId||typeof r.patternId==='string','Mã lịch lặp không hợp lệ');
    assert_(!r.action||['EDIT','CANCEL'].includes(r.action),'Hành động dạy thêm không hợp lệ');
   }
  }});}
function save_(table,row){assert_(TABLES[table]&&!['ppct','baselines','baseline_revisions','lesson_edits'].includes(table),'Mốc PPCT và tên bài phải được lưu bằng saveBaselineLesson; không cho sửa trực tiếp');validateBatch_(table,[row]);const s=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table);const records=read_(table);const idx=records.findIndex(r=>r.id===row.id);
 if(table==='extra_patterns'){
   const peers=records.filter(r=>r.id!==row.id&&r.active!==false&&r.day===row.day&&r.shift===row.shift&&r.period===row.period);
   const from=row.fromDate,to=row.toDate||'9999-12-31';
   if(peers.some(r=>r.fromDate<=to&&(r.toDate||'9999-12-31')>=from))throw Error('Đã có mẫu dạy thêm lặp ở suất này. Hãy sửa mẫu hiện có để ghép nhiều lớp.');
 }
 if(table==='slots'){
   const peers=records.filter(r=>r.versionId===row.versionId&&r.id!==row.id);
   if(peers.some(r=>r.day==row.day&&r.shift===row.shift&&r.period==row.period))throw Error('Lịch chính khóa bị trùng thứ, buổi và tiết');
 }
 if(table==='changes'||table==='extra_sessions'){
   row.updatedAt=new Date().toISOString();
   const peers=records.filter(r=>r.id!==row.id);
   if(peers.some(r=>r.date===row.date&&r.shift===row.shift&&r.period==row.period))throw Error('Đã có lịch tại ô này; cần sửa lịch hiện có');
 }
 if(idx<0)appendBatch_(table,[row]);else s.getRange(idx+2,1,1,TABLES[table].length).setValues([encode_(table,row)]);
 return {ok:true,message:'Đã lưu thành công'};
}
/**
 * Transaction under doPost's script lock: update baseline and the selected
 * class-specific title together, read both back, restore old rows on failure.
 * Shared PPCT and confirmed change rows are never rewritten.
 */
function saveBaselineLesson_(body){
 const id=String(body.baselineId||'');const all=read_('baselines'),at=all.findIndex(b=>b.id===id);
 assert_(at>=0,'Không tìm thấy mốc PPCT; hãy đồng bộ lại');const before=all[at];
 const classes=read_('classes'),cls=classes.find(c=>c.id===before.classId);
 assert_(cls,'Không tìm thấy lớp trong cơ sở dữ liệu');
 const seq=read_('ppct').filter(p=>Number(p.grade)===Number(cls.grade)&&p.subject===before.subject&&p.stream===before.stream).sort((a,b)=>(Number(a.week)||99)-(Number(b.week)||99)||Number(a.period)-Number(b.period));
 const nextIndex=Number(body.nextIndex),confirmed=before.confirmed===true;
 assert_(Number.isInteger(nextIndex)&&nextIndex>=0&&nextIndex<seq.length,'Bài PPCT bắt đầu không hợp lệ');
 const lesson=seq[nextIndex];assert_(lesson.id===String(body.ppctId||''),'Danh sách PPCT đã thay đổi; tải lại rồi chọn bài');
 const title=String(body.title||'').trim();assert_(title.length>=1&&title.length<=350,'Tên bài phải có từ 1 đến 350 ký tự');
 const edits=read_('lesson_edits');const rowId='LE-'+before.classId+'-'+lesson.id;
 assert_(rowId.length<160,'Mã bài PPCT quá dài');
 const editIndex=edits.findIndex(x=>x.id===rowId),oldEdit=editIndex<0?null:edits[editIndex];
 const oldTitle=String(oldEdit?.title||'');
 // Retry after a timeout may have already been committed; be idempotent.
 if(Number(before.nextIndex)===nextIndex&&confirmed&&((title===String(lesson.title)&&!oldTitle)||(title===oldTitle))){
  return {ok:true,verified:true,alreadySaved:true,baselineId:id,nextIndex,ppctId:lesson.id,title};
 }
 assert_(Number(before.nextIndex)===Number(body.expectedNextIndex)&&confirmed===(body.expectedConfirmed===true),'Mốc vừa được cập nhật trên thiết bị khác. Hãy tải lại.');
 assert_(oldTitle===String(body.expectedEditTitle||''),'Tên bài vừa được cập nhật trên thiết bị khác. Hãy tải lại.');
 // Changing the PPCT pointer after marking lessons completed could alter historical totals.
 const completed=read_('changes').filter(x=>x.classId===before.classId&&x.subject===before.subject&&x.stream===before.stream&&x.completed===true&&x.date>=before.fromDate&&x.action!=='OFF'&&x.action!=='CLEAR'&&x.kind!=='EXTRA');
 assert_(nextIndex===Number(before.nextIndex)||completed.length===0,'Lớp đã có '+completed.length+' tiết được xác nhận từ ngày bắt đầu. Không được đổi mốc và làm sai tiến độ; chỉ có thể sửa tên bài.');
 const anyLessonDone=completed.some(c=>c.ppctId===lesson.id);
 assert_(!anyLessonDone||title===String(lesson.title)||title===oldTitle,'Bài đã xác nhận giảng dạy; không thể đổi tên bài trong lịch sử.');
 const setTitle=title===String(lesson.title)?'':title;const now=new Date().toISOString();
 const newBase={...before,nextIndex,confirmed:true};
 const newEdit={id:rowId,classId:before.classId,subject:before.subject,stream:before.stream,ppctId:lesson.id,title:setTitle,fromDate:before.fromDate,updatedAt:now};
 const sheetBase=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('baselines');
 const sheetEdit=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('lesson_edits');
 const countBefore=sheetEdit.getLastRow();let touchedBase=false,touchedEdit=false;
 try{
  if(editIndex>=0){sheetEdit.getRange(editIndex+2,1,1,TABLES.lesson_edits.length).setValues([encode_('lesson_edits',newEdit)]);touchedEdit=true;}
  else if(setTitle){appendBatch_('lesson_edits',[newEdit]);touchedEdit=true;}
  sheetBase.getRange(at+2,1,1,TABLES.baselines.length).setValues([encode_('baselines',newBase)]);touchedBase=true;
  SpreadsheetApp.flush();
  const savedBase=read_('baselines').find(x=>x.id===id),savedEdit=read_('lesson_edits').find(x=>x.id===rowId);
  assert_(savedBase&&savedBase.confirmed===true&&Number(savedBase.nextIndex)===nextIndex,'Không đọc lại được mốc PPCT vừa lưu');
  assert_((savedEdit?.title||'')===setTitle,'Không đọc lại được tên bài PPCT vừa lưu');
  audit_({action:'SAVE_BASELINE_LESSON',entityType:'baselines',entityId:id,
   oldValue:JSON.stringify({baseline:before,lessonEdit:oldEdit}),newValue:JSON.stringify({baseline:newBase,lessonEdit:setTitle?newEdit:null}),
   reason:'Giáo viên chọn bài bắt đầu và chỉnh sửa tên bài theo lớp; không sửa PPCT gốc'});
  return {ok:true,verified:true,baselineId:id,nextIndex,ppctId:lesson.id,title,fromDate:before.fromDate};
 }catch(err){
  if(touchedBase)sheetBase.getRange(at+2,1,1,TABLES.baselines.length).setValues([encode_('baselines',before)]);
  if(touchedEdit){if(oldEdit)sheetEdit.getRange(editIndex+2,1,1,TABLES.lesson_edits.length).setValues([encode_('lesson_edits',oldEdit)]);
    else if(sheetEdit.getLastRow()===countBefore+1)sheetEdit.deleteRow(countBefore+1);}
  SpreadsheetApp.flush();throw err;
 }
}
/** Week-effective PPCT anchor. Selection on the frontend is preview-only;
 * an explicit save adds/updates one date-scoped row under doPost's script lock.
 * Existing baselines, completed lessons, shared PPCT and earlier revisions survive.
 */
function saveBaselineRevision_(body){
 const baselineId=String(body.baselineId||''),fromDate=String(body.fromDate||'');
 assert_(/^\d{4}-\d{2}-\d{2}$/.test(fromDate),'Ngày bắt đầu không hợp lệ');
 const day=new Date(fromDate+'T12:00:00Z');
 assert_(!Number.isNaN(day.getTime())&&day.toISOString().slice(0,10)===fromDate&&day.getUTCDay()===1,'Ngày áp dụng phải là Thứ Hai đầu tuần');
 const baseline=read_('baselines').find(b=>b.id===baselineId);
 assert_(baseline,'Không tìm thấy mốc PPCT; hãy tải lại');
 assert_(fromDate>=baseline.fromDate,'Không được áp dụng trước ngày bắt đầu theo dõi '+baseline.fromDate);
 const cls=read_('classes').find(c=>c.id===baseline.classId);
 assert_(cls,'Lớp không còn tồn tại');
 const seq=read_('ppct').filter(p=>Number(p.grade)===Number(cls.grade)&&p.subject===baseline.subject&&p.stream===baseline.stream)
   .sort((a,b)=>(Number(a.week)||99)-(Number(b.week)||99)||Number(a.period)-Number(b.period));
 const nextIndex=Number(body.nextIndex);
 assert_(Number.isInteger(nextIndex)&&nextIndex>=0&&nextIndex<seq.length,'Tiết PPCT không hợp lệ');
 const lesson=seq[nextIndex];
 assert_(lesson.id===String(body.ppctId||''),'Bài PPCT đã thay đổi, hãy tải lại trước khi lưu');
 // The lesson title comes only from the verified PPCT catalog; no editable title is accepted here.
 const revisions=read_('baseline_revisions');
 const id='BR-'+baselineId+'-'+fromDate;
 assert_(id.length<160,'Mã mốc quá dài');
 const ix=revisions.findIndex(r=>r.id===id),old=ix>=0?revisions[ix]:null;
 if(old&&Number(old.nextIndex)===nextIndex&&old.ppctId===lesson.id)
  return {ok:true,verified:true,alreadySaved:true,baselineId,id,fromDate,nextIndex,ppctId:lesson.id,title:lesson.title};
 assert_(String(body.expectedUpdatedAt||'')===String(old?.updatedAt||''),'Mốc của tuần này vừa được thay đổi trên thiết bị khác; hãy đồng bộ lại');
 assert_(Number(body.expectedBaselineIndex)===Number(baseline.nextIndex),'Mốc gốc vừa thay đổi; hãy đồng bộ lại');
 const nextRevisionDate=revisions.filter(r=>r.baselineId===baselineId&&r.fromDate>fromDate)
    .sort((a,b)=>a.fromDate.localeCompare(b.fromDate))[0]?.fromDate||'9999-12-31';
 const completed=read_('changes').filter(ch=>ch.classId===baseline.classId&&ch.subject===baseline.subject&&ch.stream===baseline.stream&&
    ch.date>=fromDate&&ch.date<nextRevisionDate&&(ch.completed===true||ch.action==='DONE')&&ch.kind!=='EXTRA'&&ch.action!=='OFF'&&ch.action!=='CLEAR');
 assert_(!completed.length,'Đã có '+completed.length+' tiết xác nhận trong khoảng áp dụng. Không thể đổi mốc làm sai lịch sử; hãy chọn tuần chưa dạy hoặc chỉnh từng tiết.');
 const now=new Date().toISOString();
 const row={id,baselineId,classId:baseline.classId,subject:baseline.subject,stream:baseline.stream,fromDate,nextIndex,ppctId:lesson.id,updatedAt:now};
 const sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('baseline_revisions');
 const lastRow=sh.getLastRow();let written=false;
 try{
  if(ix>=0)sh.getRange(ix+2,1,1,TABLES.baseline_revisions.length).setValues([encode_('baseline_revisions',row)]);
  else appendBatch_('baseline_revisions',[row]);
  written=true;SpreadsheetApp.flush();
  const saved=read_('baseline_revisions').find(r=>r.id===id);
  assert_(saved&&saved.fromDate===fromDate&&Number(saved.nextIndex)===nextIndex&&saved.ppctId===lesson.id,'Không đọc lại được mốc vừa lưu từ Google Sheets');
  audit_({action:'SAVE_BASELINE_REVISION',entityType:'baseline_revisions',entityId:id,
    oldValue:JSON.stringify(old),newValue:JSON.stringify(row),reason:'Áp dụng từ tuần '+fromDate+'; giữ nguyên các tuần trước; tên bài lấy từ PPCT và tiến độ'});
  return {ok:true,verified:true,baselineId,id,fromDate,nextIndex,ppctId:lesson.id,title:lesson.title};
 }catch(err){
  if(written){if(old)sh.getRange(ix+2,1,1,TABLES.baseline_revisions.length).setValues([encode_('baseline_revisions',old)]);
   else if(sh.getLastRow()===lastRow+1)sh.deleteRow(lastRow+1);
   SpreadsheetApp.flush();}
  throw err;
 }
}
function delete_(table,id){
 assert_(table==='extra_sessions','Chỉ cho phép xóa riêng lịch dạy thêm');
 assert_(typeof id==='string'&&id.length>0,'Thiếu mã suất học');
 const s=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table);
 const rows=read_(table),idx=rows.findIndex(x=>x.id===id);
 assert_(idx>=0,'Không tìm thấy suất dạy thêm');s.deleteRow(idx+2);
 return {ok:true,message:'Đã xóa suất dạy thêm'};
}
/** Protected, verifiable import: writes only a new timetable version + its slots.
 * No PPCT, baselines, confirmed lessons, extra sessions or historic versions are erased.
 * Distinct classes at the same physical time are retained and flagged for resolution.
 */
function replaceVersion_(version,slots){
 validateBatch_('versions',[version]);
 assert_(Array.isArray(slots)&&slots.length>0&&slots.length<=84,'TKB mới phải chứa 1-84 tiết');
 validateBatch_('slots',slots);
 assert_(!read_('versions').some(v=>v.id===version.id),'Mã phiên bản đã tồn tại. Hãy đồng bộ lại trước khi nhập.');
 const keys=new Set(),physical=new Map(),warnings=[];
 for(const row of slots){
  assert_(row.versionId===version.id,'Tiết không thuộc phiên bản mới');
  const unique=[row.day,row.shift,row.period,row.classId,row.subject].join('|');
  assert_(!keys.has(unique),'Excel chứa tiết giống hệt nhau hai lần: '+unique);keys.add(unique);
  const position=[row.day,row.shift,row.period].join('|');
  if(physical.has(position))warnings.push('Trùng thời điểm '+position+': '+physical.get(position)+' và '+row.classId+' '+row.subject);
  else physical.set(position,row.classId+' '+row.subject);
 }
 const ss=SpreadsheetApp.getActiveSpreadsheet(),sl=ss.getSheetByName('slots'),vr=ss.getSheetByName('versions');
 const beforeSlots=sl.getLastRow(),beforeVersions=vr.getLastRow();let savedSlots=false,savedVersion=false;
 try{
  // The version is committed last, so readers cannot see a partially written version.
  appendBatch_('slots',slots);savedSlots=true;
  appendBatch_('versions',[version]);savedVersion=true;
  SpreadsheetApp.flush();
  const listed=read_('versions').find(v=>v.id===version.id);
  const stored=read_('slots').filter(v=>v.versionId===version.id);
  const expected=new Map(slots.map(v=>[v.id,v]));
  assert_(listed&&stored.length===slots.length&&stored.every(r=>{
   const x=expected.get(r.id);return x&&x.classId===r.classId&&x.subject===r.subject&&Number(x.day)===Number(r.day)&&x.shift===r.shift&&Number(x.period)===Number(r.period);
  }),'Không xác minh được số tiết sau khi nhập Google Sheets');
  audit_({action:'IMPORT_TKB_VERIFIED',entityType:'versions',entityId:version.id,
   oldValue:'Không xóa TKB/PPCT cũ',newValue:JSON.stringify({version,lessons:slots.length,warnings}),reason:'Nhập TKB từ Excel và đối chiếu sau ghi'});
  return {ok:true,verified:true,versionId:version.id,count:stored.length,warnings,message:'Đã ghi và đọc lại TKB mới, bảo lưu toàn bộ dữ liệu PPCT'};
 }catch(err){
  if(savedVersion&&vr.getLastRow()===beforeVersions+1)vr.deleteRow(beforeVersions+1);
  if(savedSlots&&sl.getLastRow()===beforeSlots+slots.length)sl.deleteRows(beforeSlots+1,slots.length);
  throw err;
 }
}

// Edit a recurring schedule from the chosen week onward without rewriting past weeks.
function previousDate_(iso){const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);return Utilities.formatDate(d,'UTC','yyyy-MM-dd');}
function splitExtraPattern_(oldId,fromDate,newPattern){
 validateBatch_('extra_patterns',[newPattern]);
 const s=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('extra_patterns');
 const list=read_('extra_patterns'),idx=list.findIndex(x=>x.id===oldId);
 assert_(idx>=0,'Không tìm thấy lịch dạy thêm hàng tuần');
 const old=list[idx];assert_(fromDate>=old.fromDate&&(!old.toDate||fromDate<=old.toDate),'Ngày thay đổi nằm ngoài lịch');
 assert_(newPattern.fromDate===fromDate,'Ngày bắt đầu lịch mới không hợp lệ');
 assert_(newPattern.day===old.day&&newPattern.shift===old.shift&&Number(newPattern.period)===Number(old.period),'Không được đổi vị trí ô khi tách lịch');
 assert_(!list.some(x=>x.id===newPattern.id),'Mã lịch mới đã tồn tại');
 if(fromDate===old.fromDate){newPattern.id=old.id;s.getRange(idx+2,1,1,TABLES.extra_patterns.length).setValues([encode_('extra_patterns',newPattern)]);}
 else{
  const earlier={...old,toDate:previousDate_(fromDate)};
  s.getRange(idx+2,1,1,TABLES.extra_patterns.length).setValues([encode_('extra_patterns',earlier)]);
  appendBatch_('extra_patterns',[newPattern]);
 }
 return {ok:true,message:'Đã sửa lịch lặp từ tuần được chọn; các tuần trước giữ nguyên'};
}
function endExtraPattern_(id,fromDate){
 const s=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('extra_patterns');
 const list=read_('extra_patterns'),idx=list.findIndex(x=>x.id===id);
 assert_(idx>=0,'Không tìm thấy lịch dạy thêm lặp');
 const old=list[idx];assert_(fromDate>=old.fromDate,'Ngày kết thúc không hợp lệ');
 const row=fromDate===old.fromDate?{...old,active:false}:{...old,toDate:previousDate_(fromDate)};
 s.getRange(idx+2,1,1,TABLES.extra_patterns.length).setValues([encode_('extra_patterns',row)]);
 return {ok:true,message:'Đã dừng lặp từ tuần này; không xóa lịch trước đó'};
}


// V1.5 official changes: use single audited API operation instead of direct writes.
function audit_(entry){appendBatch_('audit_log',[{id:Utilities.getUuid(),at:String(Date.now()),actor:'Lê Hoàng Ngọc Đức',...entry}]);}
function same_(table,a,b){return JSON.stringify(encode_(table,a||{}).map(String))===JSON.stringify(encode_(table,b||{}).map(String));}
function isStructuralOfficialAction_(action){
 const a=String(action||'');
 return a.indexOf('MAIN_')===0||a==='CLEAR'||a==='ACK_MISSING';
}
function officialRow_(body){
 const row=body.row;
 assert_(row&&typeof row==='object','Thiếu dữ liệu điều chỉnh');
 validateBatch_('changes',[row]);
 assert_(['EDIT','DONE','OFF','ADD','CLEAR','MOVE','ACK_MISSING'].includes(row.action),'Thao tác chính khóa không hợp lệ');
 assert_(row.kind==='MAIN'||row.kind==='MAKEUP','Không được lưu dạy thêm vào chính khóa');
 assert_(typeof row.classId==='string'&&row.classId.length<=80,'Lớp không hợp lệ');
 assert_(typeof row.notes==='string'&&row.notes.length<=2000,'Ghi chú quá dài');
 assert_(typeof row.titleOverride==='string'&&row.titleOverride.length<=350,'Tên bài quá dài');
 assert_(['one','following','future'].includes(row.scope),'Phạm vi không hợp lệ');
 if(row.action==='ACK_MISSING'){
  assert_(row.scope==='one'&&!row.completed&&!row.ppctId,'Xác nhận thiếu tiết chỉ ghi chú cho tuần đang xem');
 }
 if(row.action==='MOVE'){
  assert_(row.scope==='one'&&!row.completed&&!row.ppctId,'Dời lịch chỉ áp dụng cho một ngày, không thay đổi tiến độ PPCT');
  assert_(/^\d{4}-\d{2}-\d{2}$/.test(String(row.moveDate||'')),'Ngày đến không hợp lệ');
  assert_(['S','C','T'].includes(row.moveShift),'Buổi đến không hợp lệ');
  assert_(Number.isInteger(Number(row.movePeriod))&&Number(row.movePeriod)>=1&&Number(row.movePeriod)<=(row.moveShift==='T'?2:5),'Tiết đến không hợp lệ');
  const v=read_('versions').filter(x=>x.fromDate<=row.date).sort(mainVersionCompare_)[0];
  const slot=read_('slots').find(x=>x.id===row.sourceSlotId&&x.versionId===v?.id);
  assert_(slot&&Number(slot.day)===extraNumberDay_(row.date)&&slot.shift===row.shift&&Number(slot.period)===Number(row.period),'Tiết nguồn không khớp lịch gốc');
  assert_(slot.classId===row.classId&&slot.subject===row.subject,'Tiết cần dời không khớp lớp/môn');
  const toVer=read_('versions').filter(x=>x.fromDate<=row.moveDate).sort(mainVersionCompare_)[0];
  const conflicts=read_('slots').filter(x=>x.versionId===toVer?.id&&Number(x.day)===extraNumberDay_(row.moveDate)&&x.shift===row.moveShift&&Number(x.period)===Number(row.movePeriod));
  const previouslyMoved=read_('changes').filter(x=>x.action==='MOVE'&&x.date===row.moveDate&&x.sourceSlotId);
  assert_(!conflicts.some(x=>!previouslyMoved.some(m=>m.sourceSlotId===x.id)),'Ô đến đang có chính khóa; chọn ô trống');
  assert_(!read_('changes').some(x=>x.id!==row.id&&x.moveDate===row.moveDate&&x.moveShift===row.moveShift&&Number(x.movePeriod)===Number(row.movePeriod)),'Ô đến đang có tiết được dời khác');
  assert_(!read_('changes').some(x=>x.id!==row.id&&x.date===row.moveDate&&x.shift===row.moveShift&&Number(x.period)===Number(row.movePeriod)&&x.action==='ADD'),'Ô đến đã có tiết dạy bù');
 }
 const cls=read_('classes').find(x=>x.id===row.classId);
 assert_(cls,'Không tìm thấy lớp');
 assert_(Array.isArray(cls.subjects)&&cls.subjects.includes(row.subject),'Lớp không học môn được chọn');
 if(row.action==='ACK_MISSING'){
  assert_(row.subject==='Tin'?['','TIN'].includes(row.stream):['','ĐS','HH'].includes(row.stream),'Mạch không hợp lệ');
 }else{
  assert_(row.subject==='Tin'?row.stream==='TIN':['ĐS','HH'].includes(row.stream),'Mạch không hợp lệ');
 }
 if(row.ppctId){const ppct=read_('ppct').find(x=>x.id===row.ppctId);
   assert_(ppct&&Number(ppct.grade)===Number(cls.grade)&&ppct.subject===row.subject&&ppct.stream===row.stream,'Tiết PPCT không thuộc lớp/môn/mạch này');}
 if(row.completed&&row.action!=='OFF')assert_(row.ppctId,'Tiết đã hoàn thành phải có mã PPCT để thống kê chính xác');
 return row;
}
function saveOfficialChange_(body){
 const row=officialRow_(body),sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('changes');
 const reqId=String(body.requestId||'').replace(/[^a-zA-Z0-9._:-]/g,'').slice(0,70);
 const previous=read_('changes'),index=previous.findIndex(x=>x.id===row.id),old=index>=0?previous[index]:null;
 if(reqId&&old){
  const matchedLog=read_('audit_log').some(a=>a.entityType==='changes'&&a.entityId===row.id&&String(a.reason||'').indexOf('[req:'+reqId+']')>=0);
  if(matchedLog)return {ok:true,verified:true,alreadySaved:true,changeId:old.id,updatedAt:old.updatedAt,message:'Yêu cầu đã được ghi trước đó'};
 }
 assert_(String(old?.updatedAt||'')===String(body.expectedUpdatedAt||''),'Dữ liệu vừa được sửa từ phiên khác. Hãy tải lại trang trước khi lưu');
 if(!isStructuralOfficialAction_(row.action)){
  assert_(!previous.some(x=>x.id!==row.id&&!isStructuralOfficialAction_(x.action)&&x.date===row.date&&x.shift===row.shift&&Number(x.period)===Number(row.period)&&(row.action!=='MOVE'||x.action!=='MOVE')&&(!row.sourceSlotId||!x.sourceSlotId||x.sourceSlotId===row.sourceSlotId)),'Có điều chỉnh khác cùng ô');
 }
 if(row.completed===true&&row.action!=='OFF'&&row.action!=='CLEAR'&&row.ppctId){
  const dup=previous.find(x=>x.id!==row.id&&x.completed===true&&x.action!=='OFF'&&x.action!=='CLEAR'&&!isStructuralOfficialAction_(x.action)&&x.kind!=='EXTRA'&&x.classId===row.classId&&x.subject===row.subject&&x.stream===row.stream&&x.ppctId===row.ppctId);
  assert_(!dup,'Bài PPCT này đã được xác nhận đã dạy vào ngày '+(dup?dup.date:'')+'. Không thể xác nhận trùng hai lần.');
 }
 const rule=body.rule||null;let oldRule=null,ruleSheet=null,ruleIdx=-1;
 if(rule){
  assert_(row.subject==='Toán'&&row.scope==='future','Chỉ áp dụng quy tắc tuần sau cho môn Toán');
  validateBatch_('ppct_overrides',[rule]);
  assert_(rule.classId===row.classId&&rule.fromDate>=row.date,'Quy tắc không khớp lớp/ngày');
  ruleSheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('ppct_overrides');
  const rules=read_('ppct_overrides');ruleIdx=rules.findIndex(x=>x.id===rule.id);oldRule=ruleIdx>=0?rules[ruleIdx]:null;
 }
 const result={...row,updatedAt:String(Date.now())};
 if(index>=0){sheet.getRange(index+2,17).setNumberFormat('@');sheet.getRange(index+2,1,1,TABLES.changes.length).setValues([encode_('changes',result)]);}
 else appendBatch_('changes',[result]);
 try{
  if(rule){if(ruleIdx>=0)ruleSheet.getRange(ruleIdx+2,1,1,TABLES.ppct_overrides.length).setValues([encode_('ppct_overrides',rule)]);
    else appendBatch_('ppct_overrides',[rule]);}
  if(typeof SpreadsheetApp.flush==='function')SpreadsheetApp.flush();
  const saved=read_('changes').find(x=>x.id===row.id);
  assert_(saved&&saved.action===result.action&&saved.date===result.date&&saved.classId===result.classId&&String(saved.ppctId||'')===String(result.ppctId||'')&&(saved.completed===true||String(saved.completed).toLowerCase()==='true')===Boolean(result.completed),'Không đọc lại được điều chỉnh vừa lưu từ Google Sheets');
  if(rule){const savedRule=read_('ppct_overrides').find(x=>x.id===rule.id);assert_(savedRule&&savedRule.fromDate===rule.fromDate,'Không đọc lại được quy tắc Toán từ Google Sheets');}
  audit_({action:'SAVE',entityType:'changes',entityId:row.id,oldValue:JSON.stringify({change:old,rule:oldRule}),newValue:JSON.stringify({change:result,rule}),reason:(String(body.reason||'').slice(0,1900)+(reqId?' [req:'+reqId+']':'')).trim()});
 }catch(e){ // Best-effort rollback; copy existing Sheet before first migration.
  if(index>=0)sheet.getRange(index+2,1,1,TABLES.changes.length).setValues([encode_('changes',old)]);
  else{const j=read_('changes').findIndex(x=>x.id===row.id);if(j>=0)sheet.deleteRow(j+2);}
  if(rule){if(ruleIdx>=0)ruleSheet.getRange(ruleIdx+2,1,1,TABLES.ppct_overrides.length).setValues([encode_('ppct_overrides',oldRule)]);else{const j=read_('ppct_overrides').findIndex(x=>x.id===rule.id);if(j>=0)ruleSheet.deleteRow(j+2);}}
  throw e;
 }
 return {ok:true,verified:true,changeId:result.id,message:'Đã lưu, xác minh và ghi lịch sử thay đổi',updatedAt:result.updatedAt};
}
function undoOfficialChange_(body){
 const id=String(body.id||''),logs=read_('audit_log').filter(x=>x.entityType==='changes'&&x.entityId===id).reverse();
 assert_(logs.length>0,'Chưa có lịch sử để hoàn tác');
 const latest=logs[0];assert_(latest.action==='SAVE','Lần thay đổi gần nhất không thể hoàn tác tiếp');
 const old=JSON.parse(latest.oldValue),next=JSON.parse(latest.newValue);
 const ch=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('changes');const changes=read_('changes'),idx=changes.findIndex(x=>x.id===id);
 assert_(idx>=0&&same_('changes',changes[idx],next.change),'Dữ liệu đã thay đổi. Không thể hoàn tác tự động');
 const rules=read_('ppct_overrides'),rule=next.rule,ruleIdx=rule?rules.findIndex(x=>x.id===rule.id):-1;
 if(rule)assert_(ruleIdx>=0&&same_('ppct_overrides',rules[ruleIdx],rule),'Quy tắc tuần đã thay đổi, cần kiểm tra thủ công');
 if(old.change)ch.getRange(idx+2,1,1,TABLES.changes.length).setValues([encode_('changes',old.change)]);
 else ch.deleteRow(idx+2);
 if(rule){const rs=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('ppct_overrides');
  if(old.rule)rs.getRange(ruleIdx+2,1,1,TABLES.ppct_overrides.length).setValues([encode_('ppct_overrides',old.rule)]);
  else rs.deleteRow(ruleIdx+2);}
 audit_({action:'UNDO',entityType:'changes',entityId:id,oldValue:latest.newValue,newValue:latest.oldValue,reason:'Hoàn tác thao tác gần nhất'});
 return {ok:true,message:'Đã hoàn tác và giữ lịch sử'};
}

/** V1.6: stable, idempotent tutoring writes. This endpoint NEVER modifies official PPCT. */
function extraDate_(value){return /^\d{4}-\d{2}-\d{2}$/.test(String(value||''));}
function extraGroups_(value){
 if(Array.isArray(value))return [...new Set(value.map(x=>String(x||'').trim()).filter(Boolean))];
 if(!value)return [];
 try{const x=JSON.parse(value);if(Array.isArray(x))return extraGroups_(x);}catch(e){}
 return extraGroups_(String(value).split(/[,;\n]+/));
}
function extraNumberDay_(date){const day=new Date(date+'T12:00:00Z').getUTCDay();return day===0?8:day+1;}
function extraPreviousDate_(date){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);return Utilities.formatDate(d,'UTC','yyyy-MM-dd');}
function extraRow_(row){
 assert_(row&&extraDate_(row.date),'Ngày dạy thêm không hợp lệ');
 assert_(['S','C','T'].includes(row.shift),'Buổi không hợp lệ');
 assert_(Number.isInteger(Number(row.period))&&Number(row.period)>=1&&Number(row.period)<=(row.shift==='T'?2:5),'Tiết hoặc suất không hợp lệ');
 assert_(['Toán','Tin'].includes(row.subject),'Môn học không hợp lệ');
 const groups=extraGroups_(row.groups);
 assert_(groups.length>=1&&groups.length<=60,'Một suất cần từ 1 đến 60 lớp/nhóm');
 assert_(groups.every(x=>x.length<=100),'Tên lớp hoặc nhóm quá dài');
 const classIds=extraGroups_(row.classIds),customGroups=extraGroups_(row.customGroups);
 const startTime=String(row.startTime||'').trim(),endTime=String(row.endTime||'').trim();
 assert_(!startTime||/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime),'Giờ bắt đầu sai định dạng');
 assert_(!endTime||/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime),'Giờ kết thúc sai định dạng');
 assert_(!startTime||!endTime||startTime<endTime,'Giờ kết thúc phải sau giờ bắt đầu');
 const lessonNumber=Number(row.lessonNumber||1);
 assert_(Number.isInteger(lessonNumber)&&lessonNumber>=1&&lessonNumber<=9999,'Số buổi không hợp lệ');
 return {date:row.date,shift:row.shift,period:Number(row.period),subject:row.subject,groups,classIds,customGroups,
  notes:String(row.notes||'').slice(0,2000),lessonTitle:String(row.lessonTitle||'').slice(0,350),
  startTime,endTime,lessonNumber,teachingStatus:['PLANNED','DONE','OFF','MAKEUP'].includes(String(row.teachingStatus||''))?row.teachingStatus:(row.completed?'DONE':'PLANNED'),completed:row.teachingStatus==='DONE'||(!row.teachingStatus&&row.completed===true),updatedAt:new Date().toISOString()};
}
function extraUpsert_(table,row){
 const records=read_(table),idx=records.findIndex(x=>x.id===row.id);
 const sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table);
 const encoded=encode_(table,row);
 if(idx<0)appendBatch_(table,[row]);else sheet.getRange(idx+2,1,1,encoded.length).setValues([encoded]);
 SpreadsheetApp.flush();
 const found=read_(table).find(x=>x.id===row.id);
 assert_(found,'READ_AFTER_WRITE_FAILED: Không đọc lại được bản ghi sau khi lưu');
 assert_(extraCompare_(table,found,row),'WRITE_VERIFY_MISMATCH: Dữ liệu đọc lại khác dữ liệu đã ghi');
 return found;
}
function extraAssertNoClash_(base,ignorePattern,ignoreSession,toDate){
 const effectiveEnd=toDate||'9999-12-31';
 const patterns=read_('extra_patterns').filter(p=>p.id!==ignorePattern&&p.active!==false&&p.day===extraNumberDay_(base.date)&&p.shift===base.shift&&Number(p.period)===base.period);
 assert_(!patterns.some(p=>p.fromDate<=effectiveEnd&&(p.toDate||'9999-12-31')>=base.date),
  'Suất này đã có một lịch dạy thêm lặp. Hãy mở suất cũ và Thêm lớp/nhóm vào cùng suất.');
 const sessions=read_('extra_sessions').filter(s=>s.id!==ignoreSession&&s.action!=='CANCEL'&&!s.patternId&&s.shift===base.shift&&Number(s.period)===base.period&&s.date>=base.date&&s.date<=effectiveEnd);
 assert_(!sessions.length,'Suất này đã có lịch dạy thêm. Hãy chỉnh sửa suất đã có, không thêm trùng.');
}
function extraPattern_(base,props){
 return {...base,id:props.id,day:extraNumberDay_(base.date),fromDate:props.fromDate||base.date,toDate:props.toDate||'',
  startLesson:base.lessonNumber,active:true,repeatRule:props.repeatRule||'weekly',revision:Number(props.revision||1),requestId:props.requestId};
}
function extraAssertRevision_(row,expected){
 if(expected===undefined||expected===null||expected==='')return;
 assert_(Number(row.revision||0)===Number(expected),'Suất dạy thêm vừa được cập nhật trên thiết bị khác. Hãy tải lại trước khi sửa.');
}
/** Compare business fields, not Apps Script object identity; preserve legacy groups JSON. */
function extraCompare_(table,stored,expected){
 if(!stored||stored.id!==expected.id||String(stored.subject||'')!==String(expected.subject||''))return false;
 if(String(stored.shift||'')!==String(expected.shift||'')||Number(stored.period)!==Number(expected.period))return false;
 if(JSON.stringify(extraGroups_(stored.groups))!==JSON.stringify(extraGroups_(expected.groups)))return false;
 const fields=table==='extra_patterns'?['day','fromDate','toDate','active','repeatRule','revision','requestId','startLesson','lessonTitle','startTime','endTime','teachingStatus']:
  ['date','patternId','action','repeatRule','revision','requestId','lessonNumber','lessonTitle','startTime','endTime','completed','teachingStatus'];
 return fields.every(k=>{
  const a=stored[k]??'',b=expected[k]??'';
  if(k==='active'||k==='completed')return String(a).toLowerCase()===String(b).toLowerCase();
  if(['day','revision','startLesson','lessonNumber'].includes(k))return Number(a||0)===Number(b||0);
  return String(a)===String(b);
 });
}
function extraPayloadHash_(body){
 const text=JSON.stringify({action:body.action,entityId:body.entityId||'',date:body.date||body.row?.date||'',row:body.row||null,
  expectedRevision:body.expectedRevision??null,expectedOccurrenceRevision:body.expectedOccurrenceRevision??null});
 return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}
function extraStatus_(requestId){
 assert_(/^[A-Za-z0-9._:-]{12,120}$/.test(String(requestId||'')),'Mã yêu cầu không hợp lệ');
 const req=read_('extra_requests').find(x=>x.id===requestId);
 const patterns=read_('extra_patterns'),sessions=read_('extra_sessions');
 if(!req){const recovered=[...patterns,...sessions].find(x=>x.requestId===requestId);
  return {ok:true,found:!!recovered,verified:!!recovered,requestId,entityId:recovered?.id||'',state:recovered?'RECOVERED':'NOT_FOUND'};}
 let recorded={};try{recorded=JSON.parse(req.resultJson||'{}')}catch(e){}
 const entity=[...patterns,...sessions].find(x=>x.id===req.entityId);
 const superseded=!!entity&&Number(entity.revision||0)>Number(recorded.revision||0);
 return {ok:true,found:true,verified:!!entity,requestId,entityId:req.entityId,action:req.action,
  state:!entity?'MISSING_ENTITY':superseded?'SUPERSEDED':'COMMITTED',table:recorded.table||'',revision:entity?.revision||0,
  savedAt:req.createdAt||'',payloadHash:req.payloadHash||'',superseded};
}
function extraList_(week){
 const patterns=read_('extra_patterns'),sessions=read_('extra_sessions'),requests=read_('extra_requests');
 return {ok:true,apiVersion:SMART_TKB_SERVER_VERSION,patterns,sessions,
  counts:{patterns:patterns.length,exceptions:sessions.length,requests:requests.length},
  lastRequest:requests.length?{id:requests[requests.length-1].id,at:requests[requests.length-1].createdAt,action:requests[requests.length-1].action}:null};
}
function mutateExtra_(body){
 const requestId=String(body.requestId||'');
 const payloadHash=extraPayloadHash_(body);
 assert_(/^[A-Za-z0-9._:-]{12,120}$/.test(requestId),'Thiếu mã yêu cầu lưu an toàn');
 const action=String(body.action||'');
 assert_(EXTRA_OPS.includes(action),'Thao tác dạy thêm không hợp lệ');
 const already=read_('extra_requests').find(x=>x.id===requestId);
 if(already){assert_(!already.payloadHash||already.payloadHash===payloadHash,'IDEMPOTENCY_CONFLICT: requestId đã được sử dụng với dữ liệu khác');
  const parsed=JSON.parse(already.resultJson||'{}');const check=extraStatus_(requestId);
  return {...parsed,verified:check.verified===true,verificationState:check.state,duplicateRequest:true};}
 // Recover if Sheets stored the record but a network timeout interrupted the response/log.
 const recoveredPattern=read_('extra_patterns').find(x=>x.requestId===requestId||x.id==='EX16-P-'+requestId);
 const recoveredSession=read_('extra_sessions').find(x=>x.requestId===requestId||x.id==='EX16-S-'+requestId);
 if(recoveredPattern||recoveredSession){
  const found=recoveredPattern||recoveredSession,table=recoveredPattern?'extra_patterns':'extra_sessions';
  const result={ok:true,action,entityId:found.id,table,revision:Number(found.revision||1),savedAt:found.updatedAt||new Date().toISOString(),recovered:true,verified:true,requestId,payloadHash,message:'Đã tìm thấy bản ghi đã lưu trước đó'};
  appendBatch_('extra_requests',[{id:requestId,action,entityId:found.id,createdAt:result.savedAt,resultJson:JSON.stringify(result),payloadHash}]);
  return result;
 }
 const patterns=read_('extra_patterns'),sessions=read_('extra_sessions');
 const recordId=String(body.entityId||'');const onDate=String(body.date||body.row?.date||'');
 const pattern=patterns.find(p=>p.id===recordId);const oneoff=sessions.find(s=>s.id===recordId);
 let resultRow=null,resultTable='',oldRows=[];
 const save=(table,row)=>{oldRows.push({table,id:row.id,old:read_(table).find(x=>x.id===row.id)||null});resultRow=extraUpsert_(table,row);resultTable=table;};
 const bump=(r)=>Number(r?.revision||0)+1;
 if(action==='CREATE'){
  const base=extraRow_(body.row),rule=String(body.row?.repeatRule||'weekly');
  assert_(['weekly','until','once'].includes(rule),'Kiểu lặp không hợp lệ');
  const until=rule==='until'?String(body.row?.endDate||''):'';
  assert_(rule!=='until'||(extraDate_(until)&&until>=base.date),'Ngày kết thúc lặp không hợp lệ');
  const existingId=(rule==='once'?'EX16-S-':'EX16-P-')+requestId;
  const priorSaved=read_(rule==='once'?'extra_sessions':'extra_patterns').find(x=>x.id===existingId);
  if(!priorSaved)extraAssertNoClash_(base,'','',rule==='once'?base.date:until);
  if(rule==='once')save('extra_sessions',{...base,id:'EX16-S-'+requestId,patternId:'',action:'EDIT',repeatRule:'once',revision:1,requestId});
  else save('extra_patterns',extraPattern_(base,{id:'EX16-P-'+requestId,toDate:until,repeatRule:rule,requestId}));
 }else if(action==='CONVERT_ONCE'){
  const base=extraRow_(body.row);assert_(oneoff&&!oneoff.patternId,'Chỉ có thể chuyển lịch một lần thành lịch lặp');
  extraAssertRevision_(oneoff,body.expectedRevision);
  const rule=String(body.row?.repeatRule||'weekly'),until=rule==='until'?String(body.row?.endDate||''):'';
  assert_(rule==='weekly'||rule==='until','Hãy chọn lặp hàng tuần hoặc lặp đến ngày');
  if(rule==='until')assert_(extraDate_(until)&&until>=base.date,'Ngày kết thúc không hợp lệ');
  extraAssertNoClash_(base,'EX16-P-'+requestId,oneoff.id,until);
  const id='EX16-P-'+requestId;const newPattern=extraPattern_(base,{id,toDate:until,repeatRule:rule,requestId});
  const oldSnapshot={...oneoff};
  extraUpsert_('extra_patterns',newPattern);
  try{save('extra_sessions',{...oneoff,action:'CANCEL',revision:bump(oneoff),updatedAt:new Date().toISOString(),requestId});}
  catch(err){const sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('extra_patterns');const idx=read_('extra_patterns').findIndex(x=>x.id===id);if(idx>=0)sheet.deleteRow(idx+2);throw err;}
  oldRows.push({table:'extra_sessions',id:oneoff.id,old:oldSnapshot});resultRow=newPattern;resultTable='extra_patterns';
 }else if(action==='EDIT_ONCE'||action==='EDIT_ALL'||action==='EDIT_FUTURE'){
  const base=extraRow_(body.row);
  if(pattern){
   extraAssertRevision_(pattern,body.expectedRevision);
   assert_(extraDate_(onDate)&&onDate>=pattern.fromDate&&(!pattern.toDate||onDate<=pattern.toDate),'Ngày sửa không thuộc chuỗi lịch');
   const moved=base.date!==onDate||base.shift!==pattern.shift||Number(base.period)!==Number(pattern.period);
   const targetDay=extraNumberDay_(base.date);
   if(action==='EDIT_ONCE'){
    if(!moved){
     const id='EX16-O-'+pattern.id+'-'+onDate;
     const old=sessions.find(x=>x.id===id)||sessions.find(x=>x.patternId===pattern.id&&x.date===onDate);
     extraAssertRevision_(old||{revision:0},body.expectedOccurrenceRevision);
     save('extra_sessions',{...base,id:old?.id||id,patternId:pattern.id,date:onDate,action:'EDIT',repeatRule:'once',revision:bump(old),requestId});
    }else{
     extraAssertNoClash_(base,'','',base.date);
     const cancelId='EX16-O-'+pattern.id+'-'+onDate;
     const oldCancel=sessions.find(x=>x.id===cancelId)||sessions.find(x=>x.patternId===pattern.id&&x.date===onDate);
     extraAssertRevision_(oldCancel||{revision:0},body.expectedOccurrenceRevision);
     const cancelRow={...pattern,id:oldCancel?.id||cancelId,date:onDate,patternId:pattern.id,action:'CANCEL',completed:false,lessonNumber:Number(oldCancel?.lessonNumber||pattern.startLesson),revision:bump(oldCancel),updatedAt:new Date().toISOString(),requestId};
     const movedId='EX16-S-'+requestId;
     const movedRow={...base,id:movedId,patternId:'',action:'EDIT',repeatRule:'once',revision:1,requestId};
     save('extra_sessions',cancelRow);
     try{save('extra_sessions',movedRow);}catch(err){const sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('extra_sessions');if(oldCancel)extraUpsert_('extra_sessions',oldCancel);else{const ci=read_('extra_sessions').findIndex(x=>x.id===cancelRow.id);if(ci>=0)sheet.deleteRow(ci+2);}throw err;}
     resultRow=movedRow;resultTable='extra_sessions';
    }
   }else if(action==='EDIT_ALL'||onDate===pattern.fromDate){
    if(moved)extraAssertNoClash_(base,pattern.id,'',pattern.toDate);
    const shiftedStart=(moved&&action==='EDIT_ALL')?(function(){const d=new Date(pattern.fromDate+'T12:00:00Z');const diff=targetDay-extraNumberDay_(pattern.fromDate);d.setUTCDate(d.getUTCDate()+diff);return Utilities.formatDate(d,'UTC','yyyy-MM-dd');})():(moved?base.date:pattern.fromDate);
    save('extra_patterns',{...pattern,...base,id:pattern.id,day:moved?targetDay:pattern.day,fromDate:shiftedStart,toDate:pattern.toDate,
      startLesson:action==='EDIT_ALL'?Number(pattern.startLesson):base.lessonNumber,repeatRule:pattern.repeatRule||'weekly',revision:bump(pattern),requestId});
   }else{
    if(moved)extraAssertNoClash_(base,pattern.id,'',pattern.toDate);
    const newId='EX16-P-'+requestId;
    const oldNext={...pattern,toDate:extraPreviousDate_(onDate),revision:bump(pattern),updatedAt:new Date().toISOString()};
    const next=extraPattern_(base,{id:newId,fromDate:base.date,toDate:pattern.toDate,repeatRule:pattern.repeatRule||'weekly',requestId});
    // Write new pattern before truncating old: if an error occurs the catch restores it.
    let started=false;
    try{
     extraUpsert_('extra_patterns',next);started=true;
     save('extra_patterns',oldNext);
     // Carry date-specific overrides forward only when keeping the same day/slot.
     if(!moved){
      for(const past of sessions.filter(x=>x.patternId===pattern.id&&x.date>=onDate)){
       save('extra_sessions',{...past,patternId:newId,revision:bump(past),updatedAt:new Date().toISOString()});
      }
     }
     resultRow=next;resultTable='extra_patterns';
    }catch(err){
     for(const b of oldRows.slice().reverse()){if(b.old)extraUpsert_(b.table,b.old);}
     if(started){const sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('extra_patterns');const i=read_('extra_patterns').findIndex(x=>x.id===newId);if(i>=0)sheet.deleteRow(i+2);}
     throw err;
    }
   }
  }else{
   assert_(oneoff,'Không tìm thấy suất cần sửa');
   extraAssertRevision_(oneoff,body.expectedRevision);
   assert_(action==='EDIT_ONCE','Suất chỉ một tuần không có chuỗi lịch để sửa toàn bộ');
   const moved=base.date!==oneoff.date||base.shift!==oneoff.shift||Number(base.period)!==Number(oneoff.period);
   if(moved)extraAssertNoClash_(base,'',oneoff.id,base.date);
   save('extra_sessions',{...oneoff,...base,id:oneoff.id,action:'EDIT',patternId:'',repeatRule:'once',revision:bump(oneoff),requestId});
  }
 }else if(action==='CANCEL_ONCE'||action==='STOP_FUTURE'||action==='DELETE_SERIES'||action==='DELETE_ONE'){
  if(pattern){
   extraAssertRevision_(pattern,body.expectedRevision);
   assert_(extraDate_(onDate)&&onDate>=pattern.fromDate,'Ngày thao tác không hợp lệ');
   if(action==='CANCEL_ONCE'){
    const id='EX16-O-'+pattern.id+'-'+onDate;
    const old=sessions.find(x=>x.patternId===pattern.id&&x.date===onDate);
    save('extra_sessions',{...pattern,id:old?.id||id,date:onDate,patternId:pattern.id,action:'CANCEL',completed:false,
     lessonNumber:Number(old?.lessonNumber||pattern.startLesson),revision:bump(old),updatedAt:new Date().toISOString(),requestId});
   }else if(action==='STOP_FUTURE'){
    save('extra_patterns',{...pattern,active:onDate===pattern.fromDate?false:true,
      toDate:onDate===pattern.fromDate?pattern.toDate:extraPreviousDate_(onDate),revision:bump(pattern),updatedAt:new Date().toISOString(),requestId});
   }else if(action==='DELETE_SERIES'){
    save('extra_patterns',{...pattern,active:false,revision:bump(pattern),updatedAt:new Date().toISOString(),requestId});
   }else throw Error('Không thể xóa riêng một tuần bằng DELETE_ONE');
  }else{
   assert_(oneoff&&action==='DELETE_ONE','Không tìm thấy suất cần hủy');
   extraAssertRevision_(oneoff,body.expectedRevision);
   save('extra_sessions',{...oneoff,action:'CANCEL',revision:bump(oneoff),updatedAt:new Date().toISOString(),requestId});
  }
 }else throw Error('Yêu cầu không hợp lệ');
 assert_(resultRow,'Không ghi được lịch dạy thêm');
 const reply={ok:true,action,entityId:resultRow.id,table:resultTable,revision:Number(resultRow.revision||1),
  savedAt:new Date().toISOString(),verified:true,requestId,payloadHash,message:'Đã xác minh ghi và đọc lại từ Google Sheets'};
 // History and deduplication records are append-only. No official PPCT data is written.
 if(!read_('audit_log').some(x=>x.id==='EX16-A-'+requestId))appendBatch_('audit_log',[{id:'EX16-A-'+requestId,at:reply.savedAt,actor:'Lê Hoàng Ngọc Đức',action,entityType:resultTable,entityId:resultRow.id,
  oldValue:JSON.stringify(oldRows),newValue:JSON.stringify(resultRow),reason:'Thao tác dạy thêm V1.6'}]);
 appendBatch_('extra_requests',[{id:requestId,action,entityId:resultRow.id,createdAt:reply.savedAt,resultJson:JSON.stringify(reply),payloadHash}]);
 const check=extraStatus_(requestId);
 assert_(check.verified&&check.entityId===reply.entityId,'REQUEST_VERIFY_FAILED: Không xác nhận được yêu cầu đã lưu');
 return {...reply,verified:true,verificationState:check.state};
}

/** V1.7.0: one endpoint, two scopes. An official TKB revision creates a new version;
 * a one-week change writes ONLY a dated exception in the existing changes sheet. */
function mutateMainSchedule_(body){
 const scope=String(body.scope||'future');
 assert_(['one','future'].includes(scope),'Phạm vi sửa TKB không hợp lệ');
 return scope==='one'?mutateMainOnce_(body):reviseMainSchedule_(body);
}
function mainPatch_(patch){
 const p=patch||{},day=Number(p.day),period=Number(p.period),shift=String(p.shift||'');
 assert_(Number.isInteger(day)&&day>=2&&day<=8,'Thứ không hợp lệ');
 assert_(['S','C','T'].includes(shift)&&Number.isInteger(period)&&period>=1&&period<=(shift==='T'?2:5),'Buổi hoặc tiết không hợp lệ');
 const classId=String(p.classId||''),subject=String(p.subject||'');
 assert_(['Toán','Tin'].includes(subject),'Môn học không hợp lệ');
 const cls=read_('classes').find(x=>x.id===classId);
 assert_(cls&&Array.isArray(cls.subjects)&&cls.subjects.includes(subject),'Lớp chưa được phân công môn này');
 const stream=subject==='Tin'?'TIN':String(p.stream||'');
 assert_(subject==='Tin'||['','ĐS','HH'].includes(stream),'Mạch Toán không hợp lệ');
 return {day,shift,period,classId,subject,stream};
}
function mainVersionCompare_(a,b){
 const date=String(b.fromDate||'').localeCompare(String(a.fromDate||''));if(date)return date;
 const stamp=x=>Number(String(x.id||'').match(/\d{13}/)?.[0]||0);
 return stamp(b)-stamp(a)||String(b.id||'').localeCompare(String(a.id||''));
}
function mainVersion_(body){
 const from=String(body.fromDate||'');
 assert_(/^\d{4}-\d{2}-\d{2}$/.test(from),'Ngày áp dụng không hợp lệ');
 assert_(new Date(from+'T12:00:00Z').getUTCDay()===1,'Ngày áp dụng phải là thứ Hai');
 const versions=read_('versions');
 const active=versions.filter(x=>x.fromDate<=from).sort(mainVersionCompare_)[0];
 assert_(active&&active.id===String(body.expectedVersionId||''),'Phiên bản TKB đã thay đổi. Hãy đồng bộ và thử lại');
 return {from,active,base:read_('slots').filter(x=>x.versionId===active.id)};
}
/** Immutable weekly revision. Conflict/PPCT data from old versions is not deleted. */
function reviseMainSchedule_(body){
 const requestId=String(body.requestId||'').replace(/[^a-zA-Z0-9-]/g,'').slice(0,70);
 if(requestId){
  const previous=read_('versions').find(x=>String(x.notes||'').includes('[request:'+requestId+']'));
  if(previous){
   const original=read_('slots').filter(x=>x.versionId===previous.id);
   const operation=String(body.action||(!body.sourceSlotId?'ADD':'EDIT')).toUpperCase();
   const sourceId=String(body.sourceSlotId||'');
   const addedId=String(previous.notes||'').match(/\[slot:([^\]]+)\]/)?.[1]||'';
   const saved=operation==='DELETE'?null:original.find(x=>operation==='EDIT'?x.id===sourceId:x.id===addedId);
   assert_(operation==='DELETE'?!original.some(x=>x.id===sourceId):Boolean(saved),'Đã ghi yêu cầu trước đó nhưng chưa thể xác minh kết quả; kiểm tra Sheet');
   return {ok:true,verified:true,alreadySaved:true,versionId:previous.id,fromDate:previous.fromDate,sourceSlotId:saved?.id||sourceId,operation,slotCount:original.length,message:'Yêu cầu đã được ghi trước đó; không tạo thêm phiên bản trùng'};
  }
 }
 const {from,active,base}=mainVersion_(body);
 const sourceId=String(body.sourceSlotId||''),op=String(body.action||(!sourceId?'ADD':'EDIT')).toUpperCase();
 assert_(['EDIT','ADD','DELETE','COPY','REPLACE'].includes(op),'Thao tác chính khóa không hợp lệ');
 const source=sourceId?base.find(x=>x.id===sourceId):null;
 assert_(base.length&&(['ADD','COPY'].includes(op)||source),'Không tìm thấy tiết chính khóa trong phiên bản đang dùng');
 const adding=op==='ADD'||op==='COPY';
 assert_(op!=='REPLACE'||source,'Tiết thay thế không có tiết nguồn');
 assert_(base.length+(adding?1:op==='DELETE'?-1:0)<=84,'Phiên bản TKB vượt quá 84 vị trí');
 const patch=op==='DELETE'?null:mainPatch_(body.patch);
 if(op==='EDIT')assert_(!['day','shift','period','classId','subject','stream'].every(k=>String(source[k]||'')===String(patch[k]||'')),'Chưa thay đổi thông tin tiết; dùng Xóa tiết để bỏ tiết này');
 if(patch){
  const moved=adding||Number(source.day)!==patch.day||source.shift!==patch.shift||Number(source.period)!==patch.period;
  if(moved)assert_(!base.some(x=>x.id!==sourceId&&Number(x.day)===patch.day&&x.shift===patch.shift&&Number(x.period)===patch.period),'Ô đến đang có tiết chính khóa');
 }
 if(['DELETE','EDIT','REPLACE'].includes(op)){
  const done=read_('changes').some(c=>c.classId===source.classId&&c.date===extraIsoForDay_(from,Number(source.day))&&c.shift===source.shift&&Number(c.period)===Number(source.period)&&c.completed===true);
  assert_(!done,'Tiết này đã hoàn thành trong tuần áp dụng. Chọn tuần sau để giữ lịch sử');
 }
 const newId=adding||op==='REPLACE'?'MANUAL-'+from+'-'+Utilities.getUuid().slice(0,12):sourceId;
 const stamp=String(Date.now()).padStart(13,'0'),verId='zzzz-TKB-'+from+'-'+stamp+'-'+Utilities.getUuid().slice(0,8);
 const version={...active,id:verId,name:'Điều chỉnh TKB '+from,fromDate:from,toDate:'',notes:op+' từ phiên bản '+active.id+'; '+String(body.reason||'').slice(0,125)+(requestId?' [request:'+requestId+']':'')+((adding||op==='REPLACE')?' [slot:'+newId+']':'')};
 const slots=base.filter(x=>!['DELETE','REPLACE'].includes(op)||x.id!==sourceId).map(x=>({...x,versionId:verId,...(op==='EDIT'&&x.id===sourceId?patch:{})}));
 if(adding||op==='REPLACE')slots.push({...(source||{id:newId,kind:'MAIN',notes:''}),...patch,id:newId,versionId:verId,kind:'MAIN'});
 validateBatch_('versions',[version]);validateBatch_('slots',slots);
 const shSlots=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('slots'),shVersions=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('versions');
 const slotBefore=shSlots.getLastRow(),verBefore=shVersions.getLastRow();let slotAdded=false,verAdded=false;
 try{
  if(slots.length){appendBatch_('slots',slots);slotAdded=true;}
  appendBatch_('versions',[version]);verAdded=true;SpreadsheetApp.flush();
  const persisted=read_('slots').filter(x=>x.versionId===verId),listed=read_('versions').find(x=>x.id===verId),saved=op==='DELETE'?null:persisted.find(x=>x.id===newId);
  assert_(listed&&persisted.length===slots.length&&(op==='DELETE'?!persisted.some(x=>x.id===sourceId):saved&&(op!=='REPLACE'||!persisted.some(x=>x.id===sourceId))&&saved.classId===patch.classId&&saved.subject===patch.subject&&Number(saved.day)===patch.day&&saved.shift===patch.shift&&Number(saved.period)===patch.period&&String(saved.stream||'')===patch.stream),'Không xác minh được thay đổi TKB trên Google Sheets');
  audit_({action:op==='ADD'?'ADD_WEEKLY_SLOT':op==='COPY'?'COPY_WEEKLY_SLOT':op==='DELETE'?'DELETE_WEEKLY_SLOT':op==='REPLACE'?'REPLACE_WEEKLY_SLOT':'SAVE_VERSION',entityType:'versions',entityId:verId,oldValue:JSON.stringify({sourceVersionId:active.id,slot:source||null}),newValue:JSON.stringify({newVersionId:verId,slot:saved,fromDate:from,operation:op}),reason:String(body.reason||'').slice(0,2000)});
  return {ok:true,verified:true,versionId:verId,previousVersionId:active.id,fromDate:from,sourceSlotId:newId,operation:op,slotCount:persisted.length,message:'Đã ghi và đọc lại phiên bản TKB trên Google Sheets'};
 }catch(error){
  if(verAdded&&shVersions.getLastRow()===verBefore+1)shVersions.deleteRow(verBefore+1);
  if(slotAdded&&shSlots.getLastRow()===slotBefore+slots.length)shSlots.deleteRows(slotBefore+1,slots.length);
  throw error;
 }
}
/** Effective positions for the selected week, including prior one-week overrides. */
function mainOncePositions_(base,changes,from,active){
 const map=new Map();
 for(const s of base)map.set(s.id,{id:s.id,date:extraIsoForDay_(from,Number(s.day)),shift:s.shift,period:Number(s.period),classId:s.classId,subject:s.subject});
 for(const c of changes){
  const verStamp=Number(String(active?.id||'').match(/\d{13}/)?.[0]||0);
  if(verStamp&&String(active.fromDate)===from&&c.scope==='one'&&String(c.action||'').startsWith('MAIN_')&&Date.parse(String(c.updatedAt||''))<verStamp)continue;
  if(c.action==='MOVE'&&c.date>=from&&c.date<=extraIsoForDay_(from,8)){
   const val=map.get(c.sourceSlotId);if(val)map.set(c.sourceSlotId,{...val,date:c.moveDate,shift:c.moveShift,period:Number(c.movePeriod)});
  }
  if(c.scope!=='one'||!String(c.action||'').startsWith('MAIN_')||c.date<from||c.date>extraIsoForDay_(from,8))continue;
  if(c.action==='MAIN_REPLACE_ONCE'){
   map.delete(c.sourceSlotId);map.set(c.id,{id:c.id,date:c.moveDate||c.date,shift:c.moveShift||c.shift,period:Number(c.movePeriod||c.period),classId:c.classId,subject:c.subject});
  }else if(c.action==='MAIN_EDIT_ONCE'&&map.has(c.sourceSlotId)){
   map.set(c.sourceSlotId,{id:c.sourceSlotId,date:c.moveDate,shift:c.moveShift,period:Number(c.movePeriod),classId:c.classId,subject:c.subject});
  }else if(c.action==='MAIN_DELETE_ONCE')map.delete(c.sourceSlotId);
  else if(c.action==='MAIN_ADD_ONCE')map.set(c.id,{id:c.id,date:c.date,shift:c.shift,period:Number(c.period),classId:c.classId,subject:c.subject});
  else if(c.action==='MAIN_VOID_ONCE')map.delete(c.id);
 }
 return [...map.values()];
}
/** One-week edit/delete/copy with deterministic IDs for safe retries. */
function mutateMainOnce_(body){
 const {from,active,base}=mainVersion_(body);
 const op=String(body.action||(!body.sourceSlotId?'ADD':'EDIT')).toUpperCase();
 assert_(['EDIT','ADD','DELETE','COPY','REPLACE'].includes(op),'Thao tác chính khóa không hợp lệ');
 const sourceId=String(body.sourceSlotId||'');
 const changes=read_('changes');
 const original=base.find(x=>x.id===sourceId);
 const sourceOnce=changes.find(x=>x.id===sourceId&&['MAIN_ADD_ONCE','MAIN_REPLACE_ONCE'].includes(x.action)&&x.date>=from&&x.date<=extraIsoForDay_(from,8));
 const source=original||sourceOnce;
 assert_(['ADD','COPY'].includes(op)||source,'Không tìm thấy đúng tiết cần sửa hoặc xóa');
 const patch=op==='DELETE'?null:mainPatch_(body.patch);
 const previousId=original?'MAIN1-'+from+'-'+sourceId:(sourceOnce?sourceOnce.id:'');
 const reqId=String(body.requestId||'').replace(/[^a-zA-Z0-9-]/g,'').slice(0,70);
 assert_(!['ADD','COPY','REPLACE'].includes(op)||reqId.length>=8,'Thiếu mã yêu cầu duy nhất để tránh ghi trùng');
 const id=['ADD','COPY'].includes(op)?'MAINADD-'+reqId:op==='REPLACE'?'MAINREPLACE-'+reqId:previousId;
 assert_(id&&id.length<160,'Mã điều chỉnh không hợp lệ');
 const prev=changes.find(x=>x.id===id),index=changes.findIndex(x=>x.id===id);
 const targetDate=patch?extraIsoForDay_(from,patch.day):'';
 if(['ADD','COPY','REPLACE'].includes(op)&&prev){
  if(op==='REPLACE'){
   assert_(prev.action==='MAIN_REPLACE_ONCE'&&prev.classId===patch.classId&&prev.moveDate===targetDate&&prev.moveShift===patch.shift&&Number(prev.movePeriod)===patch.period,'Mã yêu cầu đã được dùng cho một thay đổi khác');
  }else{
   assert_(prev.action==='MAIN_ADD_ONCE'&&prev.classId===patch.classId&&prev.shift===patch.shift&&Number(prev.period)===patch.period,'Mã yêu cầu đã được dùng cho một thay đổi khác');
  }
  return {ok:true,verified:true,operation:op,scope:'one',changeId:id,fromDate:from,targetDate,alreadySaved:true};
 }
 const positions=mainOncePositions_(base,changes,from,active);
 const existing=positions.find(x=>x.id===sourceId);
 if(['EDIT','DELETE','REPLACE'].includes(op))assert_(existing,'Tiết này đã bị xóa trong tuần đang chọn; hãy đồng bộ lại');
 if(patch){
  const occupied=positions.filter(x=>x.id!==((op==='EDIT'||op==='REPLACE')?sourceId:'')).some(x=>x.date===targetDate&&x.shift===patch.shift&&Number(x.period)===patch.period);
  const stayed=['EDIT','REPLACE'].includes(op)&&existing&&existing.date===targetDate&&existing.shift===patch.shift&&Number(existing.period)===patch.period;
  assert_(!occupied||stayed,'Ô đích đã có tiết chính khóa. Hãy chọn ô trống hoặc xóa đúng tiết trùng trước');
  if(op==='EDIT')assert_(!(existing.date===targetDate&&existing.shift===patch.shift&&Number(existing.period)===patch.period&&existing.classId===patch.classId&&existing.subject===patch.subject&&String(source.stream||'')===patch.stream),'Chưa thay đổi thông tin tiết');
 }
 if(original&&['EDIT','DELETE','REPLACE'].includes(op)){
  assert_(!changes.some(c=>c.completed===true&&c.date===extraIsoForDay_(from,Number(original.day))&&c.shift===original.shift&&Number(c.period)===Number(original.period)&&c.classId===original.classId),'Tiết đã xác nhận hoàn thành, không thể xóa/sửa');
 }
 const stamp=new Date().toISOString();
 const action=op==='DELETE'?(sourceOnce?.action==='MAIN_REPLACE_ONCE'?'MAIN_DELETE_ONCE':sourceOnce?'MAIN_VOID_ONCE':'MAIN_DELETE_ONCE'):(op==='REPLACE'?'MAIN_REPLACE_ONCE':sourceOnce&&op==='EDIT'?(sourceOnce.action==='MAIN_REPLACE_ONCE'?'MAIN_REPLACE_ONCE':'MAIN_ADD_ONCE'):(['ADD','COPY'].includes(op)?'MAIN_ADD_ONCE':'MAIN_EDIT_ONCE'));
 const oldDate=original?extraIsoForDay_(from,Number(original.day)):(sourceOnce?.date||targetDate);
 const oldShift=original?original.shift:(sourceOnce?.moveShift||sourceOnce?.shift);
 const oldPeriod=original?Number(original.period):Number(sourceOnce?.movePeriod||sourceOnce?.period);
 const row={id,date:action==='MAIN_ADD_ONCE'?targetDate:oldDate,shift:action==='MAIN_ADD_ONCE'?patch.shift:oldShift,period:action==='MAIN_ADD_ONCE'?patch.period:oldPeriod,action,classId:patch?.classId||source.classId,subject:patch?.subject||source.subject,stream:patch?patch.stream:(source?.stream||''),kind:'MAIN',notes:String(body.reason||'').slice(0,220),ppctId:'',completed:false,updatedAt:stamp,scope:'one',titleOverride:'',sourceSlotId:original?original.id:(sourceOnce?.sourceSlotId||sourceOnce?.id||''),moveDate:patch?targetDate:'',moveShift:patch?.shift||'',movePeriod:patch?.period||0};
 validateBatch_('changes',[row]);
 const sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('changes');
 const voidSourceOnce=(op==='REPLACE'&&sourceOnce)?{...sourceOnce,action:sourceOnce.action==='MAIN_REPLACE_ONCE'?'MAIN_DELETE_ONCE':'MAIN_VOID_ONCE',updatedAt:stamp}:null;
 const sourceOnceIdx=voidSourceOnce?changes.findIndex(x=>x.id===sourceOnce.id):-1;
 try{
  if(voidSourceOnce&&sourceOnceIdx>=0)sheet.getRange(sourceOnceIdx+2,1,1,TABLES.changes.length).setValues([encode_('changes',voidSourceOnce)]);
  if(index>=0)sheet.getRange(index+2,1,1,TABLES.changes.length).setValues([encode_('changes',row)]);
  else appendBatch_('changes',[row]);
  if(typeof SpreadsheetApp.flush==='function')SpreadsheetApp.flush();
  const saved=read_('changes').find(x=>x.id===id);
  assert_(saved&&saved.action===row.action&&saved.date===row.date&&saved.classId===row.classId&&saved.subject===row.subject&&saved.shift===row.shift&&Number(saved.period)===row.period&&String(saved.moveDate||'')===String(row.moveDate||'')&&String(saved.moveShift||'')===String(row.moveShift||'')&&Number(saved.movePeriod||0)===Number(row.movePeriod||0)&&String(saved.stream||'')===String(row.stream||''),'Google Sheets chưa xác nhận điều chỉnh một tuần');
  audit_({action:op+'_ONE_WEEK',entityType:'changes',entityId:id,oldValue:JSON.stringify(prev||sourceOnce||null),newValue:JSON.stringify(saved),reason:String(body.reason||'').slice(0,2000)});
  return {ok:true,verified:true,scope:'one',operation:op,fromDate:from,changeId:id,targetDate:targetDate||oldDate,message:'Đã xác minh điều chỉnh riêng tuần trên Google Sheets'};
 }catch(err){
  if(voidSourceOnce&&sourceOnceIdx>=0)sheet.getRange(sourceOnceIdx+2,1,1,TABLES.changes.length).setValues([encode_('changes',sourceOnce)]);
  if(index>=0&&prev)sheet.getRange(index+2,1,1,TABLES.changes.length).setValues([encode_('changes',prev)]);
  else{const at=read_('changes').findIndex(x=>x.id===id);if(at>=0)sheet.deleteRow(at+2);}
  throw err;
 }
}
function extraIsoForDay_(mondayIso,day){const d=new Date(mondayIso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+day-2);return Utilities.formatDate(d,'UTC','yyyy-MM-dd');}
